import test from 'node:test';
import assert from 'node:assert/strict';
import {constructedPractice,responsivePlan,responsiveCoreStep,focusedAssessmentItem,responsiveRecallItem,optionalPracticeCount,attemptedOptionalRefs,taughtExpressions,completeUtterance,contextualBypass,sentenceContext} from '../french-teaching/v1/responsive-practice.js';
import {guidedLesson} from '../french-teaching/v1/guided-lessons.js';
import {assessmentDeck,STAGES} from '../french-teaching/v1/assessment.js';
import {curriculumVariants,departureNote} from '../french-teaching/v1/curriculum-meta.js';
import {practiceKey} from '../french-teaching/v1/unlocking-adaptive.js';
const now=Date.parse('2026-11-28T12:00:00Z'),unit='unlock2-expand-moving',track='unlocking',sessionId='synthetic-session';
const seed=(unit,frs)=>guidedLesson(unit).steps.filter(s=>s.stage==='present'&&frs.some(fr=>practiceKey(fr)===practiceKey(s.fr))).map((s,i)=>({at:now-100000+i,source:{ref:s.id+':complete'},score:{correct:0,total:0}}));
const evidence=seed(unit,['je dois','on doit','partir','je peux','tu peux','je vais','manger','attendre un peu','préparer le bateau']);
const status={unit:{id:unit},mode:'resume',next:{id:'synthetic-anchor',stage:'guided'},teaching:{coreCompleted:10,repairCompleted:0}};
const audit=(id,expected,answer=expected,result='correct',extra={},at=now-1000)=>({id,at,answerAudit:{ref:id,targetLang:'fr',result,support:'none',question:'Synthetic translation',answer,expected,context:{track,unitId:unit,sessionId,kind:'write',stage:'guided'},...extra}});
const options=audits=>({status,evidence,audits,sessionId,track,now});
test('new practice is composed only from taught compatible chunks, excludes protected items',()=>{
 const all=constructedPractice(evidence,unit),known=new Set(taughtExpressions(evidence).map(p=>practiceKey(p.fr)));
 assert.ok(all.some(p=>practiceKey(p.fr)==='je peux partir'));
 assert.ok(all.every(p=>p.parts.every(x=>known.has(practiceKey(x)))));
 assert.ok(!all.some(p=>p.fr.includes('réserver')));
 const reserved=new Set(STAGES.flatMap(s=>assessmentDeck(unit,s.id)).filter(p=>p.kind==='application'||p.kind==='transfer').map(p=>practiceKey(p.fr)));
 assert.ok(all.every(p=>!reserved.has(practiceKey(p.fr))));
});
test('latest independent answer generates a distinct longer sentence; no model or formal check triggers it',()=>{
 const row=audit('success','je dois');
 const p=responsivePlan(options([row]));assert.ok(p);assert.equal(p.policyVersion,4);assert.equal(p.mode,'recall');assert.ok(practiceKey(p.fr).startsWith('je dois '));assert.notEqual(practiceKey(p.fr),'je dois');assert.deepEqual(p.signalIds,['success']);
 const changed=responsivePlan(options([row,audit('new','je peux','je peux','correct',{},now-500)]));assert.ok(changed);assert.ok(practiceKey(changed.fr).startsWith('je peux '));assert.notEqual(p.id,changed.id);
 assert.equal(responsivePlan(options([audit('model','je dois',null,'model',{support:'worked-example'})])),null);
 assert.equal(responsivePlan(options([audit('formal','je dois','je dois','correct',{checkGroup:'formal-check'})])),null);
 assert.equal(responsivePlan(options([audit('insert','je dois','je dois','correct',{context:{track,unitId:unit,sessionId,kind:'write',stage:'adaptive'}})])),null);
 const saved={id:'p',at:now-400,answerAudit:{signal:{kind:'adaptive-plan',plan:p},context:{track,unitId:unit,sessionId}}};
 assert.equal(responsivePlan(options([row,saved])).id,p.id);
 assert.equal(responsivePlan(options([row,saved,audit(p.id+':first',p.fr,p.fr,'correct',{},now-200)])),null);
});
test('specific repair isolates known missing expression and retains original obligation identity',()=>{
 const item={ref:'assess-v1:synthetic:day1:1:recall',unitId:unit,fr:'Je dois manger.',en:'I must eat.',concept:'synthetic'};
 const wrong=audit(item.ref,item.fr,'Je dois manjer','incorrect');
 const repair=focusedAssessmentItem(item,[wrong],evidence);
 assert.equal(repair.ref,item.ref);assert.equal(repair.fr,item.fr);assert.equal(repair.en,item.en);assert.equal(repair.focusTarget,'manger');assert.equal(repair.originalFrench,item.fr);
 const multiple=audit(item.ref,item.fr,'Tu peux partir','incorrect');
 assert.equal(focusedAssessmentItem(item,[multiple],evidence),item);
 const plan=responsivePlan(options([wrong]));assert.ok(plan);assert.equal(plan.mode,'model');assert.ok(completeUtterance(plan.fr));assert.ok(plan.fr.includes('manger'));assert.notEqual(practiceKey(plan.fr),practiceKey(item.fr));
});
test('optional obligations are counted once, including failed attempts, only in the selected session',()=>{
 const records=[audit('old:repair:complete','x','y','incorrect'),audit('old:repair:complete','x','x'),audit('old:adaptive-recall','z'),audit('formal','x'),audit('another:repair:complete','x','x','correct',{context:{track,sessionId:'earlier'}})];
 assert.equal(optionalPracticeCount(records,sessionId),2);
 assert.deepEqual([...attemptedOptionalRefs(records,sessionId)],['old:repair:complete','old:adaptive-recall']);
});
test('covered known blocks may become unaided writing; introductions and protected questions remain intact',()=>{
 const step=guidedLesson(unit).steps.find(s=>s.stage==='guided'&&practiceKey(s.fr)==='je dois partir');
 assert.ok(step);
 const model=audit('model','je dois',null,'model',{support:'worked-example',context:{track,unitId:unit,sessionId,kind:'model',stage:'present'}});
 const taught=[...evidence,{at:now-2000,source:{ref:step.id+':complete'}}];
 const chosen=responsiveCoreStep(step,status,taught,[model]);
 assert.equal(chosen.id,step.id);assert.equal(chosen.kind,'write');assert.equal(chosen.support,'none');
 assert.equal(responsiveCoreStep({...step,stage:'independent'},status,evidence,[model]).kind,'model');
 assert.equal(responsiveCoreStep({...step,stage:'present',unlockAction:'introduce'},status,evidence,[model]).kind,'model');
});
test('a recent exact optional recall is not immediately repeated',()=>{
 const item={ref:'test',unitId:unit,fr:'Un mot inconnu.',en:'An unknown word.'};
 assert.equal(responsiveRecallItem(item,[audit('recent',item.fr)],evidence,now),null);
});

