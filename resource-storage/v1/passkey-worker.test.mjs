import test from "node:test";
import assert from "node:assert/strict";
import worker,{verifyPasskeySession} from "./passkey-worker.mjs";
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

const statsURL="https://example.test/tang-video-archive/v1/usage";
const origin="https://nirav2000.github.io";
test("video usage route denies anonymous and recovery sessions before any R2 listing",async()=>{
 for(const reply of [{ok:true,method:"recovery",expiresAt:expiry},{ok:true,method:"passkey",expiresAt:expiry}]){
  const e=env(reply);let reads=0;e.RESOURCE_BUCKET.list=async()=>{reads++;throw Error("unexpected list")};
  const h={Origin:origin};if(reply.method==="recovery")h.Authorization="Bearer "+token;
  assert.equal((await worker.fetch(new Request(statsURL,{headers:h}),e)).status,401);assert.equal(reads,0);
 }
});
test("video usage reports aggregate bytes only, follows pagination, excludes other data",async()=>{
 const e=env({ok:true,method:"passkey",expiresAt:expiry});let calls=0;
 e.RESOURCE_BUCKET.list=async options=>{assert.equal(options.prefix,"tang-video-archive/v1/files/");calls++;
  return calls===1?{objects:[{key:"tang-video-archive/v1/files/a/a.mp4",size:1200000}],truncated:true,cursor:"next"}:{objects:[{key:"tang-video-archive/v1/files/b/b.mp4",size:3000000}],truncated:false};
 };
 e.RESOURCE_BUCKET.get=async k=>{assert.equal(k,"tang-video-archive/v1/approved-queue.json");return {size:200,json:async()=>({schema:1,enabled:true,items:[{id:"a",downloadAuthorized:true,downloadUrl:"https://private.invalid/secret.mp4"},{id:"b",downloadAuthorized:false}]})}};
 const r=await worker.fetch(new Request(statsURL,{headers:{Origin:origin,Authorization:"Bearer "+token}}),e);
 assert.equal(r.status,200);assert.equal(r.headers.get("Access-Control-Allow-Origin"),origin);const d=await r.json();
 assert.equal(d.videoBytes,4200000);assert.equal(d.videoFiles,2);assert.equal(d.videoIds,2);assert.equal(d.complete,true);assert.equal(d.queue.enabled,true);assert.equal(d.queue.approved,1);assert.equal(d.queue.total,2);assert.equal(JSON.stringify(d).includes("private.invalid"),false);
});
test("video usage handles missing queue, CORS, and invalid method",async()=>{
 const e=env({ok:true,method:"passkey",expiresAt:expiry});e.RESOURCE_BUCKET.list=async()=>({objects:[],truncated:false});e.RESOURCE_BUCKET.get=async()=>null;
 assert.equal((await worker.fetch(new Request(statsURL,{method:"OPTIONS",headers:{Origin:origin}}),e)).status,204);
 assert.equal((await worker.fetch(new Request(statsURL,{headers:{Origin:"https://evil.invalid",Authorization:"Bearer "+token}}),e)).status,403);
 assert.equal((await worker.fetch(new Request(statsURL,{method:"POST",headers:{Origin:origin,Authorization:"Bearer "+token}}),e)).status,405);
 const d=await (await worker.fetch(new Request(statsURL,{headers:{Origin:origin,Authorization:"Bearer "+token}}),e)).json();
 assert.equal(d.videoBytes,0);assert.equal(d.queue.present,false);
});

test("Skool cloud scope matches French Stories reader and sync, not generic resource publishers",async()=>{
 const req=new Request(root+"rd-frenchstories-skool-live/latest",{headers:{Authorization:"Bearer dg_"+"x".repeat(64)}})
 const service=scope=>({fetch:async()=>Response.json({ok:true,method:"device",scope,target:"rd-frenchstories-skool-live",expiresAt:expiry})})
 for(const name of ["rd-frenchstories-skool-live","rd-frenchstories-skool-media"]){
  await verifyPasskeySession(req,service("frenchstories-reader"),name)
  await verifyPasskeySession(req,service("frenchstories-sync"),name,true)
  await assert.rejects(verifyPasskeySession(req,service("frenchstories-reader"),name,true))
  await assert.rejects(verifyPasskeySession(req,service("resource-publish"),name,true))
  await assert.rejects(verifyPasskeySession(req,service("activity-dashboard"),name))
 }
})
