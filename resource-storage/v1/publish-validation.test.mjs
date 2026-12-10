import {test} from "node:test";import assert from "node:assert/strict";import "./publish-validation.js";
const {checkSelection}=globalThis.ResourcePublishValidation;
const file={name:"full.zip",size:152228438};
const i={schema:1,collection:"rd-fixture-games",version:"a".repeat(64),archiveSize:file.size,entries:{"sample.html":{offset:100,length:20,type:"application/octet-stream"}}};
test("accept valid selection; identify wrong archive and expected bytes",()=>{assert.equal(checkSelection(file,i),i);assert.throws(()=>checkSelection({...file,name:"capture.zip",size:150000000},i),/capture\.zip \(150,000,000 bytes\)[\s\S]*152,228,438 bytes/);assert.throws(()=>checkSelection(file,{...i,archiveSize:1970000}),/Index expects: 1,970,000 bytes/)});
test("fail closed for missing or invalid metadata",()=>{for(const x of [null,{...i,schema:2},{...i,collection:"private"},{...i,version:"bad"},{...i,archiveSize:String(file.size)},{...i,entries:[]}])assert.throws(()=>checkSelection(file,x));assert.throws(()=>checkSelection(null,i));assert.throws(()=>checkSelection({...file,size:0},i));assert.throws(()=>checkSelection({...file,size:1024**3+1},i))});
