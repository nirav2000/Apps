import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {registryRoute,registeredResource} from './app-registry.mjs';
import {device,grant} from './device-approval.mjs';
const origin='https://nirav2000.github.io',base='https://example.invalid/app-monitor/',root='_app-monitor/v2/security/';
const secret='a'.repeat(64),proof=createHash('sha256').update(secret).digest('hex');
function fixture(){
 const m=new Map(),b={async put(k,s,{onlyIf:c}={}){if(c&&(c.etagMatches?m.get(k)?.etag!==c.etagMatches:m.has(k)))return null;const o={etag:crypto.randomUUID(),json:async()=>JSON.parse(s),body:s};m.set(k,o);return o},async get(k){return m.get(k)},async list({prefix}){return {objects:[...m.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}}};
 const env={APP_MONITOR_DATA:b,BIZ_CATALOG_GITHUB_TOKEN:'fake'},record={method:'passkey',expiresAt:new Date(Date.now()+600000).toISOString()};
 b.put(root+'sessions/owner.json',JSON.stringify(record));
 const admin=async r=>({ok:r.headers.get('X-App-Monitor-Session')==='owner',hash:'owner',record});
 const req=(path,method='GET',data,token='',o=origin)=>{const body=data===undefined?undefined:JSON.stringify(data);return new Request(base+path,{method,body,headers:{Origin:o,'Content-Type':'application/json','Content-Length':String(body?.length||0),'X-App-Monitor-Session':token}})};
 const api=(p,method,d,t='owner',o)=>registryRoute(req(p,method,d,t,o),env,{},admin);
 const dev=(p,d,t='')=>device(req('device/'+p,d===undefined?'GET':'POST',d,t),env,{}, {admin,context:()=>({device:'Mac'})});
 const app={appId:'example-private',name:'Example',url:origin+'/Apps/example.html',source:'github',resources:['data.json'],approvalDuration:'until-revoked',enabled:true};
 const register=async (d=app)=>{const r=await api('apps/register','POST',d);assert.equal(r.status,201);return r.json()};
 const approve=async id=>{const r=await dev('request',{scope:id,proof,words:true});assert.equal(r.status,200);const x=await r.json();assert.match(x.phrase,/^[a-z]+ [a-z]+$/);assert.equal((await dev('approve',{code:x.code},'owner')).status,200);return (await dev('poll',{code:x.code,secret})).json()};
 return {b,m,env,record,req,api,dev,app,register,approve}
}
test('admin-only registration; rejects reserved IDs, arbitrary paths, origins and duplicates',async()=>{
 const f=fixture();
 assert.equal((await f.api('apps/register','POST',f.app,'')).status,401);
 assert.equal((await f.api('apps/register','POST',f.app,'dg_fake')).status,401);
 assert.equal((await f.api('apps/register','POST',f.app,'owner','https://other.invalid')).status,403);
 f.record.method='recovery';assert.equal((await f.api('apps/register','POST',f.app)).status,403);f.record.method='passkey';
 assert.equal((await f.api('apps/register','POST',{...f.app,appId:'tang'})).status,409);
 for(const d of [{...f.app,appId:'admin'},{...f.app,resources:['../secret.json']},{...f.app,url:'https://evil.invalid/'},{...f.app,source:'https://evil.invalid'}])assert.equal((await f.api('apps/register','POST',d)).status,400);
 await f.register();assert.equal((await f.api('apps/register','POST',f.app)).status,409);
 const {apps,legacy}=await (await f.api('apps','GET')).json();assert.ok(apps.some(a=>a.appId===f.app.appId));assert.ok(apps.some(a=>a.appId==='maths-coding-guides'));assert.ok(apps.some(a=>a.appId==='tang'&&a.fixed));assert.equal(legacy.length,0);assert.equal((await f.api('apps/'+f.app.appId,'GET')).status,200);assert.equal((await f.api('apps/unknown-app','GET')).status,404);assert.equal((await f.api('apps/'+f.app.appId,'GET',undefined,'')).status,401)
});
test('durable two-word approval survives parent expiry, stays scoped and is individually revocable',async()=>{
 const f=fixture();await f.register();const {token,until}=await f.approve(f.app.appId);assert.ok(token);assert.ok(until>Date.now()+365*86400000);
 f.m.delete(root+'sessions/owner.json');
 const s=await (await f.dev('session',undefined,token)).json();assert.equal(s.scope,f.app.appId);assert.equal(s.permanent,true);
 let hits=0;
 const fetcher=async(u,o)=>{hits++;assert.equal(u,'https://api.github.com/repos/nirav2000/Biz/contents/ideas/example-private/private-data/data.json?ref=main');assert.equal(o.redirect,'manual');return Response.json({example:true})};
 const access=await grant(f.req('private-apps/example-private/data.json','GET',undefined,token),f.env);
 const get=(p,a=access)=>registeredResource(f.req(p),f.env,{},a,fetcher);
 assert.equal((await get('private-apps/other-private/data.json')).status,403);
 assert.equal((await get('private-apps/example-private/secret.json')).status,403);
 assert.equal((await get('private-apps/example-private/%2e%2e%2fsecret.json')).status,400);
 assert.equal((await get('private-apps/example-private/data.json',null)).status,401);assert.equal(hits,0);
 const r=await get('private-apps/example-private/data.json');assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control'),/no-store/);assert.deepEqual(await r.json(),{example:true});
 await f.b.put(root+'sessions/owner.json',JSON.stringify(f.record));
 const [entry]=await (await f.dev('list',{},'owner')).json();assert.equal(entry.permanent,true);
 assert.equal((await f.dev('revoke',{id:entry.id},'owner')).status,200);assert.equal((await f.dev('session',undefined,token)).status,401)
});
test('registry update revokes pending and active access; stale edits rejected; disabling blocks requests',async()=>{
 const f=fixture(),a=await f.register(),{token}=await f.approve(a.appId);
 const pending=await (await f.dev('request',{scope:a.appId,proof,words:true})).json();
 const r=await f.api('apps/'+a.appId,'PATCH',{revision:a.revision,enabled:false});assert.equal(r.status,200);
 assert.equal((await f.dev('session',undefined,token)).status,401);
 assert.equal((await f.dev('approve',{code:pending.code},'owner')).status,410);
 assert.equal((await f.dev('request',{scope:a.appId,proof})).status,400);
 assert.equal((await f.api('apps/'+a.appId,'PATCH',{revision:a.revision,enabled:true})).status,409);
 const newer=await r.json();assert.equal((await f.api('apps/'+a.appId,'PATCH',{revision:newer.revision,enabled:true})).status,200);
 assert.equal((await f.dev('session',undefined,token)).status,401);
});
test('session-only dynamic apps still expire with parent; recovery cannot issue durable grant',async()=>{
 const f=fixture();await f.register({...f.app,approvalDuration:'session'});
 const {token,until}=await f.approve(f.app.appId);assert.equal(until,Date.parse(f.record.expiresAt));
 f.m.delete(root+'sessions/owner.json');assert.equal((await f.dev('session',undefined,token)).status,401);
 const g=fixture();await g.register();g.record.method='recovery';g.record.recoveryVersion='1';await g.b.put(root+'sessions/owner.json',JSON.stringify(g.record));await g.b.put(root+'recovery.json',JSON.stringify({updatedAt:'1'}));
 const {code}=await (await g.dev('request',{scope:g.app.appId,proof})).json();assert.equal((await g.dev('approve',{code},'owner')).status,403)
});
test('R2 reader uses only its own dedicated prefix',async()=>{
 const f=fixture();await f.register({...f.app,source:'r2'});const {token}=await f.approve(f.app.appId);await f.b.put('_private-apps/v1/example-private/data.json','{"ok":true}');
 const req=f.req('private-apps/example-private/data.json','GET',undefined,token),access=await grant(req,f.env);
 const r=await registeredResource(req,f.env,{},access,()=>{throw Error('no upstream')});assert.deepEqual(await r.json(),{ok:true})
});

const migrated=['frenchstories-sync','frenchstories-reader','frenchstories-dashboard','biz-catalog','version-lab','resource-publish','tang','nvr','bubble','ofs','cbdfb','translation','warranty','monitor','maths-coding-guides'];
test('all 15 existing scopes are managed registrations, with immutable exact capabilities',async()=>{
 const f=fixture(),{apps,legacy}=await (await f.api('apps','GET')).json();
 assert.deepEqual(apps.map(a=>a.appId).sort(),[...migrated].sort());assert.deepEqual(legacy,[]);
 for(const a of apps){
  assert.equal(a.fixed,true);assert.equal(a.approvalDuration,'until-revoked');assert.ok(a.permission);
  const r=await f.api('apps/'+a.appId,'PATCH',{revision:a.revision,source:'r2',resources:['secret.json']});assert.equal(r.status,400);
 }
 assert.equal((await f.api('apps/register','POST',{...f.app,source:'dedicated'})).status,400)
});
for(const id of migrated)test('migrated '+id+' grants durable access only to its original scope and can be disabled',async()=>{
 const f=fixture(),a=(await (await f.api('apps','GET')).json()).apps.find(a=>a.appId===id);
 const d={scope:id,proof,words:true,...(id==='resource-publish'?{target:'rd-example'}:{})};
 const x=await (await f.dev('request',d)).json();assert.ok(x.code);
 const review=await (await f.dev('review',{code:x.code},'owner')).json();
 assert.ok(review.label.includes(a.permission));assert.equal(review.approvalDuration,'until-revoked');
 assert.equal((await f.dev('approve',{code:x.code},'owner')).status,200);
 const {token}=await (await f.dev('poll',{code:x.code,secret})).json();assert.ok(token);
 f.m.delete(root+'sessions/owner.json');
 const session=await (await f.dev('session',undefined,token)).json();assert.equal(session.scope,id);assert.equal(session.permanent,true);
 if(id==='resource-publish')assert.equal(session.target,'rd-example');
 const access=await grant(f.req('private-apps/example-private/data.json','GET',undefined,token),f.env);assert.equal(access.scope,id);
 assert.equal((await registeredResource(f.req('private-apps/example-private/data.json'),f.env,{},access)).status,403);
 await f.b.put(root+'sessions/owner.json',JSON.stringify(f.record));
 assert.equal((await f.api('apps/'+id,'PATCH',{revision:a.revision,enabled:false})).status,200);
 assert.equal((await f.dev('session',undefined,token)).status,401);
 assert.equal((await f.dev('request',d)).status,400)
});
test('pre-migration temporary grants are never elevated, and can be revoked in the registry',async()=>{
 const f=fixture(),token='dg_'+'a'.repeat(64),id=createHash('sha256').update(token).digest('hex');
 const grantKey=root+'device/grants/'+id;
 await f.b.put(grantKey,JSON.stringify({scope:'tang',state:'active',until:Date.now()+500000,parent:'owner'}));
 const s=await (await f.dev('session',undefined,token)).json();assert.equal(s.permanent,false);
 f.m.delete(root+'sessions/owner.json');assert.equal((await f.dev('session',undefined,token)).status,401);
 await f.b.put(root+'sessions/owner.json',JSON.stringify(f.record));
 const a=(await (await f.api('apps','GET')).json()).apps.find(a=>a.appId==='tang');
 assert.equal((await f.api('apps/tang','PATCH',{revision:a.revision})).status,200);
 assert.equal((await f.dev('session',undefined,token)).status,401)
});
test('recovery-only administrator can still grant temporary dedicated access, never permanent',async()=>{
 const f=fixture();f.record.method='recovery';f.record.recoveryVersion='1';await f.b.put(root+'sessions/owner.json',JSON.stringify(f.record));await f.b.put(root+'recovery.json',JSON.stringify({updatedAt:'1'}));
 const {token,until}=await f.approve('frenchstories-reader');assert.equal(until,Date.parse(f.record.expiresAt));
 const s=await (await f.dev('session',undefined,token)).json();assert.equal(s.permanent,false)
});

test('GitHub redirects are rejected without forwarding credentials',async()=>{
 const f=fixture();await f.register();const {token}=await f.approve(f.app.appId);
 const req=f.req('private-apps/example-private/data.json','GET',undefined,token),access=await grant(req,f.env);let hits=0;
 const r=await registeredResource(req,f.env,{},access,async(u,o)=>{hits++;assert.equal(o.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://other.invalid/'}})});
 assert.equal(r.status,502);assert.equal((await r.json()).code,'GITHUB_REDIRECT');assert.equal(hits,1);
});

import {weddingReplies} from './wedding-replies.mjs';
test('RSVP owner-approved devices read only projected replies, no Firebase user account',async()=>{
 const f=fixture(),id='wedding-rsvp',path='wedding-rsvp/replies';
 const app=await f.register({...f.app,appId:id,url:origin+'/WeddingRSVP/',resources:['event.json']});
 const {token}=await f.approve(id);
 await f.register();const wrong=await f.approve(f.app.appId);
 let calls=0;
 const fetcher=async(url,opts)=>{
  calls++;const u=new URL(url);
  assert.equal(u.origin+u.pathname,'https://firestore.googleapis.com/v1/projects/kk-syllabus/databases/(default)/documents/weddingReplies');
  assert.equal(opts.method,'GET');assert.equal(opts.redirect,'manual');assert.equal(opts.headers.Authorization,'Bearer server-only');
  if(!u.searchParams.has('pageToken'))return Response.json({nextPageToken:'page2'});
  return Response.json({documents:[{name:'private',fields:{names:{stringValue:'Guest'},attending:{booleanValue:true},count:{integerValue:'2'},dietary:{stringValue:'Note'},stay:{booleanValue:false},received:{timestampValue:'2026-12-24T11:00:00Z'},extra:{stringValue:'private'}}}]});
 };
 const get=(t,p=path,m='GET',o=origin,fn=fetcher)=>weddingReplies(f.req(p,m,undefined,t,o),f.env,{},async()=>'server-only',fn);
 assert.equal((await get('')).status,401);assert.equal((await get(wrong.token)).status,403);
 assert.equal((await get(token,path+'?collection=other')).status,400);
 assert.equal((await get(token,path,'DELETE')).status,400);
 assert.equal((await get(token,path,'GET','https://other.invalid')).status,403);
 assert.equal(calls,0);
 const r=await get(token);assert.equal(r.status,200);assert.equal(calls,2);assert.match(r.headers.get('Cache-Control'),/no-store/);
 assert.deepEqual(await r.json(),{rows:[{names:'Guest',attending:true,count:2,stay:false,dietary:'Note',received:'2026-12-24T11:00:00Z'}]});
 const denied=await get(token,path,'GET',origin,async()=>new Response('private',{status:403}));
 assert.equal(denied.status,502);assert.deepEqual(await denied.json(),{error:'Replies unavailable',stage:'firestore-403'});
 const redirect=await get(token,path,'GET',origin,async()=>Response.redirect('https://other.invalid/',302));
 assert.equal(redirect.status,502);assert.equal((await redirect.json()).stage,'firestore-302');
 assert.equal((await f.api('apps/'+id,'PATCH',{revision:app.revision,enabled:false})).status,200);
 assert.equal((await get(token)).status,401);assert.equal(calls,2);
});
