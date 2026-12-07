import test from 'node:test';
import assert from 'node:assert/strict';
import {handleTangPrivateRoute as route} from '../tang-private-data.js';
const pass={ok:true,record:{method:'passkey'}};
const env={BIZ_CATALOG_GITHUB_TOKEN:'synthetic-test-only',APP_MONITOR_DATA:{list:async()=>({objects:[]}),put:async()=>{throw Error('Unexpected write')}}};
const call=(path,session=pass,opts={},fetcher=async()=>{throw Error('Unexpected upstream read')},e=env)=>{
 const u=new URL('https://example.test/app-monitor/tang/'+path);
 return route(new Request(u,opts),e,{},u,session,fetcher);
};
test('every route requires a verified passkey',async()=>{
 for(const p of ['curriculum','videos','files','files/Tang-Math-Grade-K.zip']){
  assert.equal((await call(p,null)).status,401);
  assert.equal((await call(p,{ok:true,record:{method:'recovery'}})).status,403);
 }
});
test('fixed paths only, no arbitrary R2 or repository file access',async()=>{
 for(const p of ['../../private-data','files/%2e%2e%2fsecret','files/other.pdf','curriculum.json','videos/anything'])assert.equal((await call(p)).status,404);
 assert.equal((await call('curriculum',pass,{method:'POST'})).status,405);
});
const base64File=(text,extra={})=>({type:'file',encoding:'base64',size:Buffer.byteLength(text),content:Buffer.from(text).toString('base64'),...extra});
test('video catalogue reads JSON from the fixed private GitHub endpoint',async()=>{
 const sample='Title,Tang URL,Player URL\nExample,a,b';
 const r=await call('videos',pass,{},async(url,opts)=>{
  assert.equal(url,'https://api.github.com/repos/nirav2000/Biz/contents/ideas/tang-math/private-data/video-catalogue.csv?ref=main');
  assert.equal(opts.headers.Authorization,'Bearer synthetic-test-only');
  assert.equal(opts.headers.Accept,'application/vnd.github.object+json');
  assert.equal(opts.redirect,'manual');
  return Response.json(base64File(sample));
 });
 assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control'),/no-store/);assert.equal(await r.text(),sample);
});
test('large curriculum resolves the immutable blob without following redirects',async()=>{
 const data=JSON.stringify({schema:'tang-private-curriculum-v1',grades:Array.from({length:6},()=>({units:[{lessons:Array.from({length:135},()=>({title:'x'.repeat(1500)}))}]}))});
 assert.ok(Buffer.byteLength(data)>1024*1024);
 const sha='a'.repeat(40);let calls=0;
 const r=await call('curriculum',pass,{},async(url,opts)=>{
  assert.equal(opts.redirect,'manual');assert.equal(opts.headers.Authorization,'Bearer synthetic-test-only');calls++;
  if(calls===1){assert.match(url,/\/contents\/ideas\/tang-math\/private-data\/curriculum\.json\?ref=main$/);return Response.json({type:'file',encoding:'none',content:'',size:Buffer.byteLength(data),sha});}
  assert.equal(url,'https://api.github.com/repos/nirav2000/Biz/git/blobs/'+sha);
  return Response.json(base64File(data,{sha}));
 });
 assert.equal(calls,2);assert.equal(r.status,200);assert.equal(await r.text(),data);
});
test('catalogue never follows redirects or exposes upstream response data',async()=>{
 const r=await call('videos',pass,{},async()=>new Response('private response',{status:302,headers:{Location:'https://untrusted.invalid/secret'}}));
 assert.equal(r.status,503);assert.match((await r.json()).error,/HTTP 302/);
 const failed=await call('videos',pass,{},async()=>{throw Error('private exception')});
 assert.equal(failed.status,503);assert.equal((await failed.json()).error,'Private catalogue connection failed');
});
test('invalid size, encoding and contents fail closed',async()=>{
 for(const payload of [base64File('Title,Tang URL,Player URL',{size:1}),base64File('Title,Tang URL,Player URL',{encoding:'none',content:'',sha:'https://untrusted.invalid'}),base64File('incorrect CSV')]){
  const r=await call('videos',pass,{},async()=>Response.json(payload));assert.equal(r.status,503);
 }
});
test('no credentials or upstream failures fail closed',async()=>{
 assert.equal((await call('curriculum',pass,{},undefined,{})).status,503);
 assert.equal((await call('videos',pass,{},async()=>new Response('secret upstream message',{status:500}))).status,503);
});
test('invalid file uploads rejected, valid originals go to private fixed prefix',async()=>{
 const path='files/Tang-Math-Grade-K.zip';
 assert.equal((await call(path,pass,{method:'PUT',body:'hello',headers:{'Content-Length':'5'}})).status,415);
 assert.equal((await call(path,pass,{method:'PUT',body:'hello',headers:{'Content-Length':'100000000'}})).status,413);
 const bytes=new Uint8Array([80,75,3,4,0]);let stored;
 const e={APP_MONITOR_DATA:{put:async(k,b)=>{stored={k,bytes:b.byteLength}}}};
 assert.equal((await call(path,pass,{method:'PUT',body:bytes,headers:{'Content-Length':'5'}},undefined,e)).status,200);
 assert.equal(stored.k,'_app-monitor/v2/private/tang/files/Tang-Math-Grade-K.zip');assert.equal(stored.bytes,5);
});