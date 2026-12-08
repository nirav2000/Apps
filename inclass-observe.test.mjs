import test from 'node:test';
import assert from 'node:assert/strict';
import {handleInClassObserve} from './inclass-observe.mjs';
const make=()=>{
 const map=new Map();let t=1000000,alerts=0;
 const bucket={get:async k=>map.has(k)?{text:async()=>map.get(k)}:null,put:async(k,v,o)=>{if(o?.onlyIf&&map.has(k))return null;map.set(k,v);return {key:k}},delete:async k=>map.delete(k),list:async({prefix,limit})=>({objects:[...map.keys()].filter(k=>k.startsWith(prefix)).slice(0,limit).map(key=>({key}))})};
 const call=async(route,{parent=false,device,token,session,body}={})=>{const u=new URL('https://example.test/app-monitor/inclass-observe/'+route);if(device)u.searchParams.set('device',device);if(session)u.searchParams.set('session',session);return handleInClassObserve(new Request(u,{method:body?'POST':'GET',headers:token?{Authorization:'Bearer '+token}:{},...(body?{body:JSON.stringify(body)}:{})}),{APP_MONITOR_DATA:bucket},{},u,{parent:async()=>parent,notify:async()=>{alerts++;return {ok:true}},now:()=>t})};
 return {call,map,advance:n=>t+=n,alerts:()=>alerts};
};
test('paired device start, deduplication, consent, expiry and revoke',async()=>{
 const f=make(),c=f.call,session='11111111-1111-4111-8111-111111111111',share='22222222-2222-4222-8222-222222222222';
 assert.equal((await c('devices')).status,401);assert.equal((await c('enrol',{body:{label:'test'}})).status,401);
 const d=await (await c('enrol',{parent:true,body:{label:'test'}})).json(),a={device:d.id,token:d.token};
 assert.equal((await c('start',{...a,body:{id:session,subject:'French',pack:'lesson'}})).status,200);
 assert.equal((await c('start',{...a,body:{id:session}})).status,200);assert.equal(f.alerts(),1);
 assert.equal((await c('observe',{parent:true,device:d.id})).status,409);
 assert.equal((await c('share',{...a,body:{id:session,share,mode:'lesson',view:{heading:'Example',rows:[{kind:'text',text:'Synthetic'}]}}})).status,200);
 const obs=await (await c('observe',{parent:true,device:d.id})).json();assert.equal(obs.session.share.view.heading,'Example');
 assert.equal((await c('observe',a)).status,401);assert.equal((await c('offer',{...a,body:{id:session,share,description:{type:'offer',sdp:'v=0'}}})).status,409);
 f.advance(21000);assert.equal((await c('observe',{parent:true,device:d.id})).status,409);
 const devices=await (await c('devices',{parent:true})).json();assert.equal(devices.devices[0].session.share,null);
 assert.equal((await c('revoke',{parent:true,body:{device:d.id}})).status,200);
 assert.equal((await c('heartbeat',{...a,body:{id:session}})).status,401);
});
test('screen offer requires active consent; stop removes signaling; parent only can answer',async()=>{
 const f=make(),c=f.call,session=crypto.randomUUID(),share=crypto.randomUUID();
 const d=await (await c('enrol',{parent:true,body:{}})).json(),a={device:d.id,token:d.token};
 await c('start',{...a,body:{id:session}});
 await c('share',{...a,body:{id:session,share,mode:'screen'}});
 const offer={type:'offer',sdp:'v=0\r\n'},answer={type:'answer',sdp:'v=0\r\n'};
 assert.equal((await c('offer',{...a,body:{id:session,share,description:offer}})).status,200);
 assert.equal((await c('answer',{...a,body:{device:d.id,share,description:answer}})).status,401);
 assert.equal((await c('answer',{parent:true,body:{device:d.id,share,description:answer}})).status,200);
 assert.equal((await c('answer',{parent:true,body:{device:d.id,share,description:answer}})).status,409);
 assert.deepEqual((await (await c('answer-for-device',{...a,session})).json()).answer,answer);
 await c('stop-share',{...a,body:{id:session,share}});assert.equal((await c('observe',{parent:true,device:d.id})).status,409);
 assert.equal([...f.map.keys()].some(x=>x.includes('/offers/')||x.includes('/answers/')),false);
});
