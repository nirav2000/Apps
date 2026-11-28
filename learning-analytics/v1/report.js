// Pure aggregate analysis. No identity, raw answers, prompts, or session IDs
// are included in the returned report. Adapter registry is explicitly scoped.
import {practiceKey,meaningfulVariation} from '../../french-teaching/v1/unlocking-adaptive.js';
import {unitsForTrack,guidedLesson} from '../../french-teaching/v1/guided-lessons.js';
const MIN=60000,DAY=86400000;
export const REPORT_VERSION='1.0.0';
export const APP_ADAPTERS=Object.freeze({'next-french':{answerApp:'next-french-answers',journeyApp:'next-french-journey',progressApp:'next-french',tracks:['unlocking','michaela','sai','unlocking-archive']}});
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const iso=t=>new Date(t).toISOString();
const inside=(t,a,b)=>finite(t)&&t>=a&&t<b;
const instant=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(x)?Date.parse(x):NaN;
export function comparisonRequest(body,now=Date.now()){
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Invalid comparison request');
 const {appId,learnerId,track,baselineStart,baselineEnd,since,until,session='first'}=body;
 if(!Object.hasOwn(APP_ADAPTERS,appId)||!['adult','sai'].includes(learnerId)||!APP_ADAPTERS[appId].tracks.includes(track)||!['first','latest'].includes(session))throw Error('Invalid scope');
 const [start,end,cutoff,stop]=[baselineStart,baselineEnd,since,until].map(instant);
 if(![start,end,cutoff,stop].every(Number.isFinite)||end-start<MIN||end-start>120*MIN||cutoff<end||cutoff>=stop||stop>now+MIN||stop-start>31*DAY)throw Error('Invalid UTC windows');
 return {appId,learnerId,track,start,end,cutoff,stop,session};
}
const rowsOf=rows=>[...new Map((Array.isArray(rows)?rows:[]).filter(x=>typeof x?.id==='string'&&finite(x.at)).map(x=>[x.id,x])).values()].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
const normalFrench=a=>practiceKey(a.context?.fr||(a.targetLang==='fr'?a.expected:'')).slice(0,1500);
const words=s=>s?s.split(/\s+/).length:0;
const isExercise=a=>['correct','incorrect','unknown','revealed','model'].includes(a.result);
const activity=a=>{
 const c=a.context||{},ref=String(a.ref||'');
 if(c.stage==='adaptive'||ref.startsWith('adaptive-v1:')||ref.endsWith(':adaptive-recall')||a.signal?.adaptive)return 'adaptive';
 if(c.stage==='repair'||ref.endsWith(':repair:complete')||ref.endsWith(':supported-rebuild'))return 'repair';
 if(c.kind==='model'||c.kind==='workshop'||a.result==='model'||a.marker==='unscored')return 'oralOrModel';
 if(a.marker==='revision-v1')return 'personalRevision';
 if(ref.startsWith('assess-v1:'))return 'assessment';
 if(ref.startsWith('guided-v2:'))return 'guided';
 return 'other';
};
const independent=a=>['correct','incorrect'].includes(a.result)&&a.support==='none'&&a.targetLang==='fr'&&
 !['transcribe','listen','model','choice','workshop'].includes(a.context?.kind)&&
 !['dictation','listening'].includes(a.signal?.mode)&&
 !['revision-v1','listening-rebuild-v1','unscored','choice-v1','letter-v1'].includes(a.marker)&&
 !/^(?:Listen|Dictation|Which spelling)/i.test(a.question||'');
