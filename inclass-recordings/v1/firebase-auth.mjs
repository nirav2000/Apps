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
export async function verify(request,project){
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
