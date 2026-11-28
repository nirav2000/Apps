import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:390,height:844}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
let calls=0,deny=false;
const stat={exercises:10,distinctFrenchPrompts:8,exactRepeatOccurrences:2,exactRepeatPercent:20,similarMultiwordOccurrences:3,similarMultiwordPercent:30,mealBookingRelated:1,mealBookingRelatedPercent:10,meanSentenceWords:5,independentTranslation:{attempts:3,correct:2,percent:66.7},delayedTranslation:{attempts:0,correct:0,percent:null},adaptive:{plans:1,olderChapterPlans:0},progress:{teaching:4,protected:1,repair:0,bypass:2}};
try{
 await page.route('https://learning-analytics-api.nirav2000-github.workers.dev/v1/session-comparison',async route=>{
  const req=route.request(),headers={'Access-Control-Allow-Origin':'http://127.0.0.1:8898','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS'};
  if(req.method()==='OPTIONS'){await route.fulfill({status:204,headers});return;}
  calls++;assert.equal(req.headers().authorization,calls===2?'Bearer synthetic-analytics-refreshed-token':'Bearer synthetic-analytics-test-token');
  const p=req.postDataJSON();assert.equal(p.appId,'next-french');assert.equal(p.learnerId,'adult');assert.equal(p.track,'michaela');
  if(calls===1){await route.fulfill({status:401,headers,json:{error:'owner_sign_in_required'}});return;}
  if(deny){await route.fulfill({status:403,headers,json:{error:'read_denied'}});return;}
  await route.fulfill({status:200,headers,json:{version:'1.0.0',appId:p.appId,learnerId:p.learnerId,track:p.track,baseline:stat,next:{startedAt:'2026-11-28T08:00:00Z',recordedSpanMinutes:24,matchedWindow:{...stat,exercises:20}},eligibleSessions:1,limitations:['Synthetic aggregate test']}});
 });
 await page.goto('http://127.0.0.1:8898/tests/french-browser-harness.html');await page.locator('.ft-tabs').waitFor();
 await page.locator('.ft-tabs [data-page="evidence"]').click();await page.locator('[data-page="journey"]').click();
 await page.locator('#ft-analytics-compare').waitFor();
 await page.locator('#ft-analytics-compare button[type=submit]').click();
 await page.locator('[data-act="analytics-copy"]').waitFor();
 assert.match(await page.locator('section.ft-card').filter({has:page.locator('#ft-analytics-compare')}).innerText(),/Independent translation/);
 assert.equal(calls,2);
 deny=true;await page.locator('#ft-analytics-compare button[type=submit]').click();
 await page.getByRole('status').filter({hasText:'Firebase rejected the scoped read'}).waitFor();assert.equal(await page.locator('[data-act="analytics-copy"]').count(),0);
 await page.locator('[data-profile]').selectOption('sai');
 await page.locator('.ft-tabs [data-page="evidence"]').click();await page.locator('[data-page="journey"]').click();
 assert.equal(await page.locator('[data-act="analytics-copy"]').count(),0);assert.equal(await page.getByText('Firebase rejected the scoped read').count(),0);
 assert.equal(calls,3);assert.deepEqual(errors,[]);
 console.log('Learning analytics browser: existing signed-in scope, automatic refresh, aggregate report, rejected cloud read, profile isolation');
}finally{await browser.close();}