const mealRelated=s=>/(?:préparé|réservé|déjeuner|une table)/u.test(s);
const mealBooking=s=>/prépar(?:é|er|e|ons)/u.test(s)&&/réserv(?:é|er|e|ons)/u.test(s)&&/(?:repas|déjeuner|dîner)/u.test(s)&&s.includes('table');
const specificSentence=practiceKey("Hier, j'ai préparé le déjeuner et j'ai réservé une table");
const pct=(a,b)=>b?Math.round(1000*a/b)/10:null;
function progressRows(rows,track){
 const refs=new Map(),units=new Set(),seen=new Set(),out=[];
 for(const u of unitsForTrack(track)){
  units.add(u.id);
  for(const s of guidedLesson(u.id).steps){
   refs.set(s.id+':complete',{unit:u.id,category:['independent','transfer','review'].includes(s.stage)?'protected':'teaching'});
   refs.set(s.id+':adaptive-skip',{unit:u.id,category:'bypass'});
  }
 }
 for(const e of rowsOf(rows)){
  const ref=String(e.source?.ref||''),parts=ref.split(':');let info=refs.get(ref);
  if(!info&&parts[0]==='guided-v2'&&units.has(parts[1])&&parts[2]==='repair'&&ref.endsWith(':complete'))info={unit:parts[1],category:'repair'};
  if(!info||seen.has(ref))continue;
  seen.add(ref);out.push({at:e.at,...info});
 }
 return out;
}
function journeyRows(rows,track){
 const seen=new Map();
 for(const r of rowsOf(rows)){
  const a=r.answerAudit;if(a?.marker!=='session-journey-v1')continue;
  const c=a.context||{},batch=Array.isArray(c.journeyBatch)?c.journeyBatch:c.journey?[{id:r.id,at:r.at,sessionId:c.sessionId,track:c.track,...c.journey}]:[];
  for(const j of batch)if(typeof j?.id==='string'&&finite(j.at)&&j.track===track&&typeof j.sessionId==='string')seen.set(j.id,j);
 }
 return [...seen.values()].sort((a,b)=>a.at-b.at);
}
function measure(exercises,plans,journey,progress,start,end,sid=null){
 const answers=exercises.filter(a=>inside(a.at,start,end)&&(!sid||a.context?.sessionId===sid));
 const planRows=plans.filter(a=>inside(a.at,start,end)&&(!sid||a.signal?.plan?.sessionId===sid||a.context?.sessionId===sid));
 const path=journey.filter(j=>inside(j.at,start,end)&&(!sid||j.sessionId===sid));
 const activityCounts={adaptive:0,oralOrModel:0,personalRevision:0,assessment:0,repair:0,guided:0,other:0};
 const outcomes={correct:0,incorrect:0,unknown:0,revealed:0,model:0};
 const french=[],multi=[],recent=[],counts=new Map(),refs=new Set();
 let same=0,near=0,related=0,family=0,specific=0,attempts=0,correct=0,delayedAttempts=0,delayedCorrect=0;
 for(const a of answers){
  activityCounts[activity(a)]++;outcomes[a.result]++;
  const fr=normalFrench(a);
  if(fr){
   french.push(fr);const n=counts.get(fr)||0;if(n)same++;counts.set(fr,n+1);
   if(mealRelated(fr))related++;if(mealBooking(fr))family++;if(fr===specificSentence)specific++;
   if(words(fr)>=3){
    multi.push(fr);
    while(recent.length&&a.at-recent[0].at>30*MIN)recent.shift();
    if(recent.some(x=>!meaningfulVariation(fr,x.fr)))near++;
    recent.push({fr,at:a.at});
   }
  }
  if(independent(a)){
   const key=String(a.context?.sessionId||'')+'|'+String(a.ref||a.id);
   if(!refs.has(key)){
    refs.add(key);attempts++;if(a.result==='correct')correct++;
    if(/^(?:day[137]|day28|review-[137])$/.test(a.context?.stage||'')&&!String(a.ref||'').endsWith(':adaptive-recall')&&!String(a.ref||'').endsWith(':repair:complete')){delayedAttempts++;if(a.result==='correct')delayedCorrect++;}
   }
  }
 }
 const completed=progress.filter(p=>inside(p.at,start,end));
 const progressCounts={teaching:0,protected:0,repair:0,bypass:0};
 const unitCounts=new Map();
 for(const p of completed){progressCounts[p.category]++;unitCounts.set(p.unit,(unitCounts.get(p.unit)||0)+1)}
 const validPlans=planRows.map(a=>a.signal.plan),targets=new Set(validPlans.map(p=>practiceKey(p.target||'')).filter(Boolean));
 const versions={legacy:0,v2:0,v3:0,v4:0,other:0};
 for(const p of validPlans)versions[p.policyVersion===4?'v4':p.policyVersion===3?'v3':p.policyVersion===2?'v2':p.policyVersion==null?'legacy':'other']++;
 return {window:{start:iso(start),end:iso(end),minutes:Math.round((end-start)/MIN*10)/10},
  exercises:answers.length,frenchPrompts:french.length,distinctFrenchPrompts:counts.size,multiwordPrompts:multi.length,
  exactRepeatOccurrences:same,exactRepeatPercent:pct(same,french.length),similarMultiwordOccurrences:near,similarMultiwordPercent:pct(near,multi.length),
  mostRepeatedPromptCount:Math.max(0,...counts.values()),mealBookingRelated:related,mealBookingRelatedPercent:pct(related,answers.length),mealBookingFamily:family,originalSentence:specific,
  meanSentenceWords:multi.length?Math.round(10*multi.reduce((n,s)=>n+words(s),0)/multi.length)/10:null,longestSentenceWords:multi.length?Math.max(...multi.map(words)):null,
  outcomes,activity:activityCounts,independentTranslation:{attempts,correct,percent:pct(correct,attempts)},delayedTranslation:{attempts:delayedAttempts,correct:delayedCorrect,percent:pct(delayedCorrect,delayedAttempts)},
  adaptive:{plans:validPlans.length,distinctTargets:targets.size,olderChapterPlans:validPlans.filter(p=>p.sourceUnitId&&p.unitId&&p.sourceUnitId!==p.unitId).length,reportedNewContexts:validPlans.filter(p=>p.newContext===true).length,policyVersions:versions},
  journey:{events:path.length,screens:path.filter(j=>j.type==='screen').length,policyBypasses:path.filter(j=>j.type==='practice-policy').length},
  progress:{...progressCounts,units:[...unitCounts].map(([unit,steps])=>({unit,steps})),scope:'track and time window; progress events have no session ID'}};
}
export function buildComparison(input,{answers=[],journey=[],progress=[]}={}){
 const rows=rowsOf(answers).map(r=>({...r.answerAudit,at:r.at,id:r.id})).filter(a=>a.context?.track===input.track&&a.at<input.stop);
 const exercises=rows.filter(isExercise),plans=rows.filter(a=>a.signal?.kind==='adaptive-plan'&&a.signal?.plan),path=journeyRows(journey,input.track).filter(j=>j.at<input.stop),complete=progressRows(progress,input.track);
 const sessions=new Map();
 const touch=(sid,at,exercise=false)=>{
  if(typeof sid!=='string'||!sid||!finite(at))return;
  const g=sessions.get(sid)||{sid,first:at,last:at,exercises:0};g.first=Math.min(g.first,at);g.last=Math.max(g.last,at);if(exercise)g.exercises++;sessions.set(sid,g);
 };
 for(const j of path)touch(j.sessionId,j.at);
 for(const a of exercises)touch(a.context?.sessionId,a.at,true);
 const eligible=[...sessions.values()].filter(g=>g.exercises&&g.first>=input.cutoff&&g.first<input.stop).sort((a,b)=>a.first-b.first);
 const selected=input.session==='latest'?eligible.at(-1):eligible[0];
 const baseline=measure(exercises,plans,path,complete,input.start,input.end);
 const current=selected?{startedAt:iso(selected.first),lastRecordedAt:iso(selected.last),recordedSpanMinutes:Math.round((selected.last-selected.first)/MIN*10)/10,
 matchedWindow:measure(exercises,plans,path,complete,selected.first,Math.min(input.stop,selected.first+(input.end-input.start)),selected.sid),
 wholeSession:measure(exercises,plans,path,complete,selected.first,Math.min(input.stop,selected.last+1),selected.sid)}:null;
 return {version:REPORT_VERSION,appId:input.appId,learnerId:input.learnerId,track:input.track,selection:input.session,search:{since:iso(input.cutoff),until:iso(input.stop)},baseline,next:current,eligibleSessions:eligible.length,
 crossingSessions:[...sessions.values()].filter(g=>g.exercises&&g.first<input.cutoff&&g.last>=input.cutoff).length,postExercisesWithoutSession:exercises.filter(a=>a.at>=input.cutoff&&!a.context?.sessionId).length,
 limitations:['Recorded exercise attempts, not speech plays or active study time.','Similar sentence counts use the current teaching-engine variation heuristic, not a mastery judgment.','Adaptive policy version comes from recorded plans, not the installed PWA cache.','Unsynchronised device events may be missing; a session may still be in progress.','Progress is scoped by track and time; simultaneous sessions can overlap.','No raw answers, account IDs, session identifiers or individual records are included.']};
}
