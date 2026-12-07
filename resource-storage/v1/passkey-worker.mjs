// Owner-only deployment of the shared resource service. App Monitor is a
// separate, unchanged authentication authority; never copy its secrets.
import { createResourceHandler } from "./handler.mjs";
const SESSION_URL="https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor/auth/session";
const ORIGIN="https://nirav2000.github.io";
const ID=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const BUILD="resources-passkey-v1-20261207";
export async function verifyPasskeySession(request,service){
  const session=/^Bearer ([A-Za-z0-9._-]{32,160})$/.exec(request.headers.get("Authorization")||"")?.[1];
  if(!session||!service?.fetch)throw Error("Authentication required");
  const response=await service.fetch(new Request(SESSION_URL,{method:"GET",
    headers:{"X-App-Monitor-Session":session,Origin:ORIGIN,Accept:"application/json"},
    redirect:"manual",cache:"no-store"}));
  if(!response.ok)throw Error("Session not verified");
  const data=await response.json();
  if(data?.ok!==true||data?.method!=="passkey"||!Number.isFinite(Date.parse(data.expiresAt))||Date.parse(data.expiresAt)<=Date.now())throw Error("Passkey required");
  return true;
}
export default {
  async fetch(request,env){
    let collections;
    try{
      collections=JSON.parse(env.OWNER_PASSKEY_COLLECTIONS||"[]");
      if(!Array.isArray(collections)||!collections.every(x=>typeof x==="string"&&ID.test(x))||!env.RESOURCE_BUCKET||!env.APP_MONITOR_AUTH?.fetch)throw Error();
    }catch{return new Response("Service not configured",{status:503,headers:{"Cache-Control":"no-store"}})}
    const path=new URL(request.url).pathname;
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
        if(!collections.includes(collection))return false;
        return verifyPasskeySession(req,env.APP_MONITOR_AUTH);
      }});
    return handler(request);
  }
};
