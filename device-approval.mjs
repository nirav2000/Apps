import {registeredApp} from './app-registry.mjs';
// Separate from admin sessions. Each consumer enforces its own exact scope.
const root='_app-monitor/v2/security/', prefix=root+'device/';
const origin='https://nirav2000.github.io';
export const scopes=new Map([
 ['frenchstories-sync','FrenchStories · publish library and media, sync coverage and reading progress'],
 ['frenchstories-reader','FrenchStories · read library and coverage, sync reading progress'],
 ['frenchstories-dashboard','FrenchStories · view dashboard'],
 ['biz-catalog','Biz · read private app catalogue'],
 ['version-lab','Version Lab · read and edit reviews'],
 ['resource-publish','Resource Downloader · publish to the specified collection'],
 ['tang','Tang Maths · access material and update progress'],
 ['nvr','NVR · read private material and edit review notes'],
 ['bubble','Bubble Lab · read research data and history'],
 ['ofs','OFS Pupil Viewer · read snapshots and assessments'],
 ['cbdfb','CBDFB · read private archive'],
 ['translation','Translation Lab · use translation providers within existing quotas'],
 ['warranty','Warranty Ease · manage private records, attachments and backups'],
 ['maths-coding-guides','Maths Coding Worksheets · read private guides'],
 ['monitor','App Monitor · view daily activity']
]);
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const random=()=>crypto.randomUUID().replaceAll('-','');
const read=async(b,key)=>{const o=await b.get(key);return o&&{value:await o.json(),etag:o.etag}};
const config=async(b,scope)=>{const app=await registeredApp(b,scope);return app?{...app,label:app.name+' · read private resources'}:scopes.has(scope)?{enabled:true,label:scopes.get(scope),approvalDuration:'session'}:null};
const valid=async(b,x)=>{if(!x||!(x.until>Date.now()))return false;const c=await config(b,x.scope);return !!(c?.enabled&&(c.revision===x.revision||(x.scope==='maths-coding-guides'&&c.revision==='maths-v1'&&!x.revision)))};
const permanentUntil=Date.UTC(9999,0,1);
const active=async(b,x)=>await valid(b,x)&&x.state==='active'&&(x.permanent===true?Boolean(x.revision):await parentOK(b,x));
const proofPattern=/^[a-f0-9]{64}$/;
const WORDS='apple apron arrow autumn badge baker bamboo banana basket beach bean bear bee bell berry bird biscuit bloom boat book boot bottle branch bread breeze brick bridge brook brush bunny cabin cake camel candle canoe cape carrot castle cat cedar chalk cherry chess chick cloud clover coast cocoa comet coral corn couch crab crane cream creek crown cup daisy dawn deer desk dove dragon dream drum duck dune eagle earth elm fern fig finch firefish flax flock flute foam forest fork fox frog frost fruit garden gate gecko gem ginger glass globe grape grass green grove gull harp hat hawk hazel hill honey horse house ice ivy jade jar jasmine jay jelly jewel kite kitten kiwi lake lamb lamp leaf lemon lily lime lion lizard lock lotus maple marble meadow melon mint mist moon moss mouse muffin nest night north nut oak ocean olive onion orange orchid otter owl panda paper peach pear pebble penguin pepper petal piano pine plum pond poppy puffin pumpkin rabbit rain raven reef ribbon river robin rose ruby sail salt sand scarf seal seed shell sheep silver sky snail snow soap sock sparrow spice spoon spring star stone storm stream sugar sun swan table tea teal tiger toast tomato tower train tree tulip turtle violet walnut wave whale wheat willow wind wing winter wolf wood wren yarn zebra'.split(' ');
const phraseKey=p=>prefix+'phrases/'+p.replace(' ','-');
const phrasePattern=/^[a-z]{2,16} [a-z]{2,16}$/;
const publicRequest=async(b,code,x)=>{const c=await config(b,x.scope);return {code,phrase:x.phrase||'',label:c.label,target:x.target,device:x.device,browser:x.browser,os:x.os,until:x.until,approvalDuration:c.approvalDuration}};
async function reservePhrase(b,code,until,now){
 for(let i=0;i<8;i++){
  const n=crypto.getRandomValues(new Uint32Array(2)),first=WORDS[n[0]%WORDS.length],second=WORDS[n[1]%WORDS.length];
  if(first===second)continue;
  const phrase=first+' '+second,k=phraseKey(phrase),old=await read(b,k);
  if(old?.value?.until>now)continue;
  if(await b.put(k,JSON.stringify({code,until}),{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:'*'}}))return phrase;
 }
 return '';
}
// Only inspect recent buckets, never scan the historical request archive.
async function pendingRequests(b,now){
 const minute=Math.floor(now/60000),found=[];
 for(let m=minute;m>=Math.floor((now-300000)/60000);m--){
  const page=await b.list({prefix:prefix+'pending/'+m+'/',limit:100});
  for(const o of page.objects){
   const code=o.key.split('/').pop(),x=(await read(b,prefix+'requests/'+code))?.value;
   if(await valid(b,x)&&x.state==='pending')found.push(await publicRequest(b,code,x));
  }
 }
 return found.sort((a,b)=>b.until-a.until);
}
async function parentOK(b,x){
 const p=(await read(b,root+'sessions/'+x.parent+'.json'))?.value;
 if(!p||!(Date.parse(p.expiresAt)>Date.now()))return false;
 if(p.method==='passkey')return true;
 if(p.method!=='recovery'||!p.recoveryVersion)return false;
 return (await read(b,root+'recovery.json'))?.value?.updatedAt===p.recoveryVersion
}
export async function grant(request,env){
 const token=request.headers.get('X-App-Monitor-Session')||'';
 if(!/^dg_[a-f0-9]{64}$/.test(token))return null;
 const x=(await read(env.APP_MONITOR_DATA,prefix+'grants/'+await hash(token)))?.value;
 return await active(env.APP_MONITOR_DATA,x)?x:null
}
export async function device(request,env,headers,{admin,context,google}){
 const b=env.APP_MONITOR_DATA,url=new URL(request.url),action=url.pathname.slice('/app-monitor/device/'.length);
 const send=(body,status=200)=>Response.json(body,{headers,status}),fail=(s=403)=>send({error:'Request unavailable'},s);
 if(request.headers.get('Origin')!==origin||url.search)return fail();
 try{
 if(action==='session'&&request.method==='GET'){
  const x=await grant(request,env);
  return x?send({ok:true,method:'device',scope:x.scope,target:x.target,expiresAt:new Date(x.until).toISOString(),permanent:x.permanent===true}):fail(401)
 }
 if(request.method!=='POST'||!/^application\/json\b/.test(request.headers.get('Content-Type')||''))return fail(405);
 const len=Number(request.headers.get('Content-Length'));
 if(!(len>0&&len<=(action==='progress'?850000:1024)))return fail(413);
 const d=await request.json();
 if(action==='progress'){
  const x=await grant(request,env);
  if(!x||!['frenchstories-sync','frenchstories-reader'].includes(x.scope)||!['coverage','reading'].includes(d.name)||!['GET','PATCH'].includes(d.method))return fail();
  const write=d.method==='PATCH';
  if(write&&d.name==='coverage'&&x.scope!=='frenchstories-sync')return fail();
  let suffix='';
  if(write&&d.name==='reading'){
   if(d.condition==='?currentDocument.exists=false')suffix=d.condition;
   else if(/^\?currentDocument\.updateTime=[0-9T.Z:%-]{15,60}$/.test(d.condition))suffix='?currentDocument.updateTime='+encodeURIComponent(decodeURIComponent(d.condition.split('=')[1]));
   else return fail()
  }
  const payload=JSON.stringify(d.data);
  if(write&&(!payload||new TextEncoder().encode(payload).length>800000))return fail(413);
  const base='https://firestore.googleapis.com/v1/projects/kk-syllabus/databases/(default)/documents/families/2AJSfYdtg5URWHv7HCzpNMmKIlg2/learners/adult/progress/frenchstories-v1-';
  const r=await fetch(base+d.name+suffix,{method:d.method,redirect:'error',headers:{Authorization:'Bearer '+await google(env),'Content-Type':'application/json'},body:write?JSON.stringify({fields:{payload:{stringValue:payload}}}):undefined});
  if(!write&&r.status===404)return send({value:{}});
  if(write&&[409,412,400].includes(r.status))return send(null);
  if(!r.ok)return fail(502);
  const y=await r.json();return send({value:JSON.parse(y.fields.payload.stringValue),time:y.updateTime})
 }
 const now=Date.now();
 if(action==='request'){
  const c=await config(b,d.scope);
  if(!c?.enabled||!proofPattern.test(d.proof)||typeof d.proof!=='string')return fail(400);
  const target=d.scope==='resource-publish'?d.target:'';
  if(d.scope==='resource-publish'&&(['rd-frenchstories-live','rd-frenchstories-media'].includes(target)||typeof target!=='string'||!/^rd-[a-z0-9][a-z0-9_-]{0,59}$/.test(target)))return fail(400);
  // Fixed, reusable rate-limit slots, conditional writes prevent duplicate reservations.
  const ip=request.headers.get('CF-Connecting-IP')||'unknown';
  for(const [name,max] of [[(await hash(ip)).slice(0,4),4],['global',60]]){
   const key=prefix+'limits/'+name,old=await read(b,key),minute=Math.floor(now/60000);
   const count=old?.value.minute===minute?old.value.count+1:1;
   if(count>max||!await b.put(key,JSON.stringify({minute,count}),{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:'*'}}))return fail(429)
  }
  const code=random().slice(0,10),until=now+300000,{device,browser,os}=context(request);
  const phrase=d.words===true?await reservePhrase(b,code,until,now):'';
  if(d.words===true&&!phrase)return fail(503);
  const x={scope:d.scope,revision:c.revision,target,proof:d.proof,state:'pending',created:now,until,device,browser,os,phrase};
  if(!await b.put(prefix+'requests/'+code,JSON.stringify(x),{onlyIf:{etagDoesNotMatch:'*'}}))return fail(409);
  if(!await b.put(prefix+'pending/'+Math.floor(now/60000)+'/'+code,'',{onlyIf:{etagDoesNotMatch:'*'}}))return fail(409);
  return send({code,until,phrase})
 }
 const poll=action==='poll',cancel=action==='cancel';
 let a;
 if(!poll&&!cancel){
  a=await admin(request,env);
  if(!a.ok)return fail(401);
  if(!await parentOK(b,{parent:a.hash}))return fail(428);
  if(action==='pending')return send(await pendingRequests(b,now));
  if(action==='list'){
   const items=[];let cursor;
   do{const page=await b.list({prefix:prefix+'grants/',limit:100,cursor});
    for(const o of page.objects){const x=(await read(b,o.key))?.value;if(await active(b,x))items.push({id:o.key.split('/').pop(),label:(await config(b,x.scope)).label,target:x.target,device:x.device,until:x.until,permanent:x.permanent===true})}
    cursor=page.truncated?page.cursor:null
   }while(cursor);return send(items)
  }
  if(action==='revoke'&&proofPattern.test(d.id)){
   const k=prefix+'grants/'+d.id,o=await read(b,k);
   if(!o||!await b.put(k,JSON.stringify({...o.value,state:'revoked',revoked:now}),{onlyIf:{etagMatches:o.etag}}))return fail(409);
   return send({ok:true})
  }
 }
 let code=typeof d.code==='string'?d.code.toLowerCase().trim():'';
 const phrase=code.replace(/[-\s]+/g,' ');
 if(action==='review'&&phrasePattern.test(phrase)){
  const ref=(await read(b,phraseKey(phrase)))?.value;
  if(!ref||ref.until<=now)return fail(410);
  code=ref.code;
 }
 if(!/^[a-f0-9]{10}$/.test(code))return fail(400);
 const k=prefix+'requests/'+code,o=await read(b,k),x=o?.value;
 if(action==='review'&&phrasePattern.test(phrase)&&x?.phrase!==phrase)return fail(410);
 if(!await valid(b,x))return fail(410);
 const change=y=>b.put(k,JSON.stringify({...x,...y}),{onlyIf:{etagMatches:o.etag}});
 if(poll||cancel){
  if(typeof d.secret!=='string'||!proofPattern.test(d.secret)||await hash(d.secret)!==x.proof)return fail();
  if(cancel)return ['pending','approved'].includes(x.state)&&await change({state:'cancelled',decided:now})?send({ok:true}):fail(409);
  if(x.state==='pending')return send({state:'pending'});
  if(x.state!=='approved'||!await parentOK(b,x))return fail();
  const token='dg_'+random()+random(),id=await hash(token);
  if(!await change({state:'used',used:now,id}))return fail(409);
  const permanent=x.permanent===true,until=permanent?permanentUntil:Math.min(now+12*3600000,x.parentExpiry);
  if(!await b.put(prefix+'grants/'+id,JSON.stringify({...x,state:'active',until,permanent}),{onlyIf:{etagDoesNotMatch:'*'}}))return fail(409);
  return send({token,until})
 }
 if(x.state!=='pending')return fail(409);
 if(action==='review')return send(await publicRequest(b,code,x));
 if(!['approve','deny'].includes(action))return fail(404);
 // The authenticated, unexpired administrator session is sufficient for explicit approval.
 // Only a passkey administrator can explicitly approve durable registered-app access.
 const c=await config(b,x.scope);
 const permanent=action==='approve'&&!!x.revision&&c.approvalDuration==='until-revoked';
 if(permanent&&a.record.method!=='passkey')return fail(403);
 return await change({state:action==='approve'?'approved':'denied',permanent,parent:a.hash,parentExpiry:Date.parse(a.record.expiresAt),decided:now})?send({ok:true}):fail(409)
 }catch{return fail(503)}
}
