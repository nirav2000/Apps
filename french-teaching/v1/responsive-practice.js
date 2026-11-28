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
const active=a=>typed(a)&&!a.checkGroup&&['guided','recap','independent'].includes(a.context?.stage)&&!a.ref?.includes(':repair:complete');
// Whole useful utterances, not bare subject/auxiliary frames.
export function completeUtterance(fr){
 const s=n(fr);
 if(!s||/^(?:j'ai|j'avais|je (?:peux|dois|vais|veux|voudrais|suis)|on (?:doit|peut|va|a)|tu (?:peux|dois|vas|as)|nous (?:avons|devons|pouvons|allons)|vous (?:avez|devez|pouvez|allez)|c'est|c'était|il y a|il fait)$/.test(s))return false;
 return /^(?:(?:hier|demain|aujourd'hui|maintenant|ce matin|ce soir|dans cinq minutes|tout à l'heure)\s+)?(?:j'\S+|(?:je|tu|il|elle|on|nous|vous|ils|elles)\s+\S+|c'est\s+\S+|c'était\s+\S+|(?:dépêche-toi|attends|viens|écoute|regarde|allons-y|est-ce que|où est|quand est)\b)/u.test(s);
}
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
// Context cards can introduce a new example visibly; only taught pieces enter
// independently generated questions. Never preview a reserved assessment item.
function contextualModels(entries,unitId){
 const known=taughtExpressions(entries);
 const taught=known.filter(p=>completeUtterance(p.fr));
 const future=unitId?guidedLesson(unitId).steps.filter(s=>s.kind==='model'&&['present','guided','recap'].includes(s.stage)&&completeUtterance(s.fr)):[];
 const blocked=protectedFrench();
 return {taught:[...taught,...constructedPractice(entries,unitId)].filter(p=>!blocked.has(n(p.fr))),models:future.filter(p=>!blocked.has(n(p.fr)))};
}
const freshSentence=(p,ledger,original)=>completeUtterance(p.fr)&&n(p.fr)!==n(original)&&!ledger.recentlySeen(p.fr)&&!ledger.saturated(p.fr)&&(frenchTokens(original).length<3||meaningfulVariation(p.fr,original));
function dialogueReply(fr){
 const s=n(fr);
 // Replies must fit the intent of the whole utterance, not just one word.
 if(/^(?:dépêche-toi|(?:on doit|nous devons) (?:partir|y aller))\b/.test(s))return pair('D’accord, j’arrive !','All right, I’m coming!');
 if(/^je (?:peux|dois|vais) partir$/.test(s))return pair('D’accord, à tout à l’heure !','All right, see you later!');
 if(/^(?:je dois|on doit|nous devons) (?:préparer le bateau|chercher le sac|ranger le matériel)\b/.test(s))return pair('D’accord, je vais t’aider.','All right, I’ll help you.');
 if(/^(?:attends|je peux attendre)\b/.test(s))return pair('Merci, j’ai presque fini.','Thanks, I’ve nearly finished.');
 if(/^je vais manger$/.test(s))return pair('Bon appétit !','Enjoy your meal!');
 if(/^(?:tu peux|peux-tu|vous pouvez|pouvez-vous) m'aider$/.test(s))return pair('Oui, bien sûr !','Yes, of course!');
 if(/^je voudrais réserver une table$/.test(s))return pair('Pour combien de personnes ?','For how many people?');
 return null;
}
export function sentenceContext(step,entries){
 if(step?.track!=='unlocking'||!step.fr||!step.unitId||!['present','guided','recap','adaptive','repair'].includes(step.stage)||['listen','transcribe','workshop'].includes(step.kind)||step.unlockAction==='reverse')return null;
 const {taught,models}=contextualModels(entries,step.unitId);
 const example=completeUtterance(step.fr)?pair(step.fr,step.en):[...taught,...models].find(p=>containsTarget(p.fr,step.fr));
 if(example&&protectedFrench().has(n(example.fr)))return null;
 if(!example)return null;
 // Swapping a modal or action is a controlled change, not a random clause.
 const frame=s=>n(s).match(/^(?:je (?:dois|peux|vais|veux|voudrais)|on (?:doit|peut|va)|tu (?:peux|dois|vas)|nous (?:devons|pouvons|allons)|vous (?:devez|pouvez|allez))\s+(.+)$/);
 const m=frame(example.fr);
 const swap=m?[...taught,...models].find(p=>{const v=frame(p.fr);return v&&n(p.fr)!==n(example.fr)&&v[1]===m[1];})||[...taught,...models].find(p=>{const v=frame(p.fr);return v&&n(p.fr)!==n(example.fr)&&n(p.fr).slice(0,-v[1].length)===n(example.fr).slice(0,-m[1].length);}):null;
 const reply=dialogueReply(example.fr);
 return {example,swap:swap||null,reply:reply&&!protectedFrench().has(n(reply.fr))?reply:null};
}
// An explicitly introduced chunk is practised in a sentence instead of
// another isolated same-chapter recall. Never bypass a protected check.
export function contextualBypass(step,status,entries){
 if(step?.track!=='unlocking'||step.kind!=='model'||!['guided','recap'].includes(step.stage)||!['recall','build','reverse'].includes(step.unlockAction)||completeUtterance(step.fr)||status.teaching.coreCompleted<4)return false;
 const known=taughtExpressions(entries);
 if(!known.some(p=>n(p.fr)===n(step.fr)))return false;
 if(known.some(p=>completeUtterance(p.fr)&&containsTarget(p.fr,step.fr)))return true;
 const next=status.steps.filter(s=>!s.completed&&s.id!==step.id&&s.stage!=='repair').slice(0,10);
 return next.some(s=>s.kind==='model'&&['guided','recap'].includes(s.stage)&&completeUtterance(s.fr)&&containsTarget(s.fr,step.fr));
}
export function contextualRebuild(step,entries){
 if(step?.track!=='unlocking')return {fr:step.fr,en:step.en};
 const context=sentenceContext(step,entries);
 return completeUtterance(step.fr)?{fr:step.fr,en:step.en}:context?.example||{fr:step.fr,en:step.en};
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
 return {...item,focusTarget:focus.fr,originalFrench:item.fr,selectionReason:'Notice the missing expression inside the complete message.'};
}
export function responsiveRecallItem(item,audits,entries,now=Date.now()){
 const history=rows(audits),ledger=practiceLedger(audits,'unlocking',now);
 const repair=history.filter(r=>r.answerAudit.ref===item.ref+':repair:complete'&&r.answerAudit.result==='correct').at(-1)?.answerAudit;
 const focused=focusedAssessmentItem(item,audits,entries);
 const target=repair?.context?.focusTarget||focused.focusTarget||item.fr;
 const candidates=contextualModels(entries,item.unitId).taught.filter(p=>containsTarget(p.fr,target)&&freshSentence(p,ledger,item.fr)&&!ledger.recentlySimilar(p.fr));
 const candidate=candidates.sort((a,b)=>Math.abs(frenchTokens(a.fr).length-Math.max(4,ledger.longest+1))-Math.abs(frenchTokens(b.fr).length-Math.max(4,ledger.longest+1))||n(a.fr).localeCompare(n(b.fr)))[0];
 if(candidate)return {...item,...candidate,focusTarget:target,originalFrench:item.fr,selectionReason:'Retrieve the repaired expression in a fresh construction.'};
 if(!completeUtterance(item.fr)||ledger.recentlySeen(item.fr))return null;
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
 if(!step||step.track!=='unlocking'||step.kind!=='model'||!['recall','build'].includes(step.unlockAction)||!['guided','recap'].includes(step.stage)||status.teaching.coreCompleted<4||!completeUtterance(step.fr))return step;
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
 if(track!=='unlocking'||!status?.next||!['new','resume'].includes(status.mode)||!['guided','recap'].includes(status.next.stage))return null;
 const unitId=status.unit.id,position=status.teaching.coreCompleted+status.teaching.repairCompleted;
 const plans=adaptivePlans(audits,unitId);
 const pending=plans.find(p=>p.policyVersion===4&&!p.complete&&p.anchorStepId===status.next.id&&completeUtterance(p.fr));
 if(pending)return {...pending,resume:true};
 const sessionPlans=rows(audits).filter(r=>r.answerAudit.signal?.kind==='adaptive-plan'&&r.answerAudit.signal.plan?.sessionId===sessionId).map(r=>r.answerAudit.signal.plan);
 if(position<6||sessionPlans.length>=2||plans.some(p=>p.complete&&position-p.position<6))return null;
 const history=rows(audits).filter(r=>r.answerAudit.context?.unitId===unitId&&r.answerAudit.context?.sessionId===sessionId&&active(r.answerAudit)&&now-at(r)<30*MIN);
 const latest=history.at(-1);if(!latest||sessionPlans.some(p=>p.signalIds?.includes(latest.id)))return null;
 const a=latest.answerAudit,known=taughtExpressions(evidence),ledger=practiceLedger(audits,track,now);
 const focus=focusTarget(a,known);
 if(focus?.kind==='slip')return null;
 let candidate,target,mode,reason;
 if(a.result==='incorrect'){
  if(focus?.kind!=='focus')return null;
  target=focus.fr;candidate=contextualModels(evidence,unitId).taught.find(p=>containsTarget(p.fr,target)&&freshSentence(p,ledger,a.expected));
  if(!candidate)return null;
  mode='model';reason='show the missed expression in a different complete sentence';
  if(sessionPlans.some(p=>n(p.target)===n(target)))return null;
 }else if(a.result==='correct'){
  const words=frenchTokens(a.expected).length,limit=Math.min(20,Math.max(5,words+5,ledger.longest+2));
  const pool=constructedPractice(evidence,unitId).filter(p=>completeUtterance(p.fr)&&frenchTokens(p.fr).length<=limit&&frenchTokens(p.fr).length>=Math.min(3,words)&&!ledger.recentlySimilar(p.fr)&&!ledger.saturated(p.fr)&&(words<3?frenchTokens(p.fr).length>words:meaningfulVariation(p.fr,a.expected)));
  const reused=p=>p.parts.filter(x=>containsTarget(a.expected,x)).length;
  candidate=pool.filter(p=>reused(p)>0).sort((x,y)=>reused(y)-reused(x)||Math.abs(frenchTokens(x.fr).length-words-2)-Math.abs(frenchTokens(y.fr).length-words-2)||n(x.fr).localeCompare(n(y.fr)))[0];
  if(!candidate)return null;
  target=candidate.parts.filter(x=>containsTarget(a.expected,x)).sort((x,y)=>y.length-x.length)[0];mode='recall';reason='independent success; recombine a known building block in a different sentence';
 }else return null;
 if(protectedFrench().has(n(candidate.fr))||ledger.recentlySeen(candidate.fr))return null;
 return {id:'adaptive-v1:'+unitId+':'+position+':'+hash(latest.id+'|'+n(candidate.fr)+'|v4'),unitId,sourceUnitId:unitId,track,sessionId,position,key:n(target),target,targetKind:frenchTokens(target).length>1?'phrase':'word',structure:unitId,mode,fr:candidate.fr,en:candidate.en,reason,priority:5,signalIds:[latest.id],newContext:mode==='recall',plannedAt:now,policyVersion:4,anchorStepId:status.next.id};
}
