import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('./app-registry-ui.js',import.meta.url),'utf8');
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.style={};this.value='';this.open=false;this.events={};this.textContent=''}
 append(...xs){this.children.push(...xs)}
 replaceChildren(...xs){this.children=xs}
 setAttribute(){}
 addEventListener(k,f){this.events[k]=f}
 querySelectorAll(tag){return this.children.flatMap(x=>[...(x.tag===tag?[x]:[]),...x.querySelectorAll(tag)])}
 querySelector(tag){if(tag==='option[value=dedicated]')return this.children.find(x=>x.value==='dedicated');return this.querySelectorAll(tag)[0]}
 reset(){for(const field of [...this.querySelectorAll('input'),...this.querySelectorAll('select')])field.value=field.children[0]?.value||''}
 scrollIntoView(){}
}
test('registration draft prefills only after sign-in; no mutation until explicit form submit',async()=>{
 const panel=new Element('details'),root=new Element('div'),events={},calls=[];
 const draft={appId:'new-private-app',name:'Example',url:'https://nirav2000.github.io/Example/',source:'github',resources:['data.json'],approvalDuration:'until-revoked'};
 const location={hash:'#appRegistration?draft='+encodeURIComponent(JSON.stringify(draft))};
 let authenticated=false;
 vm.runInNewContext(source,{document:{getElementById:id=>id==='appRegistration'?panel:root,createElement:tag=>new Element(tag)},window:{addEventListener:(k,f)=>events[k]=f},location,URLSearchParams,authHeaders:()=>authenticated?{'X-App-Monitor-Session':'mock-admin'}:{},history:{replaceState:(_,__,hash)=>location.hash=hash},confirm:()=>true,fetch:async(url,o)=>{calls.push([url,o]);return {ok:true,json:async()=>({apps:[]})}}});
 assert.equal(panel.open,false);assert.equal(calls.length,0);
 authenticated=true;events['app-monitor-privacy-auth']({detail:{authenticated:true}});
 assert.equal(panel.open,true);assert.equal(calls.length,0);
 const form=root.querySelector('form'),fields=[...form.querySelectorAll('input'),...form.querySelectorAll('select')];
 assert.equal(fields.find(x=>x.name==='appId').value,draft.appId);
 assert.equal(fields.find(x=>x.name==='resources').value,'data.json');
 await form.onsubmit({preventDefault(){}});
 const post=calls.find(([,o])=>o.method==='POST');assert.ok(post);assert.deepEqual(JSON.parse(post[1].body),{...draft,enabled:true});
 assert.equal(location.hash,'#appRegistration');
});
