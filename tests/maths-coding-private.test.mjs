import test from 'node:test';
import assert from 'node:assert/strict';
import {mathsCodingGuides as route} from '../maths-coding-private.mjs';
const url='https://example.invalid/app-monitor/maths-coding-guides';
const req=(method='GET')=>new Request(url,{method});
const env={BIZ_CATALOG_GITHUB_TOKEN:'mock'};
const passkey={ok:true,record:{method:'passkey'}};
const fixture={schema:1,version:'test',guides:[{filename:'test.pdf',pdf:'JVBERi0',pages:[{title:'T',subtitle:'s',columns:[[{type:'code',text:'print(1)'}],[]]}]}],checklist:'test'};
test('fails closed before fetching private data',async()=>{
 let hits=0;const fetcher=async()=>{hits++;throw Error()};
 assert.equal((await route(req(),env,{},null,fetcher)).status,401);
 assert.equal((await route(req(),env,{},{ok:true,record:{method:'device'}},fetcher)).status,403);
 assert.equal((await route(req('POST'),env,{},passkey,fetcher)).status,405);
 assert.equal((await route(req(),{}, {},passkey,fetcher)).status,503);
 assert.equal(hits,0);
});
test('verified passkey reads fixed server-side source and no-store',async()=>{
 const res=await route(req(),env,{},passkey,async(u,o)=>{
  assert.equal(u,'https://api.github.com/repos/nirav2000/Biz/contents/ideas/maths-coding-guides/private-data/guides.json?ref=main');
  assert.equal(o.redirect,'manual');assert.equal(o.headers.Authorization,'Bearer mock');
  return Response.json(fixture);
 });
 assert.equal(res.status,200);assert.match(res.headers.get('Cache-Control'),/no-store/);assert.deepEqual(await res.json(),fixture);
});
test('rejects malformed, oversized or redirected upstream data',async()=>{
 for(const r of [Response.json({schema:0}),new Response('x',{headers:{'Content-Length':'9999999'}}),new Response('',{status:302,headers:{Location:'https://example.invalid'}})]){
  assert.equal((await route(req(),env,{},passkey,async()=>r)).status,503);
 }
});
