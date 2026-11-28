import test from 'node:test';
import assert from 'node:assert/strict';
import {readDiagnosticSource,diagnosticSessions,buildDiagnostic,diagnosticMarkup} from '../french-teaching/v1/session-diagnostics.js';
import {unitsForTrack,guidedLesson} from '../french-teaching/v1/guided-lessons.js';
const owner='synthetic-private-owner',learner='adult',track='unlocking',T=Date.parse('2026-11-28T12:00:00Z'),M=60000;
const unit=unitsForTrack(track)[0],step=guidedLesson(unit.id).steps[0];
const scoped=(app,id,at,extra)=>({schema:1,id,appId:app,accountId:owner,learnerId:learner,at,...extra});
const answer=(id,at,sessionId,extra={})=>scoped('next-french-answers',id,at,{answerAudit:{version:1,ref:step.id+':first',activity:'Guided teaching',question:step.en,expected:step.fr,answer:'Synthetic learner answer',result:'incorrect',reason:'Synthetic correction',marker:'curriculum-v1',targetLang:'fr',support:'none',accepted:[step.fr],typing:[{secret:'do not export'}],context:{track,sessionId,unitId:unit.id,stepId:step.id,kind:'write',fr:step.fr,en:step.en,stage:step.stage,accountId:owner,private:'omit'},...extra}});
const rows=[answer('old',T,'private-old-session'),answer('first',T+60*M,'private-current-session'),answer('model',T+61*M,'private-current-session',{result:'model',answer:null,support:'worked-example'}),answer('plan',T+62*M,'private-current-session',{result:'signal',signal:{kind:'adaptive-plan',plan:{id:'adaptive-v1:synthetic',unitId:unit.id,target:step.fr,fr:step.fr,en:step.en,reason:'Synthetic selection reason',policyVersion:2,signalIds:['first:construction:synthetic','old','missing-source'],sessionId:'private-current-session'}}}),answer('different-track',T+63*M,'private-other',{context:{track:'michaela',sessionId:'private-other'}}),answer('missing',T+61*M,null)];
const j=scoped('next-french-journey','batch',T+64*M,{answerAudit:{marker:'session-journey-v1',context:{journeyBatch:[{id:'private-journey-id',at:T+59*M,sessionId:'private-current-session',track,type:'screen',page:'home',cards:[{kind:'learning-path',title:'Today',sequence:[{name:'Recall',status:'Due'}],accountId:owner}]},{id:'private-nav',at:T+80*M,sessionId:'nav-only',track,type:'screen',page:'journey'}]}}});
const progress=(id,at,ref)=>scoped('next-french',id,at,{concept:step.concept,phase:'practice',support:'none',score:{correct:1,total:1},source:{kind:'french-course',ref}});
const records=[...rows,j,progress('earlier',T-M,step.id+':complete'),progress('observed',T+61*M,step.id+':first'),progress('unrelated',T+61*M,'guided-v2:foreign:guided:0:complete')];
function mock(items=records){
 const calls=[],auth={currentUser:{uid:owner}};
 const firestore={collection(_db,...p){assert.deepEqual(p,['families',owner,'learners',learner,'progress']);return p;},documentId:()=> '__name__',where:(k,op,v)=>({k,op,v}),query:(col,...filters)=>({col,filters}),getDocsFromServer:async q=>{
  calls.push(q);const prefix=q.filters[0].v;
  const docs=items.filter(e=>('evidence-'+e.appId+'-v1-'+e.id).startsWith(prefix));
  return {forEach(cb){for(const e of docs)cb({id:'evidence-'+e.appId+'-v1-'+e.id,data:()=>({schema:1,app:e.appId,ownerUid:e.accountId,learnerId:e.learnerId,event:e})})}};
 }};
 return {context:{auth,firestore,db:{},ownerUid:owner},calls};
}
test('read-only server export selects real exercise sessions and keeps questions and decision reasons',async()=>{
 const {context,calls}=mock(),source=await readDiagnosticSource(context,learner,track);
 assert.equal(calls.length,3);assert.equal(source.readDocuments,records.length);
 assert.equal(source.answers.length,5);
 const ss=diagnosticSessions(source);assert.equal(ss.length,2);assert.equal(ss[0].exercises,2);
 const r=buildDiagnostic(source);
 assert.equal(r.sessions.length,1);assert.equal(r.counts.exerciseRecords,2);assert.equal(r.counts.signals,1);
 assert.equal(r.counts.journeyEvents,1);assert.equal(r.counts.unlinkedAuditsInWindow,1);
 assert.equal(r.attempts[0].question,step.en);assert.equal(r.attempts[0].answer,'Synthetic learner answer');assert.equal(r.attempts[0].expected,step.fr);
 assert.equal(r.attempts[2].signal.plan.reason,'Synthetic selection reason');
 assert.equal(r.attempts[2].signal.plan.policyVersion,2);
 assert.deepEqual(r.attempts[2].signal.plan.linkedAuditRecords,['A1','P1']);assert.equal(r.attempts[2].signal.plan.priorSignalCount,1);assert.equal(r.attempts[2].signal.plan.unresolvedSignalCount,1);assert.equal(r.priorLinkedAudits.length,1);
 assert.equal(r.progress.length,1);assert.equal(r.priorRelevantProgress.length,1);
 assert.ok(r.authoredSteps.some(s=>s.id===step.id));
 const json=JSON.stringify(r);assert.doesNotMatch(json,/synthetic-private-owner|private-old-session|private-current-session|private-journey-id|do not export|guided-v2:foreign|nav-only/);
 const combined=buildDiagnostic(source,{includePrevious:true});assert.equal(combined.sessions.length,2);assert.equal(combined.counts.exerciseRecords,3);
 assert.equal(buildDiagnostic(source,{sessionIndex:1}).counts.exerciseRecords,1);
});
test('cloud read failure, wrong identity, malformed scope and account switch fail closed',async()=>{
 const {context,calls}=mock();
 context.auth.currentUser={uid:'wrong'};await assert.rejects(readDiagnosticSource(context,learner,track),/authorised/);assert.equal(calls.length,0);
 const denied=mock();denied.context.firestore.getDocsFromServer=async()=>{throw Error('permission denied')};
 await assert.rejects(readDiagnosticSource(denied.context,learner,track),/No local cache/);
 const mixed=mock([...records,{...rows[0],id:'wrong-learner',learnerId:'sai'}]);
 await assert.rejects(readDiagnosticSource(mixed.context,learner,track),/scope mismatch/);
 const switched=mock(),fn=switched.context.firestore.getDocsFromServer;
 switched.context.firestore.getDocsFromServer=async q=>{const r=await fn(q);switched.context.auth.currentUser={uid:owner};return r;};
 await assert.rejects(readDiagnosticSource(switched.context,learner,track));
});
test('JSON preview escapes submitted text, and empty history never invents an exercise',async()=>{
 const {context}=mock(),source=await readDiagnosticSource(context,learner,track);
 const r=buildDiagnostic(source);
 r.attempts[0].answer='</textarea><script>bad</script>';
 const html=diagnosticMarkup({source,report:r,sessionIndex:0,includePrevious:false,busy:false});
 assert.match(html,/Copy session JSON/);assert.match(html,/Download JSON/);assert.doesNotMatch(html,/<script>/);
 assert.match(html,/&lt;\/textarea&gt;/);
 assert.throws(()=>buildDiagnostic({...source,answers:[],journey:[]}),/No recorded exercise session/);
 assert.doesNotMatch(diagnosticMarkup({busy:false}),/Copy session JSON/);
});

