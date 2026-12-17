import {test} from 'node:test';
import assert from 'node:assert/strict';
import {frenchStories} from '../french-stories-private.js';

test('Only a verified passkey may populate or read the private snapshot', async()=>{
  const data=new Map(), files=[];
  const env={BIZ_CATALOG_GITHUB_TOKEN:'test',APP_MONITOR_DATA:{
    head:async k=>data.get(k),get:async k=>data.get(k),
    put:async(k,body,opts)=>data.set(k,{body,uploaded:new Date(),size:body.length||body.byteLength,...opts})
  }};
  const html='<!doctype html>'+' '.repeat(1200);
  async function source(url){
    files.push(url);
    assert.ok(url.startsWith('https://api.github.com/repos/nirav2000/Biz/contents/ideas/french-stories/'));
    if(url.includes('PROGRESS.md'))return new Response('snapshots/20261216-120038-987533/dashboard.html');
    if(url.includes('/?ref='))return Response.json({entries:[{name:'dashboard.html',type:'file',sha:'a'.repeat(40),size:html.length}]});
    if(url.includes('dashboard.html'))return new Response(html);
    return new Response('__SNAPSHOT__');
  }
  function call(mode,method='passkey',verb='GET'){
    return frenchStories(new Request('https://example.com/app-monitor/french-stories/'+mode,{method:verb}),env,{},
      {ok:!!method,record:{method}},source)
  }
  assert.equal((await call('snapshot',null)).status,401);
  assert.equal((await call('layout','recovery')).status,403);
  assert.equal((await call('snapshot?path=foo')).status,404);
  assert.equal((await call('snapshot','passkey','POST')).status,405);
  assert.equal(files.length,0);
  assert.equal(await (await call('snapshot')).text(),html);
  assert.equal((await call('snapshot',null)).status,401);
  assert.equal((await call('snapshot')).headers.get('cache-control'),'private, no-store');
  assert.equal(files.length,3);
  assert.equal((await call('layout')).status,200);
  assert.equal(data.size,2);
});
