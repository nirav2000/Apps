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
export async function handleTangPrivateRoute(request,env,headers,url,session,fetcher=fetch){
 if(!session?.ok)return json({error:'Authentication required'},401,headers);
 if(session.record?.method!=='passkey')return json({error:'Administrator passkey required'},403,headers);
 const path=url.pathname.replace(/^\/app-monitor\/tang\//,'');
 if(Object.prototype.hasOwnProperty.call(FILES,path)){
  if(request.method!=='GET')return json({error:'Method not allowed'},405,headers);
  const file=FILES[path],token=String(env.BIZ_CATALOG_GITHUB_TOKEN||'').trim();
  if(!token)return json({error:'Private Biz read credential not configured'},503,headers);
  try{
   const r=await fetcher('https://api.github.com/repos/nirav2000/Biz/contents/ideas/tang-math/private-data/'+file.name+'?ref=main',{
    headers:{'Authorization':'Bearer '+token,'Accept':'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'Tang-private-reader'},redirect:'error',signal:AbortSignal.timeout(25000)
   });
   if(!r.ok)return json({error:'Private catalogue unavailable'},503,headers);
   const declared=Number(r.headers.get('Content-Length')||0);if(declared>file.max)return json({error:'Private catalogue exceeds limit'},503,headers);
   const bytes=await r.arrayBuffer();if(bytes.byteLength===0||bytes.byteLength>file.max)return json({error:'Invalid catalogue size'},503,headers);
   if(path==='curriculum'){
    const d=JSON.parse(new TextDecoder().decode(bytes));
    if(d.schema!=='tang-private-curriculum-v1'||d.grades?.length!==6||d.grades.flatMap(g=>g.units.flatMap(u=>u.lessons)).length!==810)throw Error('Invalid catalogue');
   }else if(!new TextDecoder().decode(bytes.slice(0,512)).includes('Tang URL,Player URL'))throw Error('Invalid video catalogue');
   return new Response(bytes,{headers:headersFor(headers,{'Content-Type':file.mime})});
  }catch{return json({error:'Unable to read private catalogue'},503,headers)}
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