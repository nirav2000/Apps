// Admin-managed registry. No client-supplied upstream URLs, keys, or credentials.
const ROOT='_app-monitor/v2/security/app-registry/';
const ORIGIN='https://nirav2000.github.io';
export const ID=/^[a-z][a-z0-9-]{2,63}$/;
export const FILE=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}\.(?:json|pdf|txt|csv|png|jpg|jpeg|webp|zip)$/;
// One-time migration catalogue. These are registered defaults; the R2 record
// overrides them on the first management edit. Existing endpoint capabilities
// stay fixed; only approval policy and display metadata are registry-managed.
const dedicated=[
 ['frenchstories-sync','FrenchStories','/FrenchStories/','publish library and media, sync coverage and reading progress'],
 ['frenchstories-reader','FrenchStories Course','/FrenchStories/course/','read library and coverage, sync reading progress'],
 ['frenchstories-dashboard','FrenchStories Dashboard','/FrenchStories/','view dashboard'],
 ['biz-catalog','Biz','/Apps/','read private app catalogue'],
 ['version-lab','Version Lab','/Apps/version-lab/','read and edit reviews'],
 ['resource-publish','Resource Downloader','/Apps/resource-storage/v1/publish.html','publish to the specified collection'],
 ['tang','Tang Maths','/TangMath/','access material and update progress'],
 ['nvr','NVR','/NVR/','read private material and edit review notes'],
 ['bubble','Bubble Lab','/BubbleLab/','read research data and history'],
 ['ofs','OFS Pupil Viewer','/OFSPupilViewer/','read snapshots and assessments'],
 ['cbdfb','CBDFB','/CBDFB/','read private archive'],
 ['translation','Translation Lab','/TranslationLab/','use translation providers within existing quotas'],
 ['warranty','Warranty Ease','/WarrantyEase/','manage private records, attachments and backups'],
 ['monitor','App Monitor Activity','/Apps/app-monitor.html','view daily activity only (not administrator access)']
];
const defaults=new Map(dedicated.map(([appId,name,path,permission])=>[appId,{appId,name,url:ORIGIN+path,permission,source:'dedicated',resources:[],approvalDuration:'until-revoked',enabled:true,revision:'migrated-v1',fixed:true}]));
defaults.set('maths-coding-guides',{appId:'maths-coding-guides',name:'Maths Coding Worksheets',url:ORIGIN+'/Apps/maths-coding-guides.html',permission:'read private guides',source:'github',resources:['guides.json'],approvalDuration:'until-revoked',enabled:true,revision:'maths-v1',fixed:true});
const read=async(b,id)=>{const o=await b.get(ROOT+id+'.json');return o?{record:await o.json(),etag:o.etag}:null};
function effective(id,stored){
 const seed=defaults.get(id);
 if(!stored)return seed||null;
 // Fixed source and original capability description cannot be overwritten,
 // including by a stored record created under the earlier registry release.
 return seed?{...stored,appId:id,source:seed.source,resources:seed.resources,permission:seed.permission,fixed:true}:stored;
}
export async function registeredApp(b,id){
 if(typeof id!=='string'||!ID.test(id))return null;
 return effective(id,(await read(b,id))?.record);
}
const reply=(body,status,headers)=>Response.json(body,{status,headers:{...headers,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
function normalise(d,id,seed){
 if(!d||typeof d.name!=='string'||!d.name.trim()||d.name.length>100||typeof d.url!=='string'||d.url.length>500)throw Error();
 const url=new URL(d.url);
 if(url.origin!==ORIGIN||url.username||url.password||url.search||url.hash||!url.pathname.startsWith('/'))throw Error();
 if(!(seed?d.source===seed.source:['github','r2'].includes(d.source))||!['session','until-revoked'].includes(d.approvalDuration)||typeof d.enabled!=='boolean')throw Error();
 if(!Array.isArray(d.resources)||d.resources.length>20||d.resources.some(x=>typeof x!=='string'||!FILE.test(x))||new Set(d.resources).size!==d.resources.length)throw Error();
 return {appId:id,name:d.name.trim(),url:url.href,source:d.source,resources:d.resources,approvalDuration:d.approvalDuration,enabled:d.enabled};
}
export async function registryRoute(request,env,headers,admin){
 const b=env.APP_MONITOR_DATA,url=new URL(request.url);
 const send=(x,s=200)=>reply(x,s,headers);
 if(request.headers.get('Origin')!==ORIGIN||url.search)return send({error:'Forbidden origin or query'},403);
 const session=await admin(request,env);
 if(!session?.ok)return send({error:'Administrator passkey required'},401);
 if(session.record?.method!=='passkey'||!(Date.parse(session.record.expiresAt)>Date.now()))return send({error:'Administrator passkey required'},403);
 try{
  if(url.pathname==='/app-monitor/apps'&&request.method==='GET'){
   const apps=new Map(defaults);let cursor;
   do{const page=await b.list({prefix:ROOT,limit:100,cursor});for(const o of page.objects){const x=await b.get(o.key);if(x){const a=await x.json();apps.set(a.appId,effective(a.appId,a))}}cursor=page.truncated?page.cursor:null}while(cursor);
   return send({apps:[...apps.values()].sort((a,b)=>a.appId.localeCompare(b.appId)),legacy:[]});
  }
  const lookup=url.pathname.match(/^\/app-monitor\/apps\/([a-z][a-z0-9-]{2,63})$/);
  if(lookup&&request.method==='GET'){
   const app=await registeredApp(b,lookup[1]);return app?send(app):send({error:'App not found'},404)
  }
  const create=url.pathname==='/app-monitor/apps/register'&&request.method==='POST';
  const match=url.pathname.match(/^\/app-monitor\/apps\/([a-z][a-z0-9-]{2,63})$/);
  if(!create&&!(match&&request.method==='PATCH'))return send({error:'Method or route not allowed'},405);
  if(!/^application\/json\b/.test(request.headers.get('Content-Type')||''))return send({error:'JSON required'},415);
  const length=Number(request.headers.get('Content-Length'));if(!(length>0&&length<=8192))return send({error:'Invalid request size'},413);
  const d=await request.json(),id=create?d.appId:match[1];
  if(typeof id!=='string'||!ID.test(id)||['register','admin','security','owner'].includes(id))return send({error:'Reserved or invalid app ID'},400);
  const stored=await read(b,id),seed=defaults.get(id),prior=effective(id,stored?.record);
  if(create&&prior)return send({error:'App already registered'},409);
  if(!create&&!prior)return send({error:'App not found'},404);
  if(!create&&d.revision!==prior.revision)return send({error:'App changed; refresh before editing'},409);
  let app;try{app=normalise({...prior,...d},id,seed)}catch{return send({error:'Invalid app settings'},400)}
  // Dedicated capability declarations and the original Maths source are immutable.
  if(seed&&(app.source!==seed.source||JSON.stringify(app.resources)!==JSON.stringify(seed.resources)))return send({error:'Existing scope capability is fixed for compatibility'},400);
  const record={...app,...(seed?{permission:seed.permission,fixed:true}:{}),revision:crypto.randomUUID(),updatedAt:new Date().toISOString()};
  if(!await b.put(ROOT+id+'.json',JSON.stringify(record),{onlyIf:stored?{etagMatches:stored.etag}:{etagDoesNotMatch:'*'}}))return send({error:'App changed; retry'},409);
  return send(record,create?201:200);
 }catch{return send({error:'Registry unavailable'},503)}
}
// Generic read-only gateway. A credential can only read explicit files for its own registered app.
export async function registeredResource(request,env,headers,access,fetcher=fetch){
 const send=(x,s)=>reply(x,s,headers);
 if(!access)return send({error:'Device approval required'},401);
 const url=new URL(request.url),m=url.pathname.match(/^\/app-monitor\/private-apps\/([a-z][a-z0-9-]{2,63})\/([^/]+)$/);
 if(request.method!=='GET'||url.search||!m||!FILE.test(m[2]))return send({error:'Invalid resource request'},400);
 if(access.scope!==m[1])return send({error:'Permission denied'},403);
 const app=await registeredApp(env.APP_MONITOR_DATA,m[1]);
 if(!app?.enabled||app.source==='dedicated'||access.revision!==app.revision||!app.resources.includes(m[2]))return send({error:'Permission denied'},403);
 let stage='resource';
 try{
  const file=m[2];let body;
  if(app.source==='r2'){
   stage='r2';
   const o=await env.APP_MONITOR_DATA.get('_private-apps/v1/'+app.appId+'/'+file);
   if(!o)return send({error:'Resource not found'},404);body=o.body;
  }else if(app.source==='github'){
   stage='github';
   const token=[env.BIZ_CATALOG_GITHUB_TOKEN,env.REPOSITORY_PRIVACY_GITHUB_TOKEN,env.NOTES_GITHUB_ISSUES_TOKEN].map(x=>String(x||'').trim()).find(Boolean);if(!token)return send({error:'Resource unavailable',code:'CREDENTIAL_MISSING',stage},503);
   const r=await fetcher('https://api.github.com/repos/nirav2000/Biz/contents/ideas/'+app.appId+'/private-data/'+file+'?ref=main',{redirect:'manual',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github.raw+json','User-Agent':'apps-private-reader','X-GitHub-Api-Version':'2022-11-28'}});
   if(r.status>=300&&r.status<400)return send({error:'Resource unavailable',code:'GITHUB_REDIRECT',stage,message:'GitHub HTTP '+r.status},502);
   if(!r.ok)return send({error:'Resource unavailable',code:({401:'GITHUB_UNAUTHORISED',403:'GITHUB_FORBIDDEN',404:'RESOURCE_NOT_FOUND',429:'GITHUB_RATE_LIMIT'})[r.status]||'GITHUB_UPSTREAM_ERROR',stage,message:'GitHub HTTP '+r.status},r.status===404?404:502);body=r.body;
  }else return send({error:'Resource unavailable',code:'INVALID_RESOURCE_SOURCE'},503);
  return new Response(body,{headers:{...headers,'Content-Type':file.endsWith('.json')?'application/json':'application/octet-stream','Content-Disposition':'attachment; filename="'+file+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch(e){const kind=e instanceof TypeError?'TypeError':e instanceof RangeError?'RangeError':'Error';return send({error:'Resource unavailable',code:stage==='r2'?'R2_READ_FAILED':stage==='github'?'UPSTREAM_FETCH_FAILED':'RESOURCE_READ_FAILED',stage,message:kind},503)}
}
