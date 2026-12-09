import {createRemoteJWKSet,jwtVerify} from "jose";
export const IMPORT_AUDIENCE="https://tang-generator-v311-private.nirav2000-github.workers.dev/import/github";
const ISSUER="https://token.actions.githubusercontent.com";
const JWKS=createRemoteJWKSet(new URL(ISSUER+"/.well-known/jwks"),{timeoutDuration:5000});
const REPO="nirav2000/Biz",REPO_ID="1438232824",OWNER_ID="11192953",REF="refs/heads/main";
const WORKFLOW=REPO+"/.github/workflows/import-tang-v311.yml@"+REF;
const SUBJECTS=new Set(["repo:"+REPO+":ref:"+REF,"repo:nirav2000@"+OWNER_ID+"/Biz@"+REPO_ID+":ref:"+REF]);
// Only the fixed private-repository workflow may write the hash-pinned archive.
// These credentials never authorize GET /snapshot or other App Monitor routes.
async function verifyToken(token,keyResolver,audience,workflow){
 if(typeof token!=="string"||token.length>16000||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return false;
 try{
  const {payload:p}=await jwtVerify(token,keyResolver,{issuer:ISSUER,audience,algorithms:["RS256"],requiredClaims:["exp","iat","nbf","sub"],maxTokenAge:"10m",clockTolerance:5});
  return SUBJECTS.has(p.sub)&&p.repository===REPO&&String(p.repository_id)===REPO_ID&&String(p.repository_owner_id)===OWNER_ID&&p.repository_visibility==="private"&&p.ref===REF&&p.workflow_ref===workflow&&["push","workflow_dispatch"].includes(p.event_name)&&p.runner_environment==="github-hosted";
 }catch{return false}
}

export function verifyImportToken(token,keyResolver=JWKS){return verifyToken(token,keyResolver,IMPORT_AUDIENCE,WORKFLOW)}
export function verifyV312ImportToken(token,keyResolver=JWKS){return verifyToken(token,keyResolver,"https://tang-generator-v311-private.nirav2000-github.workers.dev/import/v312",REPO+"/.github/workflows/tang-practice-v312.yml@"+REF)}
