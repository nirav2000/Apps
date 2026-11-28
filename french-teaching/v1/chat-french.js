// Original general-purpose conversation requests; no private chat transcript
// is bundled. Whole-message sample mappings stay on the user's device.
import {curriculumNormalize} from './curriculum-meta.js';
export const CHAT_MARKER='chat-french-v1';
const DAY=86400000;
const raw=[
 ['continue','Continue.','Continue.','Carry on.','Keep going.'],
 ['go','Go ahead.','Vas-y.','Go ahead and do it.'],
 ['again','Try again.','Réessaie.','Try it again.'],
 ['finish','Finish the task.','Termine la tâche.','Complete the task.'],
 ['explain','Can you explain this?','Peux-tu m’expliquer ça ?','Explain this to me.'],
 ['why','Why is that?','Pourquoi ?','Why?'],
 ['example','Give me an example.','Donne-moi un exemple.','Can you give me an example?'],
 ['examples','Give me some examples.','Donne-moi quelques exemples.'],
 ['simple','Explain it more simply.','Explique-le plus simplement.'],
 ['short','Make it shorter.','Fais plus court.','Keep it short.'],
 ['detail','Give me more details.','Donne-moi plus de détails.'],
 ['difference','What is the difference?','Quelle est la différence ?','What’s the difference?'],
 ['compare','Can you compare the two?','Peux-tu comparer les deux ?','Compare the two.'],
 ['show','Show me the result.','Montre-moi le résultat.'],
 ['check','Can you check this?','Peux-tu vérifier ça ?','Check this.'],
 ['correct','Is this correct?','Est-ce que c’est correct ?'],
 ['wrong','What is wrong?','Qu’est-ce qui ne va pas ?'],
 ['fix','Can you fix the problem?','Peux-tu résoudre le problème ?','Fix the problem.'],
 ['improve','Can you improve this?','Peux-tu améliorer ça ?','Improve this.'],
 ['test','Test it before publishing it.','Teste-le avant de le publier.'],
 ['change','Make the changes.','Fais les modifications.'],
 ['suggest','What do you suggest?','Que proposes-tu ?'],
 ['agree','I agree.','Je suis d’accord.'],
 ['disagree','I do not agree.','Je ne suis pas d’accord.','I don’t agree.'],
 ['understand','I do not understand.','Je ne comprends pas.','I don’t understand.'],
 ['help','Can you help me?','Peux-tu m’aider ?'],
 ['want','I would like to understand why.','Je voudrais comprendre pourquoi.'],
 ['possible','Is it possible?','Est-ce que c’est possible ?'],
 ['find','Can you find it?','Peux-tu le trouver ?'],
 ['where','Where can I find it?','Où puis-je le trouver ?'],
 ['how','How does it work?','Comment ça marche ?'],
 ['cost','How much does it cost?','Combien ça coûte ?'],
 ['time','How long will it take?','Combien de temps cela prendra-t-il ?'],
 ['use','Can I use it?','Est-ce que je peux l’utiliser ?'],
 ['create','Can you create a new version?','Peux-tu créer une nouvelle version ?'],
 ['save','Save the results.','Enregistre les résultats.'],
 ['data','Analyse the data.','Analyse les données.'],
 ['learn','I want to learn French.','Je veux apprendre le français.'],
 ['translate','Translate this into French.','Traduis ça en français.'],
 ['thank','Thank you.','Merci.','Thanks.'],
 ['next','What is the next step?','Quelle est la prochaine étape ?'],
 ['update','What has changed?','Qu’est-ce qui a changé ?'],
 ['status','Is it working now?','Est-ce que ça marche maintenant ?'],
 ['more','Can you tell me more?','Peux-tu m’en dire plus ?'],
 ['repeat','Can you repeat that?','Peux-tu répéter ?'],
 ['list','Make a list.','Fais une liste.'],
 ["review","Please review this.","Peux-tu examiner ça, s’il te plaît ?","Please review."],
 ["verify","Verify the result.","Vérifie le résultat."],
 ["apply","Apply the changes.","Applique les modifications."],
 ["implement","Implement your suggestions.","Mets en œuvre tes suggestions."],
 ["preserve","Keep the existing data.","Conserve les données existantes."],
 ["investigate","Can you investigate the problem?","Peux-tu examiner le problème ?"],
 ["add","Add an example.","Ajoute un exemple."],
 ["remove","Remove this section.","Supprime cette section."],
 ["complete","Is everything finished?","Est-ce que tout est terminé ?"],
 ["steps","Show me the steps.","Montre-moi les étapes."],
 ["evidence","What is the evidence?","Quelles sont les preuves ?"],
 ["reason","Can you explain why it failed?","Peux-tu expliquer pourquoi ça a échoué ?"],
 ["compare-side","Compare them side by side.","Compare-les côte à côte."],
 ["without","Can you do this without changing the existing data?","Peux-tu faire ça sans modifier les données existantes ?"],
 ["test-fix","Test it and fix any problems.","Teste-le et corrige les problèmes éventuels."],
 ["progress","How is it going?","Comment ça avance ?","How’s it going?"],
 ["not-see","I cannot see it.","Je ne le vois pas.","I can’t see it."],
 ["done","Have you implemented everything?","As-tu tout mis en œuvre ?"],
 ["recommend","Which option do you recommend?","Quelle option recommandes-tu ?"],
 ["step-by-step","Explain it step by step.","Explique-le étape par étape."],
 ["show-how","Show me how to do it.","Montre-moi comment faire."],
 ["what-next","What should I do next?","Que dois-je faire ensuite ?"],
 ["keep","Keep the rest unchanged.","Ne change pas le reste."],
 ["continue-test","Continue testing until it works.","Continue les tests jusqu’à ce que ça fonctionne."]
];
// Compatible complete requests; no automatic grammar inference.
const verbs=[['explain','explain','expliquer'],['compare','compare','comparer'],['verify','check','vérifier'],['improve','improve','améliorer'],['find','find','trouver']];
const objects=[['result','the result','le résultat'],['options','the options','les options'],['example','the example','l’exemple'],['version','the version','la version']];
const compatibility={explain:['result','options','example'],compare:['options'],verify:['result','example','version'],improve:['result','example','version'],find:['result','example','version']};
for(const [vid,en,fr] of verbs)for(const [oid,oe,ofr] of objects.filter(o=>compatibility[vid].includes(o[0])))raw.push(['request-'+vid+'-'+oid,'Can you '+en+' '+oe+'?','Peux-tu '+fr+' '+ofr+' ?']);
export const CHAT_MESSAGES=Object.freeze(raw.map(([id,en,fr,...aliases])=>({id,en,fr,aliases})));
const alternative={
 continue:['Poursuis.','Continuez.'],go:['Allez-y.'],again:['Essaie encore.','Réessayez.'],
 explain:['Peux-tu m’expliquer cela ?'],difference:['Quelle différence y a-t-il ?'],
 check:['Peux-tu vérifier cela ?'],'not-see':['Je ne peux pas le voir.']
};
export function chatVariants(m){
 const variants=[m.fr,...(alternative[m.id]||[])];
 if(m.fr.startsWith('Peux-tu ')){variants.push(m.fr.replace(/^Peux-tu /,'Est-ce que tu peux '),m.fr.replace(/^Peux-tu /,'Pouvez-vous '));}
 return [...new Set(variants.map(curriculumNormalize))];
}
export const markChatMessage=(m,answer)=>chatVariants(m).includes(curriculumNormalize(answer));
function messageParts(m){
 const fr=m.fr;
 if(fr.startsWith('Peux-tu '))return [['Can you…?','Peux-tu'],['Action / detail',fr.slice(8).replace(/\s*\?$/,'')]];
 if(fr.startsWith('Je voudrais '))return [['I would like to…','Je voudrais'],['Action / detail',fr.slice(12).replace(/[.!?]+$/,'')]];
 if(fr.startsWith('Est-ce que '))return [['Question frame','Est-ce que'],['Question content',fr.slice(11).replace(/\s*\?$/,'')]];
 return [];
}
const map=new Map(CHAT_MESSAGES.map(x=>[x.id,x]));
const english=s=>String(s||'').normalize('NFC').toLowerCase().replace(/[’‘]/g,"'").replace(/[.!?]+$/,'').replace(/\s+/g,' ').trim();
const index=new Map(CHAT_MESSAGES.flatMap(x=>[x.en,...x.aliases].map(en=>[english(en),x.id])));
export const demoSample=()=>CHAT_MESSAGES.map(x=>[x.id]);
export function importMessageSample(text){
 // One complete message per line. A multi-sentence message earns credit
 // only if EVERY sentence is mapped to a demonstrated complete expression.
 const lines=String(text||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(!lines.length||lines.length>1000||String(text).length>250000)throw Error('Paste 1–1,000 complete messages, one message per line (up to 250,000 characters).');
 return lines.map(line=>{
  const direct=index.get(english(line));if(direct)return [direct];
  const sentences=line.split(/(?<=[.!?])\s+/).map(s=>s.trim()).filter(Boolean);
  const ids=sentences.map(s=>index.get(english(s)));
  return ids.length&&ids.every(Boolean)?ids:null;
 });
}
export const validSample=s=>Array.isArray(s)&&s.length>0&&s.length<=1000&&s.every(x=>x===null||Array.isArray(x)&&x.length>0&&x.every(id=>map.has(id)));
export function chatState(audits,now=Date.now()){
 const state=new Map();
 for(const m of CHAT_MESSAGES){
  const all=audits.filter(r=>r.answerAudit?.marker===CHAT_MARKER&&r.answerAudit.context?.track==='chat-french'&&r.answerAudit.context.stepId===m.id&&Number(r.at)<=now).sort((a,b)=>a.at-b.at);
  const independent=all.filter(r=>r.answerAudit.support==='none'&&['correct','incorrect','unknown'].includes(r.answerAudit.result)&&r.answerAudit.targetLang==='fr');
  const fail=independent.filter(r=>r.answerAudit.result!=='correct').at(-1)?.at??-1;
  const good=independent.filter(r=>r.at>fail&&r.answerAudit.result==='correct'&&markChatMessage(m,r.answerAudit.answer));
  const distinct=[...new Map(good.map(r=>[r.answerAudit.ref,r])).values()];
  const first=distinct[0]?.at??null,last=distinct.at(-1)?.at??null;
  const demonstrated=last!==null&&now-last<28*DAY;
  const retained=demonstrated&&distinct.length>=2&&last-first>=DAY;
  const due=demonstrated&&(retained?now-last>=7*DAY:now-first>=DAY);
  state.set(m.id,{m,attempts:all.length,demonstrated,retained,due,last:first===null?null:last,latest:all.at(-1)?.at??0,latestResult:all.at(-1)?.answerAudit.result,first});
 }
 return state;
}
export function coverage(sample,state){
 const count=sample.length,mapped=sample.filter(Boolean).length;
 const demonstrated=sample.filter(x=>x&&x.every(id=>state.get(id)?.demonstrated)).length;
 const retained=sample.filter(x=>x&&x.every(id=>state.get(id)?.retained)).length;
 return {count,mapped,demonstrated,retained,percent:count?Math.round(1000*demonstrated/count)/10:null,retainedPercent:count?Math.round(1000*retained/count)/10:null};
}
export function chooseChatMessage(audits,sample,exclude='',now=Date.now()){
 const states=chatState(audits,now),frequency=new Map();
 for(const row of sample)for(const id of new Set(row||[]))frequency.set(id,(frequency.get(id)||0)+1);
 const items=[...states.values()].filter(x=>x.m.id!==exclude&&(!x.demonstrated||x.due));
 // Revisit a failure after other messages; prioritize actual sample usage,
 // then due delayed recall and still-unlearnt language. No practice loop.
 const recent=audits.filter(r=>r.answerAudit?.marker===CHAT_MARKER&&r.answerAudit.context?.track==='chat-french').sort((a,b)=>a.at-b.at).slice(-3).map(r=>r.answerAudit.context.stepId);
 const eligible=items.filter(x=>!recent.includes(x.m.id));
 const pool=eligible.length?eligible:items;
 return pool.sort((a,b)=>Number(b.due)-Number(a.due)||(frequency.get(b.m.id)||0)-(frequency.get(a.m.id)||0)||Number(!!b.attempts)-Number(!!a.attempts)||a.latest-b.latest||CHAT_MESSAGES.indexOf(a.m)-CHAT_MESSAGES.indexOf(b.m))[0]?.m||null;
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function chatFrenchMarkup({audits,sample=null,current=null,feedback=null,error='',now=Date.now()}){
 const state=chatState(audits,now),c=coverage(sample||demoSample(),state),m=current;
 const score=(label,x,p)=>'<div><strong>'+p+'%</strong><p>'+esc(label)+' · '+x+'/'+c.count+' complete messages</p><progress max="100" value="'+p+'" style="width:100%"></progress></div>';
 const card='<section class="ft-card"><p class="ft-eyebrow">PRACTICAL FRENCH · COMPLETE MESSAGES</p><h2>French for ChatGPT</h2><p>Learn requests, follow-ups and instructions you can actually type. We use the informal tu form with ChatGPT. Each answer is checked as a complete French message.</p>'+score(sample?'Your sample: demonstrated independent recall':'Starter catalogue: demonstrated independent recall',c.demonstrated,c.percent)+score('Also recalled after at least one day',c.retained,c.retainedPercent)+'<p class="ft-small">'+(sample?c.mapped+' of '+c.count+' imported messages match the current catalogue. Unmatched messages count in the denominator, not as known.':'This is a starter catalogue, not a measured percentage of all your ChatGPT chats.')+' Scores reflect recorded complete-message recall, not guaranteed ability in every conversation. A later error removes credit until independently recalled again.</p></section>';
 const exercise='<section class="ft-card"><h2>'+(!m?'Ready to practise?':feedback?'Compare your answer':'Write the whole message in French')+'</h2>'+(!m?'<p>Choose the next useful message based on your results and sample frequency.</p><button class="ft-primary" type="button" data-act="chat-french-start">Start / continue practice</button>':'<p class="ft-e-prompt">'+esc(m.en)+'</p>'+(feedback?'<p role="status">'+esc(feedback.correct?'Correct, without help.':feedback.model?'Study this model. It does not count as independent recall.':'Not yet correct. Compare the complete message.')+'</p>'+(feedback.answer!=null?'<p>Your answer: '+esc(feedback.answer)+'</p>':'')+'<p lang="fr" class="ft-e-prompt">'+esc(m.fr)+'</p>'+messageParts(m).map(([en,fr])=>'<p class="ft-small">'+esc(en)+' — <strong lang="fr">'+esc(fr)+'</strong></p>').join('')+'<div class="ft-actions"><button type="button" data-act="chat-french-hear">Hear French</button><button type="button" class="ft-primary" data-act="chat-french-next" data-ft-advance>Next useful message</button></div>':'<form id="ft-chat-french-answer"><label for="ft-chat-answer">Your French</label><input id="ft-chat-answer" name="answer" lang="fr" autocomplete="off" autocorrect="off" spellcheck="false" required><button class="ft-primary" type="submit">Check answer</button></form><button type="button" data-act="chat-french-model">Teach me this message</button>'))+'</section>';
 const data='<section class="ft-card"><h2>Your usual messages</h2><p>Paste a sample of your own English requests, one entire message per line. Repeated lines count according to frequency. Only recognised message IDs and counts are saved locally, not your pasted chat text. Learning results sync through your existing Firebase answer history.</p><form id="ft-chat-french-import"><label for="ft-chat-sample">Message sample</label><textarea id="ft-chat-sample" name="sample" rows="5" spellcheck="false" style="width:100%;box-sizing:border-box"></textarea><button type="submit">Use this sample</button></form>'+(sample?'<button type="button" data-act="chat-french-clear">Remove sample / use starter catalogue</button>':'')+(error?'<p role="status">'+esc(error)+'</p>':'')+'<details><summary>View complete-message learning progress</summary>'+CHAT_MESSAGES.map(m=>{const s=state.get(m.id);return '<p>'+esc(m.en)+' · '+(s.retained?'Delayed recall demonstrated':s.demonstrated?'Independent recall demonstrated':s.attempts?'Learning':'Not yet tested')+'</p>'}).join('')+'</details></section>';
 return card+exercise+data;
}
