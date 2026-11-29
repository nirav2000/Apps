import test from 'node:test';
import assert from 'node:assert/strict';
import {ALPHABET,PASSAGE,PATTERNS,SENTENCE_WORKSHOP} from '../french-teaching/v1/data.js';
import {ALL_UNITS,guidedLesson} from '../french-teaching/v1/guided-lessons.js';
import {CHAT_MESSAGES} from '../french-teaching/v1/chat-french.js';
import {WEEKEND_GOALS} from '../french-teaching/v1/roadmap.js';
import {WORD_PATTERNS,GRAMMAR_PATTERNS} from '../french-teaching/v1/unlocking-builder.js';
import {
 LETTER_NAME_GROUPS,LETTER_IPA,SOUND_FAMILIES,SOUND_QUIZ,CUDDLES_DEMOS,soundById
} from '../french-teaching/v1/phonics.js';
import {SUBJECTS,VERBS,WORD_NOTES,lookupFrenchWord,tokenizeFrench} from '../french-teaching/v1/lexicon.js';

test('all 26 French alphabet letters are grouped once, with a name and IPA',()=>{
 const flattened=LETTER_NAME_GROUPS.flatMap(group=>group.letters);
 assert.equal(flattened.length,26);
 assert.deepEqual([...flattened].sort(),ALPHABET.map(a=>a.letter).sort());
 assert.equal(new Set(flattened).size,26);
 for(const letter of ALPHABET){
   assert.ok(letter.name&&letter.example);
   assert.match(LETTER_IPA[letter.letter],/^\/.+\/$/);
 }
 const e=LETTER_NAME_GROUPS.find(g=>g.id==='e-ending');
 assert.deepEqual(e.letters,['B','C','D','G','P','T','V']);
});
test('sound families expose teachable phonics, examples, contextual whole sentence, and contrasts',()=>{
 assert.equal(SOUND_FAMILIES.length,4);
 const all=SOUND_FAMILIES.flatMap(x=>x.sounds);
 assert.ok(all.length>=20);
 assert.equal(new Set(all.map(x=>x.id)).size,all.length);
 for(const pattern of all){
   assert.equal(soundById(pattern.id),pattern);
   assert.ok(pattern.spell&&pattern.ipa&&pattern.clue&&pattern.sentence);
   assert.ok(pattern.examples.length>=2&&pattern.compare?.length===2);
 }
 assert.equal(soundById('does-not-exist'),null);
 for(const id of ['u','ou','eu-open','eu-close','oi','o-variants','in-ain-ein','ch','gn','qu','c','g','liaison'])
   assert.ok(soundById(id),id);
});
test('sound-recognition checks have unique keys, correct alternatives and limited evidence concepts',()=>{
 assert.ok(SOUND_QUIZ.length>=10);
 assert.equal(new Set(SOUND_QUIZ.map(q=>q.id)).size,SOUND_QUIZ.length);
 for(const item of SOUND_QUIZ){
   assert.ok(item.target&&item.correct&&item.why&&item.concept.startsWith('french:phonics:'));
   assert.equal(item.options.length,3);
   assert.equal(new Set(item.options).size,3);
   assert.ok(item.options.includes(item.correct),item.id);
   assert.equal(item.target,item.correct);
 }
});
test('CUDDLES sample annotations preserve exact words rather than guessing sound from arbitrary spelling',()=>{
 assert.ok(CUDDLES_DEMOS.length>=5);
 for(const sample of CUDDLES_DEMOS){
   assert.equal(sample.pieces.map(p=>p[0]).join('').replace(/‿/g,' '),sample.word);
   assert.ok(sample.description);
   assert.ok(sample.pieces.every(p=>['normal','double','silent','vowel','accent','liaison'].includes(p[1])));
 }
 const flat=CUDDLES_DEMOS.find(x=>x.id==='appartement');
 assert.equal(flat.word.length,11);
 assert.ok(flat.pieces.some(x=>x[0]==='pp'&&x[1]==='double'));
 assert.ok(flat.pieces.some(x=>x[0]==='t'&&x[1]==='silent'));
});
test('clicking veux resolves to vouloir and accurate irregular present conjugations',()=>{
 const x=lookupFrenchWord('veux');
 assert.equal(x.type,'verb');
 assert.equal(x.entry.lemma,'vouloir');
 assert.deepEqual(x.entry.forms,['veux','veux','veut','voulons','voulez','veulent']);
 assert.equal(x.entry.endingHints,undefined);
 assert.match(x.entry.note,/infinitive/);
 assert.equal(x.personIndex,0);
});
test('tappable elisions, past participle, subjunctive and impersonal verb resolve accurately',()=>{
 const cases=[
  ["J'habite",'habiter','present'],
  ["j'ai",'avoir','present'],
  ["c'est",'être','present'],
  ['voudrais','vouloir','conditional present'],
  ['soit','être','present subjunctive'],
  ['parlé','parler','past participle'],
  ['faut','falloir','impersonal present'],
  ['il faut','falloir','impersonal present']
 ];
 for(const [surface,lemma,formKind] of cases){
   const word=lookupFrenchWord(surface);
   assert.equal(word?.type,'verb',surface);
   assert.equal(word.entry.lemma,lemma,surface);
   assert.equal(word.formKind,formKind,surface);
 }
});
test('regular -er endings are explicit; stem-changing and spelling-changing exceptions remain named',()=>{
 assert.deepEqual(SUBJECTS,['je / j’','tu','il / elle / on','nous','vous','ils / elles']);
 assert.deepEqual(VERBS.habiter.endingHints,['-e','-es','-e','-ons','-ez','-ent']);
 assert.deepEqual(VERBS.habiter.forms,['habite','habites','habite','habitons','habitez','habitent']);
 assert.equal(VERBS.préférer.forms[0],'préfère');
 assert.equal(VERBS.préférer.forms[3],'préférons');
 assert.equal(VERBS.recommencer.forms[3],'recommençons');
 assert.deepEqual(VERBS.falloir.forms,[]);
 for(const entry of Object.values(VERBS))
   assert.ok(entry.lemma&&entry.meaning&&entry.group&&entry.example&&entry.note);
});
test('curated notes explain reusable chunks; tokenisation keeps original French character-for-character',()=>{
 assert.equal(lookupFrenchWord('parce que').meaning,'because');
 assert.equal(lookupFrenchWord('appartement').kind,'noun');
 assert.equal(lookupFrenchWord('une').meaning,'a / an (feminine)');
 assert.equal(lookupFrenchWord('unknownword'),null);
 const sentence="J'habite un petit appartement, mais je veux apprendre parce que c'est utile.";
 const tokens=tokenizeFrench(sentence);
 assert.equal(tokens.map(x=>x.text).join(''),sentence);
 assert.equal(tokens.find(x=>x.text==='veux')?.info?.entry.lemma,'vouloir');
 assert.equal(tokens.find(x=>x.text==='parce que')?.info?.meaning,'because');
 assert.equal(tokens.find(x=>x.text==='petit')?.info?.kind,'adjective');
 assert.equal(tokens.find(x=>x.text==="J'habite")?.info?.entry.lemma,'habiter');
 assert.deepEqual(tokenizeFrench(''),[]);
});

