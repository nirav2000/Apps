// Live, deterministic practice choices. Authored teaching/assessment IDs remain
// stable. Generated questions are private practice, never unseen-transfer scores.
import {unitsForTrack,guidedLesson} from './guided-lessons.js';
import {assessmentDeck,STAGES} from './assessment.js';
import {pileCombinations} from './unlocking-expansion.js';
import {practiceKey,practiceLedger,meaningfulVariation} from './unlocking-adaptive.js';
import {frenchTokens,containsTarget,missedLanguageTargets,likelyTypingSlip,malformedAutoTarget,compareFrench} from './revision-signals.js';
import {adaptivePlans} from './adaptive-teaching.js';
const MIN=60000,DAY=86400000;
const n=practiceKey;
const pair=(fr,en,parts=[fr])=>({fr,en,parts});
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const lower=s=>s.charAt(0).toLowerCase()+s.slice(1);
const clean=s=>String(s||'').replace(/[.!?]+$/,'').trim();
const hash=s=>{let h=2166136261;for(const c of s){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return (h>>>0).toString(36)};
const at=r=>Number(r.at)||0;
const rows=(audits,track='unlocking')=>audits.filter(r=>r.answerAudit?.context?.track===track).slice().sort((a,b)=>at(a)-at(b));
const typed=a=>a.targetLang==='fr'&&a.support==='none'&&['correct','incorrect','unknown','revealed'].includes(a.result)&&!['model','listen','transcribe','choice','workshop'].includes(a.context?.kind)&&!['revision-v1','unscored','listening-rebuild-v1'].includes(a.marker);
const active=a=>typed(a)&&!a.checkGroup&&a.context?.stage!=='baseline'&&!a.ref?.includes(':repair:complete');
let reserved;
function protectedFrench(){
 if(reserved)return reserved;
 reserved=new Set();
 for(const u of unitsForTrack('unlocking')){
  for(const s of STAGES)for(const x of assessmentDeck(u.id,s.id))if(['application','transfer'].includes(x.kind))reserved.add(n(x.fr));
  for(const x of guidedLesson(u.id).steps)if(['independent','transfer','review'].includes(x.stage))reserved.add(n(x.fr));
 }
 return reserved;
}
export function taughtExpressions(entries,track='unlocking'){
 const refs=new Set(entries.map(e=>e.source?.ref)),out=[];
 for(const u of unitsForTrack(track))for(const s of guidedLesson(u.id).steps){
  if(!refs.has(s.id+':complete')||['independent','transfer','review'].includes(s.stage)||!s.fr||!s.en)continue;
  out.push({...pair(s.fr,s.en),unitId:u.id});
  for(const p of s.components||[])if(p.fr&&p.en)out.push({...pair(p.fr,p.en),unitId:u.id});
 }
 return [...new Map(out.map(p=>[p.unitId+'|'+n(p.fr),p])).values()];
}
const modalFrames=[
 ['je dois','I must'],['on doit','We must'],['je peux','I can'],['tu peux','You can'],['je vais','I am going to'],['je veux','I want to'],['je voudrais','I would like to'],
 ['nous devons','We must'],['nous pouvons','We can'],['vous pouvez','You can'],['il doit','He must'],['elle doit','She must']
];
const adjectives=[['intéressant','interesting'],['différent','different'],['pratique','practical'],['possible','possible'],['urgent','urgent'],['normal','normal'],['important','important'],['logique','logical'],['fantastique','fantastic'],['magnifique','magnificent']];
const infinitive=/^(?:partir|y aller|attendre|manger|préparer|chercher|ranger|aider|visiter|réserver|écouter|étudier|travailler|acheter|organiser|terminer|changer|faire|gréer|barrer|virer|empanner|venir|parler)(?:\s|$)/i;
// Recombine only explicitly compatible, taught chunks. Token membership alone
// does not licence a new grammatical construction.
export function constructedPractice(entries,unitId){
 const known=taughtExpressions(entries),keys=new Set(known.map(p=>n(p.fr))),local=known.filter(p=>p.unitId===unitId);
 const has=s=>keys.has(n(s)),out=[];
 const actions=known.filter(p=>infinitive.test(p.fr)&&/^to /i.test(p.en)&&!/[?]/.test(p.fr));
 for(const [frame,en] of modalFrames)if(has(frame))for(const action of actions){
  if(!local.some(p=>n(p.fr)===n(frame)||n(p.fr)===n(action.fr)))continue;
  out.push(pair(cap(frame)+' '+lower(clean(action.fr))+'.',en+' '+clean(action.en).replace(/^to /i,'').split(/\s*\/\s*/).at(-1)+'.',[frame,action.fr]));
 }
 if(has("c'est")){
  const adj=adjectives.filter(([fr])=>has(fr));
  for(const [a,ae] of adj)for(const [b,be] of adj)for(const [join,eng] of [['et','and'],['mais','but']])if(a!==b&&has(join)&&local.some(p=>n(p.fr)===a||n(p.fr)===b||n(p.fr)==="c'est"))
   out.push(pair("C’est "+a+' '+join+' '+b+'.','It is '+ae+' '+eng+' '+be+'.',["c’est",a,join,b]));
 }
 const u=unitsForTrack('unlocking').find(x=>x.id===unitId);
 if(u)for(const s of guidedLesson(u.id).steps.filter(s=>s.workshop)){
  for(const p of pileCombinations(s.workshop)){
   if(p.parts.every(x=>!x.fr||has(x.fr)))out.push(pair(p.fr,p.en,p.parts.map(x=>x.fr).filter(Boolean)));
  }
 }
 const blocked=protectedFrench();
 return [...new Map(out.filter(p=>!blocked.has(n(p.fr))&&p.parts.every(has)).map(p=>[n(p.fr),p])).values()];
}
function focusTarget(a,known){
 if(!a||!a.expected||!a.answer||a.result!=='incorrect')return null;
 // Preserve strict scores, but a missing apostrophe / accidental punctuation
 // does not establish a grammatical weakness. Accents are NOT stripped.
 const compact=s=>n(s).replace(/['\s]/g,'');
 if(compact(a.answer)===compact(a.expected)||likelyTypingSlip(a.answer,a.expected))return {kind:'slip'};
 const diffs=compareFrench(a.answer,a.expected);
 const near=diffs.filter(x=>x.kind!=='match'&&x.right&&x.near).map(x=>x.right.text||a.expected.slice(x.right.start,x.right.end));
 const targets=[...missedLanguageTargets(a.answer,a.expected).map(t=>t.word),...near].filter(t=>t&&!malformedAutoTarget(t));
 const available=known.filter(p=>p.en&&n(p.fr)!==n(a.expected)&&frenchTokens(p.fr).length<=4&&targets.some(t=>n(t)===n(p.fr)));
 const errors=diffs.filter(d=>d.kind!=='match');
 const exact=available.filter(p=>{const wanted=frenchTokens(p.fr).map(t=>t.key);return errors.length>0&&errors.every(d=>d.right&&wanted.includes(d.right.key));}).sort((x,y)=>frenchTokens(x.fr).length-frenchTokens(y.fr).length)[0];
 return exact?{kind:'focus',...exact}:null;
}
export function focusedAssessmentItem(item,audits,entries){
 const source=rows(audits).filter(r=>r.answerAudit.ref===item.ref&&r.answerAudit.result==='incorrect').at(-1);
 const focus=focusTarget(source?.answerAudit,taughtExpressions(entries));
 if(focus?.kind!=='focus')return item;
 return {...item,fr:focus.fr,en:focus.en,focusTarget:focus.fr,originalFrench:item.fr,selectionReason:'Repair the specific missing expression, not the whole sentence.'};
}
export function responsiveRecallItem(item,audits,entries,now=Date.now()){
 const history=rows(audits),ledger=practiceLedger(audits,'unlocking',now);
 const repair=history.filter(r=>r.answerAudit.ref===item.ref+':repair:complete'&&r.answerAudit.result==='correct').at(-1)?.answerAudit;
 const focused=focusedAssessmentItem(item,audits,entries);
 const target=repair?.context?.focusTarget||focused.focusTarget||item.fr;
 const candidates=constructedPractice(entries,item.unitId).filter(p=>containsTarget(p.fr,target)&&!ledger.recentlySeen(p.fr)&&!ledger.recentlySimilar(p.fr)&&meaningfulVariation(p.fr,item.fr));
 const candidate=candidates.sort((a,b)=>Math.abs(frenchTokens(a.fr).length-Math.max(4,ledger.longest+1))-Math.abs(frenchTokens(b.fr).length-Math.max(4,ledger.longest+1))||n(a.fr).localeCompare(n(b.fr)))[0];
 if(candidate)return {...item,...candidate,focusTarget:target,originalFrench:item.fr,selectionReason:'Retrieve the repaired expression in a fresh construction.'};
 if(focused.focusTarget&&!ledger.recentlySeen(focused.fr))return {...focused,selectionReason:'Recall only the previously repaired expression.'};
 if(ledger.recentlySeen(item.fr))return null;
 return {...item,selectionReason:'No safe fresh equivalent; use this due recall once.'};
}
export function attemptedOptionalRefs(audits,sessionId){
 if(!sessionId)return new Set();
 return new Set(rows(audits).filter(r=>r.answerAudit.context?.sessionId===sessionId&&r.answerAudit.result!=='signal'&&(/:adaptive-recall$|:repair:complete$/.test(r.answerAudit.ref))).map(r=>r.answerAudit.ref));
}
export function optionalPracticeCount(audits,sessionId){return attemptedOptionalRefs(audits,sessionId).size;}
// Introductions stay explicit. Once several blocks have been presented,
// obtain genuine written evidence rather than calling every oral model recall.
export function responsiveCoreStep(step,status,entries,audits,now=Date.now()){
 if(!step||step.track!=='unlocking'||step.kind!=='model'||!['recall','build'].includes(step.unlockAction)||!['guided','recap'].includes(step.stage)||status.teaching.coreCompleted<4)return step;
 const known=taughtExpressions(entries),keys=new Set(known.map(p=>n(p.fr)));
 if(!keys.has(n(step.fr))&&!(step.components?.length&&step.components.every(p=>keys.has(n(p.fr)))))return step;
 const relevant=rows(audits).filter(r=>r.answerAudit.context?.unitId===step.unitId&&r.answerAudit.result!=='signal');
 const latest=relevant.at(-1)?.answerAudit;
 if(!latest||typed(latest)&&latest.result==='correct'||latest.context?.liveRecall)return step;
 const ledger=practiceLedger(audits,'unlocking',now);
 if(ledger.recallCount(step.fr)>0&&ledger.lastFailure(step.fr)<(ledger.lastSeen(step.fr)||0))return step;
 return {...step,kind:'write',unlockAction:'write',support:'none',modelInitiallyShown:false,liveRecall:true,
  selectionReason:'The building blocks have been taught; measure unaided production instead of another oral model.',
  prompt:'Use the building blocks you already know. Write the French without looking.'};
}
// Re-evaluate after each answer, with bounded optional interventions and a
// separate immutable plan. A successful model is never a successful recall.
export function responsivePlan({status,audits,evidence,sessionId,track,now=Date.now()}){
 if(track!=='unlocking'||!status?.next||!['new','resume'].includes(status.mode)||!['guided','recap','present'].includes(status.next.stage))return null;
 const unitId=status.unit.id,position=status.teaching.coreCompleted+status.teaching.repairCompleted;
 const plans=adaptivePlans(audits,unitId);
 const pending=plans.find(p=>p.policyVersion===3&&!p.complete&&p.anchorStepId===status.next.id);
 if(pending)return {...pending,resume:true};
 const sessionPlans=rows(audits).filter(r=>r.answerAudit.signal?.kind==='adaptive-plan'&&r.answerAudit.signal.plan?.sessionId===sessionId).map(r=>r.answerAudit.signal.plan);
 if(position<4||sessionPlans.length>=3||plans.some(p=>p.complete&&position-p.position<3))return null;
 const history=rows(audits).filter(r=>r.answerAudit.context?.unitId===unitId&&r.answerAudit.context?.sessionId===sessionId&&active(r.answerAudit)&&now-at(r)<30*MIN);
 const latest=history.at(-1);if(!latest||sessionPlans.some(p=>p.signalIds?.includes(latest.id)))return null;
 const a=latest.answerAudit,known=taughtExpressions(evidence),ledger=practiceLedger(audits,track,now);
 const focus=focusTarget(a,known);
 if(focus?.kind==='slip')return null;
 let candidate,target,mode,reason;
 if(a.result==='incorrect'){
  if(focus?.kind!=='focus')return null;
  target=focus.fr;candidate=focus;mode='model';reason='specific missing expression';
  if(sessionPlans.some(p=>n(p.target)===n(target)))return null;
 }else if(a.result==='correct'){
  const words=frenchTokens(a.expected).length,limit=Math.min(20,Math.max(5,words+5,ledger.longest+2));
  const pool=constructedPractice(evidence,unitId).filter(p=>frenchTokens(p.fr).length<=limit&&frenchTokens(p.fr).length>=Math.min(3,words)&&!ledger.recentlySimilar(p.fr)&&!ledger.saturated(p.fr)&&(words<3?frenchTokens(p.fr).length>words:meaningfulVariation(p.fr,a.expected)));
  const reused=p=>p.parts.filter(x=>containsTarget(a.expected,x)).length;
  candidate=pool.filter(p=>reused(p)>0).sort((x,y)=>reused(y)-reused(x)||Math.abs(frenchTokens(x.fr).length-words-2)-Math.abs(frenchTokens(y.fr).length-words-2)||n(x.fr).localeCompare(n(y.fr)))[0];
  if(!candidate)return null;
  target=candidate.parts.filter(x=>containsTarget(a.expected,x)).sort((x,y)=>y.length-x.length)[0];mode='recall';reason='independent success; recombine a known building block in a different sentence';
 }else return null;
 if(protectedFrench().has(n(candidate.fr))||ledger.recentlySeen(candidate.fr))return null;
 return {id:'adaptive-v1:'+unitId+':'+position+':'+hash(latest.id+'|'+n(candidate.fr)+'|v3'),unitId,sourceUnitId:unitId,track,sessionId,position,key:n(target),target,targetKind:frenchTokens(target).length>1?'phrase':'word',structure:unitId,mode,fr:candidate.fr,en:candidate.en,reason,priority:5,signalIds:[latest.id],newContext:mode==='recall',plannedAt:now,policyVersion:3,anchorStepId:status.next.id};
}
