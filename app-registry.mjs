// Admin-managed registry. No client-supplied upstream URLs, keys, or credentials.
const ROOT='_app-monitor/v2/security/app-registry/';
const ORIGIN='https://nirav2000.github.io';
export const ID=/^[a-z][a-z0-9-]{2,63}$/;
export const FILE=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}\.(?:json|pdf|txt|csv|png|jpg|jpeg|webp|zip)$/;
const seed={appId:'maths-coding-guides',name:'Maths Coding Worksheets',url:ORIGIN+'/Apps/maths-coding-guides.html',source:'github',resources:['guides.json'],approvalDuration:'until-revoked',enabled:true,revision:'maths-v1'};
const read=async(b,id)=>{const o=await b.get(ROOT+id+'.json');return o?{record:await o.json(),etag:o.etag}:null};
export async function registeredApp(b,id){
 if(typeof id!=='string'||!ID.test(id))return null;
 return (await read(b,id))?.record||(id===seed.appId?seed:null);
}
const reply=(body,status,headers)=>Response.json(body,{status,headers:{...headers,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
function normalise(d,id){
 if(!d||typeof d.name!=='string'||!d.name.trim()||d.name.length>100||typeof d.url!=='string'||d.url.length>500)throw Error();
 const url=new URL(d.url);
 if(url.origin!==ORIGIN||url.username||url.password||url.search||url.hash||!url.pathname.startsWith('/'))throw Error();
 if(!['github','r2'].includes(d.source)||!['session','until-revoked'].includes(d.approvalDuration)||typeof d.enabled!=='boolean')throw Error();
 if(!Array.isArray(d.resources)||d.resources.length>20||d.resources.some(x=>typeof x!=='string'||!FILE.test(x))||new Set(d.resources).size!==d.resources.length)throw Error();
 return {appId:id,name:d.name.trim(),url:url.href,source:d.source,resources:d.resources,approvalDuration:d.approvalDuration,enabled:d.enabled};
}
export async function registryRoute(request,env,headers,admin,legacyScopes){
 const b=env.APP_MONITOR_DATA,url=new URL(request.url);
 const send=(x,s=200)=>reply(x,s,headers);
 if(request.headers.get('Origin')!==ORIGIN||url.search)return send({error:'Forbidden origin or query'},403);
 const session=await admin(request,env);
 if(!session?.ok)return send({error:'Administrator passkey required'},401);
 if(session.record?.method!=='passkey'||!(Date.parse(session.record.expiresAt)>Date.now()))return send({error:'Administrator passkey required'},403);
 try{
  if(url.pathname==='/app-monitor/apps'&&request.method==='GET'){
   const apps=new Map([[seed.appId,seed]]);let cursor;
   do{const page=await b.list({prefix:ROOT,limit:100,cursor});for(const o of page.objects){const x=await b.get(o.key);if(x){const a=await x.json();apps.set(a.appId,a)}}cursor=page.truncated?page.cursor:null}while(cursor);
   return send({apps:[...apps.values()].sort((a,b)=>a.appId.localeCompare(b.appId)),legacy:[...legacyScopes].filter(([id])=>id!==seed.appId).map(([appId,name])=>({appId,name,approvalDuration:'session'}))});
  }
  const create=url.pathname==='/app-monitor/apps/register'&&request.method==='POST';
  const match=url.pathname.match(/^\/app-monitor\/apps\/([a-z][a-z0-9-]{2,63})$/);
  if(!create&&!(match&&request.method==='PATCH'))return send({error:'Method or route not allowed'},405);
  if(!/^application\/json\b/.test(request.headers.get('Content-Type')||''))return send({error:'JSON required'},415);
  const length=Number(request.headers.get('Content-Length'));if(!(length>0&&length<=8192))return send({error:'Invalid request size'},413);
  const d=await request.json(),id=create?d.appId:match[1];
  if(typeof id!=='string'||!ID.test(id)||['register','admin','security','owner'].includes(id)||(legacyScopes.has(id)&&id!==seed.appId))return send({error:'Reserved or invalid app ID'},400);
  const stored=await read(b,id),prior=stored?.record||(id===seed.appId?seed:null);
  if(create&&prior)return send({error:'App already registered'},409);
  if(!create&&!prior)return send({error:'App not found'},404);
  if(!create&&d.revision!==prior.revision)return send({error:'App changed; refresh before editing'},409);
  let app;try{app=normalise({...prior,...d},id)}catch{return send({error:'Invalid app settings'},400)}
  // The legacy Maths URL remains a fixed route. Its registered data source is immutable.
  if(id===seed.appId&&(app.source!==seed.source||JSON.stringify(app.resources)!==JSON.stringify(seed.resources)))return send({error:'Maths source is fixed for compatibility'},400);
  const record={...app,revision:crypto.randomUUID(),updatedAt:new Date().toISOString()};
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
 if(!app?.enabled||access.revision!==app.revision||!app.resources.includes(m[2]))return send({error:'Permission denied'},403);
 try{
  const file=m[2];let body;
  if(app.source==='r2'){
   const o=await env.APP_MONITOR_DATA.get('_private-apps/v1/'+app.appId+'/'+file);
   if(!o)return send({error:'Resource not found'},404);body=o.body;
  }else if(app.source==='github'){
   const token=String(env.BIZ_CATALOG_GITHUB_TOKEN||'').trim();if(!token)return send({error:'Resource unavailable'},503);
   const r=await fetcher('https://api.github.com/repos/nirav2000/Biz/contents/ideas/'+app.appId+'/private-data/'+file+'?ref=main',{redirect:'error',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github.raw+json','User-Agent':'apps-private-reader','X-GitHub-Api-Version':'2022-11-28'}});
   if(!r.ok)return send({error:'Resource unavailable'},r.status===404?404:502);body=r.body;
  }else return send({error:'Resource unavailable'},503);
  return new Response(body,{headers:{...headers,'Content-Type':file.endsWith('.json')?'application/json':'application/octet-stream','Content-Disposition':'attachment; filename="'+file+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return send({error:'Resource unavailable'},503)}
}
