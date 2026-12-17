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
 function button(label,action){
  const b=document.createElement('button');b.type='button';b.textContent=label;
  b.onclick=async()=>{b.disabled=true;try{await action()}catch(e){out.textContent=e.message}finally{b.disabled=false}};return b
 }
 async function refresh(){
  list.replaceChildren();
  for(const x of await call('list',{})){
   const row=document.createElement('p');row.textContent=[x.label,x.target,x.device,'Expires '+new Date(x.until).toLocaleString()].filter(Boolean).join(' · ')+' ';
   row.append(button('Revoke',async()=>{await call('revoke',{id:x.id});await refresh()}));list.append(row)
  }
  if(!list.children.length)list.textContent='No active app approvals.'
 }
 input.oninput=()=>out.replaceChildren();
 input.after(button('Review',async()=>{
  const code=input.value.replace(/[ -]/g,'').toLowerCase();out.replaceChildren();
  const x=await call('review',{code});
  out.textContent=[x.label,x.target,x.device,x.browser,x.os,'Expires '+new Date(x.until).toLocaleTimeString()].filter(Boolean).join(' · ');
  out.append(document.createElement('br'),'Only approve a code you requested on a device in your possession. Access ends with this admin session or after 12 hours.',document.createElement('br'));
  for(const action of ['approve','deny'])out.append(button(action==='approve'?'Approve':'Deny',async()=>{
   if(input.value.replace(/[ -]/g,'').toLowerCase()!==code)throw Error('Review the new code.');
   await call(action,{code});input.value='';out.textContent=action==='approve'?'Approved. Return to your app.':'Denied.';await refresh()
  }))
 }));
 list.before(button('Show active approvals',refresh));
 window.addEventListener('app-monitor-privacy-auth',e=>{
  if(!e.detail.authenticated){input.value='';out.replaceChildren();list.replaceChildren();panel.open=false}
  else if(location.hash==='#approvals'){panel.open=true;input.focus()}
 });
})();
