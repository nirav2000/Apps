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
    assert.ok(!url.includes('/?ref='));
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
  assert.equal(files.length,2);
  assert.equal((await call('layout')).status,200);
  assert.equal(data.size,2);
});

test('Revalidate the private snapshot directly and retain the last good copy on repository failures',async()=>{
  const request=new Request('https://example.com/app-monitor/french-stories/snapshot');
  const session={ok:true,record:{method:'passkey'}};
  let status=304, count=0;
  const cached={body:'previous',size:8,uploaded:new Date(0),customMetadata:{folder:'20261216-120038-987533',etag:'"v1"'}};
  const bucket={head:async()=>cached,get:async()=>cached,put:async()=>assert.fail('must keep the existing object')};
  const call=()=>frenchStories(request,{APP_MONITOR_DATA:bucket,BIZ_CATALOG_GITHUB_TOKEN:'mock'},{},session,async(url,options)=>{
    count++;
    if(url.includes('PROGRESS.md'))return new Response('snapshots/20261216-120038-987533/dashboard.html');
    assert.ok(url.endsWith('/dashboard.html?ref=main'));
    assert.equal(options.headers['If-None-Match'],'"v1"');
    return new Response(null,{status});
  });
  const current=await call();
  assert.equal(current.headers.get('X-French-Stories-Backup'),null);
  assert.equal(await current.text(),'previous');
  status=403;
  const backup=await call();
  assert.equal(backup.headers.get('X-French-Stories-Backup'),'1');
  assert.equal(await backup.text(),'previous');
  assert.equal(count,4);
  bucket.head=async()=>null;
  const denied=await frenchStories(request,{APP_MONITOR_DATA:bucket,BIZ_CATALOG_GITHUB_TOKEN:'mock'},{},session,async()=>new Response(null,{status:403}));
  assert.equal(denied.status,503);
  assert.equal(await denied.text(),'repository-403');
});


test('Community updates use the approved scope, fixed report path and private R2 storage',async()=>{
  const data=new Map(), requests=[];
  let index='[Report HTML](updates/20261221-092257-502501/report.html)',status=200,html='<!doctype html><title>French Stories · Community update</title>'+' '.repeat(1200);
  const env={BIZ_CATALOG_GITHUB_TOKEN:'test',APP_MONITOR_DATA:{
    head:async k=>data.get(k),get:async k=>data.get(k),
    put:async(k,body,opts)=>data.set(k,{body,uploaded:new Date(),size:body.length||body.byteLength,...opts})
  }};
  const indexURL='https://api.github.com/repos/nirav2000/Biz/contents/ideas/french-stories/UPDATE.md?ref=main';
  const reportURL=indexURL.replace('UPDATE.md','updates/20261221-092257-502501/report.html');
  const fetcher=async(url,options)=>{
    requests.push(url);
    assert.equal(options.redirect,'manual');
    assert.equal(options.headers.Authorization,'Bearer test');
    if(url===indexURL)return new Response(index);
    assert.equal(url,reportURL);
    return new Response(status===200?html:null,{status,headers:{etag:'"update-1"'}});
  };
  const call=(session,mode='update',verb='GET')=>frenchStories(new Request('https://example.com/app-monitor/french-stories/'+mode,{method:verb}),env,{},session,fetcher);
  const passkey={ok:true,record:{method:'passkey'}},approved={ok:true,record:{method:'device',scope:'frenchstories-dashboard'}};
  assert.equal((await call(null)).status,401);
  assert.equal((await call({ok:true,record:{method:'device',scope:'other'}})).status,403);
  assert.equal((await call(passkey,'update?path=anything')).status,404);
  assert.equal((await call(passkey,'update','POST')).status,405);
  assert.equal(requests.length,0);
  const res=await call(approved);
  assert.equal(res.status,200);
  assert.equal(await res.text(),html);
  assert.equal(res.headers.get('cache-control'),'private, no-store');
  assert.match(res.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.deepEqual(requests,[indexURL,reportURL]);
  assert.deepEqual([...data.keys()],['_app-monitor/v2/private/french-stories/v1/update']);
  assert.equal((await call(null)).status,401);
  assert.equal(await (await call(passkey)).text(),html);
  const saved=[...data.values()][0];saved.uploaded=new Date(0);status=304;
  assert.equal(await (await call(passkey)).text(),html);
  status=503;
  const backup=await call(passkey);
  assert.equal(backup.headers.get('X-French-Stories-Backup'),'1');
  assert.equal(await backup.text(),html);
  data.clear(); index='updates/../../secrets/report.html';
  const start=requests.length;
  assert.equal((await call(passkey)).status,503);
  assert.deepEqual(requests.slice(start),[indexURL]);
  index='updates/20261221-092257-502501/report.html';status=200;html='<!doctype html><title>Wrong document</title>'+' '.repeat(1200);
  assert.equal(await (await call(passkey)).text(),'update-format');
  assert.equal(data.size,0);
});
