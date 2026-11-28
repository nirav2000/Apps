// Explicit, owner-initiated diagnostic export from the existing Firebase
// browser session. Read-only; never uploads, changes authentication, or logs
// report contents. No account IDs, Firebase tokens, or unrelated learner data.
import {journeyEntries} from './session-journey.js';
import {visibleHistory} from './answer-history.js';
import {unitsForTrack,guidedLesson} from './guided-lessons.js';
import {validTrack} from './curriculum-meta.js';
const APP='next-french',ANSWER='next-french-answers',JOURNEY='next-french-journey';
const iso=at=>new Date(at).toISOString();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validTime=x=>typeof x==='number'&&Number.isFinite(x)&&x>0&&x<8640000000000000;
const cmp=(a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id));
const within=(x,a,b)=>validTime(x)&&x>=a&&x<=b;
// Only documented fields are retained. No arbitrary nested object exports.
function fields(obj,keys){
 const out={};
 for(const k of keys.split(' ')){
  const v=obj?.[k];
  if(typeof v==='string'||typeof v==='boolean'||v===null||(typeof v==='number'&&Number.isFinite(v)))out[k]=v;
  else if(Array.isArray(v)&&v.every(x=>typeof x==='string'||typeof x==='boolean'||(typeof x==='number'&&Number.isFinite(x))))out[k]=v.slice();
 }
 return out;
}
function assertScope(context,learner,track,user){
 if(!context?.auth||!context.firestore||!context.db||!context.ownerUid||
 !['adult','sai'].includes(learner)||!validTrack(track)||!user||
 user.uid!==context.ownerUid||context.auth.currentUser!==user)throw Error('The existing authorised Firebase session is required.');
}
export async function readDiagnosticSource(context,learner,track){
 const user=context?.auth?.currentUser;
 assertScope(context,learner,track,user);
 const {firestore,db,ownerUid}=context;
 if(typeof firestore.getDocsFromServer!=='function')throw Error('Cloud-only reading is unavailable.');
 const col=firestore.collection(db,'families',ownerUid,'learners',learner,'progress');
 async function read(app){
  const prefix='evidence-'+app+'-v1-';
  const q=firestore.query(col,firestore.where(firestore.documentId(),'>=',prefix),firestore.where(firestore.documentId(),'<',prefix+'\uf8ff'));
  const docs=await firestore.getDocsFromServer(q);
  assertScope(context,learner,track,user);
  const rows=[],seen=new Set();
  docs.forEach(s=>{
   const d=s.data(),e=d?.event;
   if(!s.id.startsWith(prefix)||d?.schema!==1||d.ownerUid!==ownerUid||d.learnerId!==learner||d.app!==app||!e||e.schema!==1||e.id!==s.id.slice(prefix.length)||e.accountId!==ownerUid||e.learnerId!==learner||e.appId!==app||!validTime(e.at)||seen.has(e.id))throw Error('Cloud record scope mismatch. No report generated.');
   seen.add(e.id);rows.push(e);
  });
  return rows.sort(cmp);
 }
 let answers,journey,progress;
 try{[answers,journey,progress]=await Promise.all([read(ANSWER),read(JOURNEY),read(APP)]);}
 catch(e){if(e?.message==='Cloud record scope mismatch. No report generated.')throw e;throw Error('Cloud records could not be read completely. Check your connection and existing Firebase sign-in. No local cache was substituted.');}
 assertScope(context,learner,track,user);
 return {learner,track,readAt:Date.now(),readDocuments:answers.length+journey.length+progress.length,
  answers:answers.filter(r=>r.answerAudit?.context?.track===track),journey:journeyEntries(journey,track).filter(e=>validTime(e.at)),progress};
}
const exercise=r=>r.answerAudit&&['correct','incorrect','unknown','revealed','model'].includes(r.answerAudit.result);
export function diagnosticSessions(source){
 const by=new Map();
 function touch(id,at,attempt){
  if(typeof id!=='string'||!id||!validTime(at))return;
  const s=by.get(id)||{id,first:at,last:at,exercises:0};s.first=Math.min(s.first,at);s.last=Math.max(s.last,at);s.exercises+=Number(attempt);by.set(id,s);
 }
 for(const r of source.answers)touch(r.answerAudit?.context?.sessionId,r.at,!!exercise(r));
 for(const j of source.journey)touch(j.sessionId,j.at,false);
 return [...by.values()].filter(s=>s.exercises>0).sort((a,b)=>b.first-a.first);
}
const summary=s=>({startedAt:iso(s.first),lastRecordedAt:iso(s.last),exercises:s.exercises});
const CONTEXT='unitId stepId stage kind structure fr en position listeningMode listeningHelp listeningAssisted listeningRebuild typingSlip patternId patternContentVersion patternQuestion patternExample guidedIntro questionMode providedVocabulary measure oralSelfReport targetKind target revisionIndex liveRecall selectionReason policyVersion focusTarget originalFrench sourceRef';
const SIGNAL='kind word sentence english targetKind structure correct mode listeningHelp target planId outcome support sourceUnitId policyVersion newContext anchorStepId';
const PLAN='id unitId sourceUnitId track position key target targetKind structure mode fr en reason priority plannedAt policyVersion newContext';
const JOURNEY_FIELDS='type page sequence activity card ref unitId stage outcome support mode count form visibility attempted';
const CARD_FIELDS='kind title mode next description';
function card(c){
 const out=fields(c,CARD_FIELDS);
 for(const [k,keys] of [['sequence','name status'],['modules','name topic status'],['controls','key label disabled']])
  if(Array.isArray(c?.[k]))out[k]=c[k].map(v=>fields(v,keys));
 return out;
}
function evidenceRow(r){
 return {at:iso(r.at),...fields(r,'concept phase support novel durationMs'),...(validTime(r.taughtAt)?{taughtAt:iso(r.taughtAt)}:{}),source:fields(r.source,'kind ref'),score:fields(r.score,'correct total')};
}
export function buildDiagnostic(source,{sessionIndex=0,includePrevious=false}={}){
 const sessions=diagnosticSessions(source),first=sessions[sessionIndex];
 if(!first)throw Error('No recorded exercise session was found in this course.');
 const selected=includePrevious&&sessions[sessionIndex+1]?[first,sessions[sessionIndex+1]]:[first];
 selected.sort((a,b)=>a.first-b.first);
 const sessionLabels=new Map(selected.map((s,i)=>[s.id,'session-'+(i+1)]));
 const selectedRows=source.answers.filter(r=>sessionLabels.has(r.answerAudit?.context?.sessionId)).sort(cmp);
 const aliases=new Map(selectedRows.map((r,i)=>[r.id,'A'+(i+1)]));
 // Signal IDs are either the original audit ID or an engine-derived suffix
 // (construction, spelling, hesitation, success). Link only actual saved
 // source records, never invent a historical scheduling decision.
 const byId=new Map(source.answers.map(r=>[r.id,r]));
 const sourceOf=id=>{
  if(typeof id!=='string')return null;
  if(byId.has(id))return byId.get(id);
  let prefix=id;while(prefix.includes(':')){prefix=prefix.slice(0,prefix.lastIndexOf(':'));if(byId.has(prefix))return byId.get(prefix)}
  return null;
 };
 const linkedPrior=new Map();
 for(const r of selectedRows)for(const id of r.answerAudit?.signal?.plan?.signalIds||[]){
  const origin=sourceOf(id);if(origin&&origin.at<=r.at&&!aliases.has(origin.id))linkedPrior.set(origin.id,origin);
 }
 const priorRows=[...linkedPrior.values()].sort(cmp);priorRows.forEach((r,i)=>aliases.set(r.id,'P'+(i+1)));
 // Use the established answer-history protection rather than exposing an
 // unfinished formal check through this new diagnostic screen.
 const withheldRows=visibleHistory(source.answers,source.progress).filter(x=>x.result==='withheld');
 const withheldIds=new Set(withheldRows.map(x=>x.id));
 const withheldRefs=new Set(withheldRows.map(x=>x.ref).filter(Boolean));
 const protectedRef=ref=>typeof ref==='string'&&[...withheldRefs].some(x=>ref===x||ref.startsWith(x+':'));

 const authored=new Map(),units=new Set();
 for(const u of unitsForTrack(source.track)){
  units.add(u.id);
  for(const s of guidedLesson(u.id).steps)authored.set(s.id,fields(s,'id unitId stage kind structure concept fr en unlockAction prompt support novel track'));
 }
 const refUnits=new Set(),seenSteps=new Set(),curriculum=[];
 const auditRecord=r=>{
  const a=r.answerAudit,c=a.context||{},s=a.signal;
  if(units.has(c.unitId))refUnits.add(c.unitId);
  if(withheldIds.has(r.id))return {record:aliases.get(r.id),at:iso(r.at),session:sessionLabels.get(c.sessionId),
   ...fields(a,'ref activity question answer support marker checkGroup targetLang'),result:'withheld',reason:'Correction available when the independent check is complete.',
   context:fields(c,'unitId stepId stage kind position')};
  const step=authored.get(c.stepId)||authored.get(String(a.ref||'').replace(/:(?:first|complete|supported-rebuild)$/,''));
  if(step&&!seenSteps.has(step.id)){seenSteps.add(step.id);curriculum.push(step);}
  const signal=s?fields(s,SIGNAL):undefined;
  if(s?.plan){
   signal.plan=fields(s.plan,PLAN);
   if(Array.isArray(s.plan.signalIds)){
    const linked=s.plan.signalIds.map(id=>({id,origin:sourceOf(id)}));
    signal.plan.linkedAuditRecords=[...new Set(linked.map(x=>x.origin&&aliases.get(x.origin.id)).filter(Boolean))];
    signal.plan.priorSignalCount=linked.filter(x=>x.origin&&linkedPrior.has(x.origin.id)).length;
    signal.plan.unresolvedSignalCount=linked.filter(x=>!x.origin||!aliases.has(x.origin.id)).length;
   }
  }
  // Typed answer text is included by explicit request. Do not export raw
  // keystroke/typing samples, account fields, session UUIDs or document IDs.
  return {record:aliases.get(r.id),at:iso(r.at),session:sessionLabels.get(c.sessionId),
   ...fields(a,'ref activity question answer expected result reason support marker normalizedAnswer accepted checkGroup targetLang'),
   context:fields(c,CONTEXT),...(signal?{signal}:{})};
 };
 const attempts=selectedRows.map(auditRecord),priorLinkedAudits=priorRows.map(auditRecord);
 // Session progress has no session id. Only the selected course's authored
 // unit refs and observed refs are included, labelled as time-window evidence.
 const attemptRefs=new Set(attempts.map(a=>a.ref));
 const isTrackEvidence=r=>{
  const ref=String(r.source?.ref||''),parts=ref.split(':');
  return !protectedRef(ref)&&(units.has(parts[1])||attemptRefs.has(ref)||attemptRefs.has(ref.replace(/:(?:first|complete)$/,'')));
 };
 const progress=source.progress.filter(r=>isTrackEvidence(r)&&selected.some(s=>within(r.at,s.first,s.last))).map(evidenceRow);
 // Include prior evidence only for units actually encountered during these
 // sessions: it helps explain due checks and selection without dumping all
 // historical account records. Keep the full evidence timestamps and refs.
 const earlier=source.progress.filter(r=>r.at<selected[0].first&&refUnits.has(String(r.source?.ref||'').split(':')[1])&&!protectedRef(r.source?.ref)).map(evidenceRow);
 const events=source.journey.filter(j=>sessionLabels.has(j.sessionId)).map(j=>({at:iso(j.at),session:sessionLabels.get(j.sessionId),...fields(j,protectedRef(j.ref)?JOURNEY_FIELDS.replace('outcome ',''):JOURNEY_FIELDS),...(j.control?{control:fields(j.control,'key label disabled')}:{ }),...(Array.isArray(j.cards)?{cards:j.cards.map(card)}:{})}));
 const noSession=source.answers.filter(r=>!r.answerAudit?.context?.sessionId&&selected.some(s=>within(r.at,s.first,s.last))).length;
 return {schema:'next-french-session-diagnostic-v1',learner:source.learner,track:source.track,source:'Firebase server (read-only)',readAt:iso(source.readAt),readDocuments:source.readDocuments,
  sessions:selected.map(s=>({session:sessionLabels.get(s.id),...summary(s)})),
  counts:{auditRecords:attempts.length,exerciseRecords:attempts.filter(a=>a.result!=='signal').length,signals:attempts.filter(a=>a.result==='signal').length,journeyEvents:events.length,progressEvents:progress.length,priorRelevantProgressEvents:earlier.length,priorLinkedAudits:priorLinkedAudits.length,withheldCorrections:attempts.filter(a=>a.result==='withheld').length,unlinkedAuditsInWindow:noSession},
  attempts,priorLinkedAudits,journey:events,progress,priorRelevantProgress:earlier,authoredSteps:curriculum,
  limitations:['Only server-confirmed saved records; unsynchronised activity may be absent.','Questions and submitted answers are recorded historical attempts, including models and signals, not a list of future assessment questions. Unfinished independent check corrections and related scores are withheld.','Progress has no session ID; scoped by course, relevant refs and time. Earlier evidence is limited to encountered units.','Authored step descriptions are from the currently installed curriculum, not a historical snapshot. Recorded questions and decisions are authoritative.','No raw account identifiers, document paths, tokens, raw typing samples or unrelated learner data. Review typed answers before sharing.']};
}
export function diagnosticMarkup(state){
 const report=state.report,sessions=state.source?diagnosticSessions(state.source):[];
 const options=sessions.map((s,i)=>'<option value="'+i+'"'+(i===state.sessionIndex?' selected':'')+'>'+esc(new Date(s.first).toLocaleString('en-GB'))+' · '+s.exercises+' exercises</option>').join('');
 const json=report?JSON.stringify(report):'';
 return '<section class="ft-card ft-diagnostics"><p class="ft-eyebrow">DETAILED FIREBASE DIAGNOSTICS</p><h2>Session data for analysis</h2><p>Load real cloud records for the selected learner and course, including actual questions, French prompts, submitted answers, corrections, adaptive decisions, and the sequence of activities. No separate login. This is a private, read-only export: review your answers before sharing.</p>'+
 '<div class="ft-actions"><button type="button" class="ft-primary" data-act="diagnostics-load"'+(state.busy?' disabled':'')+'>'+(state.busy?'Reading Firebase…':'Load latest session JSON')+'</button></div>'+
 (state.error?'<p role="status">'+esc(state.error)+'</p>':'')+
 (state.source?'<label for="ft-diagnostic-session">Recorded session<select id="ft-diagnostic-session" data-diagnostic-session>'+options+'</select></label>'+(sessions.length>1?'<label><input type="checkbox" data-diagnostic-previous'+(state.includePrevious?' checked':'')+'> Include preceding recorded session</label>':''):'')+
 (report?'<p class="ft-small">'+report.counts.exerciseRecords+' exercises · '+report.counts.signals+' signals · '+report.counts.journeyEvents+' journey events · '+report.readDocuments+' cloud documents checked.</p><div class="ft-actions"><button type="button" class="ft-primary" data-act="diagnostics-copy">Copy session JSON</button><button type="button" data-act="diagnostics-download">Download JSON</button></div><p data-diagnostic-copy-status role="status"></p><label for="ft-diagnostic-json">JSON preview — select and copy manually if needed</label><textarea id="ft-diagnostic-json" readonly spellcheck="false" rows="8" style="width:100%;max-width:100%;box-sizing:border-box;font-family:monospace;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere">'+esc(json)+'</textarea>':'')+
 '</section>';
}
