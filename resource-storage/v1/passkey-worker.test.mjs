import test from "node:test";
import assert from "node:assert/strict";
import worker from "./passkey-worker.mjs";
const root="https://example.test/resources/v1/";
const token="x".repeat(64);
const expiry=new Date(Date.now()+60000).toISOString();
const pointer={schema:1,collection:"tang-grade-4",version:"a".repeat(64)};
function env(reply){
  const calls={storage:0,auth:0};
  return {calls,OWNER_PASSKEY_COLLECTIONS:'["tang-grade-4"]',
    RESOURCE_BUCKET:{async get(){calls.storage++;return {size:200,json:async()=>pointer}},async head(){return null}},
    APP_MONITOR_AUTH:{async fetch(r){calls.auth++;assert.equal(new URL(r.url).pathname,"/app-monitor/auth/session");assert.equal(r.headers.get("Origin"),"https://nirav2000.github.io");
      if(!r.headers.has("X-App-Monitor-Session"))return new Response(null,{status:401});
      assert.equal(r.headers.get("X-App-Monitor-Session"),token);return Response.json(reply)}}};
}
const request=(collection="tang-grade-4",auth=token)=>new Request(root+collection+"/latest",{headers:auth?{Authorization:"Bearer "+auth}:{}});
test("valid owner passkey may read the explicitly allowed collection",async()=>{
  const e=env({ok:true,method:"passkey",expiresAt:expiry});
  const r=await worker.fetch(request(),e);assert.equal(r.status,200);assert.deepEqual(await r.json(),pointer);assert.equal(e.calls.storage,1);
});
test("missing, recovery-only, expired, malformed and unapproved sessions cannot read R2",async()=>{
  for(const data of [{ok:true,method:"recovery",expiresAt:expiry},{ok:true,method:"passkey",expiresAt:"2000-01-01T00:00:00Z"},{ok:true,method:"passkey",expiresAt:"invalid"}]){
    const e=env(data);assert.equal((await worker.fetch(request(),e)).status,401);assert.equal(e.calls.storage,0);
  }
  const e=env({ok:true,method:"passkey",expiresAt:expiry});
  assert.equal((await worker.fetch(request("tang-grade-4",null),e)).status,401);
  assert.equal((await worker.fetch(request("other-app"),e)).status,403);assert.equal(e.calls.storage,0);
});
test("public health proves only private binding availability",async()=>{
  const e=env({});const r=await worker.fetch(new Request("https://example.test/health"),e);
  assert.equal(r.status,200);assert.equal((await r.json()).ok,true);
});
