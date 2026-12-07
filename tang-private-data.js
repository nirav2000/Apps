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