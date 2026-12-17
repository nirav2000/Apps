import {verifyImportToken} from "./github-import-auth.mjs";
// Fixed, owner-only snapshot endpoint. Independent of the App Monitor deployment.
export const ORIGIN="https://nirav2000.github.io";
const AUTH_URL="https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor/auth/session";
export const SIZE=3047102,HASH="d4828bf4c7960c1655b89553c742ff298e763315ebf721dfa426187cf48881a5";
const OBJECT="ofs/2026-12-07/"+HASH+".json";
export const ASSESS_SIZE=703311,ASSESS_HASH="f4487a0f42c93f2ea28fc58c8afd835cdb077f46866426cc767c6f95b79d028f";
export const LEGACY_ASSESS_SIZE=702411,LEGACY_ASSESS_HASH="3e264fdfa085d5cd92696055fc9bc28ac7d0119211840a7a5e35cf5e172079c7";
const archives={
 "/snapshot":[{size:SIZE,hash:HASH,object:OBJECT,file:"ofs1-8a9f0-default-rtdb-export.json"}],
 "/assessments":[{size:916562,hash:"f2c751a3eac93437aa8b4cee2fda12c9b0d9c4142148f7f367c270cd0ab05ad7",object:"ofs/assessments/2026-12-07/f2c751a3eac93437aa8b4cee2fda12c9b0d9c4142148f7f367c270cd0ab05ad7.json",file:"OFS-assessments-corrected-Year4-CAT4.json"},{size:915235,hash:"7481edaacd4bae69314a300b1a5450e4fd4604cd765b04ee3d06b42b14aa92f2",object:"ofs/assessments/2026-12-07/7481edaacd4bae69314a300b1a5450e4fd4604cd765b04ee3d06b42b14aa92f2.json",file:"OFS-assessments-with-verified-Sai-CAT4.json"},{size:914775,hash:"3fb8d63606c632d736bb504cb5f5268b7ecb7eb79669cb95fabd2cff95a87184",object:"ofs/assessments/2026-12-07/3fb8d63606c632d736bb504cb5f5268b7ecb7eb79669cb95fabd2cff95a87184.json",file:"OFS-assessments-with-complete-Sai-reports.json"},{size:707667,hash:"4fe44e87d1d4bfdc61249dde21075748c526e9f263b82d9781ab4cffd471824f",object:"ofs/assessments/2026-12-07/4fe44e87d1d4bfdc61249dde21075748c526e9f263b82d9781ab4cffd471824f.json",file:"OFS-assessments-with-reference-evidence.json"},{size:705057,hash:"0a478645c4e074d6512a66a9978ccca50c2d8b531f09bd62db5e7b2c8c9762fd",object:"ofs/assessments/2026-12-07/0a478645c4e074d6512a66a9978ccca50c2d8b531f09bd62db5e7b2c8c9762fd.json",file:"OFS-assessments-with-current-cohort.json"},{size:ASSESS_SIZE,hash:ASSESS_HASH,object:"ofs/assessments/2026-12-07/"+ASSESS_HASH+".json",file:"OFS-assessments-with-Sai-reference.json"},{size:LEGACY_ASSESS_SIZE,hash:LEGACY_ASSESS_HASH,object:"ofs/assessments/2026-12-07/"+LEGACY_ASSESS_HASH+".json",file:"OFS-assessments-deduplicated.json"}]
};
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
  return d?.ok===true&&(d.method==="passkey"||(d.method==="device"&&d.scope==="ofs"&&request.method==="GET"))&&Number.isFinite(expiry)&&expiry>Date.now();
 }catch{return false}
}
async function exactBody(request,choices){
 if(!request.body)throw Error("missing body");
 const max=Math.max(...choices.map(c=>c.size)),declared=request.headers.get("Content-Length");
 if(declared!==null&&!choices.some(c=>c.size===Number(declared)))throw Error("length mismatch");
 const reader=request.body.getReader(),bytes=new Uint8Array(max);let n=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;if(n+value.length>max){await reader.cancel();throw Error("oversize")};bytes.set(value,n);n+=value.length}}finally{reader.releaseLock()}
 if(!choices.some(c=>c.size===n))throw Error("length mismatch");
 const body=bytes.subarray(0,n),digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",body))].map(b=>b.toString(16).padStart(2,"0")).join("");
 const archive=choices.find(c=>c.size===n&&c.hash===digest);if(!archive)throw Error("fingerprint mismatch");
 return {bytes:body,archive};
}
// Write-only import for exactly one immutable, pre-approved archive.
// Existing browser routes still require server-verified App Monitor passkey.
async function importGithub(request,env,h){
 if(request.method!=="PUT")return reply(405,"Method not allowed",h);
 if(request.headers.has("Origin")||new URL(request.url).search)return reply(403,"Server-to-server import only",h);
 const token=/^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get("Authorization")||"")?.[1];
 if(!await verifyImportToken(token))return reply(401,"Import authentication required",h);
 if(!env.ARCHIVE)return reply(503,"Private archive storage not configured",h);
 if(!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type")||""))return reply(415,"JSON required",h);
 const expected=archives["/assessments"].find(a=>a.hash==="f2c751a3eac93437aa8b4cee2fda12c9b0d9c4142148f7f367c270cd0ab05ad7");
 if(!expected)return reply(503,"Approved archive not configured",h);
 try{
  let input;try{input=await exactBody(request,[expected])}catch{return reply(400,"Approved assessment size or SHA-256 does not match",h)}
  if(!await verifyImportToken(token))return reply(401,"Import authentication expired",h);
  const old=await env.ARCHIVE.head(expected.object);
  if(old&&(old.size!==expected.size||old.customMetadata?.sha256!==expected.hash))return reply(409,"Existing archive integrity metadata mismatch",h);
  if(!old)await env.ARCHIVE.put(expected.object,input.bytes,{httpMetadata:{contentType:"application/json"},customMetadata:{sha256:expected.hash}});
  const check=await env.ARCHIVE.get(expected.object);
  if(!check||check.size!==expected.size||check.customMetadata?.sha256!==expected.hash)return reply(503,"Archive read-back failed",h);
  const bytes=await check.arrayBuffer(),hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(b=>b.toString(16).padStart(2,"0")).join("");
  if(bytes.byteLength!==expected.size||hash!==expected.hash)return reply(503,"Archive read-back integrity failed",h);
  return Response.json({ok:true,verified:true,alreadyPresent:!!old,sha256:expected.hash,size:expected.size},{headers:h});
 }catch{return reply(503,"Private import unavailable",h)}
}
export async function handle(request,env){
 const origin=request.headers.get("Origin"),h=headers(origin),path=new URL(request.url).pathname;
 if(origin!==null&&origin!==ORIGIN)return reply(403,"Origin denied",h);
 if(path==="/health"&&request.method==="GET"){
  let privateStorage=false,auth=false;
  try{await env.ARCHIVE.head("ofs/__health__");privateStorage=true}catch{}
  try{const r=await env.APP_MONITOR_AUTH.fetch(new Request(AUTH_URL,{headers:{Origin:ORIGIN},redirect:"manual",cache:"no-store"}));auth=r.status===401}catch{}
  return Response.json({ok:privateStorage&&auth,build:"ofs-archive-v9",privateStorage,auth},{status:privateStorage&&auth?200:503,headers:h});
 }
 if(path==="/import/github")return importGithub(request,env,h);
 const choices=Object.hasOwn(archives,path)?archives[path]:null;
 if(!choices||new URL(request.url).search)return reply(404,"Not found",h);
 if(request.method==="OPTIONS"){
  if(origin!==ORIGIN)return reply(403,"Origin denied",h);
  return new Response(null,{status:204,headers:{...h,"Access-Control-Allow-Methods":"GET, PUT, OPTIONS","Access-Control-Allow-Headers":"X-App-Monitor-Session, Content-Type","Access-Control-Max-Age":"600"}});
 }
 if(!["GET","PUT"].includes(request.method))return reply(405,"Method not allowed",h);
 if(!await authorize(request,env.APP_MONITOR_AUTH))return reply(401,"Administrator passkey required",h);
 if(!env.ARCHIVE)return reply(503,"Private archive storage not configured",h);
 try{
  if(request.method==="GET"){
   let o=null,choice=null;for(const c of choices){o=await env.ARCHIVE.get(c.object);if(o){choice=c;break;}}
   if(!o)return reply(404,"Original snapshot not uploaded yet",h);
   const {size:SIZE,hash:HASH,file}=choice;
   if(o.size!==SIZE||o.customMetadata?.sha256!==HASH||!o.body){await o.body?.cancel();return reply(503,"Archive integrity metadata mismatch",h)}
   return new Response(o.body,{headers:{...h,"Content-Type":"application/json; charset=utf-8","Content-Length":String(SIZE),"Content-Disposition":"attachment; filename=\""+file+"\"","Content-Security-Policy":"default-src 'none'; sandbox"}});
  }
  if(origin!==ORIGIN)return reply(403,"Browser origin required for upload",h);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type")||""))return reply(415,"JSON required",h);
  let input;try{input=await exactBody(request,choices)}catch{return reply(400,"Original snapshot size or SHA-256 does not match",h)}
  const {bytes,archive:{size:SIZE,hash:HASH,object:OBJECT}}=input;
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
