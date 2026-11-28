// A guided, voice-first teaching flow built on the existing Next/French evidence.
// Repeated phrases and gradual fading are original content informed by
// Michaela teacher descriptions and general Paul Noble teaching principles.
// No publisher text, recordings or proprietary course scripts are reproduced.
import {responsiveCoreStep,contextualBypass,sentenceContext} from './responsive-practice.js';
import {MAGIC10_VERBS,magicTenFor,magicTenUnitHints} from './magic10.js';
import {
  ALL_UNITS,unitsForTrack,guidedLesson,guidedStatus,guidedTeachingRef,
  guidedCompletionRefs,recommendedGuidedUnit,guidedFirstAttemptPhase
} from './guided-lessons.js';
import {markAnswer,normaliseAnswer} from './data.js';
import {exactAudit} from './answer-history.js';
import {compareFrench,correctionSummary,phraseTarget,frenchTokens,differenceSegments,writingConvention,likelyTypingSlip} from './revision-signals.js';
import {adaptiveStep,adaptiveOutcome} from './adaptive-teaching.js';
import {repairDecision} from './revision-repair.js';
import {curriculumVariants,curriculumNormalize,departureNote} from './curriculum-meta.js';
import {activeRest,restForUnit,restMarkup} from './study-timing.js';
import {patternsForModel,grammarPatternsFor} from './unlocking-builder.js';
import {assemblePiles,pileCount} from './unlocking-expansion.js';
import {repeatDecision,skipRef,knownRef,mixHistory,suggestMix,familiarIntro,practiceLedger,sharedBypass} from './unlocking-adaptive.js';

