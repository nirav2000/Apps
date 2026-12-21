(()=>{
 const api='https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor/';
 const base=api+'device/';
 async function call(action,data,token){
  const r=await fetch(base+action,{method:data?'POST':'GET',headers:{...(data?{'Content-Type':'application/json'}:{}),...(token?{'X-App-Monitor-Session':token}:{})},body:data?JSON.stringify(data):undefined,cache:'no-store',credentials:'omit',redirect:'error'});
  if(!r.ok)throw Object.assign(Error(({401:'Approval expired or revoked.',413:'Request too large or incomplete.',502:'Cloud service rejected the request.',503:'Cloud service temporarily unavailable.',428:'Your App Monitor session is no longer authorised to approve requests. Sign in again.',429:'Too many requests. Wait a minute.',410:'Code expired or unavailable.',403:'Access denied.',409:'This request has already been handled.'})[r.status]||'Could not verify access. Try again.'),{status:r.status});
  return r.json()
 }
 function el(tag,text){const x=document.createElement(tag);x.textContent=text;return x}
 // Same-origin, same-profile cache; the server still checks scope, expiry and revocation.
 const keyFor=scope=>'approved.v1.'+scope;
 function stored(scope){const k=keyFor(scope);return localStorage.getItem(k)||sessionStorage.getItem(k)||''}
 function forget(scope,expected){const k=keyFor(scope);for(const store of [localStorage,sessionStorage])if(!expected||store.getItem(k)===expected)store.removeItem(k)}
 function client(scope){
  const key=keyFor(scope);
  function token(){return stored(scope)}
  function clear(){forget(scope)}
  async function check(){
   const t=token();if(!t)return null;
   try{
    const x=await call('session',null,t);
    if(x.ok!==true||x.method!=='device'||x.scope!==scope||!(Date.parse(x.expiresAt)>Date.now()))throw Object.assign(Error('Approval expired or invalid.'),{status:401});
    // Migrate a legacy tab's token only after verification; do not overwrite newer grants.
    if(token()===t){localStorage.setItem(key,t);sessionStorage.removeItem(key)}
    return {...x,token:t}
   }catch(e){if([401,403].includes(e.status))forget(scope,t);throw e}
  }
  async function request(target=''){
   if(token()){
    try{const prior=await check();if(prior&&(scope!=='resource-publish'||prior.target===target))return prior}
    catch(e){if(![401,403].includes(e.status))throw e}
   }
   const secret=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
   const proof=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret))),b=>b.toString(16).padStart(2,'0')).join('');
   const {code,until,phrase}=await call('request',{proof,scope,target,words:true});
   const dialog=el('dialog',''),link=el('a','Open App Monitor'),cancel=el('button','Cancel');
   dialog.style.cssText='max-width:min(24rem,85vw);padding:24px;border:1px solid #888;border-radius:16px;font:16px/1.5 system-ui;background:#fff;color:#17243b';
   link.href='https://nirav2000.github.io/Apps/app-monitor.html#approvals';link.target='_blank';link.rel='noopener noreferrer';
   const number=el('strong',phrase||code.toUpperCase().match(/.{5}/g).join(' '));number.style.cssText='font: bold 26px system-ui;letter-spacing:1px;display:block;margin:12px 0';
   dialog.append(el('h3','Approve in App Monitor'),number,el('p','Match these words in Login approvals on your trusted device and select Confirm. Expires at '+new Date(until).toLocaleTimeString()+'.'),link,el('p',''),cancel);
   document.body.append(dialog);dialog.showModal();cancel.onclick=()=>dialog.close();let complete=false;
   try{
    while(Date.now()<until&&dialog.open){
     await new Promise(r=>setTimeout(r,5000));if(!dialog.open)break;
     const result=await call('poll',{code,secret});
     if(result.token&&dialog.open){complete=true;localStorage.setItem(key,result.token);sessionStorage.removeItem(key);return await check()}
    }
    throw Error(dialog.open?'Request expired.':'Request cancelled.')
   }finally{dialog.remove();if(!complete)call('cancel',{code,secret}).catch(()=>{})}
  }
  function button(after,done,target=()=>'',error=e=>alert(e.message)){
   const btn=el('button',scope==='monitor'?'Request approval to view activity':'Request App Monitor approval');btn.type='button';after.after(btn);
   btn.onclick=async()=>{btn.disabled=true;try{const r=await request(await target());await done(r)}catch(e){error(e)}finally{btn.disabled=false}};
   return btn
  }
  async function requireApproval(){try{const s=await check();if(s)return s}catch(e){if(![401,403].includes(e.status))throw e}return request()}
  async function readResource(file){
   if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}\.(?:json|pdf|txt|csv|png|jpg|jpeg|webp|zip)$/.test(file)||!/^[a-z][a-z0-9-]{2,63}$/.test(scope))throw Error('Invalid app resource');
   const s=await requireApproval();
   const r=await fetch(api+'private-apps/'+scope+'/'+file,{headers:{'X-App-Monitor-Session':s.token},cache:'no-store',credentials:'omit',redirect:'error'});
   if(!r.ok){if(r.status===401)forget(scope,s.token);throw Object.assign(Error('Private resource unavailable ('+r.status+').'),{status:r.status})}return r
  }
  return {check,request,requireApproval,readResource,token,clear,button,progress:data=>call('progress',data,token())}
 }
 window.AppDevice={client,call,stored,forget}
})();
