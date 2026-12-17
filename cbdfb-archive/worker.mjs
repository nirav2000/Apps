import {verifyImportToken} from "./github-import-auth.mjs";
// Fixed, owner-only snapshot endpoint. Independent of the App Monitor deployment.
export const ORIGIN="https://nirav2000.github.io";
const AUTH_URL="https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor/auth/session";
export const SIZE=19305844,HASH="1ee6b8ee3921f2af21e7c2f3289523508acd7f0f5cc89f209ad2ed6906762989";
const OBJECT="cbdfb/2026-12-07/"+HASH+".json";
const base={"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Vary":"Origin, X-App-Monitor-Session"};
function headers(origin){return {...base,...(origin===ORIGIN?{"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Expose-Headers":"Content-Length"}:{})}}
function reply(status,message,h){return Response.json({error:message},{status,headers:h})}
async function authorize(request,service){
 const token=request.headers.get("X-App-Monitor-Session")||"";
 if(!/^[A-Za-z0-9._-]{32,160}$/.test(token)||!service?.fetch)return false;
 try{
  const r=await service.fetch(new Request(token.startsWith("dg_")?AUTH_URL.replace("/auth/","/device/"):AUTH_URL,{method:"GET",headers:{"X-App-Monitor-Session":token,Origin:ORIGIN,Accept:"application/json"},redirect:"manual",cache:"no-store"}));
  if(!r.ok)return false;
  const d=await r.json(),expiry=Date.parse(d?.expiresAt);
  return d?.ok===true&&(d.method==="passkey"||(d.method==="device"&&d.scope==="cbdfb"&&request.method==="GET"))&&Number.isFinite(expiry)&&expiry>Date.now();
 }catch{return false}
}
async function exactBody(request){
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
// A separate write-only import route, with no browser CORS and no private data in its response.
async function importGithub(request,env,h){
 if(request.method!=="PUT")return reply(405,"Method not allowed",h);
 if(request.headers.has("Origin"))return reply(403,"Server-to-server import only",h);
 const token=/^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get("Authorization")||"")?.[1];
 if(!await verifyImportToken(token))return reply(401,"Import authentication required",h);
 if(!env.ARCHIVE)return reply(503,"Private archive storage not configured",h);
 if(!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type")||""))return reply(415,"JSON required",h);
 try{
  let bytes;try{bytes=await exactBody(request)}catch{return reply(400,"Original snapshot size or SHA-256 does not match",h)}
  if(!await verifyImportToken(token))return reply(401,"Import authentication expired",h);
  const old=await env.ARCHIVE.head(OBJECT);
  if(old&&(old.size!==SIZE||old.customMetadata?.sha256!==HASH))return reply(409,"Existing archive integrity metadata mismatch",h);
  if(!old)await env.ARCHIVE.put(OBJECT,bytes,{httpMetadata:{contentType:"application/json"},customMetadata:{sha256:HASH}});
  // Independent full-byte read-back of the private object. No bytes leave this route.
  const check=await env.ARCHIVE.get(OBJECT);
  if(!check||check.size!==SIZE||check.customMetadata?.sha256!==HASH)return reply(503,"Archive read-back failed",h);
  const stored=await check.arrayBuffer();
  const digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",stored))].map(b=>b.toString(16).padStart(2,"0")).join("");
  if(stored.byteLength!==SIZE||digest!==HASH)return reply(503,"Archive read-back integrity failed",h);
  return Response.json({ok:true,sha256:HASH,size:SIZE,verified:true,alreadyPresent:!!old},{headers:h});
 }catch{return reply(503,"Private import unavailable",h)}
}

export async function handle(request,env){
 const origin=request.headers.get("Origin"),h=headers(origin),path=new URL(request.url).pathname;
 if(origin!==null&&origin!==ORIGIN)return reply(403,"Origin denied",h);
 if(path==="/health"&&request.method==="GET"){
  let privateStorage=false,auth=false;
  try{await env.ARCHIVE.head("cbdfb/__health__");privateStorage=true}catch{}
  try{const r=await env.APP_MONITOR_AUTH.fetch(new Request(AUTH_URL,{headers:{Origin:ORIGIN},redirect:"manual",cache:"no-store"}));auth=r.status===401}catch{}
  return Response.json({ok:privateStorage&&auth,build:"cbdfb-archive-v2",privateStorage,auth},{status:privateStorage&&auth?200:503,headers:h});
 }
 if(path==="/import/github")return importGithub(request,env,h);
 if(path!=="/snapshot")return reply(404,"Not found",h);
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
   return new Response(o.body,{headers:{...h,"Content-Type":"application/json; charset=utf-8","Content-Length":String(SIZE),"Content-Disposition":"attachment; filename=\"cbdfb-8e6a6-export.json\"","Content-Security-Policy":"default-src 'none'; sandbox"}});
  }
  if(origin!==ORIGIN)return reply(403,"Browser origin required for upload",h);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type")||""))return reply(415,"JSON required",h);
  let bytes;try{bytes=await exactBody(request)}catch{return reply(400,"Original snapshot size or SHA-256 does not match",h)}
  // Recheck the session after receiving the complete upload, before the private write.
  if(!await authorize(request,env.APP_MONITOR_AUTH))return reply(401,"Administrator passkey expired",h);
  const old=await env.ARCHIVE.head(OBJECT);
  if(old&&(old.size!==SIZE||old.customMetadata?.sha256!==HASH))return reply(409,"Existing archive integrity metadata mismatch",h);
  if(!old)await env.ARCHIVE.put(OBJECT,bytes,{httpMetadata:{contentType:"application/json"},customMetadata:{sha256:HASH}});
  return Response.json({ok:true,alreadyPresent:!!old,sha256:HASH},{headers:h});
 }catch{return reply(503,"Private storage unavailable",h)}
}
export default {fetch:handle};