const html=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const marker=row=>guidedCompletionRefs(row.id);
const has=(entries,ref)=>entries.some(e=>e?.source?.ref===ref);
const DAY=86400000;
function choiceOrder(row){
  const options=(row.choices||[]).slice();
  const rotate=[...row.id].reduce((n,ch)=>n+ch.charCodeAt(0),0)%Math.max(1,options.length);
  return [...options.slice(rotate),...options.slice(0,rotate)];
}
export function answerFeedback(input,expected){
  const got=normaliseAnswer(input),want=normaliseAnswer(expected);
  if(!got)return 'Say the full phrase first, then try typing it.';
  const negative=s=>/(?:^|\s)(?:ne\s|n')[^.!?;]*?\bpas\b/u.test(s);
  if(negative(want)&&!negative(got))return 'Check the negative: ne (or n’) goes before the verb, and pas after it.';
  if(want.includes('je vais ')&&got.includes("j'ai "))return 'Je vais means I am going to: a future plan. J’ai starts these expressions about things you did.';
  if(want.includes("j'ai ")&&got.includes('je vais '))return 'For the completed past, start with j’ai (I have), then use the action word for what you did.';
  const strip=x=>x.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  if(strip(got)===strip(want))return correctionSummary(input,expected);
  if(want.includes('parce que')&&!got.includes('parce que'))return 'To explain why, join the two ideas with parce que.';
  if(want.includes(' mais ')&&!got.includes(' mais '))return 'To contrast two ideas, use mais.';
  if(want.startsWith("j'")&&got.startsWith('je '))return 'Before a vowel sound, je normally contracts to j’.';
  return correctionSummary(input,expected);
}

// Only explicit learning transitions request speech, not CSS or rerender.
// Identical visual status for guided lessons and all other continuation buttons.
export const AUDIO_WAIT_LABEL='Waiting for audio to finish…';
export const audioWaitMarkup=()=>'<span class="ft-audio-wait-text">Waiting for audio to finish</span><span class="ft-audio-wait-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>';
const SPEECH_EVENTS=new Set(['model','listening-prompt','visible-french','reveal','correction','choice','reinforce','reference-change','replay']);
export function learningAudioText(event,text,{protectedCheck=false}={}){
  return !protectedCheck&&SPEECH_EVENTS.has(event)?String(text??'').trim():'';
}
export function guidedEntryAudio(step){
  if(!step)return '';
  if(step.kind==='listen'||step.kind==='transcribe'||step.kind==='model'&&step.unlockAction==='reverse')return step.fr;
  if(step.kind!=='model'||!step.modelInitiallyShown)return '';
  return teacherModelAudio(step);
}
export function teacherModelAudio(step){
  if(!step?.fr)return '';
  if(step.unlockAction)return step.fr;
  // Short recurring classroom French, deliberately intermittent. Quoted
  // expressions work for both an infinitive and a complete sentence.
  if(step.stage==='present'&&step.id.endsWith(':connector'))
    return 'Écoutez cette phrase. '+step.fr+'. À vous de répéter.';
  if(step.id.endsWith(':0'))return 'Écoutez bien. On dit : '+step.fr+'. Répétez.';
  if(step.id.endsWith(':3'))return 'Voici une expression utile : '+step.fr+'. À vous !';
  if(step.id.endsWith(':6'))return 'Encore une fois : '+step.fr+'.';
  return step.fr;
}
export function guidedHint(step,level=1){
  if(!step?.fr)return '';
  const words=step.fr.trim().split(/\s+/);
  if(level>=2){
    const n=Math.min(Math.max(1,Math.floor(words.length/3)),Math.max(0,words.length-1));
    return n?'Start with “'+words.slice(0,n).join(' ')+'”, then finish the phrase yourself.':'First letter: '+step.fr[0]+'. Listen and finish the word.';
  }
  if(step.kind==='transcribe')return 'Listen for '+words.length+' separate written words. Replay the French, then check endings and accents.';
  if(words.length>5&&/\b(parce que|mais|donc)\b/i.test(step.fr)){
    const connector=step.fr.match(/\b(parce que|mais|donc)\b/i)[0].toLowerCase();
    const purpose={'parce que':'a reason (because)','mais':'a contrast (but)','donc':'a result (so)'}[connector];
    return 'Build two short ideas first. Join them with '+purpose+'.';
  }
  if(step.hint)return step.hint;
  const v=MAGIC10_VERBS[step.verbId];
  const clues={
    infinitive:'Think of the action in its dictionary form, without adding “I”.',
    like:'Start with the French for “I like”, then add the action in its dictionary form.',
    want:'Start with the French for “I want”, then add the action in its dictionary form.',
    present:'Say what you do now: use the “I” form of the action, not the dictionary form.',
    negative:'Put the negative around the action verb: ne (or n’) before it, pas after it.',
    can:'Start with the French for “I can”, then use the dictionary form of the action.',
    must:'Start with the French for “I must”, then use the dictionary form of the action.',
    'near-future':'Build “I am going to” first, then the unchanged action phrase.',
    past:'Start with the French for “I have”, then say the action word for what you did.',
    polite:'Start with the French for “I would like”, then add the action.'
  };
  return (clues[step.structure]||'Say who is doing something, then the action and any extra details.')+
    (v&&['present','negative','past'].includes(step.structure)?' Think of the action “'+v.english+'”.':'');
}
// Render each visible French word as a small native button without altering
// or duplicating a single character of the source. Keep elisions together.
const highlightedWord=(value,other)=>differenceSegments(value,other).map(p=>p.changed?'<mark class="ft-word-difference">'+html(p.text)+'</mark>':html(p.text)).join('');
function plainHighlights(value,highlights){
  const text=String(value??'');let cursor=0,result='';
  for(const token of highlights){result+=html(text.slice(cursor,token.start))+highlightedWord(token.text,token.counterpart);cursor=token.end;}
  return result+html(text.slice(cursor));
}
export function spokenWords(value,{choice=false,highlights=[],targets=[]}={}){
  const text=String(value??'');
  const tokens=frenchTokens(text);
  let cursor=0,result='';
  for(const token of tokens){
    const word=token.text,start=token.start;
    const escaped=html(word),difference=highlights.find(x=>x.start===start),target=targets.find(x=>x.start===start)?.replacement||difference?.replacement;
    const content=difference?highlightedWord(word,difference.counterpart):escaped;
    result+=html(text.slice(cursor,start))+(choice?
      '<span class="ft-choice-word" lang="fr" data-choice-word="'+escaped+'" title="Tap to hear; hold to explore">'+escaped+'</span>':
      '<button type="button" class="ft-spoken-word" lang="fr" data-gword="'+escaped+'" aria-label="Hear '+escaped+'" title="Tap to hear; hold to explore"'+(target?' data-revision-target="'+html(target)+'"':'')+'>'+content+'</button>');
    cursor=start+word.length;
  }
  return result+html(text.slice(cursor));
}

// Shared graduated listening support. No hidden answer text in button attributes.
export const LISTEN_SLOW_RATE=.6;
export function listeningChunks(fr,components=[]){
  const text=String(fr??'').trim(),tokens=frenchTokens(text);
  if(!tokens.length)return text?[{text,start:0,end:text.length}]:[];
  const explicit=components.map(x=>String(x?.fr??'').trim()).filter(Boolean);
  if(explicit.length>1&&normaliseAnswer(explicit.join(' '))===normaliseAnswer(text)){
    let pos=0;const result=[];
    for(const part of explicit){const i=text.indexOf(part,pos);if(i<0)break;result.push({text:part,start:i,end:i+part.length});pos=i+part.length;}
    if(result.length===explicit.length)return result;
  }
  const out=[];let start=0;
  for(let i=1;i<tokens.length;i++){
    const gap=text.slice(tokens[i-1].end,tokens[i].start);
    const connector=/^(et|mais|donc|puis|car|cependant|parce)$/.test(tokens[i].key);
    const nextIsObject=/^(un|une|le|la|les|des|du|de|à|au|aux|mon|ma|mes|ton|ta|tes|son|sa|ses)$/.test(tokens[i-1].key);
    const split=(i-start>=2&&(/[,:;.!?]/.test(gap)||connector))||(i-start>=4&&!nextIsObject);
    if(split&&tokens.length-i>=1){
      out.push({text:text.slice(tokens[start].start,tokens[i].start).trim(),start:tokens[start].start,end:tokens[i].start});
      start=i;
    }
  }
  out.push({text:text.slice(tokens[start].start).trim(),start:tokens[start].start,end:text.length});
  return out;
}
export function verifiedListeningEnglish(value){
  const en=String(value??'').trim();
  return en&&!/^(?:listen(?:\b|:)|dictation:|requested |which |find the french|write the french|hear the french|word revision|personal (?:word|phrase|sentence) revision|say it|repeat it)/i.test(en)&&/[a-z]/i.test(en)?en:'';
}
export function listeningContext(fr,en='',cloze=''){
  if(cloze)return 'Context: '+cloze;
  if(frenchTokens(fr).length<2)return '';
  const n=normaliseAnswer(fr),e=String(en).toLowerCase();
  const topic=/\b(meal|lunch|dinner|restaurant|table|breakfast|food|eat)\b/.test(e)?'Food, meals or eating out.':/\b(travel|station|train|ticket|hotel|airport|room|visit)\b/.test(e)?'Travel or making arrangements.':/\b(school|study|homework|teacher|class|lesson)\b/.test(e)?'School or studying.':/\b(music|radio|sing|instrument|listen)\b/.test(e)?'Music or listening.':/\b(sail|boat|wind|water|sea)\b/.test(e)?'Sailing or the sea.':'';
  const time=/^hier\b/.test(n)?'Listen for a past event.':/^demain\b/.test(n)?'Listen for a future plan.':'';
  const linked=/\b(et|mais|donc|parce que|puis)\b/.test(n)?'There are ideas joined by a linking word.':'';
  return [topic,time,linked].filter(Boolean).join(' ');
}
export function listeningSteps(fr,en='',context='',components=[]){
  const chunks=listeningChunks(fr,components);
  return ['slow',...(chunks.length>1?['chunks']:[]),...(context?['context']:[]),'shape',...(verifiedListeningEnglish(en)?['english-audio','english-text']:[]),'reveal'];
}
export function listeningHelpName(step){
  return ({slow:'slower French',chunks:'French in chunks',context:'context clue',shape:'word count and structure','english-audio':'spoken English','english-text':'written English',reveal:'French model'})[step]||'listening support';
}
export function listeningSupportLevel(level){return level>0?'small-prompt':'none';}
export function listeningHintMarkup({fr,en='',context='',components=[],level=0,prefix='revision-',attr='data-act'}){
  const steps=listeningSteps(fr,en,context,components),used=steps.slice(0,level),next=steps[level],chunks=listeningChunks(fr,components);
  const btn=(act,label,index)=>'<button type="button" '+attr+'="'+prefix+'listen-'+act+'"'+(index===undefined?'':' data-listen-index="'+index+'"')+'>'+html(label)+'</button>';
  let out='<div class="ft-listening-support"><div class="ft-listening-controls">';
  if(used.includes('slow'))out+=btn('slow','▶ Slower French');
  if(used.includes('chunks'))out+=chunks.map((_,i)=>btn('chunk','▶ Chunk '+(i+1),i)).join('');
  if(used.includes('english-audio'))out+=btn('english','▶ Hear the English');
  out+='</div>';
  if(used.includes('context'))out+='<p class="ft-listening-clue"><small>Context clue</small>'+html(context)+'</p>';
  if(used.includes('shape')){
    const tokens=frenchTokens(fr);
    out+='<div class="ft-listening-clue"><small>'+tokens.length+' written word'+(tokens.length===1?'':'s')+'</small><div class="ft-listening-shape" aria-label="Word lengths">'+tokens.map(t=>'<span>'+Array.from(t.text).map(ch=>/[\p{L}\p{M}\p{N}]/u.test(ch)?'＿':ch).join('')+'</span>').join(' ')+'</div></div>';
  }
  if(used.includes('english-text'))out+='<p class="ft-listening-clue" lang="en"><small>English meaning</small>'+html(en)+'</p>';
  if(next)out+='<div class="ft-listening-next">'+btn('help',(level?'Next hint · ':'I’m struggling · ')+listeningHelpName(next))+
    (level?'<small>Help used · '+html(used.map(listeningHelpName).join(' → '))+'</small>':'<small>Try listening first. Take one hint at a time if needed.</small>')+'</div>';
  return out+'</div>';
}
export function difficultListeningChunks(answer,fr,components=[]){
  const chunks=listeningChunks(fr,components),text=String(fr??'').trim();
  const diffs=compareFrench(answer,text).filter(d=>d.kind!=='match');
  const positions=diffs.filter(d=>d.right).map(d=>d.right.start);
  const targeted=chunks.map((x,i)=>({...x,index:i,difficult:positions.some(p=>p>=x.start&&p<x.end)}));
  return targeted.some(x=>x.difficult)?targeted:targeted.map(x=>({...x,difficult:true}));
}
export function listeningRepairMarkup({answer='',fr,en='',components=[],prefix='revision-',attr='data-act',retry=false}){
  const chunks=difficultListeningChunks(answer,fr,components);
  return '<aside class="ft-listening-repair"><strong>Hear the difficult parts, then put them together</strong><p class="ft-small">Replay the highlighted chunks. They contain answer differences, or are suggested practice when you used help.</p>'+
    '<div class="ft-listening-repair-chunks">'+chunks.map(x=>'<button type="button" class="'+(x.difficult?'ft-listening-difficult':'')+'" '+attr+'="'+prefix+'listen-chunk" data-listen-index="'+x.index+'"><span>▶</span> <span lang="fr">'+html(x.text)+'</span></button>').join('')+'</div>'+
    '<div class="ft-actions"><button type="button" '+attr+'="'+prefix+'listen-whole">▶ Hear the whole French</button>'+
    (verifiedListeningEnglish(en)?'<button type="button" '+attr+'="'+prefix+'listen-english">▶ Hear the English</button>':'')+
    (retry?'<button type="button" '+attr+'="'+prefix+'listen-rebuild">Rebuild without the model</button>':'')+'</div></aside>';
}

const accentMark=value=>Array.from(String(value).normalize('NFC')).map(ch=>/\p{M}/u.test(ch.normalize('NFD'))?'<span class="ft-pattern-accent">'+html(ch)+'</span>':html(ch)).join('');
const suffixMark=(value,suffixes,{accents=false}={})=>{const s=String(value),match=suffixes.find(x=>s.toLowerCase().endsWith(x)),root=accents?accentMark:html;return match?root(s.slice(0,-match.length))+'<span class="ft-pattern-ending">'+html(s.slice(-match.length))+'</span>':root(s);};
function orderDiagram(){
 return '<div class="ft-pattern-order"><p class="ft-small">ENGLISH · describing word first</p><div class="ft-pattern-order-row"><span>an</span><span class="ft-order-adj">important</span><span class="ft-order-noun">invitation</span></div><div class="ft-order-arrow" aria-hidden="true">↓</div><p class="ft-small">FRENCH · thing first, then describing word</p><div class="ft-pattern-order-row"><span>une</span><span class="ft-order-noun" lang="fr">invitation</span><span class="ft-order-adj" lang="fr">important<span class="ft-pattern-ending">e</span></span></div></div>';
}
export function patternCardMarkup(p,{compact=false,reference=false}={}){
 const ending=p.id==='ing-ant'?{en:['ing'],fr:['ante','ant']}:p.id==='ant-ent'?{en:['ant','ent'],fr:['ante','ente','ant','ent']}:p.id==='ique'?{en:['ical','ic'],fr:['ique']}:null;
 const audio=fr=>'<button type="button" class="ft-pattern-audio" data-act="pattern-audio" data-pattern-audio="'+html(fr)+'" aria-label="Hear '+html(fr)+'">▶</button>';
 const pairs=p.examples.map(([en,fr])=>'<span><small><span class="ft-pattern-lang">ENGLISH</span> '+(ending?suffixMark(en,ending.en):html(en))+'</small><b lang="fr"><span class="ft-pattern-lang">FRENCH</span> '+(ending?suffixMark(fr,ending.fr,{accents:true}):(!fr.includes(' ')&&fr.normalize('NFD')!==fr?accentMark(fr):spokenWords(fr)))+'</b>'+audio(fr)+'</span>').join('');
 const conversion=p.conversions?'<div class="ft-pattern-conversions"><h4>Same meaning first, then a different word</h4><p class="ft-small">Blue letters show accents in the French spelling. Underlined endings show the word-building change.</p>'+p.conversions.map(([en,fr,action,actionFr])=>'<div class="ft-pattern-conversion"><div><small>ENGLISH</small><b>'+html(en)+'</b><small>FRENCH · same meaning</small><b lang="fr">'+suffixMark(fr,['ation'],{accents:true})+' '+audio(fr)+'</b></div><div class="ft-convert-arrow"><span>Change the ending</span><strong aria-hidden="true">→</strong></div><div><small>ENGLISH · new meaning</small><b>'+html(action)+'</b><small>FRENCH · new word</small><b lang="fr">'+suffixMark(actionFr,['é'],{accents:true})+' '+audio(actionFr)+'</b></div></div>').join('')+'</div>':'';
 const heading=p.grammar?'NOTICE HOW THE FRENCH CHANGES':'WORD PATTERNS · BORROW FROM ENGLISH';
 const content='<strong>'+html(p.rule)+'</strong><p>'+html(p.note)+'</p>'+conversion+(p.id==='adjective-order'?orderDiagram():'')+'<div class="ft-word-pattern-pairs">'+pairs+'</div><details><summary>Try saying: '+html(p.tryEn)+'</summary><p lang="fr">'+spokenWords(p.tryFr)+'</p><p class="ft-small">Optional practice — say it aloud before revealing.</p></details>'+(p.technical?'<details class="ft-optional-grammar"><summary>Optional grammar explanation</summary><p>'+html(p.technical)+'</p></details>':'');
 return compact?'<aside class="ft-word-pattern ft-pattern-compact"><p class="ft-eyebrow">REMEMBER THE PATTERN</p><strong>'+html(p.rule)+'</strong><div class="ft-pattern-reminder"><span class="ft-pattern-lang">ENGLISH</span> '+html(p.examples[0][0])+' → <span class="ft-pattern-lang">FRENCH</span> <b lang="fr">'+spokenWords(p.examples[0][1])+'</b></div><details><summary>Explanation &amp; more examples</summary>'+content+'</details></aside>':'<aside class="ft-word-pattern"><p class="ft-eyebrow">'+heading+'</p>'+content+(reference?'':'<p class="ft-small">You will use this again in later practice. The full explanation is in Patterns &amp; grammar.</p>')+'</aside>';
}
// A short example is the default; the complete catalogue is only a reference.
const SHORT_PATTERN_NOTES={
 'past-e':'For some French word families, change -ation to -é to make a word for something done. The meaning changes too.',
 visit:'Use visité after j’ai to say I visited. Listen to the final é.',
 'er-e':'To book is réserver; booked is réservé. They sound alike, but the spelling and meaning differ.',
 ique:'Some English -ic or -ical words become -ique in French.',
 able:'Some words keep the same spelling. Listen to their French pronunciation.',
 'ant-ent':'Many -ant or -ent words look familiar in French. Notice accents and listen to the ending.',
 'ing-ant':'Some English -ing describing words become -ant in French, like interesting → intéressant.',
 ion:'Many -ion words have a familiar French equivalent. Notice accents and learn un or une with each word.',
 normal:'Some words look the same in English and French. Say them with French pronunciation.',
 'gender-agreement':'Important stays important with un repas, but gains e with une invitation. Some describing words do not change.',
 'adjective-order':'Important usually comes after the thing being described in French. Petit usually comes before it.',
 'noun-gender':'Un and une both mean a or an. Learn each word with the little French word that goes with it.'
};
const containsPatternExample=(source,target)=>(' '+normaliseAnswer(source)+' ').includes(' '+normaliseAnswer(target)+' ');
const previewAudio=fr=>'<button type="button" class="ft-pattern-play" data-act="pattern-audio" data-pattern-audio="'+html(fr)+'" aria-label="Hear '+html(fr)+'">▶</button>';
export function patternPreviewMarkup(p,{model='',exclude='',more=true}={}){
 const omit=fr=>!!exclude&&normaliseAnswer(fr)===normaliseAnswer(exclude);
 let visual='';
 if(p.conversions){
  const choices=p.conversions.filter(([,fr,,action])=>!omit(fr)&&!omit(action));
  const row=choices.find(([,fr,,action])=>containsPatternExample(model,fr)||containsPatternExample(model,action))||choices[0];
  if(row){const [en,fr,action,actionFr]=row;visual='<div class="ft-mini-conversion"><div><small>'+html(en)+'</small><strong lang="fr">'+suffixMark(fr,['ation'],{accents:true})+'</strong>'+previewAudio(fr)+'</div><span class="ft-mini-arrow" aria-hidden="true">→</span><div><small>'+html(action)+'</small><strong lang="fr">'+suffixMark(actionFr,['é'],{accents:true})+'</strong>'+previewAudio(actionFr)+'</div></div><p class="ft-mini-label">English meanings above · French words below</p>';}
 }else{
  const choices=p.examples.filter(([,fr])=>!omit(fr));
  const match=choices.find(([,fr])=>normaliseAnswer(model)===normaliseAnswer(fr))||choices.slice().sort((a,b)=>b[1].length-a[1].length).find(([,fr])=>containsPatternExample(model,fr))||choices[0];
  const pair=([en,fr])=>'<div class="ft-mini-pair"><div><small>English</small><strong>'+html(en)+'</strong></div><div><small>French</small><strong lang="fr">'+accentMark(fr)+'</strong></div>'+previewAudio(fr)+'</div>';
  if(p.id==='gender-agreement'&&!exclude)visual=p.examples.slice(0,2).map(pair).join('');
  else if(match)visual=pair(match);
 }
 return '<div class="ft-pattern-preview"><strong class="ft-mini-rule">'+html(p.rule)+'</strong>'+visual+'<p>'+html(SHORT_PATTERN_NOTES[p.id]||p.note)+'</p>'+
 (more?'<details class="ft-pattern-more"><summary>More examples &amp; explanation</summary>'+patternCardMarkup(p,{reference:true})+'</details>':'')+'</div>';
}
export function wordPatternMarkup(fr,{compact=true,grammarOnly=false,note='',patterns:provided=null}={}){
 const patterns=(provided||(grammarOnly?grammarPatternsFor(fr):patternsForModel(fr))).slice();
 if(!patterns.length&&!note)return '';
 const priority=patterns.find(p=>p.id==='adjective-order')||patterns.find(p=>p.id==='gender-agreement')||patterns[0],others=patterns.filter(p=>p!==priority);
 return '<details class="ft-pattern-disclosure"><summary><span class="ft-pattern-bulb" aria-hidden="true">✧</span><span>See the grammar pattern</span></summary><div class="ft-pattern-disclosure-body">'+
 (priority?patternPreviewMarkup(priority,{model:fr}):'')+
 (note?'<p class="ft-mini-note">'+html(note)+'</p>':'')+
 (others.length?'<details class="ft-pattern-more"><summary>Other related patterns ('+others.length+')</summary>'+others.map(p=>patternPreviewMarkup(p,{model:fr})).join('')+'</details>':'')+'</div></details>';
}
export const EXACT_ANSWER_ATTRIBUTES='spellcheck="false" autocorrect="off" autocapitalize="off" autocomplete="off" writingsuggestions="false" inputmode="text"';
export function answerComparison({answer='',expected,result,lang='fr',replay=''}) {
  const status=result==='correct'?'correct':result==='incorrect'?'incorrect':'revealed';
  const label=status==='correct'?'Correct':status==='incorrect'?'Incorrect':'Answer revealed';
  const submitted=String(answer??'').trim().length>0;
  const aligned=status==='incorrect'?compareFrench(answer,expected):[];
  const diff=aligned.filter(x=>x.kind!=='match');
  const left=diff.filter(x=>x.left).map(x=>({...x.left,replacement:x.near?x.right?.text:null,counterpart:x.near?x.right?.text:null}));
  const right=diff.filter(x=>x.right).map(x=>({...x.right,counterpart:x.near?x.left?.text:null}));
  const targets=aligned.filter(x=>x.left&&x.right&&(x.kind==='match'||x.near)).map(x=>({start:x.left.start,replacement:x.right.text}));
  const content=(value,highlights,targets=[])=>lang==='fr'?spokenWords(value,{highlights,targets}):plainHighlights(value,highlights);
  const mark=status==='correct'?'✓':status==='incorrect'?'×':'';
  const detail=status==='incorrect'?correctionSummary(answer,expected):status==='correct'?writingConvention(answer,expected):'';
  const statusText=status==='correct'?'Correct':status==='incorrect'?(diff.length===1?'One difference to review':diff.length>1?diff.length+' differences to review':'Check your answer'):'Answer revealed';
  return '<div class="ft-guided-pair ft-answer-comparison '+status+'" role="group" aria-label="'+label+'">'+
    '<div class="ft-answer-submitted"><small>'+ (status==='revealed'?'Your draft (not checked)':'Your answer')+
    (mark?' <span class="ft-answer-mark" aria-hidden="true">'+mark+'</span><span class="ft-answer-status">'+html(statusText)+'</span>':'')+'</small>'+
    '<p lang="'+html(lang)+'" class="ft-answer-value">'+(submitted?content(answer,left,targets):'—')+'</p></div>'+
    '<div class="ft-answer-expected"><small>Correct answer</small><div class="ft-pair-french">'+
    '<p lang="'+html(lang)+'" class="ft-answer-value">' +content(expected,right)+'</p>'+replay+'</div></div>'+
    (detail?'<p class="ft-answer-detail" role="status">'+html(detail)+'</p>':'')+'</div>';
}
export function createGuidedInterface({getEntries,getAudits=()=>[],recordPolicy=()=>{},recordSelection=()=>{},getTrack=()=> 'michaela',requestStart,record,recordAttempt=()=>true,speak,playAudio=(event,text,lang)=>speak(learningAudioText(event,text),lang),waitForSpeech=()=>Promise.resolve(),cancelSpeech=()=>{},refresh,navigate,focusTarget=()=>{},getAdaptivePlans=()=>[],planAdaptive=()=>null,signalContext=()=>({}),recordSignal=()=>true,getDifficulties=()=>[],resolveEnglish=(fr,en)=>verifiedListeningEnglish(en)}){
  if(typeof getEntries!=='function'||typeof record!=='function'||typeof speak!=='function'||typeof refresh!=='function')
    throw Error('Guided lessons require evidence and speech adapters');
  const state={
    unitId:null,step:null,answer:'',result:null,feedback:'',wrong:false,done:false,
    hint:0,listeningLevel:0,revealed:false,wrongChoices:new Set(),selectedVerb:'parler',error:null,advancing:false,relearn:null,mix:null
  };
  let navigation=0;
  const evidence=()=>getEntries()||[];
  const cancelAdvance=()=>{navigation++;state.advancing=false;cancelSpeech();};
  const currentStatus=()=>guidedStatus(state.unitId||recommendedGuidedUnit(evidence(),Date.now(),getTrack()).unit.id,evidence());
  const chooseNext=()=>{
    let status=currentStatus();
    if(status.teaching.completed===status.teaching.total&&restForUnit(status.unit.id,evidence()))return null;
    const ledger=practiceLedger(getAudits(),getTrack());
    // Persist a bypass separately: it resolves the authored candidate but
    // does not record a learning exposure or independent success.
    while(status.next&&status.unit.incremental){
      const step=status.next,shared=sharedBypass(step,ledger),contextual=contextualBypass(step,status,evidence());
      if(!contextual&&!shared&&!repeatDecision(step,guidedLesson(status.unit.id).steps,evidence(),ledger))break;
      const ref=skipRef(step);
      if(has(evidence(),ref))break;
      record({concept:step.concept,phase:'practice',support:'worked-example',sourceRef:ref,taughtAt:status.taughtAt||new Date().toISOString()});
      recordPolicy({step,reason:contextual?'Explicitly taught building block; use it in a connected sentence rather than another isolated drill':shared?'Two distinct unaided recalls; move to a different construction':'Repeated oral target already self-checked'});
      const next=currentStatus();if(next.next?.id===step.id)break;status=next;
    }
    if(!status.next)return null;
    const plan=planAdaptive(status);if(plan){const step=adaptiveStep(plan);recordSelection({step,reason:plan.reason});return step;}
    if(status.unit.incremental&&status.next.unlockAction==='introduce'){
      const candidates=unitsForTrack(getTrack()).flatMap(u=>guidedLesson(u.id).steps);
      return familiarIntro(status.next,candidates,evidence(),ledger);
    }
    const step=responsiveCoreStep(status.next,status,evidence(),getAudits());
    if(step.liveRecall)recordSelection({step,reason:step.selectionReason});
    return step;
  };
  const hintRef=step=>step.id+':hint';
  const mixState=step=>{
    if(!state.mix||state.mix.id!==step.id){state.mix={id:step.id,indices:suggestMix(step,mixHistory(step,evidence())),phase:'choose',help:false,lastKnown:false};}
    return state.mix;
  };
  const nextMix=(step,retry=false)=>{
    const m=mixState(step);if(!retry)m.indices=suggestMix(step,mixHistory(step,evidence()));
    m.phase='choose';m.help=false;m.lastKnown=false;announce();focusTarget('[data-gact="mix-reveal"]');
  };
  const judgeMix=(step,claimedKnown)=>{
    const m=mixState(step);if(m.phase!=='reveal')return;
    const sentence=assemblePiles(step.workshop,m.indices);if(!sentence)return;
    const known=claimedKnown&&!m.help;
    if(!recordAttempt({ref:step.id+':mix:'+sentence.key,activity:'Four-pile speaking',question:sentence.en,expected:sentence.fr,result:'model',marker:'unscored',support:'worked-example',reason:known?'Learner reported saying the sentence before revealing; not automatically verified.':'Learner used the building blocks or needed a model.',context:{...signalContext(step),kind:'workshop',fr:sentence.fr,en:sentence.en,oralSelfReport:known}}))return;
    record({concept:step.concept,phase:'practice',support:'worked-example',sourceRef:step.id+':mix:'+sentence.key+':'+(known?'known':'help'),taughtAt:context().status.taughtAt||new Date().toISOString()});
    m.phase='judged';m.lastKnown=known;announce();focusTarget(known?'[data-gact="mix-next"]':'[data-gact="mix-retry"]');
  };
  const mixMarkup=(step,head,busy,advanceButton)=>{
    const m=mixState(step),w=step.workshop,hist=mixHistory(step,evidence()),sentence=assemblePiles(w,m.indices);
    const show=m.phase!=='choose'||m.help;
    return head+'<div class="ft-guided-task ft-mix-task" data-guided-step="'+html(step.id)+'" data-unlock-action="workshop"><p class="ft-eyebrow">FOUR PILES · SPEAK FREELY</p><h3>'+html(w.name)+'</h3><p>Choose one piece from each pile. Say the whole sentence aloud before revealing the French. Try different choices, especially the unused pieces.</p>'+
      '<div class="ft-mix-piles">'+w.piles.map((p,i)=>'<section class="ft-mix-pile"><h4><span>'+String(i+1)+'</span> '+html(p.label)+'</h4>'+p.items.map((x,j)=>'<button type="button" data-gact="mix-select" data-mix-pile="'+i+'" data-mix-item="'+j+'" aria-pressed="'+(m.indices[i]===j)+'" class="'+(m.indices[i]===j?'selected':'')+'"'+(m.phase!=='choose'?' disabled':busy)+'><span>'+html(x.en||'No extra words')+'</span>'+(show&&x.fr?'<b lang="fr">'+html(x.fr)+'</b>':'')+(hist.used[i].has(j)?'<small>✓ tried successfully</small>':'')+'</button>').join('')+'</section>').join('')+'</div>'+
      '<div class="ft-mix-sentence"><p class="ft-eyebrow">YOUR SENTENCE</p><strong>'+html(sentence.en)+'</strong>'+
      (m.phase!=='choose'?'<div lang="fr" class="ft-mix-french">'+html(sentence.fr)+'</div><button type="button" data-gact="mix-audio">▶ Hear the whole sentence</button>':'<p class="ft-small">Say it aloud now, then compare with the French.</p>')+'</div>'+
      '<p class="ft-small">'+hist.covered+'/'+hist.total+' pieces used in successful self-checked combinations · '+hist.successes.length+' different sentences · '+pileCount(w)+' possible combinations.</p>'+
      (m.phase==='choose'?'<div class="ft-actions">'+advanceButton('mix-reveal','Reveal French')+(!m.help?'<button type="button" data-gact="mix-help">Show French building blocks</button>':'')+'</div>':
       m.phase==='reveal'?'<div class="ft-actions">'+(!m.help?advanceButton('mix-known','I said it correctly before revealing'):'')+'<button type="button" data-gact="mix-needed" class="'+(m.help?'ft-primary':'')+'">I needed help</button></div>':
       '<p class="ft-small">'+(m.lastKnown?'Good. Change the pieces to make a new sentence.':'Try this combination again with the answer covered.')+'</p><div class="ft-actions">'+(m.lastKnown?advanceButton('mix-next','Try a different sentence'):advanceButton('mix-retry','Cover and try again'))+
       (hist.ready?'<button type="button" data-gact="mix-finish" class="ft-primary">Continue learning →</button>':'')+'</div>')+
      '<p class="ft-small">You do not have to practise every combination. Once every piece has been used successfully and at least two different sentences are self-checked, you can continue. These are speaking practice, not a scored assessment.</p><div class="ft-pause-row"><button type="button" data-gact="pause" class="ft-pause-control">Pause</button></div></div></section>';
  };
  const resetStep=()=>{
    state.step=null;state.answer='';state.result=null;state.feedback='';state.wrong=false;
    state.done=false;state.hint=0;state.listeningLevel=0;state.revealed=false;state.wrongChoices.clear();state.error=null;state.relearn=null;state.mix=null;
  };
  const announce=()=>refresh();
  const go=page=>typeof navigate==='function'?navigate(page):announce();
  const start=(unitId)=>{
    const locked=activeRest(evidence(),Date.now(),null);
    const id=locked?.unitId||unitId||recommendedGuidedUnit(evidence(),Date.now(),getTrack()).unit.id;
    if(!locked&&!unitsForTrack(getTrack()).some(u=>u.id===id))return;
    guidedLesson(id); // validate before writing any record
    cancelAdvance();resetStep();
    state.unitId=id;
    if(locked){go('lesson');return;}
    if(!has(evidence(),guidedTeachingRef(id))){
      const now=new Date().toISOString();
      record({concept:'french:guided:'+id,phase:'practice',support:'worked-example',
        taughtAt:now,sourceRef:guidedTeachingRef(id),at:now});
    }
    state.step=chooseNext();
    if(state.step)state.hint=state.step.adaptivePlan?.hintLevel||Number(has(evidence(),hintRef(state.step)));
    go('lesson');
    const audio=guidedEntryAudio(context().current);if(audio)playAudio('model',audio);
    focusTarget('#ft-guided-input,[data-ft-advance],[data-gchoice]');
  };
  const reset=()=>{cancelAdvance();state.unitId=null;resetStep();state.selectedVerb='parler';};
  const context=()=>{
    const id=state.unitId||recommendedGuidedUnit(evidence(),Date.now(),getTrack()).unit.id;
    const status=guidedStatus(id,evidence());
    const plans=getAdaptivePlans(id);
    const rest=status.teaching.completed===status.teaching.total?restForUnit(id,evidence()):null;
    const current=state.step||(rest?null:status.next);
    if(current&&!state.step){state.step=current;if(has(evidence(),hintRef(current)))state.hint=1;}
    return {id,status,current,plans,rest};
  };
  // Keep the old phrase on screen until its speech ends. Explicit navigation
  // invalidates pending advances, including learner/unit changes.
  const advance=async(reinforce='')=>{
    if(state.advancing)return;
    const token=++navigation;
    state.advancing=true;announce();
    await waitForSpeech();
    if(token!==navigation)return;
    const next=chooseNext();
    // Unlocking oral models are already spoken on entry or reveal. A Next
    // click completes that model; never replay it while changing question.
    const same=next&&normaliseAnswer(next.fr)===normaliseAnswer(reinforce);
    const safeRepeat=getTrack()==='unlocking'||same&&!guidedEntryAudio(next)?'':reinforce;
    if(safeRepeat)await playAudio('reinforce',safeRepeat);
    if(token!==navigation)return;
    state.advancing=false;resetStep();state.step=next;
    if(next)state.hint=next.adaptivePlan?.hintLevel||Number(has(evidence(),hintRef(next)));
    announce();
    // Let the newly rendered question become visible before playing it.
    // The navigation token prevents stale audio after another navigation.
    if(typeof requestAnimationFrame==='function')await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(token!==navigation)return;
    const intro=guidedEntryAudio(context().current);
    if(intro)playAudio('model',intro);
    focusTarget('#ft-guided-input,[data-ft-advance],[data-gchoice]');
  };
  const completion=(step,support)=>{
    if(step.adaptivePlan){state.done=true;return;}
    if(!has(evidence(),marker(step).complete)){
      record({concept:step.concept,phase:'practice',support,
        taughtAt:context().status.taughtAt||new Date().toISOString(),
        sourceRef:marker(step).complete});
    }
    state.done=true;
  };
  const firstAttempt=(step,correct,extraSupport='none')=>{
    if(step.adaptivePlan||has(evidence(),marker(step).first))return;
    const {status}=context();
    const assisted=state.hint||state.listeningLevel||has(evidence(),hintRef(step))||state.revealed||state.wrong;
    const support=state.revealed||extraSupport==='worked-example'?'worked-example':
      assisted?'small-prompt':
      (step.stage==='guided'&&!step.liveRecall)||step.stage==='repair'?'small-prompt':'none';
    let phase=guidedFirstAttemptPhase(step,evidence(),status.taughtAt);
    if(phase==='transfer'&&support!=='none')phase='practice';
    record({concept:step.concept,phase,novel:phase==='transfer'&&step.novel===true,
      correctCount:correct?1:0,total:1,support,
      taughtAt:status.taughtAt||new Date().toISOString(),sourceRef:marker(step).first});
  };
  const isChoice=step=>step?.kind==='choice'||step?.kind==='listen';
  const isListening=step=>step&&['listen','transcribe'].includes(step.kind)&&!['independent','transfer','review'].includes(step.stage);
  const listenInfo=step=>{const en=resolveEnglish(step.fr,step.en);return {fr:step.fr,en,context:listeningContext(step.fr,en,step.audioContext),components:step.components||[]};};
  const listenHints=step=>{const info=listenInfo(step);return listeningSteps(info.fr,info.en,info.context,info.components).slice(0,state.listeningLevel);};
  const listenSupported=()=>state.listeningLevel>0||state.hint>0;
  const contextMarkup=(step)=>{
    const c=sentenceContext(step,evidence());if(!c)return '';
    const row=(label,p)=>p?'<div class="ft-small" style="margin-top:10px"><strong>'+html(label)+'</strong><p lang="fr" style="font-size:1.04rem;margin:4px 0">'+spokenWords(p.fr)+' <button type="button" data-gact="context-speak" data-gtext="'+html(p.fr)+'" aria-label="Hear '+html(p.fr)+'">▶</button></p><p style="margin:2px 0">'+html(p.en)+'</p></div>':'';
    const example=normaliseAnswer(c.example.fr)!==normaliseAnswer(step.fr)?c.example:null;
    if(!example&&!c.swap&&!c.reply)return '';
    return '<aside class="ft-guided-sound ft-sentence-context"><strong>Use it in a conversation</strong>'+row('Build a sentence',example)+row('Swap one component',c.swap)+row('A possible reply · listen and understand',c.reply)+'<p class="ft-small">Teaching examples, not another test. Some pieces may be new.</p></aside>';
  };
  const page=()=>{
    const {id,status,current,plans,rest}=context();
    if(!status.unit)return '';
    const unit=status.unit;
    const rows=guidedLesson(id).steps;
    const groups=[
      ['recap','Recall'],['present','New phrases'],['guided','Guided practice'],
      ['independent','By yourself'],['transfer','New combinations'],['repair','Repair'],
      ['review','Remember later'],['adaptive','Personal practice']
    ];
    const stageLabels=Object.fromEntries(groups);
    const adaptiveCompleted=plans.filter(p=>p.complete).length;
    const completed=status.completed+(status.mode==='review'?0:adaptiveCompleted);
    const total=status.total+(status.mode==='review'?0:plans.length);
    const counts=status.teaching;
    const breakdown=counts.coreCompleted+'/'+counts.coreTotal+' core steps'+(counts.adaptiveSkipped?' ('+counts.adaptiveSkipped+' repeated drills bypassed)':'')+' · '+counts.repairCompleted+'/'+counts.repairTotal+' corrections'+(plans.length?' · '+adaptiveCompleted+'/'+plans.length+' personal practice':'');
    const pct=total?Math.round(completed/total*100):0;
    const available=unitsForTrack(getTrack()),other=(available.some(u=>u.id===id)?available:[unit,...available]).map(u=>'<option value="'+html(u.id)+'"'+(u.id===id?' selected':'')+'>'+
      html(u.label+': '+u.name)+'</option>').join('');
    const head='<section class="ft-card ft-guided-shell"><div class="ft-guided-head">'+
      '<div><p class="ft-eyebrow">'+(unit.incremental?'UNLOCKING FRENCH · ONE BLOCK AT A TIME':'GUIDED FRENCH · SPEAK → REPEAT → REMEMBER')+'</p>'+
      '<h2>'+html(unit.name)+'</h2><p>'+html(unit.goal)+'</p></div>'+
      '<label>Teaching unit<select data-gunit'+(rest?.active?' disabled aria-label="Teaching unit locked during learning break"':'')+'>'+other+'</select></label></div>'+
      '<div class="ft-guided-progress" role="progressbar" aria-label="Lesson progress" aria-valuenow="'+completed+
      '" aria-valuemin="0" aria-valuemax="'+total+'"><span style="width:'+pct+'%"></span></div>'+
      '<p class="ft-small ft-progress-count"><strong>'+completed+'/'+total+'</strong> '+(status.mode==='review'?'day '+status.reviewDay+' review completed':unit.incremental?'teaching steps resolved':'teaching steps completed')+' · '+html(breakdown)+'</p>';
    if(!current&&(rest||status.mode==='complete')){
      const next=status.nextReviewAt?new Date(status.nextReviewAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'none scheduled';
      return head+'<div class="ft-guided-congrats"><h3>Excellent. Now leave it for a while.</h3>'+
        (rest?restMarkup(rest):unit.track?'<p>You have completed the guided teaching. Continue to the independent check and scheduled reviews.</p>':'<p>You have completed the guided teaching. The next retrieval opportunity is <strong>'+html(next)+'</strong>. This is a schedule, not proof of retention.</p>')+
        (rest?'<button type="button" data-gact="next-unit" data-ft-advance data-rest-continue data-rest-unit="'+html(id)+'" class="ft-primary"'+(rest.active?' disabled aria-disabled="true"':'')+'>'+ (rest.active?'Continue when the break finishes':'Start independent recall')+'</button>':'<button type="button" data-gact="next-unit" data-ft-advance class="ft-primary">Continue to the next learning activity</button>')+'</div>'+(unit.incremental&&!rest?'<details class="ft-unlock-glossary"><summary>Chapter vocabulary &amp; building blocks</summary>'+unit.blocks.map(b=>'<div class="ft-unlock-glossary-row"><span>'+html(b.en)+'</span><strong lang="fr">'+spokenWords(b.fr)+'</strong><small>'+html(b.pronunciation)+'</small></div>').join('')+'</details>':'')+
        '<button type="button" data-page="home">Return to overview</button></section>';
    }
    if(!current)return head+'<p>Nothing due in this lesson. Select a different teaching unit above.</p></section>';
    const step=current,style=stageLabels[step.stage]||step.stage;
    const phase=step.stage==='review'?' · Day '+status.reviewDay:'';
    const busy=state.advancing?' disabled aria-busy="true"':'';
    const advanceButton=(act,label,defaultAction=true)=>'<button type="button" data-gact="'+act+'"'+(defaultAction?' data-ft-advance':'')+' class="ft-primary"'+busy+(state.advancing&&defaultAction?' data-audio-wait aria-label="'+AUDIO_WAIT_LABEL+'"':'')+'>'+(state.advancing&&defaultAction?audioWaitMarkup():html(label))+'</button>';
    const pair=(english,french,covered=false)=>'<div class="ft-guided-pair'+(covered?' ft-pair-covered':'')+'"><p class="ft-guided-english">'+html(english)+'</p>'+
      (french?'<div class="ft-pair-french"><p lang="fr" class="ft-guided-french">'+spokenWords(french)+'</p><button type="button" data-gact="speak" aria-label="Hear the French again">▶</button></div>':
        covered?'<span class="ft-pair-placeholder">Say it from memory, then reveal.</span>':'')+'</div>';
    if(step.kind==='workshop'&&step.workshop)return mixMarkup(step,head,busy,advanceButton);
    if(state.relearn){
      const r=state.relearn,covered=r.phase==='cover';
      const meaning=step.kind==='transcribe'?resolveEnglish(step.fr,step.en):step.en;
      const repairFrench=r.rebuild?.fr||step.fr;
      const repairPrompt=r.rebuild?.en||meaning;
      return head+'<div class="ft-guided-task ft-relearn-task" data-guided-step="'+html(step.id)+'" data-relearn-phase="'+html(r.phase)+'"><p class="ft-eyebrow">A LITTLE EXTRA HELP</p><h3>'+html(r.label)+'</h3><p>'+html(r.reason)+'</p>'+
       (covered?'<p class="ft-relearn-meaning">'+html(repairPrompt||'Recall the French you just heard.')+'</p>'+
        (r.oral?'<p>Say the French aloud without looking.</p>'+advanceButton('relearn-oral-reveal','Reveal and compare'):'<form id="ft-guided-rebuild"><label for="ft-guided-rebuild-answer">Your French</label><input id="ft-guided-rebuild-answer" name="answer" lang="fr" type="text" '+EXACT_ANSWER_ATTRIBUTES+' required><button type="submit" class="ft-primary">Check rebuild</button></form>'):
       (state.result==='incorrect'&&r.phase==='model'&&!r.oral?answerComparison({answer:state.answer,expected:step.fr,result:'incorrect'}):'')+
       pair(repairPrompt||'Listen to the expression',repairFrench)+
       (r.rebuild&&r.phase==='model'?contextMarkup({...step,fr:repairFrench,en:repairPrompt}):'')+
       (r.phase==='checked'&&!r.oral?answerComparison({answer:r.answer,expected:repairFrench,result:r.correct?'correct':'incorrect'}):'')+
       (r.phase==='checked'?(r.oral?'<p>Compare with what you said. This is self-checked practice.</p>':r.correct?'<p>Rebuilt correctly with support.</p>':'<p>Still difficult? Try again or return to it later.</p>'):'')+
       '<div class="ft-actions">'+(r.phase==='checked'&&(r.correct||r.oral)?advanceButton('relearn-finish',r.oral?'I have said it correctly → Next':'Continue →'):advanceButton('relearn-cover','Cover and try again'))+
       (r.phase==='checked'||r.rebuild&&r.phase==='model'?'<button type="button" data-gact="relearn-defer">Revisit later · continue learning</button>':'')+'</div>')+
       '<p class="ft-small">Supported practice. Your original answer and score stay unchanged.</p><div class="ft-pause-row"><button type="button" data-gact="pause" class="ft-pause-control">Pause</button></div></div></section>';
    }
    let body='<div class="ft-guided-task'+(unit.incremental?' ft-unlock-task':'')+'" data-guided-step="'+html(step.id)+'"'+(step.unlockAction?' data-unlock-action="'+html(step.unlockAction)+'"':'')+'><p class="ft-eyebrow">'+html(step.unlockAction?({introduce:'NEW BUILDING BLOCK',recall:'COVER & RECALL',build:'BUILD A SENTENCE',reverse:'FRENCH → ENGLISH',write:'INDEPENDENT WRITING',listen:'UNDERSTAND THE REPLY'}[step.unlockAction]||style):style+phase)+'</p>'+
      '<h3>'+html(unit.incremental&&step.kind==='model'&&state.revealed&&step.unlockAction==='build'?'Compare your spoken answer with the model':step.prompt)+'</h3>';
    const showFrench=step.kind==='model'?Boolean(step.modelInitiallyShown||state.revealed):state.done||state.revealed;
    if(step.discovery&&!showFrench)body+='<p class="ft-unlock-discovery">'+html(step.note||'Try the familiar English word in French. Notice its ending and say it aloud.')+'</p>';
    if(step.kind==='model'){
      if(unit.incremental&&!step.adaptivePlan){
        const reverse=step.unlockAction==='reverse';
        if(showFrench&&!reverse)body+='<p class="ft-small ft-current-audio">Listen, then say it aloud.</p>';
        body+=reverse?'<div class="ft-guided-pair"><div class="ft-pair-french"><p lang="fr" class="ft-guided-french">'+spokenWords(step.fr)+'</p><button type="button" data-gact="speak">▶</button></div>'+
          (showFrench?'<p class="ft-guided-english">'+html(step.en)+'</p>':'<p class="ft-pair-placeholder">Work out the English meaning first.</p>')+'</div>':pair(step.en,showFrench?step.fr:'',!showFrench);
        if(showFrench){
          if(step.components?.length>1)body+='<div class="ft-unlock-components" aria-label="How the sentence is built">'+step.components.map(c=>'<span><small>'+html(c.en)+'</small><strong lang="fr">'+spokenWords(c.fr)+'</strong></span>').join('')+'</div>';
        }
        body+='<div class="ft-actions">'+(!showFrench?advanceButton('reveal',reverse?'Reveal English':'Reveal French'):
          advanceButton('finish-model',step.unlockAction==='introduce'?'I have said it → Next':reverse?'I knew the meaning → Next':'I said it correctly → Next')+
          (step.unlockAction!=='introduce'?'<button type="button" data-gact="oral-retry"'+busy+'>Needed help · practise again</button>':''))+'</div>';
        if(showFrench){
          body+=wordPatternMarkup(step.fr,{note:step.note||''});
          if(step.pronunciation)body+='<details class="ft-pron-disclosure"><summary>Pronunciation</summary><p class="ft-unlock-pron">'+html(step.pronunciation)+' · tap the French to listen</p></details>';
        }
      }else body+=pair(step.en,showFrench?step.fr:'',!showFrench)+
        '<div class="ft-actions">'+
        (!showFrench?'<button type="button" data-gact="reveal" data-ft-advance>Reveal French</button>':'')+
        advanceButton('finish-model','I have repeated it → Next',showFrench)+'</div>';
    }else{
      body+='<p class="ft-guided-english">'+
        (step.kind==='listen'||step.kind==='transcribe'
          ?'Listen to the French phrase. '+(step.kind==='listen'?'Choose the meaning.':'Write the French you heard.')
          :html(step.en))+'</p>';
      if(step.audioContext)body+='<p class="ft-small">'+html(step.audioContext)+'</p>';
      if(step.kind==='listen'||step.kind==='transcribe')
        body+='<button type="button" class="ft-primary" data-gact="speak">▶ Play French phrase</button>';
      if(isListening(step)&&!state.done&&!state.revealed)body+=listeningHintMarkup({...listenInfo(step),level:state.listeningLevel,prefix:'',attr:'data-gact'});
      if(isChoice(step)){
        const options=choiceOrder(step);
        body+='<div class="ft-guided-options">'+options.map((option,i)=>
          {
            const right=(state.done||state.revealed)&&option===(step.kind==='choice'?step.fr:step.en);
            const wrong=state.wrongChoices.has(option)&&!right;
            const result=right?'correct':wrong?'incorrect':'';
            return '<button type="button" data-gchoice="'+i+'"'+(step.kind==='choice'?' lang="fr"':' lang="en"')+
              ' class="'+result+'" aria-label="'+html(option+(right?' — correct':wrong?' — incorrect':''))+'">'+
              '<span>'+(state.done&&step.kind==='choice'?spokenWords(option,{choice:true}):html(option))+'</span>'+
              (right&&step.kind==='listen'?'<span class="ft-choice-translation" lang="fr">'+spokenWords(step.fr,{choice:true})+'</span>':'')+
              (state.done?'<span class="ft-choice-end"><span data-choice-replay class="ft-choice-replay" title="Hear whole answer" aria-hidden="true">▶</span>'+
                (result?'<span class="ft-choice-mark" aria-hidden="true">'+(right?'✓':'×')+'</span>':'')+'</span>':
                result?'<span class="ft-choice-mark" aria-hidden="true">'+(right?'✓':'×')+'</span>':'')+'</button>';
          }).join('')+'</div>';
      }else if(!state.done&&!state.revealed){
        body+='<form id="ft-guided-form"><label for="ft-guided-input">Your French</label>'+
          '<input id="ft-guided-input" name="answer" lang="fr" type="text" '+EXACT_ANSWER_ATTRIBUTES+' value="'+html(state.answer)+'" required>'+
          '<div class="ft-actions"><button type="submit" class="ft-primary">Check answer</button>'+
          (!isListening(step)&&state.hint<2?'<button type="button" data-gact="hint">'+(state.hint?'Show first part':'Get a hint')+'</button>':'')+
          (isListening(step)?'':'<button type="button" data-gact="reveal">Show answer</button>')+'</div></form>';
      }
      if(!isChoice(step)&&showFrench)body+=answerComparison({answer:state.answer,expected:step.fr,result:state.result,
        replay:'<button type="button" data-gact="speak" aria-label="Hear the correct French again">▶</button>'});
      if(showFrench&&unit.incremental&&!isChoice(step)&&!['transfer','review'].includes(step.stage))body+=wordPatternMarkup(step.fr,{compact:true});
      if(!isListening(step)&&state.hint&&!state.done&&!state.revealed)body+='<p class="ft-guided-hint" role="status">'+
        html(guidedHint(step,1))+(state.hint>=2?'<br><strong>'+html(guidedHint(step,2))+'</strong>':'')+'</p>';
      if(isListening(step)&&(state.revealed||state.done)&&(state.revealed||state.wrong||listenSupported()))body+=listeningRepairMarkup({...listenInfo(step),answer:step.kind==='listen'?'':state.answer,prefix:'',attr:'data-gact'});
      if(state.revealed&&!state.done)
        body+=advanceButton('finish-revealed',state.result==='incorrect'?'Next phrase →':'I reviewed the model → Next');
      if(state.done)
        body+=advanceButton('next','Next phrase →');
    }
    // An active CUDDLES/phonics cue appears alongside repeated phrases,
    // not as a detached once-only alphabet lesson. Do not expose this
    // spelling cue before independent or delayed assessment.
    const focus=unit.soundFocus;
    const teachSound=focus&&((step.stage==='recap'||step.stage==='present')&&
      (step.id.endsWith(':0')||step.id.endsWith(':3')));
    if(teachSound)body+='<aside class="ft-guided-sound"><strong>Sound &amp; spelling to notice: '+html(focus.spelling)+'</strong>'+
      '<p>'+html(focus.note)+'</p><button type="button" data-gact="focus-word">▶ Hear '+html(focus.word)+'</button></aside>';
    if(showFrench&&step.track==='unlocking'){body+=contextMarkup(step);const note=departureNote(step.fr,step.en);if(note)body+='<p class="ft-small">'+html(note)+'</p>';}
    if(showFrench)body+='<p class="ft-small ft-word-hint">Tap a French word to hear it. Hold it or choose Explore to learn more.</p>';
    if(state.feedback)body+='<p class="'+(isChoice(step)?'ft-sr-only':'ft-guided-feedback '+(state.result||''))+'" role="status">'+html(state.feedback)+'</p>';
    body+='<div class="ft-pause-row"><button type="button" data-gact="pause" class="ft-pause-control">Pause</button></div></div>';
    body+='</section>';
    return head+body;
  };
  const reference=()=>{
    const verbs=Object.keys(MAGIC10_VERBS);
    if(!verbs.includes(state.selectedVerb))state.selectedVerb=verbs[0];
    const rows=magicTenFor(state.selectedVerb);
    const notes=magicTenUnitHints();
    return '<section class="ft-card"><p class="ft-eyebrow">MAGIC 10 · ORIGINAL REUSABLE STRUCTURES</p>'+
      '<h2>Ten ways to make useful French</h2>'+
      '<p>Learn the phrases first. Repeat, change the action and use them in sentences. Grammar is optional.</p>'+
      '<label>Choose an action<select data-gverb>'+verbs.map(v=>'<option value="'+html(v)+'"'+(state.selectedVerb===v?' selected':'')+'>'+
        html(v)+'</option>').join('')+'</select></label>'+
      '<div class="ft-magic-rows">'+rows.map((row,i)=>
        '<div class="ft-magic-row"><small>'+String(i+1)+'. '+html(row.kind)+'</small>'+
        '<strong lang="fr">'+spokenWords(row.fr)+'</strong><span>'+html(row.en)+'</span>'+
        '<button type="button" data-gspeak="'+i+'" aria-label="Hear '+html(row.fr)+'">▶</button></div>').join('')+'</div>'+
      '<details class="ft-guided-grammar"><summary>Curious? Explore the grammar behind these patterns</summary>'+
      '<p>These are useful frames, not ten grammatical tenses. Some are opinions or modals.</p>'+
      '<ul>'+notes.map(n=>'<li><strong>'+html(n.id)+'</strong>: '+html(n.note)+'</li>').join('')+'</ul>'+
      '<p>The listed eight verbs are individually curated. For other verbs, use Word Explorer rather than guessing the forms.</p></details>'+
      '<div class="ft-actions"><button type="button" data-gact="start" class="ft-primary">Practise with a guided lesson</button></div></section>';
  };
  const dashboard=()=>{
    const statuses=unitsForTrack(getTrack()).map(u=>guidedStatus(u.id,evidence()));
    const preferred=recommendedGuidedUnit(evidence(),Date.now(),getTrack());
    return '<section class="ft-card ft-todays-lesson"><p class="ft-eyebrow">TODAY’S GUIDED FRENCH</p>'+
      '<h2>'+html(preferred.mode==='review'?'Remember what you learned':'Build French one phrase at a time')+'</h2>'+
      '<p>'+html(preferred.unit.name)+' · '+html(preferred.unit.goal)+'</p>'+
      '<div class="ft-actions"><button data-gact="start" class="ft-primary">'+
      (preferred.mode==='review'?'Start your review':preferred.mode==='new'?'Start guided lesson':'Continue guided lesson')+
      '</button><button data-page="magic">Explore Magic 10</button></div>'+
      '<p class="ft-small">Practise small useful structures repeatedly, cover the prompts, and revisit them after 1, 3, 7 and 28 days.</p>'+
      '<div class="ft-guided-unit-summary">'+statuses.map(s=>
        '<div><strong>'+html(s.unit.label)+'</strong><span>'+html(s.unit.name)+'</span><button type="button" data-eact="unit:'+html(s.unit.id)+'">'+(s.unit.incremental?'Open chapter':'Open lesson')+'</button>'+
        '<small>'+html(s.mode==='complete'?'Teaching complete':s.mode==='review'?'Review due':
          s.mode==='new'?'Ready to start':'In progress')+'</small>'+
        (s.mode==='new'?'':'<small>'+s.teaching.coreCompleted+'/'+s.teaching.coreTotal+' core · '+s.teaching.repairCompleted+'/'+s.teaching.repairTotal+' corrections</small>')+'</div>').join('')+'</div></section>';
  };
  const logGuided=(step,answer,correct,{reveal=false,model=false}={})=>{
    const expected=step.kind==='listen'||step.unlockAction==='reverse'?step.en:step.fr;
    const support=reveal||model?'worked-example':state.hint||state.listeningLevel||state.wrong||(step.stage==='guided'&&!step.liveRecall)||step.stage==='repair'?'small-prompt':'none';
    const info={ref:model?step.id+':complete':step.id+':first',activity:ALL_UNITS.find(u=>u.id===step.unitId)?.name+' · '+step.stage,
      context:{...signalContext(step),unitId:step.unitId,stage:step.stage,kind:step.kind,structure:step.structure||'',fr:step.fr,en:step.en,...(step.liveRecall?{liveRecall:true,selectionReason:step.selectionReason}:{}),...(isListening(step)?{listeningMode:step.kind==='listen'?'meaning':'dictation',listeningHelp:listenHints(step),listeningAssisted:listenSupported()||reveal}: {})},
      question:step.unlockAction==='reverse'?step.fr:step.kind==='listen'?'Listen: '+step.fr:step.kind==='transcribe'?'Dictation: '+step.fr:step.en,support,targetLang:step.kind==='listen'||step.unlockAction==='reverse'?'en':isChoice(step)?'choice':'fr'};
    if(step.adaptivePlan){info.context.selectionReason=step.adaptivePlan.reason;info.context.policyVersion=step.adaptivePlan.policyVersion||0;}
    if(step.adaptivePlan)info.signal=adaptiveOutcome(step.adaptivePlan,{correct,reveal,model,support,answer});
    if(reveal||model)return recordAttempt({...info,answer,expected,result:model?'model':'revealed',reason:model?'Oral repetition, not automatically marked.':'Model revealed; not an independent success.',marker:'unscored'});
    const custom=step.track&&step.track!=='michaela'&&!isChoice(step);
    const slip=step.track==='unlocking'&&!correct&&['guided','adaptive','repair'].includes(step.stage)&&likelyTypingSlip(answer,expected);
    if(slip)info.context.typingSlip=true;
    const audit=exactAudit(answer,expected,correct,{...info,...(slip?{reason:'Possible keyboard slip; original mark retained. Brief correction, no full-sentence relearning.'}:{}),marker:isChoice(step)?'choice-v1':custom?'curriculum-v1':'guided-exact-v1',normalize:isChoice(step)?x=>String(x??''):custom?curriculumNormalize:normaliseAnswer});
    if(custom)audit.accepted=step.kind==='transcribe'?[curriculumNormalize(expected)]:curriculumVariants(expected,step.en);
    if(correct&&step.kind==='write'&&curriculumNormalize(answer)!==curriculumNormalize(expected)&&audit.accepted?.includes(curriculumNormalize(answer)))audit.reason='Accepted alternative translation. '+departureNote(expected,step.en);
    return recordAttempt(audit);
  };
  const choose=(option)=>{
    const {current}=context();
    if(!current||!isChoice(current))return;
    const choices=choiceOrder(current),i=Number(option);
    if(!Number.isInteger(i)||i<0||i>=choices.length)return;
    const value=choices[i];
    const correct=value===(current.kind==='choice'?current.fr:current.en);
    if(state.done||state.revealed){
      // Replay without creating another attempt, changing the selected
      // correct response, or advancing the evidence-backed lesson.
      if(current.kind==='choice')speak(value);
      else if(correct)speak(current.fr);else speak(value,'en-GB');
      return;
    }
    if(!logGuided(current,value,correct))return;
    firstAttempt(current,correct);
    state.answer=value;
    if(correct){
      completion(current,state.wrong||listenSupported()?'small-prompt':current.support||'small-prompt');
      state.feedback=state.listeningLevel?'Correct with listening help.':'Correct.';
    }else{
      state.wrong=true;state.wrongChoices.add(value);
      state.feedback=current.kind==='listen'?
        'Not quite. Replay the French and listen for the meaning, then try again.':
        'Not quite. Say each part in French again, then choose another answer.';
    }
    announce();
    if(current.kind==='choice')playAudio('choice',value);
    else if(correct)playAudio('correction',current.fr);else playAudio('choice',value,'en-GB');
    if(correct)focusTarget('[data-gact="next"]');else focusTarget('[data-gchoice="'+i+'"]');
  };
  const write=(value)=>{
    const {current}=context();
    if(!current||state.done||!['write','transcribe'].includes(current.kind)||state.revealed)return;
    const answer=String(value??'');
    if(!answer.trim())return;
    const correct=current.track==='michaela'?markAnswer(answer,current.fr):current.kind==='transcribe'?curriculumNormalize(answer)===curriculumNormalize(current.fr):curriculumVariants(current.fr,current.en).includes(curriculumNormalize(answer));
    const slip=!correct&&current.track==='unlocking'&&['guided','adaptive','repair'].includes(current.stage)&&likelyTypingSlip(answer,current.fr);
    const intervention=!correct&&!['independent','transfer','review'].includes(current.stage)?repairDecision(answer,current.fr,getDifficulties()):null;
    if(!logGuided(current,answer,correct))return;
    firstAttempt(current,correct);
    state.answer=answer;state.result=correct?'correct':'incorrect';
    if(correct){
      completion(current,state.hint||state.wrong?'small-prompt':current.support==='none'?'none':'small-prompt');
      state.feedback=state.listeningLevel?'Correct with listening help.':'Correct.';
      if(current.track==='unlocking'&&current.kind==='write'&&curriculumNormalize(answer)!==curriculumNormalize(current.fr))state.feedback+=' Valid alternative. '+departureNote(current.fr,current.en);
    }else{
      state.wrong=true;
      // Record the unaided failure before showing the model. Completion is
      // assisted; the existing repair queue revisits missed main-deck items.
      state.feedback=slip?'Possible typing slip. Check the highlighted letters and continue. Your original answer is still marked incorrect.':answerFeedback(answer,current.fr);
      state.revealed=true;
      if(slip&&!current.adaptivePlan)record({concept:current.concept,phase:'practice',support:'worked-example',sourceRef:current.id+':typing-slip'});
      if(intervention){
        const contextual=current.track==='unlocking'&&current.kind==='write';
        state.relearn={...intervention,phase:'model',oral:false,...(contextual?{rebuild:{fr:current.fr,en:current.en},label:'Build the complete message',reason:'Notice the highlighted component in the full sentence. Say it, then try the whole message, or move on and revisit it later. '+departureNote(current.fr,current.en)}:{})};
      }
    }
    announce();
    playAudio('correction',current.fr);
    focusTarget(correct?'[data-gact="next"]':state.relearn?'[data-gact="relearn-cover"]':'[data-gact="finish-revealed"]');
  };
  const click=(target)=>{
    if(state.advancing&&(target.dataset.gchoice!==undefined||target.dataset.gact||target.dataset.gspeak!==undefined||target.dataset.gword!==undefined))return true;
    if(target.dataset.gword!==undefined){speak(target.dataset.gword);return true;}
    if(target.dataset.gchoice!==undefined){choose(target.dataset.gchoice);return true;}
    if(target.dataset.gspeak!==undefined){
      const row=magicTenFor(state.selectedVerb)[Number(target.dataset.gspeak)];
      if(row)speak(row.fr);
      return true;
    }
    const act=target.dataset.gact;
    if(!act)return false;
    if(act==='context-speak'){if(target.dataset.gtext)speak(target.dataset.gtext);return true;}
    const {current}=context();
    if(act.startsWith('listen-')){
      if(!isListening(current))return true;
      const info=listenInfo(current),steps=listeningSteps(info.fr,info.en,info.context,info.components),used=steps.slice(0,state.listeningLevel);
      const after=state.done||state.revealed;
      if(act==='listen-slow'&&(after||used.includes('slow')))speak(info.fr,'fr-FR',LISTEN_SLOW_RATE);
      if(act==='listen-whole'&&after)speak(info.fr);
      if(act==='listen-chunk'&&(after||used.includes('chunks'))){const x=listeningChunks(info.fr,info.components)[Number(target.dataset.listenIndex)];if(x)speak(x.text,'fr-FR',LISTEN_SLOW_RATE);}
      if(act==='listen-english'&&info.en&&(after||used.includes('english-audio')))speak(info.en,'en-GB');
      if(act==='listen-help'&&!after&&steps[state.listeningLevel]){
        const input=target.ownerDocument?.getElementById('ft-guided-input');
        if(input)state.answer=input.value;
        const next=steps[state.listeningLevel];
        if(!state.listeningLevel){
          if(current.adaptivePlan){const p=current.adaptivePlan;if(!recordSignal(p.target,'hint',p.fr,{english:info.en,targetKind:p.targetKind,planId:p.id,hintLevel:1,mode:'listening',context:signalContext(current)}))return true;}
          else {
            if(!has(evidence(),hintRef(current)))record({concept:current.concept,phase:'practice',support:'small-prompt',sourceRef:hintRef(current),taughtAt:context().status.taughtAt||new Date().toISOString()});
            const t=phraseTarget(current.fr,info.en,current.structure);recordSignal(t.word,'hint',t.sentence,{...t,hintLevel:1,mode:'listening',context:signalContext(current)});
          }
        }
        state.hint=Math.max(1,state.hint);state.listeningLevel++;
        if(next==='reveal'){
          if(!logGuided(current,state.answer,false,{reveal:true})){state.listeningLevel--;return true;}
          firstAttempt(current,false,'worked-example');state.result='revealed';state.revealed=true;state.feedback='';
          announce();playAudio('reveal',current.fr);focusTarget('[data-gact="finish-revealed"]');return true;
        }
        announce();
        if(next==='slow')speak(info.fr,'fr-FR',LISTEN_SLOW_RATE);
        else if(next==='chunks'){const x=listeningChunks(info.fr,info.components)[0];if(x)speak(x.text,'fr-FR',LISTEN_SLOW_RATE);}
        else if(next==='english-audio')speak(info.en,'en-GB');
        if(input)focusTarget('#ft-guided-input');else focusTarget('[data-gact="listen-help"]');
      }
      return true;
    }
    if(act.startsWith('mix-')){
      if(current?.kind!=='workshop'||!current.workshop)return true;
      const m=mixState(current),sentence=()=>assemblePiles(current.workshop,m.indices);
      if(act==='mix-select'&&m.phase==='choose'){const i=Number(target.dataset.mixPile),j=Number(target.dataset.mixItem);if(current.workshop.piles[i]?.items[j]){m.indices[i]=j;announce();}}
      if(act==='mix-help'&&m.phase==='choose'){m.help=true;announce();}
      if(act==='mix-reveal'&&m.phase==='choose'){m.phase='reveal';announce();playAudio('model',sentence().fr);focusTarget(m.help?'[data-gact="mix-needed"]':'[data-gact="mix-known"]');}
      if(act==='mix-audio'&&m.phase!=='choose')speak(sentence().fr);
      if(act==='mix-known')judgeMix(current,true);
      if(act==='mix-needed')judgeMix(current,false);
      if(act==='mix-retry'&&m.phase==='judged')nextMix(current,true);
      if(act==='mix-next'&&m.phase==='judged')nextMix(current);
      if(act==='mix-finish'&&m.phase==='judged'&&mixHistory(current,evidence()).ready){completion(current,'worked-example');void advance();}
      return true;
    }
    switch(act){
      case 'start':{const id=recommendedGuidedUnit(evidence(),Date.now(),getTrack()).unit.id;if(getTrack()!=='michaela'&&requestStart)requestStart(id);else start(id);break;}
      case 'next-unit':if(!activeRest(evidence(),Date.now(),null)){if(requestStart&&target.dataset.restUnit)requestStart(target.dataset.restUnit);else start(recommendedGuidedUnit(evidence(),Date.now(),getTrack()).unit.id);}break;
      case 'pause':cancelAdvance();resetStep();go('home');break;
      case 'speak':if(current)speak(current.fr);break;
      case 'focus-word':{
        const item=ALL_UNITS.find(x=>x.id===context().id)?.soundFocus;
        if(item)speak(item.word);
        break;
      }
      case 'hint':
        if(current&&!state.done&&!state.revealed&&state.hint<2){
          const input=target.closest?.('form')?.querySelector('input[name="answer"]');
          if(input)state.answer=input.value;
          const selection=input?[input.selectionStart,input.selectionEnd]:null;
          state.hint++;
          if(current.adaptivePlan){
            const p=current.adaptivePlan;
            if(!recordSignal(p.target,'hint',p.fr,{english:p.mode==='dictation'?'':p.en,targetKind:p.targetKind,structure:p.structure,planId:p.id,hintLevel:state.hint,context:signalContext(current)})){state.hint--;break;}
          }else{
            if(!has(evidence(),hintRef(current)))record({concept:current.concept,phase:'practice',support:'small-prompt',sourceRef:hintRef(current),taughtAt:context().status.taughtAt||new Date().toISOString()});
            const t=phraseTarget(current.fr,current.en,current.structure);
            recordSignal(t.word,'hint',t.sentence,{...t,hintLevel:state.hint,context:signalContext(current)});
          }
          announce();
          const replacement=target.ownerDocument?.getElementById('ft-guided-input');
          if(input&&replacement){replacement.focus({preventScroll:true});if(selection)replacement.setSelectionRange(...selection);}
        }break;
      case 'reveal':
        if(current&&!state.done){
          if(current.kind!=='model'){
            const draft=target.closest?.('form')?.querySelector('input[name="answer"]');
            if(draft)state.answer=draft.value;
            if(!logGuided(current,state.answer,false,{reveal:true}))break;
            firstAttempt(current,false,'worked-example');state.result='revealed';
          }
          state.revealed=true;state.feedback='';
          announce();playAudio('reveal',current.kind==='model'?teacherModelAudio(current):current.fr);
          focusTarget(current.kind==='model'?'[data-gact="finish-model"]':'[data-gact="finish-revealed"]');
        }break;
      case 'relearn-cover':
        if(current&&state.relearn){state.relearn.phase='cover';announce();focusTarget(state.relearn.oral?'[data-gact="relearn-oral-reveal"]':'#ft-guided-rebuild-answer');}break;
      case 'relearn-oral-reveal':
        if(current&&state.relearn?.oral){state.relearn.phase='checked';announce();playAudio('model',current.fr);focusTarget('[data-gact="relearn-finish"]');}break;
      case 'relearn-defer':
      case 'relearn-finish':
        if(current&&state.relearn&&(state.relearn.phase==='checked'||act==='relearn-defer'&&state.relearn.rebuild&&state.relearn.phase==='model')){
          if(act==='relearn-defer'&&!state.relearn.rebuild)recordSignal(current.fr,'manual',current.fr,{english:current.en,targetKind:'phrase',context:signalContext(current)});
          if(state.relearn.oral&&!logGuided(current,null,false,{model:true}))break;
          if(current.track==='unlocking'&&['guided','recap'].includes(current.stage)&&state.relearn.rebuild&&state.relearn.correct&&!has(evidence(),current.id+':context-repaired'))record({concept:current.concept,phase:'practice',support:'worked-example',sourceRef:current.id+':context-repaired'});
          if(current.track==='unlocking'&&['guided','recap'].includes(current.stage)&&state.relearn.rebuild&&act==='relearn-defer'&&!has(evidence(),current.id+':context-deferred'))record({concept:current.concept,phase:'practice',support:'worked-example',sourceRef:current.id+':context-deferred'});
          state.relearn=null;completion(current,'worked-example');void advance(current.fr);
        }break;
      case 'oral-retry':
        if(current?.kind==='model'&&!state.done&&!state.relearn){
          if(!has(evidence(),current.id+':oral-retry'))record({concept:current.concept,phase:'practice',support:'worked-example',sourceRef:current.id+':oral-retry'});
          const target={word:current.fr,sentence:current.fr,english:current.en,targetKind:'phrase',structure:current.structure};
          if(!recordSignal(target.word,'reveal',target.sentence,{...target,context:signalContext(current)}))break;
          state.relearn={...repairDecision('',current.fr,[],true),phase:'model',oral:true};state.revealed=true;announce();playAudio('model',current.fr);focusTarget('[data-gact="relearn-cover"]');
        }break;
      case 'finish-model':
        if(current?.kind==='model'&&!state.done){
          if(current.unlockAction&&!current.modelInitiallyShown&&!state.revealed)break;
          if(!logGuided(current,null,false,{model:true}))break;
          if(current.track==='unlocking'&&current.unlockAction!=='introduce'&&state.revealed&&!current.modelInitiallyShown&&!has(evidence(),knownRef(current)))record({concept:current.concept,phase:'practice',support:'worked-example',sourceRef:knownRef(current),taughtAt:context().status.taughtAt||new Date().toISOString()});
          state.revealed=true;completion(current,'worked-example');void advance(current.fr);
        }
        break;
      case 'finish-revealed':
        if(current&&state.revealed&&!state.done&&!state.relearn){completion(current,'worked-example');void advance(current.fr);}
        break;
      case 'next':
        if(state.done)void advance();
        break;
      default:return false;
    }
    return true;
  };
  const change=(target)=>{
    if(target.dataset.gverb!==undefined){
      if(Object.hasOwn(MAGIC10_VERBS,target.value)){state.selectedVerb=target.value;announce();}
      return true;
    }
    if(target.dataset.gunit!==undefined){
      if(unitsForTrack(getTrack()).some(u=>u.id===target.value)){if(getTrack()!=='michaela'&&requestStart)requestStart(target.value);else start(target.value);}
      return true;
    }
    return false;
  };
  const submit=(form,event)=>{
    if(form.id==='ft-guided-rebuild'){
      event.preventDefault();const current=context().current,r=state.relearn,value=form.querySelector('input[name="answer"]')?.value||'';
      if(!current||!r||r.phase!=='cover'||!value.trim())return true;
      const expected=r.rebuild?.fr||current.fr,english=r.rebuild?.en||current.en,correct=current.track==='unlocking'&&current.kind!=='transcribe'?curriculumVariants(expected,english).includes(curriculumNormalize(value)):markAnswer(value,expected);
      if(!recordAttempt({...exactAudit(value,expected,correct,{ref:current.id+':supported-rebuild',activity:'Guided relearning',question:english,marker:'listening-rebuild-v1',support:'worked-example',targetLang:'fr',context:{...signalContext(current),fr:expected,en:english,kind:'write',listeningRebuild:true}}),...(current.track==='unlocking'&&current.kind!=='transcribe'?{accepted:curriculumVariants(expected,english)}:{})}))return true;
      Object.assign(r,{phase:'checked',answer:value,correct});announce();playAudio('correction',expected);focusTarget('[data-ft-advance]');return true;
    }
    if(form.id!=='ft-guided-form')return false;
    event.preventDefault();
    const field=form.querySelector('input[name="answer"]');
    if(field)write(field.value);
    return true;
  };
  return {dashboard,page,reference,start,reset,leave:cancelAdvance,click,change,submit,current:()=>state.step,finishing:()=>state.done||state.advancing};
}
