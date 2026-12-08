// Tang Math private files. No arbitrary GitHub/R2 paths and no client credentials.
// The main App Monitor router supplies its existing verified passkey session.
const PREFIX='_app-monitor/v2/private/tang/';
const FILES={
 'curriculum':{name:'curriculum.json',mime:'application/json; charset=utf-8',max:5*1024*1024},
 'videos':{name:'video-catalogue.csv',mime:'text/csv; charset=utf-8',max:1024*1024}
};
const ORIGINALS=Object.freeze(['Pre-K','K','1','2','3','4','5'].flatMap(g=>[
 'Tang-Math-Grade-'+g+'.zip',
 g==='Pre-K'?'Tang-Math-Pre-K-Lesson-Notes.pdf':'Tang-Math-'+g+'-Teacher-Guide.pdf'
]));
const maxFile=64*1024*1024;
function headersFor(headers,extra={}){return {...headers,'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra};}
const json=(data,status,headers)=>Response.json(data,{status,headers:headersFor(headers)});
const nameAllowed=name=>ORIGINALS.includes(name);
const contentType=name=>name.endsWith('.pdf')?'application/pdf':'application/zip';
// Read fixed private GitHub files through the same JSON API used by the Biz and NVR readers.
// Large files have metadata but no inline content; resolve their immutable blob SHA.
// Never follow a redirect or forward credentials to any other host.
const GITHUB='https://api.github.com/repos/nirav2000/Biz';
async function readGithubCatalogue(file,token,fetcher){
 const headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'Tang-private-reader'};
 async function get(url,accept){
  let r;try{r=await fetcher(url,{method:'GET',redirect:'manual',headers:{...headers,'Accept':accept||headers.Accept}})}catch{throw Error('Private catalogue connection failed')}
  if(!r.ok){
   if(r.status===401||r.status===403||r.status===404)throw Error('Private Biz credential could not read the catalogue');
   if(r.status===429)throw Error('Private catalogue request rate-limited');
   throw Error('Private catalogue upstream unavailable (HTTP '+r.status+')');
  }
  const limit=Math.ceil(file.max*4/3)+256*1024;
  const declared=Number(r.headers.get('Content-Length')||0);
  if(declared>limit)throw Error('Private catalogue response exceeds limit');
  const raw=await r.text();if(raw.length>limit)throw Error('Private catalogue response exceeds limit');
  try{return JSON.parse(raw)}catch{throw Error('Invalid GitHub catalogue response')}
 }
 const meta=await get(GITHUB+'/contents/ideas/tang-math/private-data/'+file.name+'?ref=main','application/vnd.github.object+json');
 if(meta.type!=='file'||!Number.isSafeInteger(meta.size)||meta.size<1||meta.size>file.max)throw Error('Invalid private catalogue size or type');
 let data=meta;
 if(meta.encoding!=='base64'||typeof meta.content!=='string'||!meta.content){
  if(!/^[0-9a-f]{40}$/.test(meta.sha||''))throw Error('Invalid private catalogue blob reference');
  data=await get(GITHUB+'/git/blobs/'+meta.sha);
  if(data.sha!==meta.sha||data.size!==meta.size)throw Error('Private catalogue blob does not match metadata');
 }
 if(data.encoding!=='base64'||typeof data.content!=='string'||data.content.length>Math.ceil(file.max*4/3)+100000)throw Error('Invalid private catalogue encoding');
 const binary=atob(data.content.replace(/\s/g,''));
 if(binary.length!==meta.size||binary.length>file.max)throw Error('Private catalogue byte count mismatch');
 const bytes=new Uint8Array(binary.length);
 for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
 return bytes;
}

// Preview images are fetched only from the fixed Tang Math CDN path, never via arbitrary URLs.
const IMAGE_NAME=/^g[0-5]l(?:00[1-9]|0[1-9]\d|1[0-2]\d|13[0-5])\.png$/;
const IMAGE_PREFIX=PREFIX+'images/';
const IMAGE_MAX=5*1024*1024;
const PNG_MAGIC=[137,80,78,71,13,10,26,10];
async function readPreview(response){
 const length=Number(response.headers.get('Content-Length')||0);
 if(length>IMAGE_MAX||!/^image\/png(?:\s*;|$)/i.test(response.headers.get('Content-Type')||''))throw Error('Invalid preview type or size');
 if(!response.body)throw Error('Empty preview');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{
  while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>IMAGE_MAX){await reader.cancel();throw Error('Preview exceeds size limit')}chunks.push(value)}
 }finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 if(size<33||!PNG_MAGIC.every((n,i)=>bytes[i]===n)||bytes[12]!==73||bytes[13]!==72||bytes[14]!==68||bytes[15]!==82)throw Error('Invalid PNG preview');
 return bytes;
}
async function handlePreview(request,env,headers,path,fetcher){
 const bucket=env.APP_MONITOR_DATA;
 if(path==='images'){
  if(request.method!=='GET')return json({error:'Method not allowed'},405,headers);
  try{
   const names=[];let cursor;
   do{const page=await bucket.list({prefix:IMAGE_PREFIX,limit:1000,...(cursor?{cursor}:{})});for(const o of page.objects){const name=o.key.slice(IMAGE_PREFIX.length);if(IMAGE_NAME.test(name))names.push(name)}cursor=page.truncated?page.cursor:undefined}while(cursor);
   return json({images:names},200,headers)
  }catch{return json({error:'Private preview storage unavailable'},503,headers)}
 }
 const name=path.slice(7);
 if(!IMAGE_NAME.test(name))return json({error:'Not found'},404,headers);
 if(request.method!=='GET'&&request.method!=='POST')return json({error:'Method not allowed'},405,headers);
 const key=IMAGE_PREFIX+name,saveOnly=request.method==='POST';
 const imageHeaders={'Content-Type':'image/png','Content-Security-Policy':"default-src 'none'; sandbox"};
 try{
  const stored=saveOnly?await bucket.head(key):await bucket.get(key);
  if(stored)return saveOnly?json({ok:true,name,cached:true},200,headers):new Response(stored.body,{headers:headersFor(headers,{...imageHeaders,'Content-Length':String(stored.size),'X-Tang-Preview':'stored'})});
  let upstream;
  try{upstream=await fetcher('https://cdn.tangmath.com/imgs/previews2026/'+name,{method:'GET',redirect:'manual',headers:{Accept:'image/png'}})}catch{return json({error:'Tang Math preview connection failed'},502,headers)}
  if(upstream.status===404)return json({error:'Original preview not found'},404,headers);
  if(upstream.status===429)return json({error:'Tang Math rate limit reached; resume later'},429,headers);
  if(!upstream.ok)return json({error:'Original preview unavailable (HTTP '+upstream.status+')'},502,headers);
  let bytes;try{bytes=await readPreview(upstream)}catch{return json({error:'Original preview was not a valid PNG'},502,headers)}
  await bucket.put(key,bytes,{httpMetadata:{contentType:'image/png'}});
  return saveOnly?json({ok:true,name,cached:false},200,headers):new Response(bytes,{headers:headersFor(headers,{...imageHeaders,'Content-Length':String(bytes.byteLength),'X-Tang-Preview':'saved'})});
 }catch{return json({error:'Private preview storage unavailable'},503,headers)}
}

