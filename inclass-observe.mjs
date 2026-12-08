// Dedicated scoped device pairing and short-lived observation state. No media
// is stored by this service. The actual screen track travels peer-to-peer.
const ROOT='_app-monitor/v2/inclass-observe/';
const ID=/^[a-zA-Z0-9-]{16,80}$/, TOKEN=/^[a-f0-9]{64}$/;
const SESSION_MS=90000,SHARE_MS=20000,MAX_DEVICES=8;
const clean=(x,n)=>String(x??'').replace(/[\u0000-\u0008\u000b-\u001f]/g,'').slice(0,n);
const validId=x=>typeof x==='string'&&ID.test(x);
const secret=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const deviceKey=id=>ROOT+'devices/'+id+'.json';
const sessionKey=id=>ROOT+'sessions/'+id+'.json';
const offerKey=id=>ROOT+'offers/'+id+'.json';
const answerKey=id=>ROOT+'answers/'+id+'.json';
async function get(bucket,key){const obj=await bucket.get(key);if(!obj)return null;try{return JSON.parse(await obj.text())}catch{return null}}
const put=(b,k,v,extra={})=>b.put(k,JSON.stringify(v),{httpMetadata:{contentType:'application/json'},...extra});
async function eraseShare(b,id){await Promise.all([b.delete(offerKey(id)),b.delete(answerKey(id))])}
function visible(s,now){return s&&s.status==='active'&&s.expiresAt>now}
function publicSession(s,now){if(!s)return null;const active=visible(s,now),sharing=active&&s.share&&s.share.expiresAt>now;return {id:s.id,startedAt:s.startedAt,lastSeenAt:s.lastSeenAt,status:active?'active':s.status==='ended'?'ended':'offline',subject:s.subject,pack:s.pack,share:sharing?{id:s.share.id,mode:s.share.mode,expiresAt:s.share.expiresAt,view:s.share.view||null}:null,notification:s.notification||null}}
async function body(request){const t=await request.text();if(t.length>96000)throw Error('Request too large');const x=JSON.parse(t);if(!x||Array.isArray(x)||typeof x!=='object')throw Error('Invalid body');return x}
function view(x){if(!x||typeof x!=='object')return null;return {heading:clean(x.heading,160),rows:(Array.isArray(x.rows)?x.rows:[]).slice(0,16).map(r=>({kind:['heading','text','answer','choice'].includes(r?.kind)?r.kind:'text',text:clean(r?.text,500)})),lastMarked:x.lastMarked?{question:clean(x.lastMarked.question,200),response:clean(x.lastMarked.response,160),correct:x.lastMarked.correct===true}:null}}
const sdp=(value,type)=>value?.type===type&&typeof value.sdp==='string'&&value.sdp.length<=48000&&value.sdp.startsWith('v=0')?{type,sdp:value.sdp}:null;
export async function handleInClassObserve(request,env,headers,url,{parent,notify,now=()=>Date.now()}={}){
 const b=env.APP_MONITOR_DATA,reply=(code,x)=>Response.json(x,{status:code,headers:{...headers,'Cache-Control':'no-store'}});
 if(!b)return reply(503,{ok:false,error:'Storage unavailable'});
 const route=url.pathname.replace('/app-monitor/inclass-observe/',''),method=request.method;
 const isParentRoute=['enrol','devices','revoke','observe','answer','close-view'].includes(route);
 let payload=null;
 try{
  if(isParentRoute){
   if(!await parent())return reply(401,{ok:false,error:'Parent passkey required'});
   if(method==='POST')payload=await body(request);
   if(route==='enrol'&&method==='POST'){
    const list=await b.list({prefix:ROOT+'devices/',limit:MAX_DEVICES+1});
    if(list.objects.length>=MAX_DEVICES)return reply(409,{ok:false,error:'Revoke an old device before enrolling another'});
    const id=crypto.randomUUID(),token=secret();
    await put(b,deviceKey(id),{id,hash:await hash(token),label:clean(payload.label||'Learning device',60),createdAt:now()});
    return reply(201,{ok:true,id,token});
   }
   if(route==='devices'&&method==='GET'){
    const list=await b.list({prefix:ROOT+'devices/',limit:MAX_DEVICES});
    const devices=await Promise.all(list.objects.map(async obj=>{const d=await get(b,obj.key);if(!d)return null;let s=await get(b,sessionKey(d.id));if(s?.share&&(!visible(s,now())||s.share.expiresAt<=now())){await eraseShare(b,d.id);s={...s,share:null};await put(b,sessionKey(d.id),s)}return {id:d.id,label:d.label,session:publicSession(s,now())}}));
    return reply(200,{ok:true,devices:devices.filter(Boolean)});
   }
   const id=method==='GET'?url.searchParams.get('device'):payload?.device;
   if(!validId(id)||!await get(b,deviceKey(id)))return reply(404,{ok:false,error:'Device not enrolled'});
   if(route==='revoke'&&method==='POST'){await b.delete(deviceKey(id));await b.delete(sessionKey(id));await eraseShare(b,id);return reply(200,{ok:true})}
   const s=await get(b,sessionKey(id));
   if(!visible(s,now())||!s.share||s.share.expiresAt<=now()){await eraseShare(b,id);return reply(409,{ok:false,error:'No active sharing permission'})}
   if(route==='observe'&&method==='GET'){const offer=await get(b,offerKey(id));return reply(200,{ok:true,session:publicSession(s,now()),offer:offer?.share===s.share.id?offer.description:null})}
   if(route==='answer'&&method==='POST'){
    const description=sdp(payload.description,'answer'),offer=await get(b,offerKey(id));
    if(!description||payload.share!==s.share.id||offer?.share!==s.share.id)return reply(409,{ok:false,error:'Offer changed or sharing ended'});
    const saved=await put(b,answerKey(id),{share:s.share.id,description},{onlyIf:{etagDoesNotMatch:'*'}});
    return saved?reply(200,{ok:true}):reply(409,{ok:false,error:'A viewer has already connected; learner can restart sharing'});
   }
   if(route==='close-view'&&method==='POST'){if(payload.share!==s.share.id)return reply(409,{ok:false,error:'Share changed'});await put(b,answerKey(id),{share:s.share.id,closed:true});return reply(200,{ok:true})}
   return reply(405,{ok:false,error:'Method not allowed'});
  }
  if(!['start','heartbeat','share','offer','answer-for-device','stop-share','end'].includes(route))return reply(404,{ok:false,error:'Not found'});
  const id=url.searchParams.get('device'),token=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization')||'')?.[1];
  if(!validId(id)||!TOKEN.test(token||''))return reply(401,{ok:false,error:'Learning device authentication required'});
  const d=await get(b,deviceKey(id));
  if(!d||d.hash!==await hash(token))return reply(401,{ok:false,error:'Device revoked or not enrolled'});
  let s=await get(b,sessionKey(id)),time=now();
  if(method==='POST')payload=await body(request);
  if(route==='start'&&method==='POST'){
   if(!validId(payload.id))return reply(400,{ok:false,error:'Invalid session'});
   if(visible(s,time)&&s.id!==payload.id)return reply(409,{ok:false,error:'Another learning session is active'});
   if(s?.id===payload.id&&s.status==='ended')return reply(409,{ok:false,error:'Session already ended'});
   if(s?.id===payload.id&&visible(s,time))return reply(200,{ok:true,session:publicSession(s,time)});
   if(s&&s.id!==payload.id&&time-s.startedAt<15000)return reply(429,{ok:false,error:'Please wait before starting another session'});
   await eraseShare(b,id);
   s={id:payload.id,status:'active',subject:clean(payload.subject,60),pack:clean(payload.pack,100),startedAt:time,lastSeenAt:time,expiresAt:time+SESSION_MS,share:null,notification:{pending:true}};
   // Commit the session before notifying, so repeated clicks/retries cannot
   // produce a new alert. Shared Notifications also deduplicates the event ID.
   await put(b,sessionKey(id),s);
   try{s.notification=await notify(env,s)}catch{s.notification={ok:false,error:'Notification delivery unavailable'}}
   await put(b,sessionKey(id),s);
   return reply(200,{ok:true,session:publicSession(s,time)});
  }
  const session=method==='GET'?url.searchParams.get('session'):payload?.id;
  if(!visible(s,time)||s.id!==session)return reply(409,{ok:false,error:'Session expired or changed'});
  if(s.share&&s.share.expiresAt<=time){s.share=null;await eraseShare(b,id);await put(b,sessionKey(id),s)}
  if(route==='answer-for-device'&&method==='GET'){
   const a=await get(b,answerKey(id));
   return reply(200,{ok:true,answer:s.share&&a?.share===s.share.id?a.description||null:null,closed:!!(s.share&&a?.share===s.share.id&&a.closed)});
  }
  if(method!=='POST')return reply(405,{ok:false,error:'Method not allowed'});
  if(route==='heartbeat'){
   s.subject=clean(payload.subject||s.subject,60);s.pack=clean(payload.pack||s.pack,100);
   if(s.share&&payload.share===s.share.id){s.share.expiresAt=time+SHARE_MS;s.share.view=view(payload.view)}
  }else if(route==='share'){
   if(!validId(payload.share)||!['lesson','screen'].includes(payload.mode))return reply(400,{ok:false,error:'Invalid sharing request'});
   await eraseShare(b,id);s.share={id:payload.share,mode:payload.mode,expiresAt:time+SHARE_MS,view:view(payload.view)};
  }else if(route==='offer'){
   const description=sdp(payload.description,'offer');
   if(!s.share||s.share.mode!=='screen'||s.share.id!==payload.share||!description)return reply(409,{ok:false,error:'No screen-sharing permission'});
   await put(b,offerKey(id),{share:s.share.id,description});
  }else if(route==='stop-share'){if(s.share&&payload.share!==s.share.id)return reply(409,{ok:false,error:'Share changed'});s.share=null;await eraseShare(b,id)}
  else if(route==='end'){s.share=null;s.status='ended';await eraseShare(b,id)}
  else return reply(404,{ok:false,error:'Not found'});
  s.lastSeenAt=time;s.expiresAt=s.status==='ended'?time:time+SESSION_MS;
  await put(b,sessionKey(id),s);
  return reply(200,{ok:true,session:publicSession(s,time)});
 }catch(e){return reply(e instanceof SyntaxError?400:503,{ok:false,error:e instanceof SyntaxError?'Invalid JSON':'Observation service unavailable'})}
}
