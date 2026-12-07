import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import http from "node:http";
import { readFile } from "node:fs/promises";
const mod=await readFile(new URL("./index.mjs",import.meta.url));
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+Xf2kAAAAASUVORK5CYII=","base64");
const pdf=Buffer.from("%PDF-1.4\n% synthetic test bytes\n");
const archive=Buffer.concat([Buffer.from("fixture"),png,pdf]);
const v="a".repeat(64),v2="b".repeat(64);
let current=v;
const counts={};
const server=http.createServer((req,res)=>{
  const p=req.url;
  if(p==="/"){res.setHeader("Content-Type","text/html");return res.end('<div id="image"></div><div id="pdf"></div><div style="height:200vh"></div><div id="lazy"></div>')}
  if(p==="/index.mjs"){res.setHeader("Content-Type","text/javascript");return res.end(mod)}
  if(!p.startsWith("/resources/v1/")){res.statusCode=404;return res.end()}
  if(req.headers.authorization!=="Bearer fixture"){res.statusCode=401;return res.end()}
  counts[p]=(counts[p]||0)+1;
  const path=p.split("/"),collection=path[3],version=path[4],action=path[5],file=path[6];
  const index={schema:1,collection,version,archiveSize:archive.length,entries:{"a.png":{offset:7,length:png.length,type:"image/png"},"b.pdf":{offset:7+png.length,length:pdf.length,type:"application/pdf"}}};
  if(version==="latest"){res.setHeader("Content-Type","application/json");return res.end(JSON.stringify({schema:1,collection,version:current}))}
  if(action==="index"){res.setHeader("Content-Type","application/json");return res.end(JSON.stringify(index))}
  if(action==="archive"){res.setHeader("Content-Type","application/zip");return res.end(archive)}
  if(action==="file"&&file==="a.png"){res.setHeader("Content-Type","image/png");return res.end(png)}
  if(action==="file"&&file==="b.pdf"){res.setHeader("Content-Type","application/pdf");return res.end(pdf)}
  res.statusCode=404;res.end();
});
test("real Chromium: on-demand viewer, memory cache, lazy loading, preload, offline ZIP, pinning and account isolation",async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));const root="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();
    await page.goto(root);
    const result=await page.evaluate(async ({v,v2})=>{
      const {createResourceStorage}=await import("/index.mjs");
      let authorized=true;
      const opts={baseUrl:location.origin+"/resources/v1/",sessionKey:"fixture-owner",getToken:()=>authorized?"fixture":null,offlineEnabled:true,canReadOffline:()=>authorized,maxOfflineBytes:10000};
      const client=createResourceStorage(opts);
      const c="fixture";const version=await client.latest(c);
      const index=await client.getIndex(c,version);
      const start=performance.now();const first=await client.getFile(c,version,"a.png");const firstMs=performance.now()-start;
      const againStart=performance.now();await client.getFile(c,version,"a.png");const cachedMs=performance.now()-againStart;
      client.mount(document.querySelector("#image"),c,version,"a.png",{lazy:false});
      client.mount(document.querySelector("#lazy"),c,version,"b.pdf",{lazy:true});
      await new Promise(r=>setTimeout(r,100));
      const lazyDeferred=!document.querySelector("#lazy iframe");
      const preloaded=await client.preload([{collection:c,version,path:"b.pdf"}]);
      client.mount(document.querySelector("#pdf"),c,version,"b.pdf",{lazy:false});
      await new Promise(r=>setTimeout(r,100));
      const viewer=!!document.querySelector("#image img")&&!!document.querySelector("#pdf iframe");
      await client.downloadArchive(c,version,{keepOffline:true});
      await client.getIndex(c,version); // must not unpin index.
      await client.close(); // navigation keeps opted-in device data.
      const next=createResourceStorage(opts);
      const offlineVersion=await next.latest(c,{offline:true});
      const offlinePdf=await next.getFile(c,offlineVersion,"b.pdf",{offline:true});
      const other=createResourceStorage({...opts,sessionKey:"another-account"});
      let isolated=false;try{await other.latest(c,{offline:true})}catch{isolated=true}
      authorized=false;let denied=false;try{await next.getFile(c,v,"a.png",{offline:true})}catch{denied=true}
      authorized=true;await next.clearLocal();
      const after=createResourceStorage(opts);let cleared=false;try{await after.latest(c,{offline:true})}catch{cleared=true}
      await after.clearLocal();await other.clearLocal();
      return {version,entries:Object.keys(index.entries).length,size:first.size,lazyDeferred,viewer,preloaded:preloaded[0]?.ok,offlineVersion,offlinePdf:await offlinePdf.text(),isolated,denied,cleared,firstMs,cachedMs};
    },{v,v2});
    assert.equal(result.version,v);assert.equal(result.entries,2);assert.equal(result.size,png.length);
    for(const k of ["lazyDeferred","viewer","preloaded","isolated","denied","cleared"])assert.equal(result[k],true,k);
    assert.equal(result.offlineVersion,v);assert.equal(result.offlinePdf,pdf.toString());
    assert.equal(counts["/resources/v1/fixture/"+v+"/file/a.png"],1);
    assert.equal(counts["/resources/v1/fixture/"+v+"/file/b.pdf"],1);
    assert.equal(counts["/resources/v1/fixture/"+v+"/archive"],1);
    console.log("Synthetic local latency (not live network): first resource",result.firstMs.toFixed(1),"ms; cached",result.cachedMs.toFixed(1),"ms");
  }finally{await browser.close();await new Promise(r=>server.close(r))}
});
