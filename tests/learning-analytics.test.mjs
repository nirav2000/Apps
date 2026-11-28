import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {comparisonRequest,buildComparison} from '../learning-analytics/v1/report.js';
import {createHandler,readApp} from '../learning-analytics/v1/worker.js';
import {requestComparison,comparisonMarkup} from '../learning-analytics/v1/client.js';
import {unitsForTrack,guidedLesson} from '../french-teaching/v1/guided-lessons.js';
const T=Date.parse('2026-11-27T19:28:00Z'),M=60000,now=T+2*86400000;
const iso=t=>new Date(t).toISOString();
const body={appId:'next-french',learnerId:'adult',track:'unlocking',baselineStart:iso(T),baselineEnd:iso(T+30*M),since:iso(T+60*M),until:iso(T+120*M),session:'first'};
const a=(id,at,sessionId,fr,extra={})=>({id,at,answerAudit:{version:1,ref:id,question:'Translate',expected:fr,answer:'SYNTHETIC_PRIVATE_TEXT',targetLang:'fr',result:'correct',support:'none',marker:'guided-exact-v1',context:{track:'unlocking',sessionId,kind:'write',fr},...extra}});
const phrase="Hier, j'ai préparé le déjeuner et j'ai réservé une table",variant=phrase+" et j'ai visité le musée";
const session1=T+70*M,session2=T+105*M;
const answers=[a('b1',T+M,'before',phrase),a('b2',T+2*M,'before',phrase),a('b3',T+3*M,'before',variant),a('c1',T+59*M,'crossing',phrase),a('c2',T+61*M,'crossing',phrase),a('n1',session1,'new-private-session','Je dois partir maintenant'),a('n2',session1+M,'new-private-session','Je voudrais aider mon ami'),a('n3',session1+2*M,'new-private-session','Nous allons visiter le musée',{support:'small-prompt'}),a('n4',session1+3*M,'new-private-session','Je vais préparer le repas',{context:{track:'unlocking',sessionId:'new-private-session',kind:'transcribe',fr:'Je vais préparer le repas'}}),a('last',session2,'later','Je dois étudier'),a('missing',session1+M,null,'Je parle français')];
const unit=unitsForTrack('unlocking')[0],deck=guidedLesson(unit.id).steps;
const steps=deck.filter(s=>!['independent','transfer','review'].includes(s.stage));
const progress=[{id:'p0',at:T+M,source:{ref:steps[0].id+':complete'}},{id:'p1',at:session1+M,source:{ref:steps[0].id+':complete'}},{id:'p2',at:session1+2*M,source:{ref:steps[1].id+':complete'}}];
const journey=[{id:'j1',at:session1+5*M,answerAudit:{marker:'session-journey-v1',context:{journeyBatch:[{id:'j-private',at:session1-M,track:'unlocking',sessionId:'new-private-session',type:'screen'}]}}}];
const input=comparisonRequest(body,now);
test('identifies next session, excludes crossing sessions, deduplicates completions',()=>{
 const r=buildComparison(input,{answers,journey,progress});
 assert.equal(r.baseline.exercises,3);assert.equal(r.baseline.exactRepeatOccurrences,1);assert.equal(r.baseline.similarMultiwordOccurrences,2);
 assert.equal(r.baseline.mealBookingRelated,3);assert.equal(r.crossingSessions,1);assert.equal(r.eligibleSessions,2);assert.equal(r.postExercisesWithoutSession,1);
 assert.equal(r.next.startedAt,iso(session1-M));assert.equal(r.next.matchedWindow.exercises,4);assert.equal(r.next.matchedWindow.independentTranslation.attempts,2);
 assert.equal(r.next.matchedWindow.progress.teaching,1);assert.equal(r.next.matchedWindow.journey.events,1);
 assert.equal(buildComparison({...input,session:'latest'},{answers}).next.startedAt,iso(session2));
 assert.equal(buildComparison(input,{answers:answers.slice(0,5)}).next,null);
 assert.doesNotMatch(JSON.stringify(r),/SYNTHETIC_PRIVATE_TEXT|new-private-session|j-private|Hier, j'ai préparé/);
});
test('rejects invalid scope and UTC windows',()=>{
 for(const change of [{learnerId:'other'},{track:'anything'},{appId:'other'},{baselineEnd:iso(T+121*M)},{since:iso(T)},{until:iso(now+2*M)},{baselineStart:'today'},{session:'arbitrary'}])assert.throws(()=>comparisonRequest({...body,...change},now));
});
test('missing session and first independent attempts are not fabricated',()=>{
 const r=buildComparison(input,{});assert.equal(r.baseline.exercises,0);assert.equal(r.baseline.independentTranslation.percent,null);assert.equal(r.next,null);
 const rows=[a('x',T+M,'before',phrase,{result:'incorrect'}),a('x-retry',T+2*M,'before',phrase),a('x2',T+3*M,'before',phrase,{result:'model',support:'worked-example'}),a('x3',T+4*M,'before',phrase,{signal:{mode:'dictation'}})];
 rows[1].answerAudit.ref='x';
 assert.deepEqual(buildComparison(input,{answers:rows}).baseline.independentTranslation,{attempts:1,correct:0,percent:0});
});
const owner='synthetic-owner',env={PARENT_UID:owner,FIREBASE_PROJECT_ID:'kk-syllabus',RATE_LIMIT:{limit:async()=>({success:true})}};
const kp=await webcrypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk={...await webcrypto.subtle.exportKey('jwk',kp.publicKey),kid:'synthetic-key'};
const b64=x=>Buffer.from(x).toString('base64url');
async function token(extra={}){
 const t=Math.floor(now/1000),h=b64(JSON.stringify({alg:'RS256',kid:jwk.kid})),p=b64(JSON.stringify({sub:owner,user_id:owner,aud:'kk-syllabus',iss:'https://securetoken.google.com/kk-syllabus',iat:t-60,auth_time:t-120,exp:t+3540,...extra}));
 const signature=await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5',kp.privateKey,new TextEncoder().encode(h+'.'+p));
 return h+'.'+p+'.'+b64(signature);
}
const fsValue=x=>x==null?{nullValue:null}:Array.isArray(x)?{arrayValue:{values:x.map(fsValue)}}:typeof x==='string'?{stringValue:x}:typeof x==='number'?{doubleValue:x}:typeof x==='boolean'?{booleanValue:x}:{mapValue:{fields:Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).map(([k,v])=>[k,fsValue(v)]))}};
const doc=(app,e,learner='adult')=>({document:{name:'projects/kk-syllabus/databases/(default)/documents/families/'+owner+'/learners/'+learner+'/progress/evidence-'+app+'-v1-'+e.id,fields:fsValue({schema:1,ownerUid:owner,learnerId:learner,app,event:{...e,appId:app,accountId:owner,learnerId:learner}}).mapValue.fields}});
const request=(bearer,params=body,origin)=>new Request('https://example.invalid/v1/session-comparison',{method:'POST',headers:{'Content-Type':'application/json',...(bearer?{Authorization:'Bearer '+bearer}:{}),...(origin?{Origin:origin}:{})},body:JSON.stringify(params)});
test('authenticated API uses caller identity, allowed prefixes and aggregate response',async()=>{
 const calls=[],signed=await token(),fetcher=async(url,init)=>{
  if(url.includes('/jwk/'))return Response.json({keys:[jwk]});
  assert.match(url,/families\/synthetic-owner\/learners\/adult:runQuery$/);assert.equal(init.method,'POST');assert.equal(init.headers.Authorization,'Bearer '+signed);
  const low=JSON.parse(init.body).structuredQuery.where.compositeFilter.filters[0].fieldFilter.value.referenceValue;
  const app=['next-french-answers','next-french-journey','next-french'].find(x=>low.endsWith('evidence-'+x+'-v1-'));assert.ok(app);calls.push(app);
  return Response.json((app.endsWith('-answers')?answers:app.endsWith('-journey')?journey:progress).map(e=>doc(app,e)));
 };
 const handle=createHandler({fetcher,now:()=>now});
 const r=await handle(request(signed),env),data=await r.json();
 assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);assert.equal(data.next.matchedWindow.exercises,4);
 assert.deepEqual(calls.sort(),['next-french','next-french-answers','next-french-journey']);assert.doesNotMatch(JSON.stringify(data),/synthetic-owner|SYNTHETIC_PRIVATE_TEXT|new-private-session/);
});
test('anonymous, forged, wrong owner, expired, wrong project and foreign origin denied',async()=>{
 let reads=0;const handle=createHandler({now:()=>now,fetcher:async url=>{if(url.includes('/jwk/'))return Response.json({keys:[jwk]});reads++;throw Error('unexpected')}});
 const good=await token(),forged=good.slice(0,good.lastIndexOf('.')+1)+b64('invalid-signature');
 for(const t of [null,forged,await token({sub:'wrong',user_id:'wrong'}),await token({exp:Math.floor(now/1000)-1}),await token({aud:'other'})])assert.equal((await handle(request(t),env)).status,401);
 assert.equal((await handle(request(good,body,'https://example.invalid'),env)).status,403);assert.equal(reads,0);
 assert.equal((await handle(new Request('https://example.invalid/health'),env)).status,200);
});
test('scope mismatch, denied reads and rate limit fail closed',async()=>{
 const args={uid:owner,learnerId:'adult',appId:'next-french-answers',token:'synthetic'};
 await assert.rejects(readApp({...args,fetcher:async()=>Response.json([doc('next-french-answers',answers[0],'sai')])}),/scope_mismatch/);
 await assert.rejects(readApp({...args,fetcher:async()=>new Response(null,{status:403})}),/read_denied/);
 const signed=await token();let reads=0;const handle=createHandler({now:()=>now,fetcher:async url=>{if(url.includes('/jwk/'))return Response.json({keys:[jwk]});reads++;throw Error('unexpected')}});
 assert.equal((await handle(request(signed),{...env,RATE_LIMIT:{limit:async()=>({success:false})}})).status,429);assert.equal(reads,0);
});
test('bounded pagination and exclusive cursor',async()=>{
 let n=0,last=null;const args={uid:owner,learnerId:'adult',appId:'next-french-answers',token:'synthetic',fetcher:async(url,init)=>{
  const q=JSON.parse(init.body).structuredQuery;if(last){assert.equal(q.startAt.values[0].referenceValue,last);assert.equal(q.startAt.before,false)}
  const list=Array.from({length:400},(_,i)=>doc('next-french-answers',{...answers[0],id:String(n).padStart(2,'0')+'-'+String(i).padStart(3,'0')}));
  last=list.at(-1).document.name;n++;return Response.json(list);
 }};
 await assert.rejects(readApp(args),/scan_limit/);assert.equal(n,10);
});
test('client uses existing session and refuses mismatched report scope',async()=>{
 const auth={currentUser:{getIdToken:async()=> 'synthetic-token'}},form={baselineStart:'2026-11-27T19:28',baselineEnd:'2026-11-27T19:58',since:'2026-11-27T20:28',until:'2026-11-27T21:28',session:'first'};
 const report=buildComparison(input,{answers,journey,progress});
 const got=await requestComparison({auth,learnerId:'adult',track:'unlocking',form,fetcher:async(url,init)=>{assert.equal(init.headers.Authorization,'Bearer synthetic-token');assert.equal(init.cache,'no-store');assert.equal(init.credentials,'omit');return Response.json(report)}});
 assert.equal(got.next.matchedWindow.exercises,4);assert.match(comparisonMarkup({form,report}),/Independent translation/);
 assert.doesNotMatch(comparisonMarkup({form,error:'<script>bad</script>'}),/<script>/);
 await assert.rejects(requestComparison({auth,learnerId:'adult',track:'unlocking',form,fetcher:async()=>Response.json({...report,learnerId:'sai'})}),/scope/);
});

