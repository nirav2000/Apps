// Real browser visual and interaction regression; synthetic requests, no authentication credentials.
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const read=path=>readFileSync(new URL('./'+path,import.meta.url),'utf8');
const pageSource=read('app-monitor.html'),css=pageSource.match(/<style>([\s\S]*?)<\/style>/)[1]+read('device-approval.css');
const script=read('device-panel.js');
const fixture='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style></head><body><main class="wrap"><section class="card"><strong>Private monitor access</strong><details id="approvals" class="auth-detail"><summary>Login approvals</summary><p class="small muted">Match the two words displayed on your device before confirming.</p><div id="pendingApprovals"></div><details class="auth-detail"><summary>Enter words manually</summary><input id="approvalCode"></details><p id="approvalResult"></p><div id="grantList"></div></details></section><div id="approvedActivity"></div><button id="passkeyLogin" hidden>Passkey</button></main></body></html>';
const browser=await chromium.launch();
mkdirSync('approval-card-screenshots',{recursive:true});
try{
 for(const [name,width,height] of [['desktop',1440,900],['mobile',390,844],['narrow',320,700]]){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
  await page.setContent(fixture);
  await page.evaluate(()=>{
   window.calls=[];let requests=[{code:'abcde12345',phrase:'chess bear',label:'FrenchStories · publish library and media, sync coverage and reading progress',device:'Mac',browser:'Chrome',os:'macOS 10.15.7',until:Date.now()+300000}];
   window.AppDevice={client:()=>({button(){}}),call:async(action,data)=>{calls.push([action,data]);if(action==='pending')return requests;if(action==='list')return [];if(['approve','deny'].includes(action)){requests=[];return {ok:true}}throw Error(action)}};
   window.authHeaders=()=>({'X-App-Monitor-Session':'mock'});
  });
  await page.addScriptTag({content:script});
  await page.evaluate(()=>dispatchEvent(new CustomEvent('app-monitor-privacy-auth',{detail:{authenticated:true}})));
  const card=page.locator('.approval-request');await card.waitFor();
  const confirm=card.getByRole('button',{name:'Confirm'}),deny=card.getByRole('button',{name:'Deny'});
  const a=await confirm.boundingBox(),b=await deny.boundingBox();
  assert.ok(Math.abs(a.width-b.width)<1);assert.ok(a.height>=50);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await confirm.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(25, 100, 56)');
  assert.equal(await card.locator('.approval-request__words').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(23, 23, 23)');
  await card.screenshot({path:'approval-card-screenshots/'+name+'.png'});
  await (name==='desktop'?confirm:deny).click();
  assert.ok(await page.evaluate(action=>calls.some(([a,d])=>a===action&&d.code==='abcde12345'),name==='desktop'?'approve':'deny'));
  console.log(name+': equal-sized buttons, target colours, no horizontal overflow and action verified');
  await page.close();
 }
}finally{await browser.close()}
