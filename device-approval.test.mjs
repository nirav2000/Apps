import {test} from 'node:test'
import assert from 'node:assert/strict'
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