test('a rotated signing key is fetched once without cache; verified owner still required',async()=>{
 const signed=await token();let keys=0,reads=0;
 const handler=createHandler({now:()=>now,fetcher:async(url,init)=>{
  if(url.includes('/jwk/')){
   keys++;if(keys===1)return Response.json({keys:[{...jwk,kid:'old-synthetic-key'}]});
   assert.equal(init.cache,'no-store');return Response.json({keys:[jwk]});
  }
  reads++;return Response.json([]);
 }});
 const response=await handler(request(signed),env);
 assert.equal(response.status,200);assert.equal(keys,2);assert.equal(reads,3);
});
test('signing-key outage and bad configuration are distinct from rejected sign-in',async()=>{
 const signed=await token();let reads=0;
 const handler=createHandler({now:()=>now,fetcher:async url=>{
  if(url.includes('/jwk/'))return new Response(null,{status:503});reads++;throw Error('unexpected Firestore read');
 }});
 const failed=await handler(request(signed),env);
 assert.equal(failed.status,503);assert.equal((await failed.json()).error,'auth_service_unavailable');
 const config=await handler(request(signed),{...env,PARENT_UID:''});
 assert.equal(config.status,503);assert.equal((await config.json()).error,'auth_configuration_unavailable');assert.equal(reads,0);
});
test('malformed and unknown-key tokens remain rejected with no Firestore reads',async()=>{
 let keys=0,reads=0;
 const handler=createHandler({now:()=>now,fetcher:async url=>{
  if(url.includes('/jwk/')){keys++;return Response.json({keys:[{...jwk,kid:'another-key'}]})}
  reads++;throw Error('unexpected');
 }});
 const invalid=await handler(request('abc.def.ghi'),env);assert.equal(invalid.status,401);assert.equal(keys,0);
 const unknown=await handler(request(await token()),env);assert.equal(unknown.status,401);assert.equal(keys,2);assert.equal(reads,0);
});
test('public key health verifies real key format without accessing learner data',async()=>{
 let keys=0;
 const handler=createHandler({now:()=>now,fetcher:async(url,init)=>{
  assert.match(url,/\/jwk\//);assert.equal(init.cache,'no-store');assert.equal(init.headers.Authorization,undefined);keys++;return Response.json({keys:[jwk]});
 }});
 const r=await handler(new Request('https://example.invalid/health?check=signing-keys'),env);
 assert.equal(r.status,200);assert.equal((await r.json()).signingKeysReady,true);assert.equal(keys,1);
});
test('client refreshes a rejected token only once, reuses account and preserves scope',async()=>{
 const refreshes=[],calls=[];const auth={currentUser:{getIdToken:async(force)=>{refreshes.push(force);return force?'synthetic-refreshed':'synthetic-cached'}}};
 const form={baselineStart:'2026-11-27T19:28',baselineEnd:'2026-11-27T19:58',since:'2026-11-27T20:28',until:'2026-11-27T21:28',session:'first'};
 const report=buildComparison(input,{answers,journey,progress});
 const r=await requestComparison({auth,learnerId:'adult',track:'unlocking',form,fetcher:async(url,init)=>{
  calls.push(init.headers.Authorization);assert.equal(JSON.parse(init.body).learnerId,'adult');
  return calls.length===1?Response.json({error:'owner_sign_in_required'},{status:401}):Response.json(report);
 }});
 assert.deepEqual(refreshes,[false,true]);assert.deepEqual(calls,['Bearer synthetic-cached','Bearer synthetic-refreshed']);assert.equal(r.next.matchedWindow.exercises,4);
 refreshes.length=0;calls.length=0;
 await assert.rejects(requestComparison({auth,learnerId:'adult',track:'unlocking',form,fetcher:async()=>Response.json({error:'auth_service_unavailable'},{status:503})}),/temporarily unavailable/);
 assert.deepEqual(refreshes,[false]);
 refreshes.length=0;
 await assert.rejects(requestComparison({auth,learnerId:'adult',track:'unlocking',form,fetcher:async()=>Response.json({error:'owner_sign_in_required'},{status:401})}),/even after refresh/);
 assert.deepEqual(refreshes,[false,true]);
});

test('public key metadata path falls back only to the second documented Google endpoint',async()=>{
 const signed=await token();const keyUrls=[];let reads=0;
 const handler=createHandler({now:()=>now,fetcher:async(url,init)=>{
  if(url.includes('/jwk/')){
   keyUrls.push(url);assert.equal(init.headers.Authorization,undefined);
   if(url.includes('/metadata/jwk/'))return new Response(null,{status:503});
   return Response.json({keys:[jwk]});
  }
  reads++;return Response.json([]);
 }});
 assert.equal((await handler(request(signed),env)).status,200);
 assert.equal(keyUrls.length,2);assert.match(keyUrls[0],/www\.googleapis\.com\/service_accounts\/v1\/metadata\/jwk\//);assert.match(keyUrls[1],/www\.googleapis\.com\/service_accounts\/v1\/jwk\//);assert.equal(reads,3);
});

test('Cloudflare-compatible fetch rejects redirects without forwarding credentials',async()=>{
 const signed=await token();const seen=[];
 const handler=createHandler({now:()=>now,fetcher:async(url,init)=>{
  assert.equal(init.redirect,'manual');seen.push(url);
  if(url.includes('/jwk/'))return Response.json({keys:[jwk]});
  assert.equal(init.headers.Authorization,'Bearer '+signed);
  return new Response(null,{status:302,headers:{Location:'https://example.invalid/never-follow'}});
 }});
 const r=await handler(request(signed),env);
 assert.equal(r.status,503);assert.equal((await r.json()).error,'read_unavailable');
 assert.ok(seen.length>=2);assert.ok(seen.every(x=>!x.includes('example.invalid')));
 let keyCalls=0;
 const keyRedirect=createHandler({now:()=>now,fetcher:async(url,init)=>{
  assert.equal(init.redirect,'manual');assert.equal(init.headers.Authorization,undefined);assert.match(url,/\/jwk\//);keyCalls++;
  return new Response(null,{status:302,headers:{Location:'https://example.invalid/never-follow'}});
 }});
 const rejected=await keyRedirect(request(signed),env);
 assert.equal(rejected.status,503);assert.equal((await rejected.json()).error,'auth_service_unavailable');assert.equal(keyCalls,2);
});