test('dois and étudier resolve to their real verbs and curated tense forms',()=>{
 const must=lookupFrenchWord('dois');assert.equal(must.entry.lemma,'devoir');assert.deepEqual(must.entry.forms.slice(0,3),['dois','dois','doit']);assert.match(must.entry.note,/infinitive/);
 const study=lookupFrenchWord('étudier');assert.equal(study.formKind,'infinitive');assert.equal(study.entry.forms[0],'étudie');assert.equal(lookupFrenchWord('étudié').entry.lemma,'étudier');assert.equal(lookupFrenchWord('dû').entry.lemma,'devoir');assert.equal(lookupFrenchWord('devrai').formKind,'simple future');
});

test('expanded optional explorer covers newer course vocabulary, reviewed verb forms, and elisions',()=>{
 for(const [word,lemma,kind] of [
 ['préparé','préparer','past participle'],['réservé','réserver','past participle'],
 ['partir','partir','infinitive'],['sortir','sortir','infinitive'],
 ['arrivée','arriver','past participle (agreement)'],['allais','aller','imperfect past'],
 ['n’oublie','oublier','present'],['mis','mettre','past participle'],
 ['pleut','pleuvoir','impersonal present'],['J’arrive','arriver','present']
 ]){
  const item=lookupFrenchWord(word);
  assert.equal(item?.entry?.lemma,lemma,word);assert.equal(item.formKind,kind,word);
 }
 for(const word of ['repas','déjeuner','musée','gourde','chaussures','gilet','sauvetage','voile','néoprène','chevaux','souris','devoirs','l’eau','lundi','février','aujourd’hui','dix-huit','dépêche-toi','on','presque','données','preuve','pratique'])
  assert.ok(lookupFrenchWord(word)?.meaning,word);
 assert.deepEqual(VERBS.partir.forms,['pars','pars','part','partons','partez','partent']);
 assert.deepEqual(VERBS.manger.forms,['mange','manges','mange','mangeons','mangez','mangent']);
 assert.match(lookupFrenchWord('sortir').entry.note,/être.*avoir/);
 assert.equal(lookupFrenchWord('unknownword'),null);
 assert.equal(lookupFrenchWord('constructor'),null);
 const sentence='J’ai préparé le déjeuner, mais dépêche-toi !';
 const tokens=tokenizeFrench(sentence);
 assert.equal(tokens.map(t=>t.text).join(''),sentence);
 assert.ok(tokens.find(t=>t.text==='dépêche-toi')?.info?.meaning);
});

