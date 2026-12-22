(()=>{
 const panel=document.getElementById('appRegistration'),root=document.getElementById('appRegistryRoot');
 if(!panel||!root)return;
 const api='https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor/apps';
 const el=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x};
 const status=el('p');status.setAttribute('role','status');
 const form=el('form'),list=el('div'),fields={};form.className='registry-form';list.className='registry-list';let generation=0,editing=null;
 function field(label,name,type,options){
  const wrapper=el('label',label+' ');wrapper.className='registry-field';
  const input=el(type==='select'?'select':'input');if(type==='select'){for(const [value,text] of options){const opt=el('option',text);opt.value=value;input.append(opt)}}else input.type=type;
  input.name=name;input.required=name!=='resources';input.style.cssText='max-width:100%;width:100%;box-sizing:border-box';wrapper.append(input);form.append(wrapper);fields[name]=input;return input;
 }
 field('App ID','appId','text').pattern='[a-z][a-z0-9-]{2,63}';
 field('App name','name','text');field('Public app URL','url','url');
 field('Resource source','source','select',[['github','Private Biz repository'],['r2','Private R2 namespace'],['dedicated','Existing dedicated API']]);
 fields.source.querySelector('option[value=dedicated]').disabled=true;
 field('Allowed filenames (comma-separated)','resources','text').placeholder='data.json, guide.pdf';
 field('Device access','approvalDuration','select',[['until-revoked','Until revoked'],['session','Current admin session (up to 12 hours)']]);
 const save=el('button','Register app');save.type='submit';const reset=el('button','Cancel edit');reset.type='button';reset.hidden=true;form.append(save,reset);
 function clear(){editing=null;form.reset();fields.appId.disabled=false;fields.source.disabled=false;fields.resources.disabled=false;save.textContent='Register app';reset.hidden=true}
 reset.onclick=clear;
 function edit(a){editing=a;for(const k of ['appId','name','url','source','approvalDuration'])fields[k].value=a[k];fields.resources.value=a.resources.join(', ');fields.appId.disabled=true;fields.source.disabled=fields.resources.disabled=!!a.fixed;save.textContent='Save changes';reset.hidden=false;form.scrollIntoView({block:'nearest'})}
 async function call(path='',method='GET',body){
  const r=await fetch(api+path,{method,headers:{...authHeaders(),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',credentials:'omit',redirect:'error'});
  const data=await r.json();if(!r.ok)throw Error(data.error||'Registry request failed');return data
 }
 const button=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){status.textContent=e.message}finally{b.disabled=false}};return b};
 async function refresh(){
  const seq=++generation,{apps}=await call();
  if(seq!==generation||!panel.open)return;
  list.replaceChildren();
  for(const a of apps){
   const row=el('div');row.className='registry-card';
   const link=el('a',a.name);link.href=a.url;link.target='_blank';link.rel='noopener noreferrer';
   const header=el('div');header.className='registry-header';const badge=el('span',a.enabled?'Enabled':'Disabled');badge.className=a.enabled?'registry-enabled':'registry-disabled';header.append(link,badge);row.append(header,el('p',a.appId+' · '+(a.approvalDuration==='until-revoked'?'Trusted access permitted':'Temporary access only')),el('p',a.source==='dedicated'?'Existing dedicated API · '+a.permission:a.source+' · '+(a.resources.join(', ')||'No private files')));
   const actions=el('div');actions.className='registry-actions';actions.append(button('Edit',()=>edit(a)),button(a.enabled?'Disable device approval':'Enable device approval',async()=>{if(!confirm(a.enabled?'Disable this app and revoke all its approvals?':'Enable this app? Devices must request approval again.'))return;await call('/'+a.appId,'PATCH',{revision:a.revision,enabled:!a.enabled});await refresh()}),button('Revoke all devices',async()=>{if(!confirm('Revoke all device approvals for '+a.name+'?'))return;await call('/'+a.appId,'PATCH',{revision:a.revision});await refresh()}));
   row.append(actions);list.append(row)
  }

 }
 form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{
  const d={appId:fields.appId.value.trim(),name:fields.name.value.trim(),url:fields.url.value.trim(),source:fields.source.value,resources:fields.resources.value.split(',').map(s=>s.trim()).filter(Boolean),approvalDuration:fields.approvalDuration.value,enabled:editing?editing.enabled:true};
  if(editing){if(!confirm('Saving changes revokes existing device approvals. Continue?'))return;d.revision=editing.revision;await call('/'+editing.appId,'PATCH',d)}else await call('/register','POST',d);
  status.textContent=editing?'App updated; devices must request new approval.':'App registered.';if(location.hash.startsWith('#appRegistration?'))history.replaceState(null,'','#appRegistration');clear();await refresh()
 }catch(err){status.textContent=err.message}finally{save.disabled=false}};
 function applyDraft(){
  const hash=location.hash;if(!hash.startsWith('#appRegistration?'))return;
  try{
   const raw=new URLSearchParams(hash.slice('#appRegistration?'.length)).get('draft');
   if(!raw||raw.length>4096)return;
   const d=JSON.parse(raw);if(!d||typeof d!=='object'||!['github','r2'].includes(d.source))return;
   clear();for(const k of ['appId','name','url','source','approvalDuration'])if(typeof d[k]==='string')fields[k].value=d[k];
   if(Array.isArray(d.resources)&&d.resources.every(x=>typeof x==='string'))fields.resources.value=d.resources.join(', ');
   status.textContent='Registration draft loaded. Review and select Register app to confirm.';
  }catch{status.textContent='Invalid registration draft.'}
 }
 const registryLink=()=>location.hash==='#appRegistration'||location.hash.startsWith('#appRegistration?');
 function openRegistry(){if(registryLink()){panel.open=true;applyDraft()}}
 root.className='registry-root';root.append(el('p','Register a private app once, then use the shared device client. App Monitor passkey required.'),status,list,el('h3','Register or edit app'),form);
 panel.addEventListener('toggle',()=>{if(panel.open)refresh().catch(e=>status.textContent=e.message);else generation++});
 window.addEventListener('app-monitor-privacy-auth',e=>{if(!e.detail.authenticated){generation++;panel.open=false;list.replaceChildren();status.textContent='';clear()}else openRegistry()});
 window.addEventListener('hashchange',()=>{if(authHeaders()['X-App-Monitor-Session'])openRegistry()});
 if(authHeaders()['X-App-Monitor-Session'])openRegistry();
})();