test('unfinished formal check does not expose hidden corrections, linked scores or outcome events',async()=>{
 const group='assess-v1:'+unit.id+':day1',ref=group+':0:recall';
 const locked=answer('locked',T+90*M,'locked-session',{ref,question:'Synthetic question',answer:'My attempt',expected:'WITHHELD MODEL',accepted:['WITHHELD MODEL'],checkGroup:group,context:{track,sessionId:'locked-session',unitId:unit.id,stage:'day1',fr:'WITHHELD MODEL',en:'Synthetic question'}});
 const j2=scoped('next-french-journey','locked-batch',T+91*M,{answerAudit:{marker:'session-journey-v1',context:{journeyBatch:[{id:'locked-journey',at:T+90*M,track,sessionId:'locked-session',type:'exercise-result',ref,outcome:'incorrect'}]}}});
 const {context}=mock([...records,locked,j2,progress('locked-score',T+90*M,ref)]);
 const report=buildDiagnostic(await readDiagnosticSource(context,learner,track));
 assert.equal(report.attempts[0].result,'withheld');assert.equal(report.counts.withheldCorrections,1);
 assert.equal(report.attempts[0].answer,'My attempt');
 assert.doesNotMatch(JSON.stringify(report),/WITHHELD MODEL/);
 assert.equal(report.progress.length,0);assert.equal(report.journey[0].outcome,undefined);
});
