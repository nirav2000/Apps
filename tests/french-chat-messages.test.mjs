import test from 'node:test';
import assert from 'node:assert/strict';
import {CHAT_MESSAGES,CHAT_MARKER,chatVariants,markChatMessage,chatState,coverage,demoSample,importMessageSample,validSample,chooseChatMessage,chatFrenchMarkup} from '../french-teaching/v1/chat-french.js';
const now=Date.parse('2026-11-28T12:00:00Z'),DAY=86400000,byId=id=>CHAT_MESSAGES.find(m=>m.id===id);
const audit=(id,ref,at,result='correct',support='none',answer=byId(id).fr)=>({at,answerAudit:{marker:CHAT_MARKER,ref,result,support,targetLang:'fr',answer,expected:byId(id).fr,context:{track:'chat-french',stepId:id}}});
test('whole-message sample counts every line and requires every sentence, preserving frequency',()=>{
 const sample=importMessageSample('Continue.\nContinue.\nContinue. Try again.\nUnknown detailed request.\nCan you help me?');
 assert.deepEqual(sample,[['continue'],['continue'],['continue','again'],null,['help']]);assert.ok(validSample(sample));
 assert.equal(coverage(sample,chatState([],now)).percent,0);
 const results=[audit('continue','a',now-1000),audit('again','b',now-500,'model','worked-example')];
 const partial=coverage(sample,chatState(results,now));assert.equal(partial.percent,40);assert.equal(partial.mapped,4);assert.equal(partial.retainedPercent,0);
 const known=coverage(sample,chatState([...results,audit('again','c',now-200),audit('help','d',now-100)],now));assert.equal(known.percent,80);
 assert.ok(!validSample([['unknown']]));
 assert.throws(()=>importMessageSample(''));
});
test('retention requires a distinct unaided answer at least a day later; mistakes revoke credit',()=>{
 const sample=[['continue']],early=audit('continue','one',now-2*DAY),late=audit('continue','two',now-1000);
 assert.equal(coverage(sample,chatState([early],now)).retainedPercent,0);
 assert.equal(coverage(sample,chatState([early,late],now)).retainedPercent,100);
 assert.equal(coverage(sample,chatState([early,{...late,answerAudit:{...late.answerAudit,ref:'one'}}],now)).retainedPercent,0);
 assert.equal(coverage(sample,chatState([early,late,audit('continue','three',now,'incorrect','none','wrong')],now)).percent,0);
 assert.equal(coverage(sample,chatState([audit('continue','assisted',now,'correct','small-prompt')],now)).percent,0);
});
test('next practice is frequency-weighted, excludes the last message, and never counts partial answers',()=>{
 const sample=importMessageSample('Try again.\nTry again.\nContinue.');
 assert.equal(chooseChatMessage([],sample,'',now).id,'again');
 assert.notEqual(chooseChatMessage([],sample,'again',now).id,'again');
 assert.ok(markChatMessage(byId('explain'),'Est-ce que tu peux m’expliquer ça ?'));
 assert.ok(!markChatMessage(byId('explain'),'expliquer'));
 assert.ok(chatVariants(byId('explain')).length>1);
 assert.equal(new Set(CHAT_MESSAGES.map(m=>m.id)).size,CHAT_MESSAGES.length);
 assert.ok(demoSample().length>=70);
 const html=chatFrenchMarkup({audits:[],sample,current:byId('explain')});
 assert.match(html,/Your sample/);assert.doesNotMatch(html,/Peux-tu m’expliquer ça/);
 assert.match(chatFrenchMarkup({audits:[],sample,current:byId('explain'),feedback:{model:true}}),/Peux-tu m’expliquer ça/);
});
