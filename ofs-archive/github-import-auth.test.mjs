import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPair,SignJWT} from "jose";
import {verifyImportToken,IMPORT_AUDIENCE} from "./github-import-auth.mjs";
const keys=await generateKeyPair("RS256");
const other=await generateKeyPair("RS256");
const claims={repository:"nirav2000/Biz",repository_id:"1438232824",repository_owner_id:"11192953",repository_visibility:"private",ref:"refs/heads/main",workflow_ref:"nirav2000/Biz/.github/workflows/import-ofs-assessment.yml@refs/heads/main",event_name:"push",runner_environment:"github-hosted"};
async function sign(over={},opts={}){
 const now=Math.floor(Date.now()/1000);
 return new SignJWT({...claims,...over}).setProtectedHeader({alg:"RS256"}).setIssuer(opts.issuer||"https://token.actions.githubusercontent.com").setAudience(opts.audience||IMPORT_AUDIENCE).setSubject(opts.subject||"repo:nirav2000/Biz:ref:refs/heads/main").setIssuedAt(now).setNotBefore(now-5).setExpirationTime(opts.exp||now+300).sign(opts.key||keys.privateKey);
}
test("accepts only the exact private workflow identity and both GitHub subject formats",async()=>{
 assert.equal(await verifyImportToken(await sign(),keys.publicKey),true);
 assert.equal(await verifyImportToken(await sign({event_name:"workflow_dispatch"},{subject:"repo:nirav2000@11192953/Biz@1438232824:ref:refs/heads/main"}),keys.publicKey),true);
 for(const bad of [{repository:"nirav2000/Other"},{repository_id:"0"},{repository_owner_id:"0"},{repository_visibility:"public"},{ref:"refs/heads/test"},{workflow_ref:"nirav2000/Biz/.github/workflows/other.yml@refs/heads/main"},{event_name:"pull_request"},{runner_environment:"self-hosted"}])assert.equal(await verifyImportToken(await sign(bad),keys.publicKey),false);
 for(const bad of [{issuer:"https://invalid.example"},{audience:"wrong"},{subject:"wrong"},{exp:Math.floor(Date.now()/1000)-120},{key:other.privateKey}])assert.equal(await verifyImportToken(await sign({},bad),keys.publicKey),false);
 assert.equal(await verifyImportToken("not-a-token",keys.publicKey),false);
});
