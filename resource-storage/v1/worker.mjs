// Optional standalone Worker, for Firebase-backed private applications.
// App-specific collection allowlists remain server-side. Use the shared handler
// inside an existing trusted passkey Worker instead when that is the auth authority.
import { createResourceHandler } from "./handler.mjs";
import { decodeProtectedHeader, importX509, jwtVerify } from "jose";
let certs, expires=0, refresh;
const certURL="https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
async function certSet(){
  if(certs&&Date.now()<expires)return certs;
  if(!refresh)refresh=(async()=>{
    const r=await fetch(certURL);
    if(!r.ok)throw Error("Signing keys unavailable");
    const data=await r.json();
    const max=Number(/max-age=(\d+)/.exec(r.headers.get("cache-control")||"")?.[1]||0);
    certs=data;expires=Date.now()+Math.min(max,3600)*1000;return data;
  })().finally(()=>{refresh=null});
  return refresh;
}
async function verify(request,project){
  if(!project)throw Error("Missing Firebase project");
  const token=/^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get("Authorization")||"")?.[1];
  if(!token||token.length>8192)throw Error("Missing or invalid token");
  const {alg,kid}=decodeProtectedHeader(token);
  if(alg!=="RS256"||typeof kid!=="string")throw Error("Invalid token header");
  const keys=await certSet();
  if(!Object.prototype.hasOwnProperty.call(keys,kid))throw Error("Unknown signing key");
  const key=await importX509(keys[kid],"RS256");
  const {payload}=await jwtVerify(token,key,{algorithms:["RS256"],issuer:"https://securetoken.google.com/"+project,
    audience:project,requiredClaims:["exp","iat","sub","auth_time"]});
  const now=Math.floor(Date.now()/1000);
  if(payload.aud!==project||typeof payload.sub!=="string"||!payload.sub||payload.sub.length>128||
    !Number.isFinite(payload.iat)||payload.iat>now||!Number.isFinite(payload.auth_time)||payload.auth_time>now||
    payload.firebase?.sign_in_provider==="anonymous")throw Error("Invalid identity");
  return payload.sub;
}
export default {
  async fetch(request,env){
    let policy,origins;
    try{
      policy=JSON.parse(env.COLLECTION_ACL||"{}");origins=JSON.parse(env.ALLOWED_ORIGINS||"[]");
      if(!env.RESOURCE_BUCKET||!Array.isArray(origins)||!policy||typeof policy!=="object")throw Error();
    }catch{return new Response("Resource storage not configured",{status:503})}
    const handler=createResourceHandler({bucket:env.RESOURCE_BUCKET,allowedOrigins:origins,
      authorize:async(req,c)=>{
        const uid=await verify(req,env.FIREBASE_PROJECT_ID);
        return Object.prototype.hasOwnProperty.call(policy,c)&&Array.isArray(policy[c])&&policy[c].includes(uid);
      }});
    return handler(request);
  }
};
