import test from "node:test";
import assert from "node:assert/strict";
import {createResourceHandler,parseRange} from "./handler.mjs";
const version="a".repeat(64), base="resource-storage/demo/"+version+"/";
const bytes=new TextEncoder().encode("0123456789helloPDF0123456789");
const index={schema:1,collection:"demo",version,archiveSize:bytes.length,entries:{"a.pdf":{offset:10,length:8,type:"application/pdf"}}};
const calls=[];
const bucket={
  async get(key,options){
    calls.push([key,options]);
    if(key===base+"index.json")return {size:JSON.stringify(index).length,json:async()=>index};
    if(key==="resource-storage/demo/latest.json")return {size:100,json:async()=>({schema:1,collection:"demo",version})};
    if(key!==base+"archive.zip")return null;
    const range=options.range;
    return {size:bytes.length,customMetadata:{sha256:version},range,body:bytes.slice(range.offset,range.offset+range.length)};
  },
  async head(){return {size:bytes.length,customMetadata:{sha256:version}}}
};
const handle=createResourceHandler({bucket,authorize:async(r,c)=>r.headers.get("Authorization")==="Bearer test"&&c==="demo",allowedOrigins:["https://example.test"]});
const req=(path,headers={},method="GET")=>new Request("https://worker.test/resources/v1/"+path,{method,headers});
test("authorization happens before object reads",async()=>{
  const n=calls.length;
  assert.equal((await handle(req("demo/"+version+"/file/a.pdf"))).status,403);
  assert.equal(calls.length,n);
  assert.equal((await handle(req("demo/"+version+"/file/a.pdf",{Origin:"https://bad.test",Authorization:"Bearer test"}))).status,403);
});
test("byte ranges, full files and archive are correct",async()=>{
  const auth={Authorization:"Bearer test"};
  let r=await handle(req("demo/"+version+"/file/a.pdf",auth));assert.equal(r.status,200);assert.equal(await r.text(),"helloPDF");
  assert.deepEqual(calls.at(-1)[1].range,{offset:10,length:8});
  r=await handle(req("demo/"+version+"/file/a.pdf",{...auth,Range:"bytes=2-4"}));assert.equal(r.status,206);assert.equal(r.headers.get("Content-Range"),"bytes 2-4/8");assert.equal(await r.text(),"llo");
  r=await handle(req("demo/"+version+"/file/a.pdf",{...auth,Range:"bytes=100-"}));assert.equal(r.status,416);
  r=await handle(req("demo/"+version+"/file/a.pdf",auth,"HEAD"));assert.equal(r.headers.get("Content-Length"),"8");assert.equal(await r.text(),"");
  r=await handle(req("demo/"+version+"/archive",auth));assert.deepEqual(new Uint8Array(await r.arrayBuffer()),bytes);
  assert.equal((await handle(req("demo/"+version+"/file/missing.pdf",auth))).status,404);
});
test("range parser",()=>{
  assert.deepEqual(parseRange("bytes=-2",8),{start:6,length:2,partial:true});
  assert.equal(parseRange("bytes=0-1,3-5",8),null);
  assert.equal(parseRange("bytes=-0",8),null);
});
