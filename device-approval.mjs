// Separate from admin sessions. Each consumer enforces its own exact scope.
const root='_app-monitor/v2/security/', prefix=root+'device/';
const origin='https://nirav2000.github.io';
const scopes=new Map([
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
 ['monitor','App Monitor · view daily activity']
]);
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const random=()=>crypto.randomUUID().replaceAll('-','');
const read=async(b,key)=>{const o=await b.get(key);return o&&{value:await o.json(),etag:o.etag}};
const valid=(x)=>x&&x.until>Date.now()&&scopes.has(x.scope);
const proofPattern=/^[a-f0-9]{64}$/;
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
 return valid(x)&&x.state==='active'&&await parentOK(env.APP_MONITOR_DATA,x)?x:null
}
export async function device(request,env,headers,{admin,context,google}){
 const b=env.APP_MONITOR_DATA,url=new URL(request.url),action=url.pathname.slice('/app-monitor/device/'.length);
 const send=(body,status=200)=>Response.json(body,{headers,status}),fail=(s=403)=>send({error:'Request unavailable'},s);
 if(request.headers.get('Origin')!==origin||url.search)return fail();
 try{
 if(action==='session'&&request.method==='GET'){
  const x=await grant(request,env);
  return x?send({ok:true,method:'device',scope:x.scope,target:x.target,expiresAt:new Date(x.until).toISOString()}):fail(401)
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
  if(!scopes.has(d.scope)||!proofPattern.test(d.proof)||typeof d.proof!=='string')return fail(400);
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
  const x={scope:d.scope,target,proof:d.proof,state:'pending',created:now,until,device,browser,os};
  if(!await b.put(prefix+'requests/'+code,JSON.stringify(x),{onlyIf:{etagDoesNotMatch:'*'}}))return fail(409);
  return send({code,until})
 }
 const poll=action==='poll';
 let a;
 if(!poll){
  a=await admin(request,env);
  if(!a.ok)return fail(401);
  if(!await parentOK(b,{parent:a.hash}))return fail(428);
  if(action==='list'){
   const items=[];let cursor;
   do{const page=await b.list({prefix:prefix+'grants/',limit:100,cursor});
    for(const o of page.objects){const x=(await read(b,o.key))?.value;if(valid(x)&&x.state==='active'&&await parentOK(b,x))items.push({id:o.key.split('/').pop(),label:scopes.get(x.scope),target:x.target,device:x.device,until:x.until})}
    cursor=page.truncated?page.cursor:null
   }while(cursor);return send(items)
  }
  if(action==='revoke'&&proofPattern.test(d.id)){
   const k=prefix+'grants/'+d.id,o=await read(b,k);
   if(!o||!await b.put(k,JSON.stringify({...o.value,state:'revoked',revoked:now}),{onlyIf:{etagMatches:o.etag}}))return fail(409);
   return send({ok:true})
  }
 }
 if(typeof d.code!=='string'||!/^([a-f0-9]{10})$/.test(d.code))return fail(400);
 const k=prefix+'requests/'+d.code,o=await read(b,k),x=o?.value;
 if(!valid(x))return fail(410);
 const change=y=>b.put(k,JSON.stringify({...x,...y}),{onlyIf:{etagMatches:o.etag}});
 if(poll){
  if(!proofPattern.test(d.secret)||await hash(d.secret)!==x.proof)return fail();
  if(x.state==='pending')return send({state:'pending'});
  if(x.state!=='approved'||!await parentOK(b,x))return fail();
  const token='dg_'+random()+random(),id=await hash(token);
  if(!await change({state:'used',used:now,id}))return fail(409);
  const until=Math.min(now+12*3600000,x.parentExpiry);
  if(!await b.put(prefix+'grants/'+id,JSON.stringify({...x,state:'active',until}),{onlyIf:{etagDoesNotMatch:'*'}}))return fail(409);
  return send({token,until})
 }
 if(x.state!=='pending')return fail(409);
 if(action==='review')return send({label:scopes.get(x.scope),target:x.target,device:x.device,browser:x.browser,os:x.os,until:x.until});
 if(!['approve','deny'].includes(action))return fail(404);
 // The authenticated, unexpired administrator session is sufficient for explicit approval.
 // parentOK still checks expiry, revocation and recovery-key rotation; the grant cannot outlive its parent.
 return await change({state:action==='approve'?'approved':'denied',parent:a.hash,parentExpiry:Date.parse(a.record.expiresAt),decided:now})?send({ok:true}):fail(409)
 }catch{return fail(503)}
}
