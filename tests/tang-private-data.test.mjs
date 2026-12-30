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

test('Tang Maths uses existing family Firestore with verified passkey, idempotent session and summary commits',async()=>{
 const origin='https://nirav2000.github.io',e={FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON:JSON.stringify({project_id:'kk-syllabus'})},db=new Map(),token=async()=> 'mock-token';
 const f=async(url,opts)=>{
  assert.match(url,/^https:\/\/firestore\.googleapis\.com\/v1\/projects\/kk-syllabus\/databases\/\(default\)\/documents/);
  assert.equal(opts.headers.Authorization,'Bearer mock-token');
  if(url.endsWith(':commit')){
   const {writes}=JSON.parse(opts.body);assert.equal(writes.length,2);
   for(const w of writes){assert.match(w.update.name,/\/families\/[^/]+\/learners\/sai\/progress\/tang-math(?:-session-.*)?$/);const old=db.get(w.update.name);assert.deepEqual(w.currentDocument,old?{updateTime:old.updateTime}:{exists:false});}
   for(const w of writes)db.set(w.update.name,{...w.update,updateTime:String(db.size)+':'+Date.now()});
   return Response.json({writeResults:[{},{}]});
  }
  if(url.endsWith(':runQuery')){
   const q=JSON.parse(opts.body).structuredQuery;assert.equal(q.limit,30);assert.equal(q.orderBy[0].field.fieldPath,'__name__');
   return Response.json([...db.values()].filter(x=>x.name.includes('/tang-math-session-')).map(document=>({document})));
  }
  const name=url.split('/v1/')[1];const doc=db.get(name);
  return doc?Response.json(doc):Response.json({}, {status:404});
 };
 const invoke=(suffix='',opts={},session=pass)=>{const u=new URL('https://example.test/app-monitor/tang/progress'+suffix);return route(new Request(u,{...opts,headers:{Origin:origin,...opts.headers}}),e,{},u,session,f,token)};
 assert.equal((await invoke('',{},null)).status,401);
 assert.equal((await invoke('',{},{ok:true,record:{method:'recovery'}})).status,403);
 assert.deepEqual((await(await invoke()).json()).lessons,{});
 const now=Date.now(),v={id:now+'-'+ 'a'.repeat(24),lesson:'g4l014',source:'generator',status:'completed',startedAt:now-3000,updatedAt:now,activeMs:3000,mode:'practice',page:1,problems:[{at:now,ms:2500,correct:true,attempt:1}]};
 const save=()=>invoke('',{method:'POST',body:JSON.stringify(v)});
 const a=await save();assert.equal(a.status,200);assert.equal((await a.json()).summary.medianMs,2500);
 assert.equal((await save()).status,200);assert.equal(db.size,2);
 const b=await(await invoke()).json();assert.equal(b.storage,'firestore');assert.equal(b.lessons[v.lesson].page,1);assert.equal(b.completed[v.lesson],now);
 const h=await(await invoke('?lesson=g4l014')).json();assert.equal(h.history[v.id].problems[0].ms,2500);
 assert.equal((await invoke('?lesson=../../other')).status,400);
});

test('immutable parent evidence is separately scoped, validates teaching anchors and does not change session progress',async()=>{
 const origin='https://nirav2000.github.io',e={FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON:JSON.stringify({project_id:'kk-syllabus'})},db=new Map(),token=async()=> 'mock-token';
 const f=async(url,opts)=>{
  if(url.endsWith(':commit')){
   const {writes}=JSON.parse(opts.body);assert.equal(writes.length,1);
   const w=writes[0];assert.match(w.update.name,/\/progress\/tang-math-evidence-g4l014-/);assert.deepEqual(w.currentDocument,{exists:false});
   assert.ok(!db.has(w.update.name));db.set(w.update.name,w.update);return Response.json({writeResults:[{}]});
  }
  if(url.endsWith(':runQuery'))return Response.json([...db.values()].map(document=>({document})));
  const d=db.get(url.split('/v1/')[1]);return d?Response.json(d):Response.json({}, {status:404});
 };
 const invoke=(body,session=pass)=>{
  const u=new URL('https://example.test/app-monitor/tang/progress?evidence=1');
  return route(new Request(u,{method:body?'POST':'GET',headers:{Origin:origin},...(body?{body:JSON.stringify(body)}:{})}),e,{},u,session,f,token);
 };
 const now=Date.now(),t=now-8*86400000,mark={lesson:'g4l014',id:t+'-'+'a'.repeat(24),phase:'teaching',at:t,correct:0,total:0,support:'unknown',novel:false,markerId:null};
 assert.equal((await invoke(mark,null)).status,401);
 assert.equal((await invoke(mark,{ok:true,record:{method:'recovery'}})).status,403);
 assert.equal((await invoke(mark)).status,200);
 assert.equal((await invoke(mark)).status,200);assert.equal(db.size,1);
 const review={...mark,id:now+'-'+'b'.repeat(24),phase:'retrieval',at:now,correct:3,total:4,support:'none',markerId:mark.id};
 assert.equal((await invoke({...review,markerId:null})).status,400);
 assert.equal((await invoke({...review,markerId:now+'-'+'c'.repeat(24)})).status,400);
 assert.equal((await invoke({...review,phase:'transfer',novel:false})).status,400);
 const saved=await invoke(review);assert.equal(saved.status,200);assert.equal((await saved.json()).entry.taughtAt,t);
 assert.equal((await invoke({...review,correct:2})).status,409);
 assert.equal((await invoke(review)).status,200);
 assert.equal(db.size,2);
 const result=await (await invoke()).json();assert.equal(result.entries.length,2);assert.equal(result.storage,'firestore');
 assert.ok(result.entries.every(x=>x.appId==='tang-math'&&x.concept==='g4l014'));
});

