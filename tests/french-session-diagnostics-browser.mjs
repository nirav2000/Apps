import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const b=await chromium.launch({headless:true}),page=await b.newPage({viewport:{width:390,height:844}});
const errors=[];page.on('pageerror',e=>errors.push(String(e)));
try{
 await page.addInitScript(()=>{
  window.__copied='';
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__copied=t;}}});
 });
 await page.goto('http://127.0.0.1:8898/tests/french-browser-harness.html');await page.locator('.ft-tabs').waitFor();
 // Seed only synthetic Firebase documents, not the app's local answer store.
 await page.evaluate(()=>{
  const owner='test-owner',learner='adult',T=Date.now()-3600000;
  for(const [id,at,sessionId] of [['old',T-3600000,'old-uuid'],['new',T,'new-uuid']]){
   const app='next-french-answers',e={schema:1,id,at,appId:app,accountId:owner,learnerId:learner,updatedAt:at,phase:'audit',concept:'answer-audit',support:'unknown',score:{correct:0,total:0},source:{kind:'french-answer-audit',ref:'answer-history:synthetic-question'},answerAudit:{version:1,ref:'synthetic-question',activity:'Independent recall',question:'I want to leave',answer:'Je veux partir',expected:'Je veux partir',result:'correct',marker:'assessment-v1',support:'none',targetLang:'fr',context:{track:'michaela',sessionId,kind:'write',fr:'Je veux partir'}}};
   window.__testEvidence.set('families/'+owner+'/learners/'+learner+'/progress/evidence-'+app+'-v1-'+id,{schema:1,app,ownerUid:owner,learnerId:learner,event:e});
  }
 });
 await page.locator('.ft-tabs [data-page="evidence"]').click();
 await page.locator('[data-page="journey"]').click();
 await page.locator('[data-act="diagnostics-load"]').click();await page.locator('#ft-diagnostic-json').waitFor();
 let report=JSON.parse(await page.locator('#ft-diagnostic-json').inputValue());
 assert.equal(report.source,'Firebase server (read-only)');assert.equal(report.sessions.length,1);
 assert.equal(report.attempts[0].answer,'Je veux partir');assert.equal(report.counts.exerciseRecords,1);
 await page.locator('[data-diagnostic-previous]').check();
 report=JSON.parse(await page.locator('#ft-diagnostic-json').inputValue());assert.equal(report.sessions.length,2);
 await page.locator('[data-act="diagnostics-copy"]').click();await page.waitForFunction(()=>window.__copied.length>0);assert.equal(JSON.parse(await page.evaluate(()=>window.__copied)).counts.exerciseRecords,2);
 const json=await page.evaluate(()=>window.__copied);assert.doesNotMatch(json,/test-owner|old-uuid|new-uuid/);
 const dims=await page.evaluate(()=>({w:document.documentElement.scrollWidth,v:document.documentElement.clientWidth}));assert.ok(dims.w<=dims.v+2);
 await page.locator('.ft-tabs [data-page="home"]').click();await page.locator('.ft-tabs [data-page="evidence"]').click();await page.locator('[data-page="journey"]').click();
 assert.equal(await page.locator('#ft-diagnostic-json').count(),0);
 await page.locator('[data-profile]').selectOption('sai');await page.locator('.ft-tabs [data-page="evidence"]').click();await page.locator('[data-page="journey"]').click();
 await page.locator('[data-act="diagnostics-load"]').click();
 await page.getByText('No recorded exercise session was found in this course.',{exact:true}).waitFor();
 assert.equal(await page.locator('[data-act="diagnostics-copy"]').count(),0);
 assert.deepEqual(errors,[]);
 console.log('Detailed diagnostic browser: actual cloud-only synthetic records, session selector, clipboard, mobile width and learner isolation');
}finally{await b.close();}
