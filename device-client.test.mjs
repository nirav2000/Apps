import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
const source=readFileSync(new URL('./device-client.js',import.meta.url),'utf8');
const storage=()=>{const m=new Map;return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}};
const key='approved.v1.frenchstories-sync', token='dg_'+'a'.repeat(64);
function fixture(){
 const localStorage=storage(),state={status:200,scope:'frenchstories-sync',target:'',requests:0,expiry:Date.now()+3600000};
 function tab(){
  const sessionStorage=storage(),window={};
  const fetch=async(url,opts)=>{
   if(url.endsWith('/request')){state.requests++;return new Response('{}',{status:429})}
   if(state.status===0)throw new TypeError('Network offline');
   return new Response(JSON.stringify({ok:true,method:'device',scope:state.scope,target:state.target,expiresAt:new Date(state.expiry).toISOString()}),{status:state.status})
  };
  vm.runInNewContext(source,{window,localStorage,sessionStorage,fetch,crypto:webcrypto,TextEncoder,Date,Error,Object,Array,Uint8Array});
  return {sessionStorage,client:window.AppDevice.client}
 }
 return {localStorage,state,tab}
}
test('legacy approval migrates only after verification and survives new tabs',async()=>{
 const f=fixture(),a=f.tab();a.sessionStorage.setItem(key,token);assert.equal(f.localStorage.getItem(key),null);
 await a.client('frenchstories-sync').check();assert.equal(f.localStorage.getItem(key),token);assert.equal(a.sessionStorage.getItem(key),null);
 const b=f.tab();assert.equal((await b.client('frenchstories-sync').request()).token,token);assert.equal(f.state.requests,0);assert.equal(b.client('frenchstories-reader').token(),'')
});
test('temporary service and network failures preserve approved grant',async()=>{
 const f=fixture(),a=f.tab();f.localStorage.setItem(key,token);
 for(const status of [503,502,0]){f.state.status=status;await assert.rejects(a.client('frenchstories-sync').request());assert.equal(f.localStorage.getItem(key),token)}
 assert.equal(f.state.requests,0)
});
test('revocation and expiration invalidate remembered grant',async()=>{
 for(const status of [401,403,200]){const f=fixture(),a=f.tab();f.localStorage.setItem(key,token);f.state.status=status;if(status===200)f.state.expiry=Date.now()-10;
 await assert.rejects(a.client('frenchstories-sync').check());assert.equal(f.localStorage.getItem(key),null)}
});
test('scope mismatch cannot unlock another app',async()=>{
 const f=fixture(),a=f.tab();f.localStorage.setItem(key,token);f.state.scope='monitor';
 await assert.rejects(a.client('frenchstories-sync').check());assert.equal(f.localStorage.getItem(key),null)
});
test('resource publishing grant cannot be reused for another collection',async()=>{
 const f=fixture(),a=f.tab();f.state.scope='resource-publish';f.state.target='rd-one';f.localStorage.setItem('approved.v1.resource-publish',token);
 assert.equal((await a.client('resource-publish').request('rd-one')).target,'rd-one');
 await assert.rejects(a.client('resource-publish').request('rd-two'));assert.equal(f.state.requests,1)
});
test('clear removes stored token across tabs',async()=>{
 const f=fixture(),a=f.tab(),b=f.tab();f.localStorage.setItem(key,token);a.client('frenchstories-sync').clear();assert.equal(b.client('frenchstories-sync').token(),'')
});