export async function handleTangPrivateRoute(request,env,headers,url,session,fetcher=fetch){
 if(!session?.ok)return json({error:'Authentication required'},401,headers);
 if(session.record?.method!=='passkey')return json({error:'Administrator passkey required'},403,headers);
 const path=url.pathname.replace(/^\/app-monitor\/tang\//,'');
 if(path==='progress')return tangProgress(request,env,headers,url,fetcher);
 if(path==='images'||path.startsWith('images/'))return handlePreview(request,env,headers,path,fetcher);
 if(Object.prototype.hasOwnProperty.call(FILES,path)){
  if(request.method!=='GET')return json({error:'Method not allowed'},405,headers);
  const file=FILES[path],token=String(env.BIZ_CATALOG_GITHUB_TOKEN||'').trim();
  if(!token)return json({error:'Private Biz read credential not configured'},503,headers);
  let bytes;
  try{bytes=await readGithubCatalogue(file,token,fetcher)}
  catch(e){
   const allowed=/^(?:Private catalogue (?:connection failed|request rate-limited|upstream unavailable \(HTTP \d+\)|response exceeds limit|blob does not match metadata|byte count mismatch)|Private Biz credential could not read the catalogue|Invalid (?:GitHub catalogue response|private catalogue (?:size or type|blob reference|encoding)))$/;
   return json({error:allowed.test(e?.message||'')?e.message:'Unable to read private catalogue'},503,headers)
  }
  try{
   if(path==='curriculum'){
    const d=JSON.parse(new TextDecoder().decode(bytes));
    if(d.schema!=='tang-private-curriculum-v1'||d.grades?.length!==6||d.grades.flatMap(g=>g.units.flatMap(u=>u.lessons)).length!==810)throw Error('Invalid catalogue');
   }else if(!new TextDecoder().decode(bytes.slice(0,512)).includes('Tang URL,Player URL'))throw Error('Invalid video catalogue');
   return new Response(bytes,{headers:headersFor(headers,{'Content-Type':file.mime})});
  }catch{return json({error:'Private catalogue failed content validation'},503,headers)}
 }
 if(path==='files'){
  if(request.method!=='GET')return json({error:'Method not allowed'},405,headers);
  try{
   const result=await env.APP_MONITOR_DATA.list({prefix:PREFIX+'files/',limit:100});
   const files=result.objects.map(o=>({name:o.key.slice((PREFIX+'files/').length),size:o.size,uploadedAt:o.uploaded})).filter(x=>nameAllowed(x.name));
   return json({files,expected:ORIGINALS},200,headers);
  }catch{return json({error:'Private file storage unavailable'},503,headers)}
 }
 if(path.startsWith('files/')){
  let name;try{name=decodeURIComponent(path.slice(6))}catch{return json({error:'Not found'},404,headers)}
  if(!nameAllowed(name))return json({error:'Not found'},404,headers);
  const key=PREFIX+'files/'+name;
  if(request.method==='GET'){
   try{
    const o=await env.APP_MONITOR_DATA.get(key);
    if(!o)return json({error:'Original file has not been migrated'},404,headers);
    return new Response(o.body,{headers:headersFor(headers,{'Content-Type':contentType(name),'Content-Length':String(o.size),'Content-Disposition':'attachment; filename="'+name+'"','Content-Security-Policy':"default-src 'none'; sandbox"})});
   }catch{return json({error:'Private file unavailable'},503,headers)}
  }
  if(request.method==='PUT'){
   // Known filenames only. Never fetch arbitrary URLs or allow public uploads.
   const size=Number(request.headers.get('Content-Length'));
   if(!Number.isSafeInteger(size)||size<5)return json({error:'A known file size is required'},411,headers);
   if(size>maxFile)return json({error:'File exceeds 64 MiB limit'},413,headers);
   try{
    const bytes=await request.arrayBuffer();
    if(bytes.byteLength!==size)return json({error:'File length mismatch'},400,headers);
    const head=new Uint8Array(bytes,0,Math.min(5,bytes.byteLength));
    const isPdf=head[0]===37&&head[1]===80&&head[2]===68&&head[3]===70&&head[4]===45;
    const isZip=head[0]===80&&head[1]===75&&head[2]===3&&head[3]===4;
    if(name.endsWith('.pdf')?!isPdf:!isZip)return json({error:'File format does not match the original resource'},415,headers);
    await env.APP_MONITOR_DATA.put(key,bytes,{httpMetadata:{contentType:contentType(name)}});
    return json({ok:true,name,size},200,headers);
   }catch{return json({error:'Private file save failed'},503,headers)}
  }
  return json({error:'Method not allowed'},405,headers);
 }
 return json({error:'Not found'},404,headers);
}

// Owner-only Tang progress. The existing verified passkey is the only browser credential.
// Database discovery and OAuth are server-side; never create databases or change rules.
const PROGRESS_ROOT='/tangMath/v1/owner';
const LESSON=/^g[0-5]l(?:00[1-9]|0[1-9]\d|1[0-2]\d|13[0-5])$/;
const SESSION=/^\d{13}-[a-f0-9]{24}$/;
const B64=x=>btoa(String.fromCharCode(...x)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const enc=x=>B64(new TextEncoder().encode(JSON.stringify(x)));
let dbCache;
async function progressDatabase(env,f){
 if(dbCache&&dbCache.until>Date.now()&&dbCache.fetcher===f)return dbCache;
 const account=JSON.parse(env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON||'null');
 if(account?.project_id!=='kk-syllabus'||typeof account.private_key!=='string'||typeof account.client_email!=='string')throw Error('Progress credential unavailable');
 const now=Math.floor(Date.now()/1000),unsigned=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:account.client_email,scope:'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/cloud-platform',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+1800});
 const raw=Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----/g,'').replace(/\s/g,'')),x=>x.charCodeAt(0));
 const key=await crypto.subtle.importKey('pkcs8',raw,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
 const sig=new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(unsigned)));
 const tokenRes=await f('https://oauth2.googleapis.com/token',{method:'POST',redirect:'manual',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:unsigned+'.'+B64(sig)})});
 if(!tokenRes.ok)throw Error('Database authorization unavailable');
 const token=(await tokenRes.json()).access_token;
 if(typeof token!=='string'||!token)throw Error('No database authorization');
 const auth={Authorization:'Bearer '+token};
 const res=await f('https://firebasedatabase.googleapis.com/v1beta/projects/821660665663/locations/-/instances',{headers:auth,redirect:'manual'});
 if(!res.ok)throw Error('Database discovery unavailable');
 const list=await res.json(),active=(list.instances||[]).filter(x=>x.state==='ACTIVE'&&x.type==='DEFAULT_DATABASE');
 if(active.length!==1||list.nextPageToken)throw Error('No unambiguous existing default database');
 const u=new URL(active[0].databaseUrl);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash||!/^[-a-z0-9]+(?:\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)$/.test(u.hostname))throw Error('Unexpected database host');
 // Firebase parent grants cannot be revoked by children. Refuse any ambiguous grant,
 // including authenticated-but-not-owner-only and wildcard rules along this path.
 const ruleRes=await f(u.origin+'/.settings/rules.json',{headers:auth,redirect:'manual'});
 if(!ruleRes.ok)throw Error('Database rules cannot be verified');
 const rules=(await ruleRes.json()).rules;
 if(!rules||typeof rules!=='object')throw Error('Invalid rules response');
 const owner='2AJSfYdtg5URWHv7HCzpNMmKIlg2';
 const safe=v=>v===undefined||v===false||v==='false'||(typeof v==='string'&&new RegExp("^auth(?: != null && auth)?\\.uid (?:===|==) ['\"]"+owner+"['\"]$").test(v.trim()));
 const check=n=>{if(!n||typeof n!=='object'||!safe(n['.read'])||!safe(n['.write']))throw Error('Database access rules are not strictly private')};
 let node=rules;
 for(const part of PROGRESS_ROOT.split('/').filter(Boolean)){check(node);if(Object.keys(node).some(k=>k.startsWith('$')))throw Error('Ambiguous database wildcard rule');node=node[part]||{}}
 const walk=n=>{check(n);for(const [k,v]of Object.entries(n))if(!k.startsWith('.'))walk(v)};walk(node);
 const anonymous=await f(u.origin+PROGRESS_ROOT+'.json?shallow=true',{redirect:'manual'});
 if(![401,403].includes(anonymous.status))throw Error('Anonymous access not denied');
 dbCache={origin:u.origin,auth,until:Date.now()+300000,fetcher:f};return dbCache;
}
async function dbCall(env,f,path='',method='GET',body,query='',extra={}){
 const d=await progressDatabase(env,f);
 const response=await f(d.origin+PROGRESS_ROOT+path+'.json'+query,{method,redirect:'manual',headers:{...d.auth,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})});
 if([401,403].includes(response.status))dbCache=null;
 if(!response.ok&&response.status!==412)throw Error('Database request rejected');
 return response;
}
function validProgress(b){
 if(!b||!LESSON.test(b.lesson||'')||!SESSION.test(b.id||'')||!['started','paused','completed','difficult'].includes(b.status)||!['lesson','generator'].includes(b.source))return null;
 const t=Date.now(),s=b.startedAt,u=b.updatedAt,a=b.activeMs;
 if(!Number.isSafeInteger(s)||s<1700000000000||s>t+300000||!Number.isSafeInteger(u)||u<s||u>t+300000||!Number.isSafeInteger(a)||a<0||a>Math.min(86400000,u-s+5000)||!Array.isArray(b.problems)||b.problems.length>300)return null;
 const problems=[];
 for(const p of b.problems){
  if(!p||!Number.isSafeInteger(p.at)||p.at<s||p.at>u+1000||!Number.isSafeInteger(p.ms)||p.ms<0||p.ms>86400000||typeof p.correct!=='boolean'||!Number.isInteger(p.attempt)||p.attempt<1||p.attempt>100)return null;
  problems.push({at:p.at,ms:p.ms,correct:p.correct,attempt:p.attempt});
 }
 return {id:b.id,lesson:b.lesson,status:b.status,source:b.source,startedAt:s,updatedAt:u,activeMs:a,problems,page:Number.isInteger(b.page)&&b.page>=0&&b.page<100?b.page:0,mode:b.mode==='practice'?'practice':'teach',savedAt:t};
}
async function tangProgress(request,env,headers,url,f){
 if(request.headers.get('Origin')!=='https://nirav2000.github.io')return json({error:'Forbidden origin'},403,headers);
 if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405,headers);
 let v;
 if(request.method==='POST'){
  const raw=await request.text();if(raw.length>60000)return json({error:'Record too large'},413,headers);
  try{v=validProgress(JSON.parse(raw))}catch{}
  if(!v)return json({error:'Invalid progress record'},400,headers);
 }
 try{
  if(request.method==='GET'){
   const lesson=url.searchParams.get('lesson');
   if(lesson!==null){if(!LESSON.test(lesson))return json({error:'Invalid lesson'},400,headers);const h=await(await dbCall(env,f,'/sessions/'+lesson,'GET',undefined,'?orderBy=%22%24key%22&limitToLast=30')).json();return json({ok:true,history:h||{}},200,headers)}
   const [summary,completed]=await Promise.all(['/summary','/completed'].map(async p=>(await dbCall(env,f,p)).json()));
   return json({ok:true,lessons:summary||{},completed:completed||{}},200,headers);
  }
  const path='/sessions/'+v.lesson+'/'+v.id;
  const times=v.problems.filter(p=>p.correct).map(p=>p.ms).sort((a,b)=>a-b);
  const summary={id:v.id,lesson:v.lesson,status:v.status,source:v.source,startedAt:v.startedAt,updatedAt:v.updatedAt,activeMs:v.activeMs,page:v.page,mode:v.mode,attempts:v.problems.length,correct:times.length,firstCorrect:v.problems.filter(p=>p.correct&&p.attempt===1).length,medianMs:times.length?Math.round((times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2):null,savedAt:v.savedAt};
  // A stable session ID makes retries idempotent; optimistic concurrency avoids
  // overwriting newer session data from another tab.
  const get=await dbCall(env,f,path,'GET',undefined,'',{'X-Firebase-ETag':'true'});
  const prev=await get.json(),etag=get.headers.get('ETag');
  if(!etag)throw Error('Missing database ETag');
  if(prev&&(prev.startedAt!==v.startedAt||prev.activeMs>v.activeMs||prev.updatedAt>v.updatedAt||(prev.problems||[]).length>v.problems.length))return json({error:'Stale progress update'},409,headers);
  if((await dbCall(env,f,path,'PUT',v,'',{'If-Match':etag})).status===412)return json({error:'Concurrent progress update; retry'},409,headers);
  if(v.status==='completed')await dbCall(env,f,'/completed/'+v.lesson,'PUT',v.savedAt);
  const sp='/summary/'+v.lesson;
  for(let i=0;i<3;i++){
   const sr=await dbCall(env,f,sp,'GET',undefined,'',{'X-Firebase-ETag':'true'}),old=await sr.json(),tag=sr.headers.get('ETag');
   if(old&&old.updatedAt>v.updatedAt)break;
   if(!tag)throw Error('Missing database ETag');
   if((await dbCall(env,f,sp,'PUT',summary,'',{'If-Match':tag})).status!==412)break;
   if(i===2)throw Error('Concurrent summary update');
  }
  return json({ok:true,summary},200,headers);
 }catch{return json({error:'Private Realtime Database unavailable or privacy not verified. No save confirmed.'},503,headers)}
}
