import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registeredApp} from './app-registry.mjs'
import {device,grant} from './device-approval.mjs'
import {verifyPasskeySession} from './resource-storage/v1/passkey-worker.mjs'
import {createHash} from 'node:crypto'
const secret='a'.repeat(64),proof=createHash('sha256').update(secret).digest('hex'),root='_app-monitor/v2/security/'
function setup(method='recovery'){
 const m=new Map(),b={async put(k,s,{onlyIf:c}={}){
 if(c&&(c.etagMatches?m.get(k)?.etag!==c.etagMatches:m.has(k)))return null;
 const o={etag:crypto.randomUUID(),json:async()=>JSON.parse(s)};m.set(k,o);return o
 },async get(k){return m.get(k)},async list({prefix}){return {objects:[...m.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}}}
 const env={APP_MONITOR_DATA:b},record={method,recoveryVersion:'1',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString()}
 b.put(root+'sessions/owner.json',JSON.stringify(record));b.put(root+'recovery.json',JSON.stringify({updatedAt:'1'}))
 const req=(action,data,token='')=>{const body=JSON.stringify(data);return new Request('https://example.org/app-monitor/device/'+action,{method:body?'POST':'GET',body,headers:{Origin:'https://nirav2000.github.io','Content-Type':'application/json','Content-Length':String(body?.length||0),'X-App-Monitor-Session':token}})}
 const call=(a,d,t)=>device(req(a,d,t),env,{}, {context:()=>({device:'Mac'}),admin:async()=>({ok:t==='owner',hash:'owner',record})})
 return {call,m,b,record,issue:async(scope='frenchstories-sync')=>(await (await call('request',{scope,proof})).json()).code}
}
for(const method of ['recovery','passkey'])test(method+' approval, proof, race, isolation and revocation',async()=>{
 const {call,issue}=setup(method),code=await issue();
 assert.ok(code);assert.equal((await call('approve',{code})).status,401)
 assert.equal((await call('poll',{code,secret:'b'.repeat(64)})).status,403)
 assert.equal((await (await call('poll',{code,secret})).json()).state,'pending')
 assert.equal((await call('approve',{code},'owner')).status,200)
 const results=await Promise.all([1,2].map(()=>call('poll',{code,secret})))
 assert.equal(results.filter(x=>x.ok).length,1)
 const {token}=await results.find(r=>r.ok).json()
 const service={fetch:r=>call('session',undefined,r.headers.get('X-App-Monitor-Session'))}
 const r=new Request('https://example.org',{headers:{Authorization:'Bearer '+token}})
 await verifyPasskeySession(r,service,'rd-frenchstories-media',true)
 await assert.rejects(verifyPasskeySession(r,service,'rd-other',true))
 await assert.rejects(verifyPasskeySession(r,service))
 assert.equal((await call('progress',{name:'../other',method:'GET'},token)).status,403)
 const [entry]=await (await call('list',{},'owner')).json()
 assert.equal((await call('revoke',{id:entry.id},'owner')).status,200)
 assert.equal((await call('session',undefined,token)).status,401)
})
test('deny, expired and unknown requests',async()=>{
 const {call,issue,b}=setup(),code=await issue()
 assert.equal((await call('deny',{code},'owner')).status,200)
 assert.equal((await call('poll',{code,secret})).status,403)
 assert.equal((await call('request',{proof,scope:'admin'})).status,400)
 const other=await issue()
 await b.put(root+'device/requests/'+other,JSON.stringify({scope:'nvr',until:1}))
 assert.equal((await call('poll',{code:other,secret})).status,410)
})
test('reader cannot publish or edit coverage, recovery rotation invalidates grant',async()=>{
 const {call,issue,b}=setup(),code=await issue('frenchstories-reader')
 await call('approve',{code},'owner')
 const {token}=await (await call('poll',{code,secret})).json()
 const service={fetch:()=>call('session',undefined,token)}
 const r=new Request('https://example.org',{headers:{Authorization:'Bearer '+token}})
 await verifyPasskeySession(r,service,'rd-frenchstories-live')
 await assert.rejects(verifyPasskeySession(r,service,'rd-frenchstories-live',true))
 assert.equal((await call('progress',{name:'coverage',method:'PATCH',data:{}},token)).status,403)
 await b.put(root+'recovery.json',JSON.stringify({updatedAt:'2'}))
 assert.equal((await call('session',undefined,token)).status,401)
})

for(const method of ['recovery','passkey'])test(method+' session can approve multiple apps hours after sign-in without extending its expiry',async()=>{
 const {call,issue,b,record}=setup(method);
 record.createdAt=new Date(Date.now()-2*3600000).toISOString();
 record.expiresAt=new Date(Date.now()+8*3600000).toISOString();
 await b.put(root+'sessions/owner.json',JSON.stringify(record));
 for(const scope of ['frenchstories-sync','tang']){
  const app=await registeredApp(b,scope);await b.put(root+'app-registry/'+scope+'.json',JSON.stringify({...app,approvalDuration:'session',revision:'test-session'}));
  const code=await issue(scope);
  assert.ok(code);
  assert.equal((await call('review',{code},'owner')).status,200);
  assert.equal((await call('approve',{code},'owner')).status,200);
  const issued=await (await call('poll',{code,secret})).json();
  const session=await (await call('session',undefined,issued.token)).json();
  assert.equal(session.scope,scope);
  assert.equal(issued.until,Date.parse(record.expiresAt));
  assert.equal(session.expiresAt,record.expiresAt);
 }
});
test('expired or revoked administrator sessions still cannot approve new requests',async()=>{
 const {call,issue,record,b,m}=setup('passkey'),code=await issue();
 record.expiresAt=new Date(Date.now()-1).toISOString();
 await b.put(root+'sessions/owner.json',JSON.stringify(record));
 assert.equal((await call('approve',{code},'owner')).status,428);
 m.delete(root+'sessions/owner.json');
 assert.equal((await call('approve',{code},'owner')).status,428);
});
test('recovery rotation blocks new approvals from an existing recovery session',async()=>{
 const {call,issue,b}=setup('recovery'),code=await issue();
 await b.put(root+'recovery.json',JSON.stringify({updatedAt:'2'}));
 assert.equal((await call('approve',{code},'owner')).status,428);
});

test('two words are display-only, case-insensitive review and pending list require administrator',async()=>{
 const {call}=setup();
 const req=await (await call('request',{scope:'frenchstories-sync',proof,words:true})).json();
 assert.match(req.phrase,/^[a-z]+ [a-z]+$/);
 assert.match(req.code,/^[a-f0-9]{10}$/);
 assert.equal((await call('pending',{})).status,401);
 assert.equal((await call('review',{code:req.phrase})).status,401);
 const list=await (await call('pending',{},'owner')).json();
 assert.equal(list.length,1);assert.equal(list[0].code,req.code);assert.equal(list[0].phrase,req.phrase);
 assert.equal(Object.hasOwn(list[0],'proof'),false);
 const reviewed=await (await call('review',{code:'  '+req.phrase.toUpperCase().replace(' ','  ')+' '},'owner')).json();
 assert.equal(reviewed.code,req.code);assert.equal(reviewed.phrase,req.phrase);
 assert.equal((await call('approve',{code:req.phrase},'owner')).status,400);
 assert.equal((await call('poll',{code:req.phrase,secret})).status,400);
 assert.equal((await call('approve',{code:req.code},'owner')).status,200);
 assert.equal((await (await call('pending',{},'owner')).json()).length,0);
 assert.equal((await call('poll',{code:req.code,secret:'b'.repeat(64)})).status,403);
 assert.ok((await (await call('poll',{code:req.code,secret})).json()).token);
});
test('pending requests have distinct phrases, cancel and deny remove requests',async()=>{
 const {call}=setup();
 const one=await (await call('request',{scope:'frenchstories-sync',proof,words:true})).json();
 const two=await (await call('request',{scope:'tang',proof,words:true})).json();
 assert.notEqual(one.phrase,two.phrase);
 assert.equal((await (await call('pending',{},'owner')).json()).length,2);
 assert.equal((await call('cancel',{code:one.code,secret:'b'.repeat(64)})).status,403);
 assert.equal((await call('cancel',{code:one.code,secret})).status,200);
 assert.equal((await call('approve',{code:one.code},'owner')).status,409);
 assert.equal((await call('deny',{code:two.code},'owner')).status,200);
 assert.equal((await (await call('pending',{},'owner')).json()).length,0);
});
test('legacy hex request remains compatible and can be approved directly',async()=>{
 const {call,issue}=setup();const code=await issue('tang');
 const list=await (await call('pending',{},'owner')).json();
 assert.equal(list[0].code,code);assert.equal(list[0].phrase,'');
 assert.equal((await call('approve',{code},'owner')).status,200);
 assert.ok((await (await call('poll',{code,secret})).json()).token);
});
test('expired requests do not appear in pending list',async()=>{
 const {call,b}=setup();
 const req=await (await call('request',{scope:'tang',proof,words:true})).json();
 await b.put(root+'device/requests/'+req.code,JSON.stringify({scope:'tang',state:'pending',until:1,phrase:req.phrase}));
 assert.equal((await (await call('pending',{},'owner')).json()).length,0);
 assert.equal((await call('review',{code:req.phrase},'owner')).status,410);
});

test('explicit temporary approval saves label and limits lifetime',async()=>{const {call,issue,b,record}=setup('passkey');record.expiresAt=new Date(Date.now()+8*3600000).toISOString();await b.put(root+'sessions/owner.json',JSON.stringify(record));const code=await issue();assert.equal((await call('approve',{code,duration:'1h',sessionLabel:'ChatGPT cloud browser'},'owner')).status,200);const issued=await (await call('poll',{code,secret})).json();assert.ok(issued.until<=Date.now()+3600000);assert.ok(issued.until>Date.now()+3500000);const [entry]=await (await call('list',{},'owner')).json();assert.equal(entry.sessionLabel,'ChatGPT cloud browser');assert.equal(entry.permanent,false);});