test('all authored ordinary teaching and chat course word forms have local explorer coverage',()=>{
 const text=[];
 for(const unit of ALL_UNITS){
  for(const step of guidedLesson(unit.id).steps){
   if(['independent','transfer','review'].includes(step.stage))continue;
   text.push(step.fr);
   for(const pile of step.workshop?.piles||[])for(const item of pile.items)text.push(item.fr);
  }
 }
 text.push(...CHAT_MESSAGES.map(m=>m.fr),...ALPHABET.map(a=>a.example),...PASSAGE.map(a=>a.fr),
   ...PATTERNS.map(p=>p.frame),...SENTENCE_WORKSHOP.flatMap(s=>[s.frJoin,...[...s.left,...s.right].map(x=>x.fr)]),
   ...SOUND_FAMILIES.flatMap(g=>g.sounds.flatMap(s=>[s.sentence,...s.examples,...s.compare])),
   ...WEEKEND_GOALS.flatMap(g=>g[2].map(x=>x[1])),
   ...WORD_PATTERNS.flatMap(p=>[...p.examples.map(x=>x[1]),...(p.conversions||[]).flatMap(x=>[x[1],x[3]])]),
   ...GRAMMAR_PATTERNS.flatMap(p=>p.examples.map(x=>x[1])));
 const words=new Set(text.flatMap(s=>[...String(s??'').matchAll(/[\p{L}\p{M}]+(?:['’‘-][\p{L}\p{M}]+)*/gu)].map(m=>m[0].normalize('NFC').toLowerCase().replace(/[’‘]/g,"'"))));
 words.delete('dog'); // English quoted inside a French question; not French vocabulary.
 assert.ok(words.size>=500);
 assert.deepEqual([...words].filter(word=>!lookupFrenchWord(word)).sort(),[]);
 assert.equal(lookupFrenchWord('j’aide').entry.lemma,'aider');
});
