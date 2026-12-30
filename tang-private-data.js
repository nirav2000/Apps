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

export async function handleTangPrivateRoute(request,env,headers,url,session,fetcher=fetch,getGoogleToken){
 if(!session?.ok)return json({error:'Authentication required'},401,headers);
 if(session.record?.method!=='passkey'&&!(session.record?.method==='device'&&session.record.scope==='tang'))return json({error:'Administrator passkey required'},403,headers);
 const path=url.pathname.replace(/^\/app-monitor\/tang\//,'');
 if(path==='viewing')return tangViewing(request,env,headers,url,fetcher,getGoogleToken);
 if(path==='progress')return tangProgress(request,env,headers,url,fetcher,getGoogleToken);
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

// Tang Maths uses the existing owner-only kk-syllabus family progress collection.
// Reuse the shared App Monitor Google token provider. No RTDB, custom tokens,
// additional project, or security-rule changes.
const LESSON=/^(?:g[0-5]l(?:00[1-9]|0[1-9]\d|1[0-2]\d|13[0-5])|g6l(?:00[1-9]|0[1-6]\d|070))$/;
const SESSION=/^\d{13}-[a-f0-9]{24}$/;
const FS_PROJECT='kk-syllabus';
const FS_DATABASE='projects/'+FS_PROJECT+'/databases/(default)';
const FS_ROOT=FS_DATABASE+'/documents';
const FS_URL='https://firestore.googleapis.com/v1/'+FS_ROOT;
const FS_PARENT='families/2AJSfYdtg5URWHv7HCzpNMmKIlg2/learners/sai';
const FS_COLLECTION=FS_PARENT+'/progress';
const FS_SUMMARY=FS_COLLECTION+'/tang-math';
const FS_SESSION=v=>FS_COLLECTION+'/tang-math-session-'+v.lesson+'-'+v.id;
const encode=v=>{
 if(v===null)return {nullValue:null};
 if(typeof v==='string')return {stringValue:v};
 if(typeof v==='boolean')return {booleanValue:v};
 if(typeof v==='number')return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};
 if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};
 return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
};
const decode=v=>{
 if('nullValue'in v)return null;
 if('stringValue'in v)return v.stringValue;
 if('booleanValue'in v)return v.booleanValue;
 if('integerValue'in v)return Number(v.integerValue);
 if('doubleValue'in v)return v.doubleValue;
 if('arrayValue'in v)return (v.arrayValue.values||[]).map(decode);
 if('mapValue'in v)return decodeFields(v.mapValue.fields);
 return null;
};
const decodeFields=fields=>Object.fromEntries(Object.entries(fields||{}).map(([k,v])=>[k,decode(v)]));
const fields=v=>Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]));
const doc=(path,v)=>({name:FS_ROOT+'/'+path,fields:fields(v)});
const emptySummary=()=>({app:'tang-math',schema:1,lessons:{},completed:{},activity:{}});
function unpackSummary(d){
 if(!d)return emptySummary();
 const f=decodeFields(d.fields);
 if(f.app!=='tang-math'||f.schema!==1||typeof f.payload!=='string')throw Error('Invalid Tang Maths summary');
 const v=JSON.parse(f.payload);
 if(!v||typeof v.lessons!=='object'||!v.lessons||typeof v.completed!=='object'||!v.completed)throw Error('Invalid summary payload');
 return {...emptySummary(),lessons:v.lessons,completed:v.completed,activity:v.activity&&typeof v.activity==='object'?v.activity:{}};
}
function packSummary(v){return {app:'tang-math',schema:1,payload:JSON.stringify({lessons:v.lessons,completed:v.completed,activity:v.activity})}}
function precondition(d){return d?{updateTime:d.updateTime}:{exists:false}}
async function fsCall(f,token,path,method='GET',body){
 const r=await f(FS_URL+path,{method,redirect:'manual',headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const result=await r.json().catch(()=>({}));
 if(r.status===404&&method==='GET')return null;
 if(!r.ok){const e=Error('Firestore operation failed');e.conflict=[409,412].includes(r.status)||['ABORTED','FAILED_PRECONDITION','ALREADY_EXISTS'].includes(result.error?.status);throw e}
 return result;
}
function summarize(v){
 const times=v.problems.filter(p=>p.correct).map(p=>p.ms).sort((a,b)=>a-b);
 return {id:v.id,lesson:v.lesson,status:v.status,source:v.source,startedAt:v.startedAt,updatedAt:v.updatedAt,activeMs:v.activeMs,page:v.page,mode:v.mode,attempts:v.problems.length,correct:times.length,firstCorrect:v.problems.filter(p=>p.correct&&p.attempt===1).length,medianMs:times.length?Math.round((times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2):null,savedAt:v.savedAt,activityId:v.activityId??null,reportedComplete:v.reportedComplete===true};
}

function validProgress(b){
 if(!b||!LESSON.test(b.lesson||'')||!SESSION.test(b.id||'')||!['started','paused','completed','difficult'].includes(b.status)||!['lesson','generator','game','legacy'].includes(b.source))return null;
 const t=Date.now(),s=b.startedAt,u=b.updatedAt,a=b.activeMs;
 if(!Number.isSafeInteger(s)||s<1700000000000||s>t+300000||!Number.isSafeInteger(u)||u<s||u>t+300000||!Number.isSafeInteger(a)||a<0||a>Math.min(86400000,u-s+5000)||!Array.isArray(b.problems)||b.problems.length>300)return null;
 // Game/legacy activity is engagement, not lesson completion or scored evidence.
 if(['game','legacy'].includes(b.source)&&(b.status==='completed'||b.problems.length))return null;
 if(b.activityId!=null&&(!['game','legacy'].includes(b.source)||typeof b.activityId!=='string'||!(b.source==='game'?/^\d{1,10}$/:/^[a-z0-9-]{1,48}$/).test(b.activityId)))return null;
 if(b.reportedComplete===true&&b.source!=='game')return null;
 if(b.reportedComplete!=null&&typeof b.reportedComplete!=='boolean')return null;
 const problems=[];
 for(const p of b.problems){
  if(!p||!Number.isSafeInteger(p.at)||p.at<s||p.at>u+1000||!Number.isSafeInteger(p.ms)||p.ms<0||p.ms>86400000||typeof p.correct!=='boolean'||!Number.isInteger(p.attempt)||p.attempt<1||p.attempt>100)return null;
  problems.push({at:p.at,ms:p.ms,correct:p.correct,attempt:p.attempt});
 }
 return {id:b.id,lesson:b.lesson,status:b.status,source:b.source,startedAt:s,updatedAt:u,activeMs:a,problems,page:Number.isInteger(b.page)&&b.page>=0&&b.page<100?b.page:0,mode:b.mode==='practice'?'practice':'teach',savedAt:t,activityId:b.activityId??null,reportedComplete:b.source==='game'&&b.reportedComplete===true};
}
async function tangProgress(request,env,headers,url,f,getGoogleToken){
 if(request.headers.get('Origin')!=='https://nirav2000.github.io')return json({error:'Forbidden origin'},403,headers);
 if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405,headers);
 if(url.searchParams.get('evidence')==='1')return tangEvidence(request,env,headers,url,f,getGoogleToken);
 let v;
 if(request.method==='POST'){
  const raw=await request.text();if(raw.length>60000)return json({error:'Record too large'},413,headers);
  try{v=validProgress(JSON.parse(raw))}catch{}
  if(!v)return json({error:'Invalid progress record'},400,headers);
 }
 const lesson=url.searchParams.get('lesson');
 if(lesson!==null&&!LESSON.test(lesson))return json({error:'Invalid lesson'},400,headers);
 try{
  if(typeof getGoogleToken!=='function'||JSON.parse(env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON||'null')?.project_id!==FS_PROJECT)throw Error('Shared Firebase unavailable');
  const token=await getGoogleToken(env);
  if(!token)throw Error('No Firebase authorisation');
  if(request.method==='GET'){
   if(lesson===null){
    const state=unpackSummary(await fsCall(f,token,'/'+FS_SUMMARY));
    return json({ok:true,storage:'firestore',lessons:state.lessons,completed:state.completed,activity:state.activity},200,headers);
   }
   // Document-ID range restricts this query to Tang Maths sessions for one lesson.
   // Uses the built-in document-name index, not an additional composite index.
   const prefix=FS_ROOT+'/'+FS_COLLECTION+'/tang-math-session-'+lesson+'-';
   const bound=(op,value)=>({fieldFilter:{field:{fieldPath:'__name__'},op,value:{referenceValue:value}}});
   const q={structuredQuery:{from:[{collectionId:'progress'}],where:{compositeFilter:{op:'AND',filters:[bound('GREATER_THAN_OR_EQUAL',prefix),bound('LESS_THAN',prefix+'~')]}},orderBy:[{field:{fieldPath:'__name__'},direction:'DESCENDING'}],limit:30}};
   const rows=await fsCall(f,token,'/'+FS_PARENT+':runQuery','POST',q),history={};
   for(const row of rows||[]){if(!row.document)continue;const r=decodeFields(row.document.fields);if(r.app==='tang-math'&&r.lesson===lesson&&SESSION.test(r.id||'')){const {app,schema,...entry}=r;history[r.id]=entry}}
   return json({ok:true,storage:'firestore',history},200,headers);
  }
  const path=FS_SESSION(v),summary=summarize(v);
  // Atomic conditional commit of the session and shared lesson summary.
  // Retries are idempotent and concurrent devices cannot overwrite newer progress.
  for(let i=0;i<3;i++){
   const [oldSession,oldSummary]=await Promise.all([fsCall(f,token,'/'+path),fsCall(f,token,'/'+FS_SUMMARY)]);
   const prev=oldSession?decodeFields(oldSession.fields):null;
   if(prev&&(prev.app!=='tang-math'||prev.id!==v.id||prev.lesson!==v.lesson||prev.startedAt!==v.startedAt||prev.source!==v.source||(prev.activityId??null)!==v.activityId))return json({error:'Progress record conflict'},409,headers);
   if(prev&&(prev.activeMs>v.activeMs||prev.updatedAt>v.updatedAt||(prev.problems||[]).length>v.problems.length||(prev.reportedComplete===true&&!v.reportedComplete)))return json({error:'Stale progress update'},409,headers);
   const state=unpackSummary(oldSummary);
   if(!['game','legacy'].includes(v.source)&&(!state.lessons[v.lesson]||state.lessons[v.lesson].updatedAt<=v.updatedAt))state.lessons[v.lesson]=summary;
   if(['game','legacy'].includes(v.source)&&(!state.activity[v.lesson]||state.activity[v.lesson].updatedAt<=v.updatedAt))state.activity[v.lesson]=summary;
   if(v.status==='completed')state.completed[v.lesson]=Math.max(Number(state.completed[v.lesson]||0),v.updatedAt);
   const writes=[{update:doc(path,{app:'tang-math',schema:1,...v}),currentDocument:precondition(oldSession)},{update:doc(FS_SUMMARY,packSummary(state)),currentDocument:precondition(oldSummary)}];
   try{
    await fsCall(f,token,':commit','POST',{writes});
    return json({ok:true,storage:'firestore',summary},200,headers);
   }catch(e){if(e.conflict&&i<2)continue;throw e}
  }
 }catch{return json({error:'Shared Firestore unavailable. No cloud save confirmed.'},503,headers)}
 return json({error:'Progress update conflict; retry'},409,headers);
}

/* Independent parent-observed learning evidence: immutable events, separate from
 * ordinary session progress. Teaching time is resolved from a stored marker. */
const EVIDENCE_PREFIX='tang-math-evidence-';
const evidencePath=(lesson,id)=>FS_COLLECTION+'/'+EVIDENCE_PREFIX+lesson+'-'+id;
const EVIDENCE_SUPPORT=['none','small-prompt','substantial-hint','worked-example','unknown'];
function validEvidence(b){
 if(!b||!LESSON.test(b.lesson||'')||!SESSION.test(b.id||'')||
 !['teaching','diagnostic','practice','retrieval','transfer'].includes(b.phase)||
 !EVIDENCE_SUPPORT.includes(b.support)||!Number.isSafeInteger(b.at)||b.at<1700000000000||b.at>Date.now()+300000||
 !Number.isInteger(b.correct)||!Number.isInteger(b.total)||b.total<0||b.total>100||b.correct<0||b.correct>b.total||
 typeof b.novel!=='boolean'||(b.markerId!==null&&!SESSION.test(b.markerId||'')))return null;
 if(b.phase==='teaching'?(b.total!==0||b.support!=='unknown'||b.markerId!==null||b.novel):(b.total<1))return null;
 if((b.phase==='retrieval'&&!b.markerId)||(b.phase==='transfer'&&!b.novel)||(b.phase!=='transfer'&&b.novel))return null;
 return {lesson:b.lesson,id:b.id,phase:b.phase,at:b.at,correct:b.correct,total:b.total,support:b.support,novel:b.novel,markerId:b.markerId};
}
function evidenceRow(v,taughtAt){
 return {schema:1,appId:'tang-math',accountId:'verified-owner',learnerId:'sai',id:v.id,concept:v.lesson,lesson:v.lesson,
 phase:v.phase==='teaching'?'practice':v.phase,at:v.at,updatedAt:v.at,taughtAt,score:{correct:v.correct,total:v.total},support:v.support,
 novel:v.novel,markerId:v.markerId,source:{kind:v.phase==='teaching'?'teaching-marker':'parent-check',ref:v.id}};
}
async function tangEvidence(request,env,headers,url,f,getGoogleToken){
 try{
  const cursor=url.searchParams.get('cursor');
  if(cursor!==null&&!/^g[0-6]l\d{3}-\d{13}-[a-f0-9]{24}$/.test(cursor))return json({error:'Invalid evidence cursor'},400,headers);
  let v;
  if(request.method==='POST'){
   const raw=await request.text();if(raw.length>4096)return json({error:'Evidence record too large'},413,headers);
   try{v=validEvidence(JSON.parse(raw))}catch{}
   if(!v)return json({error:'Invalid assessment evidence'},400,headers);
  }
  if(typeof getGoogleToken!=='function'||JSON.parse(env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON||'null')?.project_id!==FS_PROJECT)throw Error('Shared Firebase unavailable');
  const token=await getGoogleToken(env);if(!token)throw Error('No Firebase authorisation');
  if(request.method==='GET'){
   const prefix=FS_ROOT+'/'+FS_COLLECTION+'/'+EVIDENCE_PREFIX;
   const bound=(op,value)=>({fieldFilter:{field:{fieldPath:'__name__'},op,value:{referenceValue:value}}});
   const query={from:[{collectionId:'progress'}],where:{compositeFilter:{op:'AND',filters:[bound('GREATER_THAN_OR_EQUAL',prefix),bound('LESS_THAN',prefix+'~')]}},orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:250};
   if(cursor)query.startAt={values:[{referenceValue:prefix+cursor}],before:false};
   const rows=await fsCall(f,token,'/'+FS_PARENT+':runQuery','POST',{structuredQuery:query});
   const documents=(rows||[]).filter(x=>x.document).map(x=>x.document);
   const entries=documents.map(d=>decodeFields(d.fields));
   if(entries.some(x=>x.schema!==1||x.appId!=='tang-math'||x.learnerId!=='sai'||!LESSON.test(x.lesson||'')||!SESSION.test(x.id||'')))throw Error('Invalid evidence scope');
   const next=documents.length===250?documents.at(-1).name.slice(prefix.length):null;
   return json({ok:true,storage:'firestore',entries,next},200,headers);
  }
  let taughtAt=v.phase==='teaching'?v.at:null;
  if(v.markerId){
   const marker=await fsCall(f,token,'/'+evidencePath(v.lesson,v.markerId));
   const m=marker?decodeFields(marker.fields):null;
   if(!m||m.appId!=='tang-math'||m.lesson!==v.lesson||m.id!==v.markerId||m.source?.kind!=='teaching-marker'||m.at>v.at)return json({error:'Recorded teaching marker required'},400,headers);
   taughtAt=m.at;
  }
  const row=evidenceRow(v,taughtAt),path=evidencePath(v.lesson,v.id);
  for(let i=0;i<2;i++){
   const old=await fsCall(f,token,'/'+path);
   if(old){
    const prior=decodeFields(old.fields);
    const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
    if(canonical(prior)!==canonical(row))return json({error:'Evidence ID conflict'},409,headers);
    return json({ok:true,storage:'firestore',entry:prior},200,headers);
   }
   try{await fsCall(f,token,':commit','POST',{writes:[{update:doc(path,row),currentDocument:{exists:false}}]});return json({ok:true,storage:'firestore',entry:row},200,headers)}
   catch(e){if(e.conflict&&i===0)continue;throw e}
  }
 }catch{return json({error:'Assessment evidence unavailable. No cloud save confirmed.'},503,headers)}
 return json({error:'Assessment evidence conflict; retry'},409,headers);
}

const VIEW_CLIP=/^(?:[2-5]\d{3}|p\d{1,3})$/;
const VIEW_SCOPE=/^(?:course|0[1-9]|[1-4]\d)$/;
const VIEW_RATES=[0.5,0.75,1,1.25,1.5,1.75,2];
function validViewing(v){
 if(!v||typeof v!=='object'||!v.clips||!v.cursors||!v.settings)return null;
 const time=x=>Number.isSafeInteger(x)&&x>=0&&x<=Date.now()+300000;
 const seconds=x=>Number.isFinite(x)&&x>=0&&x<=43200;
 const clips={},cursors={},settings={};
 if(Object.keys(v.clips).length>100||Object.keys(v.cursors).length>50)return null;
 for(const [id,x] of Object.entries(v.clips)){
  if(!VIEW_CLIP.test(id)||!x||!time(x.updated)||!seconds(x.time)||typeof x.done!=='boolean')return null;
  clips[id]={time:Math.floor(x.time),updated:x.updated,done:x.done};
 }
 for(const [id,x] of Object.entries(v.cursors)){
  if(!VIEW_SCOPE.test(id)||!x||!VIEW_CLIP.test(x.id)||!time(x.updated))return null;
  cursors[id]={id:x.id,updated:x.updated};
 }
 for(const [id,x] of Object.entries(v.settings)){
  if(!x||!time(x.updated)||!(['auto','prompts'].includes(id)?typeof x.value==='boolean':id==='rate'&&VIEW_RATES.includes(x.value)))return null;
  settings[id]={value:x.value,updated:x.updated};
 }
 return {clips,cursors,settings};
}
export function mergeViewing(a,b){
 const out={clips:{...a.clips},cursors:{...a.cursors},settings:{...a.settings}};
 for(const key of Object.keys(out))for(const [id,x] of Object.entries(b[key])){
  const prev=out[key][id];
  const newest=prev&&prev.updated>x.updated?prev:x;
  out[key][id]=key==='clips'?{...newest,done:!!(prev?.done||x.done)}:newest;
 }
 return out;
}
async function tangViewing(request,env,headers,url,f,getGoogleToken){
 if(request.headers.get('Origin')!=='https://nirav2000.github.io')return json({error:'Forbidden origin'},403,headers);
 if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405,headers);
 const profile=url.searchParams.get('profile');
 if(!['parent','sai'].includes(profile))return json({error:'Invalid profile'},400,headers);
 let incoming;
 if(request.method==='POST'){
  const raw=await request.text();if(raw.length>40000)return json({error:'Record too large'},413,headers);
  try{incoming=validViewing(JSON.parse(raw))}catch{}
  if(!incoming)return json({error:'Invalid viewing progress'},400,headers);
 }
 const path=FS_COLLECTION+'/tang-viewing-'+profile;
 try{
  if(typeof getGoogleToken!=='function'||JSON.parse(env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON||'null')?.project_id!==FS_PROJECT)throw Error('Shared Firebase unavailable');
  const token=await getGoogleToken(env);if(!token)throw Error('No authorization');
  for(let i=0;i<4;i++){
   const prior=await fsCall(f,token,'/'+path);
   let state={clips:{},cursors:{},settings:{}};
   if(prior){
    const data=decodeFields(prior.fields);
    if(data.app!=='tang-viewing'||data.profile!==profile||data.schema!==1)throw Error('Invalid stored progress');
    state=validViewing(JSON.parse(data.payload));if(!state)throw Error('Invalid saved progress');
   }
   if(!incoming)return json({ok:true,storage:'firestore',state},200,headers);
   state=mergeViewing(state,incoming);
   try{
    await fsCall(f,token,':commit','POST',{writes:[{update:doc(path,{app:'tang-viewing',profile,schema:1,payload:JSON.stringify(state)}),currentDocument:precondition(prior)}]});
    return json({ok:true,storage:'firestore',state},200,headers);
   }catch(e){if(e.conflict&&i<3)continue;throw e}
  }
 }catch{return json({error:'Shared Firestore unavailable. No cloud save confirmed.'},503,headers)}
}
