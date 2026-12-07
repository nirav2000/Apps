import test from "node:test";
import assert from "node:assert/strict";
import {handle,ORIGIN,SIZE,HASH} from "./worker.mjs";
const token="a".repeat(64);
const env=(method="passkey",expiry=new Date(Date.now()+60000).toISOString())=>{
 let reads=0,writes=0,authCalls=0;
 return {get reads(){return reads},get writes(){return writes},get authCalls(){return authCalls},
 APP_MONITOR_AUTH:{fetch:async req=>{authCalls++;assert.equal(req.headers.get("X-App-Monitor-Session"),token);return Response.json({ok:true,method,expiresAt:expiry})}},
 ARCHIVE:{get:async()=>{reads++;return null},head:async()=>null,put:async()=>{writes++}}};
};
const req=(method="GET",t=token,origin=ORIGIN,body)=>new Request("https://ofs-private-archive.example/snapshot",{method,headers:{Origin:origin,"X-App-Monitor-Session":t,"Content-Type":"application/json"},...(body!==undefined?{body,duplex:"half"}:{})});
test("denies missing passkey and recovery before storage",async()=>{const a=env();assert.equal((await handle(req("GET",""),a)).status,401);assert.equal(a.reads,0);const b=env("recovery");assert.equal((await handle(req(),b)).status,401);assert.equal(b.reads,0)});
test("denies expired session and foreign origin",async()=>{const a=env("passkey","2000-01-01T00:00:00Z");assert.equal((await handle(req(),a)).status,401);assert.equal(a.reads,0);const b=env();assert.equal((await handle(req("GET",token,"https://elsewhere.example"),b)).status,403);assert.equal(b.authCalls,0)});
test("owner can check snapshot; missing file is private",async()=>{const a=env();const r=await handle(req(),a);assert.equal(r.status,404);assert.equal(a.reads,1);assert.equal(r.headers.get("Cache-Control"),"private, no-store, max-age=0");assert.equal(r.headers.get("Access-Control-Allow-Origin"),ORIGIN)});
test("invalid upload rejected without write",async()=>{const a=env();assert.equal((await handle(req("PUT",token,ORIGIN,"{}"),a)).status,400);assert.equal(a.writes,0)});
test("correct metadata required before serving",async()=>{const a=env();a.ARCHIVE.get=async()=>({size:SIZE,customMetadata:{sha256:"wrong"},body:new ReadableStream({start(c){c.close()}})});assert.equal((await handle(req(),a)).status,503);a.ARCHIVE.get=async()=>({size:SIZE,customMetadata:{sha256:HASH},body:new ReadableStream({start(c){c.enqueue(new Uint8Array([1]));c.close()}})});const r=await handle(req(),a);assert.equal(r.status,200);assert.equal(r.headers.get("Content-Length"),String(SIZE))});


test("unrecognised routes cannot read or write",async()=>{const a=env();assert.equal((await handle(new Request("https://ofs.example/other"),a)).status,404);assert.equal(a.reads,0);assert.equal(a.writes,0)});

test("assessments use separate fixed private object and deny unauthenticated access",async()=>{const u="https://ofs.example/assessments",a=env();assert.equal((await handle(new Request(u),a)).status,401);assert.equal(a.reads,0);const b=env();let key="";b.ARCHIVE.get=async k=>{key=k;return null};assert.equal((await handle(new Request(u,{headers:{Origin:ORIGIN,"X-App-Monitor-Session":token}}),b)).status,404);assert.match(key,/^ofs\/assessments\//);assert.equal((await handle(new Request(u,{method:"PUT",headers:{Origin:ORIGIN,"X-App-Monitor-Session":token,"Content-Type":"application/json"},body:"{}"}),b)).status,400);assert.equal(b.writes,0);});

test("both approved assessment fingerprints are full SHA-256 digests",async()=>{const {ASSESS_HASH,LEGACY_ASSESS_HASH}=await import("./worker.mjs");assert.match(ASSESS_HASH,/^[a-f0-9]{64}$/);assert.match(LEGACY_ASSESS_HASH,/^[a-f0-9]{64}$/);const keys=[],a=env();a.ARCHIVE.get=async k=>{keys.push(k);return null};const req=new Request("https://ofs.example/assessments",{headers:{Origin:ORIGIN,"X-App-Monitor-Session":token}});assert.equal((await handle(req,a)).status,404);assert.equal(keys.length,7);assert.ok(keys[0].includes("f2c751a3eac93437aa8b4cee2fda12c9b0d9c4142148f7f367c270cd0ab05ad7"));assert.ok(keys[1].includes("7481edaacd4bae69314a300b1a5450e4fd4604cd765b04ee3d06b42b14aa92f2"));assert.ok(keys[2].includes("3fb8d63606c632d736bb504cb5f5268b7ecb7eb79669cb95fabd2cff95a87184"));assert.ok(keys[3].includes("4fe44e87d1d4bfdc61249dde21075748c526e9f263b82d9781ab4cffd471824f"));assert.match(keys[4],/0a478645c4e074d6512a66a9978ccca50c2d8b531f09bd62db5e7b2c8c9762fd/);assert.ok(keys[5].includes(ASSESS_HASH));assert.ok(keys[6].includes(LEGACY_ASSESS_HASH));});

test("GitHub import is write-only, denies anonymous and browser-origin requests before storage",async()=>{const a=env(),u="https://ofs.example/import/github";assert.equal((await handle(new Request(u),a)).status,405);assert.equal((await handle(new Request(u,{method:"PUT",headers:{"Content-Type":"application/json"},body:"{}"}),a)).status,401);assert.equal((await handle(new Request(u,{method:"PUT",headers:{Origin:ORIGIN,"Content-Type":"application/json"},body:"{}"}),a)).status,403);assert.equal(a.reads,0);assert.equal(a.writes,0);assert.equal(a.authCalls,0);});
