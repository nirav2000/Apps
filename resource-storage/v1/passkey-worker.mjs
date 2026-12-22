// Owner-only deployment of the shared resource service. App Monitor is a
// separate, unchanged authentication authority; never copy its secrets.
import { createResourceHandler } from "./handler.mjs";
import { handleResourcePublish, isDownloaderCollection } from "./publish-handler.mjs";
const SESSION_URL="https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor/auth/session";
const ORIGIN="https://nirav2000.github.io";
const ID=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const BUILD="resources-passkey-v1-20261222-skool";
export async function verifyPasskeySession(request,service,collection="",write=false){
  const session=/^Bearer ([A-Za-z0-9._-]{32,160})$/.exec(request.headers.get("Authorization")||"")?.[1];
  if(!session||!service?.fetch)throw Error("Authentication required");
  const delegated=session.startsWith("dg_");
  const response=await service.fetch(new Request(delegated?SESSION_URL.replace("/auth/","/device/"):SESSION_URL,{method:"GET",
    headers:{"X-App-Monitor-Session":session,Origin:ORIGIN,Accept:"application/json"},
    redirect:"manual",cache:"no-store"}));
  if(!response.ok)throw Error("Session not verified");
  const data=await response.json();
  if(delegated){
    const french=["rd-frenchstories-live","rd-frenchstories-media","rd-frenchstories-skool-live","rd-frenchstories-skool-media"].includes(collection);
    const allowed=(!write&&data.scope==='bubble'&&['bubble-lab','bubble-lab-history'].includes(collection))||
      (!write&&data.scope==='tang'&&/^(rd-)?tang-/.test(collection))||
      (french&&(data.scope==="frenchstories-sync"||(!write&&data.scope==="frenchstories-reader")))||
      (write&&data.scope==="resource-publish"&&data.target===collection&&isDownloaderCollection(collection)&&!french);
    if(!allowed||data.ok!==true||data.method!=="device"||!(Date.parse(data.expiresAt)>Date.now()))throw Error("Approval required");
    return true;
  }
  if(data?.ok!==true||data?.method!=="passkey"||!Number.isFinite(Date.parse(data.expiresAt))||Date.parse(data.expiresAt)<=Date.now())throw Error("Passkey required");
  return true;
}

const VIDEO_PREFIX="tang-video-archive/v1/";
async function videoUsage(request,env){
  const origin=request.headers.get("Origin"),headers={"Cache-Control":"private, no-store","Vary":"Origin, Authorization","X-Content-Type-Options":"nosniff",...(origin===ORIGIN?{"Access-Control-Allow-Origin":ORIGIN}:{})};
  const json=(x,status=200)=>Response.json(x,{status,headers});
  if(origin&&origin!==ORIGIN)return json({error:"Origin denied"},403);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{...headers,"Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Authorization","Access-Control-Max-Age":"600"}});
  if(request.method!=="GET")return json({error:"Method not allowed"},405);
  try{await verifyPasskeySession(request,env.APP_MONITOR_AUTH)}catch{return json({error:"Passkey required"},401)}
  try{
    let videoBytes=0,videoFiles=0,complete=false,cursor;const ids=new Set(),prefix=VIDEO_PREFIX+"files/";
    for(let page=0;page<20;page++){
      const list=await env.RESOURCE_BUCKET.list({prefix,limit:1000,...(cursor?{cursor}:{})});
      for(const object of list.objects){
        const match=/^([a-z0-9][a-z0-9_-]{0,79})\/[a-zA-Z0-9._-]+\.mp4$/.exec(object.key.startsWith(prefix)?object.key.slice(prefix.length):"");
        if(match&&Number.isSafeInteger(object.size)&&object.size>=0){videoBytes+=object.size;videoFiles++;ids.add(match[1])}
      }
      if(!list.truncated){complete=true;break}
      if(!list.cursor||list.cursor===cursor)break;cursor=list.cursor;
    }
    const obj=await env.RESOURCE_BUCKET.get(VIDEO_PREFIX+"approved-queue.json");
    let queue={present:!!obj,enabled:false,total:0,approved:0,valid:!obj};
    if(obj&&obj.size<=2*1024*1024){try{const q=await obj.json();if(q.schema===1&&Array.isArray(q.items)&&q.items.length<=2000){queue={present:true,enabled:q.enabled===true,total:q.items.length,approved:q.items.filter(i=>i?.downloadAuthorized===true&&typeof i.downloadUrl==="string").length,valid:true}}}catch{}}
    return json({schema:1,observedAt:new Date().toISOString(),videoBytes,videoFiles,videoIds:ids.size,complete,queue});
  }catch{return json({error:"Archive usage unavailable"},503)}
}

export default {
  async fetch(request,env){
    let collections;
    try{
      collections=JSON.parse(env.OWNER_PASSKEY_COLLECTIONS||"[]");
      if(!Array.isArray(collections)||!collections.every(x=>typeof x==="string"&&ID.test(x))||!env.RESOURCE_BUCKET||!env.APP_MONITOR_AUTH?.fetch)throw Error();
    }catch{return new Response("Service not configured",{status:503,headers:{"Cache-Control":"no-store"}})}
    const path=new URL(request.url).pathname;
    if(path.startsWith("/resource-publish/v1/"))return handleResourcePublish(request,env,verifyPasskeySession);
    if(path==="/tang-video-archive/v1/usage")return videoUsage(request,env);
    if(path==="/health"&&request.method==="GET"){
      // No account or collection details disclosed; do not read private objects.
      let auth=false,storage=false;
      try{
        const r=await env.APP_MONITOR_AUTH.fetch(new Request(SESSION_URL,{headers:{Origin:ORIGIN},redirect:"manual",cache:"no-store"}));auth=r.status===401;
      }catch{}
      try{await env.RESOURCE_BUCKET.head("resource-storage/__health_probe__");storage=true}catch{}
      return Response.json({ok:auth&&storage,build:BUILD,auth,storage},{status:auth&&storage?200:503,headers:{"Cache-Control":"no-store"}});
    }
    const handler=createResourceHandler({bucket:env.RESOURCE_BUCKET,allowedOrigins:[ORIGIN],
      authorize:async(req,collection)=>{
        if(!collections.includes(collection)&&!isDownloaderCollection(collection))return false;
        return verifyPasskeySession(req,env.APP_MONITOR_AUTH,collection);
      }});
    return handler(request);
  }
};
