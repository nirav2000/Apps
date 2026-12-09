import test from 'node:test';
import assert from 'node:assert/strict';
import {handle,SIZE,HASH,ORIGIN,V312} from './worker.mjs';
const token='a'.repeat(48), root='https://example.invalid';
const session={fetch:async r=>{assert.equal(r.headers.get('X-App-Monitor-Session'),token);return Response.json({ok:true,method:'passkey',expiresAt:new Date(Date.now()+60000).toISOString()})}};
let reads=0;
const env={APP_MONITOR_AUTH:session,RESOURCE_BUCKET:{get:async()=>{reads++;return {size:SIZE,customMetadata:{sha256:HASH},body:new Uint8Array([1,2,3])}},head:async()=>({size:SIZE,customMetadata:{sha256:HASH}})}};
const call=(path,opts={},e=env)=>handle(new Request(root+path,opts),e);
test('anonymous, recovery and unapproved origin never read R2',async()=>{
 reads=0;
 assert.equal((await call('/generator')).status,401);
 assert.equal((await call('/generator',{headers:{Origin:'https://evil.invalid','X-App-Monitor-Session':token}})).status,403);
 assert.equal((await call('/generator',{headers:{'X-App-Monitor-Session':token}},{...env,APP_MONITOR_AUTH:{fetch:async()=>Response.json({ok:true,method:'recovery',expiresAt:new Date(Date.now()+60000).toISOString()})}})).status,401);
 assert.equal(reads,0);
});
test('passkey receives only fixed binary artifact, never executable HTML',async()=>{
 const r=await call('/generator',{headers:{Origin:ORIGIN,'X-App-Monitor-Session':token}});
 assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'application/octet-stream');
 assert.match(r.headers.get('Content-Security-Policy'),/sandbox/);
 assert.match(r.headers.get('Cache-Control'),/no-store/);
 assert.equal(r.headers.get('Access-Control-Allow-Origin'),ORIGIN);
});
test('wrong paths, public writes and unauthenticated CI import denied',async()=>{
 assert.equal((await call('/other',{headers:{'X-App-Monitor-Session':token}})).status,404);
 assert.equal((await call('/generator',{method:'PUT',body:'bad',headers:{'X-App-Monitor-Session':token}})).status,405);
 assert.equal((await call('/import/github',{method:'PUT',body:'bad',headers:{'Content-Type':'application/octet-stream'}})).status,401);
 assert.equal((await call('/import/github',{method:'PUT',body:'bad',headers:{Origin:ORIGIN,'Content-Type':'application/octet-stream'}})).status,403);
});
test('missing or inconsistent object fails closed',async()=>{
 for(const [obj,status] of [[null,404],[{size:1,customMetadata:{sha256:HASH}},503]]){
 const r=await call('/generator',{headers:{'X-App-Monitor-Session':token}},{...env,RESOURCE_BUCKET:{get:async()=>obj}});
 assert.equal(r.status,status);
 }
});

test("v312 retains fixed private delivery and independent import route",async()=>{reads=0;assert.equal((await call("/generator-v312")).status,401);assert.equal((await call("/import/v312",{method:"PUT",body:"bad"})).status,401);assert.equal(reads,0);const e={...env,RESOURCE_BUCKET:{get:async k=>{assert.equal(k,V312.object);return {size:V312.size,customMetadata:{sha256:V312.hash},body:new Uint8Array([1])}}}};const r=await call("/generator-v312",{headers:{Origin:ORIGIN,"X-App-Monitor-Session":token}},e);assert.equal(r.status,200);assert.equal(r.headers.get("Content-Length"),String(V312.size));assert.match(r.headers.get("Content-Disposition"),/v312/);});
