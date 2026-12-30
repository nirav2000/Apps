import {verifyImportToken,verifyV312ImportToken} from "./github-import-auth.mjs";
import {createRemoteJWKSet,jwtVerify} from "jose";
// Fixed, owner-only snapshot endpoint. Independent of the App Monitor deployment.
export const ORIGIN="https://nirav2000.github.io";
const AUTH_URL="https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor/auth/session";
export const SIZE=17004272,HASH="6c9a0f1de311aca15effc0144c0e910aaea4055e1737967a203db168571424d9";
const OBJECT="tang-generator/v311/"+HASH+".html";
export const V312=Object.freeze({size:17025549,hash:"b0123d4f0a03fa3e345644cee5fccc33bbce9074ea13d7cfb862dad52561b06c",object:"tang-generator/v312/b0123d4f0a03fa3e345644cee5fccc33bbce9074ea13d7cfb862dad52561b06c.html",verify:verifyV312ImportToken,filename:"Tang-Math-Offline-v312.html"});
const V311=Object.freeze({size:SIZE,hash:HASH,object:OBJECT,verify:verifyImportToken,filename:"Tang-Math-Offline-v311.html"});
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
async function exactBody(request,spec){
 if(!request.body)throw Error("missing body");
 const declared=request.headers.get("Content-Length");
 if(declared!==null&&Number(declared)!==spec.size)throw Error("length mismatch");
 const reader=request.body.getReader(),bytes=new Uint8Array(spec.size);let n=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;if(n+value.length>spec.size){await reader.cancel();throw Error("oversize")};bytes.set(value,n);n+=value.length}}finally{reader.releaseLock()}
 if(n!==spec.size)throw Error("length mismatch");
 const digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(b=>b.toString(16).padStart(2,"0")).join("");
 if(digest!==spec.hash)throw Error("fingerprint mismatch");
 return bytes;
}
// A separate write-only import route, with no browser CORS and no private data in its response.
async function importGithub(request,env,h,spec=V311){
 if(request.method!=="PUT")return reply(405,"Method not allowed",h);
 if(request.headers.has("Origin"))return reply(403,"Server-to-server import only",h);
 const token=/^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get("Authorization")||"")?.[1];
 if(!await spec.verify(token))return reply(401,"Import authentication required",h);
 if(!env.RESOURCE_BUCKET)return reply(503,"Private archive storage not configured",h);
 if(!/^application\/octet-stream(?:;|$)/i.test(request.headers.get("Content-Type")||""))return reply(415,"Binary HTML artifact required",h);
 try{
  let bytes;try{bytes=await exactBody(request,spec)}catch{return reply(400,"Original snapshot size or SHA-256 does not match",h)}
  if(!await spec.verify(token))return reply(401,"Import authentication expired",h);
  const old=await env.RESOURCE_BUCKET.head(spec.object);
  if(old&&(old.size!==spec.size||old.customMetadata?.sha256!==spec.hash))return reply(409,"Existing archive integrity metadata mismatch",h);
  if(!old)await env.RESOURCE_BUCKET.put(spec.object,bytes,{httpMetadata:{contentType:"application/octet-stream"},customMetadata:{sha256:spec.hash}});
  // Independent full-byte read-back of the private object. No bytes leave this route.
  const check=await env.RESOURCE_BUCKET.get(spec.object);
  if(!check||check.size!==spec.size||check.customMetadata?.sha256!==spec.hash)return reply(503,"Archive read-back failed",h);
  const stored=await check.arrayBuffer();
  const digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",stored))].map(b=>b.toString(16).padStart(2,"0")).join("");
  if(stored.byteLength!==spec.size||digest!==spec.hash)return reply(503,"Archive read-back integrity failed",h);
  return Response.json({ok:true,sha256:spec.hash,size:spec.size,verified:true,alreadyPresent:!!old},{headers:h});
 }catch{return reply(503,"Private import unavailable",h)}
}


 // Fixed, write-only transfer of the two previously captured private files.
 // This never fetches publisher content, accepts arbitrary objects, or grants read access.
 const MEDIA_ROOT="https://tang-generator-v311-private.nirav2000-github.workers.dev";
 const MEDIA_ISSUER="https://token.actions.githubusercontent.com";
 const MEDIA_JWKS=createRemoteJWKSet(new URL(MEDIA_ISSUER+"/.well-known/jwks"),{timeoutDuration:5000});
 const MEDIA_REPO="nirav2000/Biz",MEDIA_REF="refs/heads/main";
 const MEDIA_SOURCE=Object.freeze({
   "/import/images/zip":{key:"tang-media/staged/a436dd006a2c3bddbce002bdee7d530b2bd454b8bea50286ccad69e6144d5bad.zip",size:2831970,hash:"a436dd006a2c3bddbce002bdee7d530b2bd454b8bea50286ccad69e6144d5bad",algorithm:"SHA-256",type:"application/zip"},
   "/import/images/manifest":{key:"tang-media/staged/7f0e0c8daa9f5a36197844f52a54ae145ea75c4f.json",size:135099,hash:"7f0e0c8daa9f5a36197844f52a54ae145ea75c4f",algorithm:"git-blob",type:"application/json"}
 });
 export async function verifySavedImageImport(token,keyResolver=MEDIA_JWKS){
   if(typeof token!=="string"||token.length>16000||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return false;
   try{
     const {payload:p}=await jwtVerify(token,keyResolver,{issuer:MEDIA_ISSUER,audience:MEDIA_ROOT+"/import/images",algorithms:["RS256"],requiredClaims:["exp","iat","nbf","sub"],maxTokenAge:"10m",clockTolerance:5});
     return p.repository===MEDIA_REPO&&String(p.repository_id)==="1438232824"&&String(p.repository_owner_id)==="11192953"&&p.repository_visibility==="private"&&p.ref===MEDIA_REF&&p.workflow_ref===MEDIA_REPO+"/.github/workflows/tang-import-saved-images.yml@"+MEDIA_REF&&["push","workflow_dispatch"].includes(p.event_name)&&p.runner_environment==="github-hosted"&&["repo:"+MEDIA_REPO+":ref:"+MEDIA_REF,"repo:nirav2000@11192953/Biz@1438232824:ref:"+MEDIA_REF].includes(p.sub);
   }catch{return false}
 }
 export async function verifyTranscriptImport(token,keyResolver=MEDIA_JWKS){
   if(typeof token!=="string"||token.length>16000||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return false;
   try{
     const {payload:p}=await jwtVerify(token,keyResolver,{issuer:MEDIA_ISSUER,audience:MEDIA_ROOT+"/import/transcripts",algorithms:["RS256"],requiredClaims:["exp","iat","nbf","sub"],maxTokenAge:"10m",clockTolerance:5});
     return p.repository===MEDIA_REPO&&String(p.repository_id)==="1438232824"&&String(p.repository_owner_id)==="11192953"&&p.repository_visibility==="private"&&p.ref===MEDIA_REF&&p.workflow_ref===MEDIA_REPO+"/.github/workflows/tang-import-transcripts.yml@"+MEDIA_REF&&["push","workflow_dispatch"].includes(p.event_name)&&p.runner_environment==="github-hosted"&&["repo:"+MEDIA_REPO+":ref:"+MEDIA_REF,"repo:nirav2000@11192953/Biz@1438232824:ref:"+MEDIA_REF].includes(p.sub);
   }catch{return false}
 }
 async function mediaFingerprint(bytes,spec){
   let algorithm=spec.algorithm;
   if(algorithm==="git-blob"){
     const prefix=new TextEncoder().encode("blob "+bytes.byteLength+"\0");
     const full=new Uint8Array(prefix.length+bytes.byteLength);full.set(prefix);full.set(bytes,prefix.length);
     bytes=full;algorithm="SHA-1";
   }
   return Array.from(new Uint8Array(await crypto.subtle.digest(algorithm,bytes)),x=>x.toString(16).padStart(2,"0")).join("");
 }
 async function importSavedImages(request,env,h,path){
   if(request.method!=="PUT")return reply(405,"Method not allowed",h);
   if(request.headers.has("Origin"))return reply(403,"Server-to-server import only",h);
   const token=/^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get("Authorization")||"")?.[1];
   if(!await verifySavedImageImport(token))return reply(401,"Import authentication required",h);
   const spec=MEDIA_SOURCE[path];
   if(!env.RESOURCE_BUCKET)return reply(503,"Private archive storage unavailable",h);
   if(request.headers.get("Content-Type")!==spec.type||Number(request.headers.get("Content-Length"))!==spec.size||!request.body)return reply(400,"Unexpected source type or length",h);
   try{
     const reader=request.body.getReader(),bytes=new Uint8Array(spec.size);let n=0;
     try{while(true){const {value,done}=await reader.read();if(done)break;if(n+value.length>spec.size){await reader.cancel();return reply(400,"Unexpected length",h)}bytes.set(value,n);n+=value.length}}finally{reader.releaseLock()}
     if(n!==spec.size||await mediaFingerprint(bytes,spec)!==spec.hash)return reply(400,"Captured source fingerprint mismatch",h);
     if(!await verifySavedImageImport(token))return reply(401,"Import authentication expired",h);
     const old=await env.RESOURCE_BUCKET.head(spec.key);
     if(old&&(old.size!==spec.size||old.customMetadata?.fingerprint!==spec.hash))return reply(409,"Existing immutable capture differs",h);
     if(!old)await env.RESOURCE_BUCKET.put(spec.key,bytes,{httpMetadata:{contentType:spec.type},customMetadata:{fingerprint:spec.hash}});
     const stored=await env.RESOURCE_BUCKET.get(spec.key);
     if(!stored||stored.size!==spec.size||await mediaFingerprint(new Uint8Array(await stored.arrayBuffer()),spec)!==spec.hash)return reply(503,"Capture read-back failed",h);
     return Response.json({ok:true,verified:true,bytes:spec.size,fingerprint:spec.hash,alreadyPresent:!!old},{headers:h});
   }catch{return reply(503,"Private capture import failed",h)}
 }

export async function handle(request,env){
 const origin=request.headers.get("Origin"),h=headers(origin),path=new URL(request.url).pathname;
 if(origin!==null&&origin!==ORIGIN)return reply(403,"Origin denied",h);
 if((path==="/health"||path==="/health-v312")&&request.method==="GET"){
  const spec=path==="/health-v312"?V312:V311;
  let privateStorage=false,auth=false,ready=false;
  try{const o=await env.RESOURCE_BUCKET.head(spec.object);privateStorage=true;ready=o?.size===spec.size&&o?.customMetadata?.sha256===spec.hash}catch{}
  try{const r=await env.APP_MONITOR_AUTH.fetch(new Request(AUTH_URL,{headers:{Origin:ORIGIN},redirect:"manual",cache:"no-store"}));auth=r.status===401}catch{}
  return Response.json({ok:privateStorage&&auth,build:path==="/health-v312"?"tang-generator-v312-preview":"tang-generator-v311-preview",privateStorage,auth,ready},{status:privateStorage&&auth?200:503,headers:h});
 }
 if(path==="/import/github")return importGithub(request,env,h);
 if(path==="/import/v312")return importGithub(request,env,h,V312);
 if(Object.hasOwn(MEDIA_SOURCE,path))return importSavedImages(request,env,h,path);
 const transcript=/^\/(import\/)?transcripts\/([a-f0-9]{64})$/.exec(path);
 const bundle=transcript&&{hash:transcript[2],object:"tang-transcripts/v1/"+transcript[2]+".gz",filename:"captions.json.gz",verify:verifyTranscriptImport};
 if(transcript?.[1]){
   const size=Number(request.headers.get("Content-Length"));
   if(!Number.isSafeInteger(size)||size<1||size>24000000)return reply(400,"Invalid archive length",h);
   return importGithub(request,env,h,{...bundle,size});
 }
 if(!bundle&&path!=="/generator"&&path!=="/generator-v312")return reply(404,"Not found",h);
 const spec=bundle||(path==="/generator-v312"?V312:V311);
 if(request.method==="OPTIONS"){
  if(origin!==ORIGIN)return reply(403,"Origin denied",h);
  return new Response(null,{status:204,headers:{...h,"Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"X-App-Monitor-Session, Content-Type","Access-Control-Max-Age":"600"}});
 }
 if(request.method!=="GET")return reply(405,"Method not allowed",h);
 if(!await authorize(request,env.APP_MONITOR_AUTH))return reply(401,"Administrator passkey required",h);
 if(!env.RESOURCE_BUCKET)return reply(503,"Private archive storage not configured",h);
 try{
  if(request.method==="GET"){
   const o=await env.RESOURCE_BUCKET.get(spec.object);
   if(!o)return reply(404,"Original snapshot not uploaded yet",h);
   if((!bundle&&o.size!==spec.size)||o.customMetadata?.sha256!==spec.hash||!o.body){await o.body?.cancel();return reply(503,"Archive integrity metadata mismatch",h)}
   return new Response(o.body,{headers:{...h,"Content-Type":"application/octet-stream","Content-Length":String(o.size),"Content-Disposition":"attachment; filename=\""+spec.filename+"\"","Content-Security-Policy":"default-src 'none'; sandbox"}});
  }
 }catch{return reply(503,"Private storage unavailable",h)}
}
export default {fetch:handle};
