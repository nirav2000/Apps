(()=>{
 const viewer=AppDevice.client('monitor'),activity=document.getElementById('approvedActivity');
 AppDevice.client('monitor').button(document.getElementById('passkeyLogin'),async()=>{
  const date=new Date().toISOString().slice(0,10);
  const r=await fetch('https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor/day?date='+date,{headers:{'X-App-Monitor-Session':viewer.token()},cache:'no-store',redirect:'error'});
  if(!r.ok)throw Error('Unable to load activity.');
  const data=await r.json();
  activity.replaceChildren(button('Close activity',()=>{viewer.clear();activity.replaceChildren()}));
  for(const s of data.sessions){const row=document.createElement('p');row.textContent=s.app+' · '+new Date(s.lastSeenAt).toLocaleString();activity.append(row)}
  if(!data.sessions.length)activity.append('No activity today.');
 });
 const panel=document.getElementById('approvals'),input=document.getElementById('approvalCode'),out=document.getElementById('approvalResult'),list=document.getElementById('grantList');
 const call=(a,d)=>AppDevice.call(a,d,authHeaders()['X-App-Monitor-Session']);
 const pending=document.getElementById('pendingApprovals');
 let unlocked=false,polling=false,busy=false,signature='',lastPoll=0;const drafts=new Map();
 function button(label,action){
  const b=document.createElement('button');b.type='button';b.textContent=label;
  b.onclick=async()=>{b.disabled=true;try{await action()}catch(e){out.textContent=e.message}finally{b.disabled=false}};return b
 }
 async function refresh(){
  list.replaceChildren();
  for(const x of await call('list',{})){
   const row=element('div','approval-request grant-card');
   const title=element('div','approval-request__app', (x.sessionLabel||x.device||'Browser')+' · '+(x.permanent?'Trusted device':'Temporary session'));
   row.append(title,element('div','approval-request__meta',[x.label,x.target,x.browser,x.os,'ID '+x.id.slice(-8)].filter(Boolean).join(' · ')));
   if(x.permanent)row.append(element('div','grant-trusted','Authorised until revoked'));else{
    const status=element('div','grant-temporary');status.dataset.until=x.until;row.append(status);
    const bar=document.createElement('progress');bar.max=Math.max(1,x.until-(x.created||x.until-3600000));bar.dataset.until=x.until;row.append(bar);
   }
   const revoke=button('Revoke',async()=>{await call('revoke',{id:x.id});await refresh()});revoke.className='grant-revoke';row.append(revoke);list.append(row);
  }
  if(!list.children.length)list.textContent='No active app approvals.';tick()
 }
 function element(tag,cls,text){
  const el=document.createElement(tag);el.className=cls;if(text!==undefined)el.textContent=text;return el
 }
 function describe(row,x){
  row.className='approval-request';
  const [app,...permission]=String(x.label||'App').split(' · ');
  const header=element('div','approval-request__header');
  const identity=element('div','approval-request__identity');
  const icon=element('span','approval-request__device-icon');icon.ariaHidden='true';
  const details=element('div','approval-request__details');
  details.append(element('div','approval-request__app',app));
  const device=[x.device,x.browser,x.os,'Expires '+new Date(x.until).toLocaleTimeString()].filter(Boolean).join(' · ');
  if(device)details.append(element('div','approval-request__meta',device));
  identity.append(icon,details);
  header.append(identity,element('span','approval-request__pending','Pending'));
  row.append(header);
  const scope=[permission.join(' · '),x.target].filter(Boolean).join(' · ');
  if(scope)row.append(element('div','approval-request__scope',scope));
  
  const words=element('div','approval-request__words');
  words.append(element('div','approval-request__hint','Match the words on your device'),element('strong','approval-request__phrase',x.phrase||x.code.toUpperCase().match(/.{5}/g).join(' ')));
  row.append(words);
 }
 function decisionButtons(row,x,manual=false){
  const duration=document.createElement('select');duration.setAttribute('aria-label','Access duration');
  for(const [v,label] of [['1h','Temporary access · 1 hour (default)'],['15m','Temporary access · 15 minutes'],['24h','Temporary access · up to 24 hours'],...(x.approvalDuration==='until-revoked'?[['trusted','Trusted device · until revoked']]:[])]){const o=document.createElement('option');o.value=v;o.textContent=label;duration.append(o)}
  const name=document.createElement('input');name.placeholder='Device label, e.g. ChatGPT cloud browser';name.maxLength=80;name.setAttribute('aria-label','Device or session label');
  const draft=drafts.get(x.code);if(draft){duration.value=draft.duration;name.value=draft.name}const save=()=>drafts.set(x.code,{duration:duration.value,name:name.value});duration.onchange=save;name.oninput=save;
  row.append(element('div','approval-request__scope','Access duration'),duration,name);
  const actions=document.createElement('div');actions.className='approval-request__actions';
  for(const action of ['approve','deny']){
   const b=button(action==='approve'?'Confirm':'Deny',async()=>{
    if(busy||!unlocked)return;
    if(manual&&normalized(input.value)!==manual)throw Error('Review the new words.');
    busy=true;for(const btn of actions.querySelectorAll('button'))btn.disabled=true;
    try{
     await call(action,{code:x.code,duration:duration.value,sessionLabel:name.value});
     drafts.delete(x.code);input.value='';out.textContent=action==='approve'?'Approved. Return to your app.':'Denied.';
     row.remove();signature='';await refresh();
    }finally{busy=false;for(const btn of actions.querySelectorAll('button'))btn.disabled=false;await refreshPending()}
   });
   b.className=action==='approve'?'approval-request__confirm':'approval-request__deny';
   actions.append(b);
  }
  row.append(actions);
 }
 async function refreshPending(force=false){
  if(!pending||!unlocked||document.hidden||polling||busy)return;
  if(!force&&!panel.open&&Date.now()-lastPoll<20000)return;
  polling=true;lastPoll=Date.now();
  try{
   const xs=await call('pending',{});
   if(!unlocked)return;
   const next=JSON.stringify(xs);
   const heading=panel.querySelector('summary');if(heading)heading.textContent=xs.length?'Login approvals ('+xs.length+')':'Login approvals';
   if(xs.length&&next!==signature&&!panel.open)panel.open=true;
   if(next===signature)return;
   signature=next;pending.replaceChildren();
   if(!xs.length){pending.textContent='No pending login requests.';return}
   for(const x of xs){
    const row=document.createElement('div');
    describe(row,x);decisionButtons(row,x);pending.append(row)
   }
  }catch(e){if(unlocked&&panel.open){signature='';pending.textContent=e.status===404?'Automatic requests are not available yet. Enter the words or code manually.':'Could not check requests. Retrying…'}}
  finally{polling=false}
 }
 const normalized=value=>{const s=value.trim().toLowerCase();return /^[a-f0-9 -]+$/.test(s)&&s.replace(/[ -]/g,'').length===10?s.replace(/[ -]/g,''):s.replace(/[-\s]+/g,' ')};
 input.oninput=()=>out.replaceChildren();
 input.after(button('Review',async()=>{
  const code=normalized(input.value);out.replaceChildren();
  const x=await call('review',{code});x.code=x.code||code;
  if(normalized(input.value)!==code||!unlocked)return;
  const row=document.createElement('div');describe(row,x);decisionButtons(row,x,code);out.append(row)
 }));
 panel.addEventListener('toggle',()=>{if(panel.open)refreshPending(true)});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshPending(true)});
 function tick(){for(const el of list.querySelectorAll('[data-until]')){const ms=Math.max(0,Number(el.dataset.until)-Date.now());if(el.tagName==='PROGRESS')el.value=ms;else el.textContent=ms?Math.ceil(ms/60000)+' minutes remaining':'Expired'}}
 setInterval(tick,1000);
 setInterval(refreshPending,8000);
 list.before(button('Show active approvals',refresh));
 window.addEventListener('app-monitor-privacy-auth',e=>{
  unlocked=e.detail.authenticated===true;
  if(!unlocked){drafts.clear();input.value='';out.replaceChildren();list.replaceChildren();pending?.replaceChildren();signature='';lastPoll=0;panel.querySelector('summary').textContent='Login approvals';panel.open=false}
  else{if(location.hash==='#approvals')panel.open=true;refreshPending(true);refresh().catch(e=>{out.textContent=e.message})}
 });
})();
