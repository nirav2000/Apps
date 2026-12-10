import test from "node:test";
import assert from "node:assert/strict";
import {handleResourcePublish,validatePublicationIndex,isDownloaderCollection} from "./publish-handler.mjs";
const v="a".repeat(64),c="rd-tang-math-puzzles-2026",base="https://example.test/resource-publish/v1/"+c+"/"+v+"/";
const O="https://nirav2000.github.io";
const index={schema:1,collection:c,version:v,archiveSize:100,entries:{"test.pdf":{offset:10,length:50,type:"application/pdf"}}};
test("only the dedicated namespace and safe index ranges are accepted",()=>{
 assert.equal(isDownloaderCollection("tang-grade-4"),false);assert.equal(validatePublicationIndex(index,c,v),true);
 assert.equal(validatePublicationIndex({...index,entries:{"../a":{offset:0,length:1,type:"application/pdf"}}},c,v),false);
 assert.equal(validatePublicationIndex({...index,entries:{"a.pdf":{offset:95,length:10,type:"application/pdf"}}},c,v),false);
});
test("anonymous, wrong origin and other collections are rejected before R2 writes",async()=>{
 let calls=0;const env={RESOURCE_BUCKET:{createMultipartUpload(){calls++;throw Error("unexpected")}}};
 const request=(url,origin)=>new Request(url,{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify({archiveSize:100})});
 assert.equal((await handleResourcePublish(request(base+"begin",O),env,async()=>{throw Error()})).status,401);
 assert.equal((await handleResourcePublish(request(base+"begin","https://evil.test"),env,async()=>true)).status,403);
 assert.equal((await handleResourcePublish(request(base.replace(c,"tang-grade-4")+"begin",O),env,async()=>true)).status,404);
 assert.equal(calls,0);
});
test("authorized begin allocates a unique staging key, not an existing resource key",async()=>{
 let key;const env={RESOURCE_BUCKET:{async createMultipartUpload(k){key=k;return {uploadId:"mock-id"}}}};
 const r=await handleResourcePublish(new Request(base+"begin",{method:"POST",headers:{Origin:O,"Content-Type":"application/json"},body:JSON.stringify({archiveSize:100})}),env,async()=>true);
 assert.equal(r.status,200);const data=await r.json();assert.equal(data.uploadId,"mock-id");
 assert.equal(key,"resource-storage-staging/"+c+"/"+v+"/"+data.id+"/archive.zip");
});
