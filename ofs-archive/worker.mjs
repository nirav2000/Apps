// Fixed, owner-only snapshot endpoint. Independent of the App Monitor deployment.
export const ORIGIN="https://nirav2000.github.io";
const AUTH_URL="https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor/auth/session";
export const SIZE=3047102,HASH="d4828bf4c7960c1655b89553c742ff298e763315ebf721dfa426187cf48881a5";
const OBJECT="ofs/2026-12-07/"+HASH+".json";
export const ASSESS_SIZE=702411,ASSESS_HASH="3e264fdfa085d5cd92696055fc9bc28ac7a5e35cf5e172079c7";
const archives={
 "/snapshot":{size:SIZE,hash:HASH,object:OBJECT,file:"ofs1-8a9f0-default-rtdb-export.json"},
 "/assessments":{size:ASSESS_SIZE,hash:ASSESS_HASH,object:"ofs/assessments/2026-12-07/"+ASSESS_HASH+".json",file:"OFS-assessments-deduplicated.json"}
};
const base={"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Vary":"Origin, X-App-Monitor-Session"};
function headers(origin){return {...base,...(origin===ORIGIN?{"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Expose-Headers":"Content-Length"}:{})}}
function reply(status,message,h){return Response.json({error:message},{status,headers:h})}
async function authorize(request,service){
 const token=request.headers.get("X-App-Monitor-Session")||"";
 if(!/^[A-Za-z0-9._-]{32,160}$/.test(token)||!service?.fetch)return false;
 try{
  const r=await service.fetch(new Request(AUTH_URL,{method:"GET",headers:{"X-App-Monitor-Session":token,Origin:ORIGIN,Accept:"application/json"},redirect:"manual",cache:"no-store"}));
  if(!r.ok)return false;
  const d=await r.json(),expiry=Date.parse(d?.expiresAt);
  return d?.ok===true&&d.method==="passkey"&&Number.isFinite(expiry)&&expiry>Date.now();
 }catch{return false}
}
async function exactBody(request,{size:SIZE,hash:HASH}){
 if(!request.body)throw Error("missing body");
 const declared=request.headers.get("Content-Length");
 if(declared!==null&&Number(declared)!==SIZE)throw Error("length mismatch");
 const reader=request.body.getReader(),bytes=new Uint8Array(SIZE);let n=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;if(n+value.length>SIZE){await reader.cancel();throw Error("oversize")};bytes.set(value,n);n+=value.length}}finally{reader.releaseLock()}
 if(n!==SIZE)throw Error("length mismatch");
 const digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(b=>b.toString(16).padStart(2,"0")).join("");
 if(digest!==HASH)throw Error("fingerprint mismatch");
 return bytes;
}
export async function handle(request,env){
 const origin=request.headers.get("Origin"),h=headers(origin),path=new URL(request.url).pathname;
 if(origin!==null&&origin!==ORIGIN)return reply(403,"Origin denied",h);
 if(path==="/health"&&request.method==="GET"){
  let privateStorage=false,auth=false;
  try{await env.ARCHIVE.head("ofs/__health__");privateStorage=true}catch{}
  try{const r=await env.APP_MONITOR_AUTH.fetch(new Request(AUTH_URL,{headers:{Origin:ORIGIN},redirect:"manual",cache:"no-store"}));auth=r.status===401}catch{}
  return Response.json({ok:privateStorage&&auth,build:"ofs-archive-v2",privateStorage,auth},{status:privateStorage&&auth?200:503,headers:h});
 }
 const archive=Object.hasOwn(archives,path)?archives[path]:null;
 if(!archive||new URL(request.url).search)return reply(404,"Not found",h);
 const {size:SIZE,hash:HASH,object:OBJECT,file}=archive;
 if(request.method==="OPTIONS"){
  if(origin!==ORIGIN)return reply(403,"Origin denied",h);
  return new Response(null,{status:204,headers:{...h,"Access-Control-Allow-Methods":"GET, PUT, OPTIONS","Access-Control-Allow-Headers":"X-App-Monitor-Session, Content-Type","Access-Control-Max-Age":"600"}});
 }
 if(!["GET","PUT"].includes(request.method))return reply(405,"Method not allowed",h);
 if(!await authorize(request,env.APP_MONITOR_AUTH))return reply(401,"Administrator passkey required",h);
 if(!env.ARCHIVE)return reply(503,"Private archive storage not configured",h);
 try{
  if(request.method==="GET"){
   const o=await env.ARCHIVE.get(OBJECT);
   if(!o)return reply(404,"Original snapshot not uploaded yet",h);
   if(o.size!==SIZE||o.customMetadata?.sha256!==HASH||!o.body){await o.body?.cancel();return reply(503,"Archive integrity metadata mismatch",h)}
   return new Response(o.body,{headers:{...h,"Content-Type":"application/json; charset=utf-8","Content-Length":String(SIZE),"Content-Disposition":"attachment; filename=\""+file+"\"","Content-Security-Policy":"default-src 'none'; sandbox"}});
  }
  if(origin!==ORIGIN)return reply(403,"Browser origin required for upload",h);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type")||""))return reply(415,"JSON required",h);
  let bytes;try{bytes=await exactBody(request,archive)}catch{return reply(400,"Original snapshot size or SHA-256 does not match",h)}
  // Recheck the session after receiving the complete upload, before the private write.
  if(!await authorize(request,env.APP_MONITOR_AUTH))return reply(401,"Administrator passkey expired",h);
  const old=await env.ARCHIVE.head(OBJECT);
  if(old&&(old.size!==SIZE||old.customMetadata?.sha256!==HASH))return reply(409,"Existing archive integrity metadata mismatch",h);
  if(!old)await env.ARCHIVE.put(OBJECT,bytes,{httpMetadata:{contentType:"application/json"},customMetadata:{sha256:HASH}});
  const check=await env.ARCHIVE.get(OBJECT);
  if(!check||check.size!==SIZE||check.customMetadata?.sha256!==HASH)return reply(503,"Archive read-back failed",h);
  const stored=await check.arrayBuffer();
  const digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",stored))].map(b=>b.toString(16).padStart(2,"0")).join("");
  if(stored.byteLength!==SIZE||digest!==HASH)return reply(503,"Archive read-back integrity failed",h);
  return Response.json({ok:true,verified:true,alreadyPresent:!!old,sha256:HASH},{headers:h});
 }catch{return reply(503,"Private storage unavailable",h)}
}
export default {fetch:handle};