test('Pre-K and unscored game history are allowed without overwriting learning mastery',async()=>{
 const e={FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON:JSON.stringify({project_id:'kk-syllabus'})},db=new Map();
 const f=async(url,opts)=>{
  if(url.endsWith(':commit')){for(const w of JSON.parse(opts.body).writes)db.set(w.update.name,{...w.update,updateTime:'2026-12-10T00:00:00Z'});return Response.json({writeResults:[{},{}]});}
  if(url.endsWith(':runQuery'))return Response.json([...db.values()].filter(x=>x.name.includes('-session-g6l070-')).map(document=>({document})));
  const d=db.get(url.split('/v1/')[1]);return d?Response.json(d):Response.json({}, {status:404});
 };
 const invoke=(body,suffix='')=>{const u=new URL('https://example.test/app-monitor/tang/progress'+suffix);return route(new Request(u,{method:body?'POST':'GET',headers:{Origin:'https://nirav2000.github.io'},...(body?{body:JSON.stringify(body)}:{})}),e,{},u,pass,f,async()=> 'mock-token')};
 const now=Date.now(),v={id:now+'-'+'a'.repeat(24),lesson:'g6l070',source:'generator',status:'completed',startedAt:now-2000,updatedAt:now,activeMs:2000,page:1,mode:'teach',problems:[]};
 assert.equal((await invoke({...v,lesson:'g6l071'})).status,400);
 assert.equal((await invoke(v)).status,200);
 const game={...v,id:now+'-'+'b'.repeat(24),source:'game',status:'paused',activityId:'18848',reportedComplete:true};
 assert.equal((await invoke({...game,status:'completed'})).status,400);
 assert.equal((await invoke({...game,problems:[{at:now,ms:1000,correct:true,attempt:1}]})).status,400);
 assert.equal((await invoke(game)).status,200);
 const q=await(await invoke()).json();assert.equal(q.lessons[v.lesson].source,'generator');assert.equal(q.completed[v.lesson],now);
 const h=await(await invoke(null,'?lesson=g6l070')).json();assert.equal(h.history[game.id].source,'game');assert.equal(h.history[game.id].activityId,'18848');assert.equal(h.history[game.id].reportedComplete,true);assert.equal(q.activity[v.lesson].activityId,'18848');assert.equal(q.activity[v.lesson].reportedComplete,true);
 const mark={lesson:'g6l070',id:now+'-'+'c'.repeat(24),phase:'teaching',at:now,correct:0,total:0,support:'unknown',novel:false,markerId:null};
 assert.equal((await invoke(mark,'?evidence=1')).status,200);
});
test('viewing sync keeps two profiles and merges concurrent clip completion and newer cursor',async()=>{
 const db=new Map(),origin='https://nirav2000.github.io',e={FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON:JSON.stringify({project_id:'kk-syllabus'})},token=async()=> 'mock-token';
 let rev=0,conflict=false;
 const f=async(url,opts)=>{
  if(url.endsWith(':commit')){
   const w=JSON.parse(opts.body).writes[0],name=w.update.name;
   assert.match(name,/\/progress\/tang-viewing-(parent|sai)$/);
   const old=db.get(name);
   assert.deepEqual(w.currentDocument,old?{updateTime:old.updateTime}:{exists:false});
   if(conflict){conflict=false;return Response.json({error:{status:'ABORTED'}},{status:409})}
   db.set(name,{...w.update,updateTime:String(++rev)});return Response.json({});
  }
  const d=db.get(url.split('/v1/')[1]);return d?Response.json(d):Response.json({}, {status:404});
 };
 const invoke=(profile,body,session=pass,o=origin)=>{const u=new URL('https://example.test/app-monitor/tang/viewing?profile='+profile);return route(new Request(u,{method:body?'POST':'GET',headers:{Origin:o},...(body?{body:JSON.stringify(body)}:{})}),e,{},u,session,f,token)};
 const blank={clips:{},cursors:{},settings:{}};
 assert.equal((await invoke('parent',null,null)).status,401);
 assert.equal((await invoke('unknown')).status,400);
 assert.equal((await invoke('parent',null,pass,'https://evil.test')).status,403);
 assert.deepEqual((await(await invoke('sai')).json()).state,blank);
 const now=Date.now();
 const first={clips:{2120:{time:0,updated:now-10,done:true}},cursors:{course:{id:'2120',updated:now-10}},settings:{rate:{value:2,updated:now-10}}};
 assert.equal((await invoke('parent',first)).status,200);
 conflict=true;
 const second={clips:{2120:{time:45,updated:now,done:false},2121:{time:19,updated:now,done:false}},cursors:{course:{id:'2121',updated:now}},settings:{}};
 const res=await(await invoke('parent',second)).json();
 assert.equal(res.state.clips[2120].done,true);assert.equal(res.state.clips[2120].time,45);
 assert.equal(res.state.cursors.course.id,'2121');assert.equal(res.state.settings.rate.value,2);
 assert.equal((await invoke('parent',first)).status,200);
 assert.equal((await(await invoke('parent')).json()).state.cursors.course.id,'2121');
 assert.deepEqual((await(await invoke('sai')).json()).state,blank);
 assert.equal((await invoke('sai',{...blank,settings:{rate:{value:20,updated:now}}})).status,400);
});
