import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('./device-panel.js',import.meta.url),'utf8');
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.style={};this.value='';this.open=false;this.events={};this.textContent=''}
 append(...xs){for(const x of xs){if(typeof x!=='string')x.parent=this;this.children.push(x)}}
 replaceChildren(...xs){this.children=[];this.textContent='';this.append(...xs)}
 after(x){this.afterElement=x}
 before(x){this.beforeElement=x}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)}
 querySelectorAll(tag){return this.children.flatMap(x=>typeof x==='string'?[]:[...(x.tag===tag?[x]:[]),...x.querySelectorAll(tag)])}
 querySelector(tag){return this.querySelectorAll(tag)[0]}
 addEventListener(k,f){this.events[k]=f}
}
test('pending words appear automatically, confirmed and denied by internal request ID, manual words ignore case',async()=>{
 const nodes=new Map(),events={};const get=id=>{if(!nodes.has(id))nodes.set(id,new Element('div'));return nodes.get(id)};
 const panel=get('approvals');panel.append(new Element('summary'));
 const requests=[{code:'abcde12345',phrase:'sun river',label:'FrenchStories',device:'Mac',until:Date.now()+120000},{code:'12345abcde',phrase:'apple moon',label:'Tang Maths',device:'Mac',until:Date.now()+120000}];
 const calls=[];
 const call=async(action,data)=>{calls.push([action,data]);if(action==='pending')return requests.slice();if(action==='list')return [];if(action==='review')return requests.find(x=>x.phrase===data.code);if(['approve','deny'].includes(action)){requests.splice(requests.findIndex(x=>x.code===data.code),1);return {ok:true}}throw Error(action)};
 vm.runInNewContext(source,{AppDevice:{client:()=>({button(){}}),call},authHeaders:()=>({'X-App-Monitor-Session':'test-admin'}),document:{getElementById:get,createElement:tag=>new Element(tag),addEventListener(){},hidden:false},window:{addEventListener:(k,f)=>events[k]=f},location:{hash:''},setInterval(){},Date,JSON});
 events['app-monitor-privacy-auth']({detail:{authenticated:true}});
 await new Promise(r=>setImmediate(r));
 const list=get('pendingApprovals');
 assert.equal(panel.open,true);assert.equal(panel.querySelector('summary').textContent,'Login approvals (2)');
 assert.equal(list.children[0].querySelector('strong').textContent,'sun river');
 await list.children[0].querySelectorAll('button').find(b=>b.textContent==='Confirm').onclick();
 assert.deepEqual(JSON.parse(JSON.stringify(calls.find(x=>x[0]==='approve'))),['approve',{code:'abcde12345'}]);
 get('approvalCode').value='  APPLE   MOON ';
 await get('approvalCode').afterElement.onclick();
 assert.equal(JSON.parse(JSON.stringify(calls.find(x=>x[0]==='review')))[1].code,'apple moon');
 const manual=get('approvalResult').children[0];
 await manual.querySelectorAll('button').find(b=>b.textContent==='Deny').onclick();
 assert.deepEqual(JSON.parse(JSON.stringify(calls.find(x=>x[0]==='deny'))),['deny',{code:'12345abcde'}]);
 events['app-monitor-privacy-auth']({detail:{authenticated:false}});
 assert.equal(list.children.length,0);assert.equal(panel.open,false);
});