test('departure alternatives preserve meaning and are not a global synonym rule',()=>{
 assert.ok(curriculumVariants('Je peux partir.','I can leave.').includes('je peux sortir'));
 assert.ok(curriculumVariants('Je peux partir.','I can leave.').includes('je peux partir'));
 assert.ok(!curriculumVariants('Je peux partir.','I can leave.').includes('partir'));
 assert.ok(!curriculumVariants('Je peux partir.','I can leave.').includes('je dois partir'));
 assert.ok(!curriculumVariants('Je dois partir.','I must set off.').includes('je dois sortir'));
 assert.match(departureNote('Je peux partir.','I can leave.'),/exit a place/);
});
test('sentence teaching is connected, optional and never bypasses a protected check',()=>{
 const step={id:'example',unitId:unit,track,stage:'guided',kind:'model',unlockAction:'recall',fr:'Je peux',en:'I can'};
 const target={...step,fr:'Je peux partir.',en:'I can leave.'};
 const c=sentenceContext(target,evidence);
 assert.equal(c.example.fr,target.fr);assert.ok(c.swap);assert.ok(c.reply);assert.match(c.reply.fr,/tout à l’heure/);
 assert.equal(sentenceContext({...target,stage:'independent'},evidence),null);
 assert.ok(contextualBypass(step,{...status,steps:[step,{...target,id:'next'}]},evidence));
 assert.equal(contextualBypass({...step,stage:'independent'},{...status,steps:[step,target]},evidence),false);
 assert.equal(responsiveCoreStep(step,status,evidence,[audit('m','je peux',null,'model')]).kind,'model');
 assert.ok(!completeUtterance('je peux'));assert.ok(!completeUtterance('partir'));
 assert.ok(completeUtterance('Je peux partir.'));
});
