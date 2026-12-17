(()=>{
 const base='https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor/device/';
 async function call(action,data,token){
  const r=await fetch(base+action,{method:data?'POST':'GET',headers:{...(data?{'Content-Type':'application/json'}:{}),...(token?{'X-App-Monitor-Session':token}:{})},body:data?JSON.stringify(data):undefined,cache:'no-store',credentials:'omit',redirect:'error'});
  if(!r.ok)throw Error(({428:'Sign out and sign back in to approve this request.',429:'Too many requests. Wait a minute.',410:'Code expired or unavailable.',403:'Access denied.',409:'This request has already been handled.'})[r.status]||'Could not verify access. Try again.');
  return r.json()
 }
 function el(tag,text){const x=document.createElement(tag);x.textContent=text;return x}
 function client(scope){
  const key='approved.v1.'+scope;
  function token(){return sessionStorage.getItem(key)||''}
  function clear(){sessionStorage.removeItem(key)}
  async function check(){
   const t=token();if(!t)return null;
   const x=await call('session',null,t);
   if(x.scope!==scope||!(Date.parse(x.expiresAt)>Date.now()))throw Error('Approval expired');
   return {...x,token:t}
  }
  async function request(target=''){
   const secret=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
   const proof=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret))),b=>b.toString(16).padStart(2,'0')).join('');
   const {code,until}=await call('request',{proof,scope,target});
   const dialog=el('dialog',''),link=el('a','Open App Monitor'),cancel=el('button','Cancel');
   dialog.style.cssText='max-width:min(24rem,85vw);padding:24px;border:1px solid #888;border-radius:16px;font:16px/1.5 system-ui;background:#fff;color:#17243b';
   link.href='https://nirav2000.github.io/Apps/app-monitor.html#approvals';link.target='_blank';link.rel='noopener noreferrer';
   const number=el('strong',code.toUpperCase().match(/.{5}/g).join(' '));number.style.cssText='font: bold 26px monospace;letter-spacing:2px';
   dialog.append(el('h3','Approve in App Monitor'),number,el('p','Enter this code under Login approvals on your trusted device. Expires at '+new Date(until).toLocaleTimeString()+'.'),link,el('p',''),cancel);
   document.body.append(dialog);dialog.showModal();cancel.onclick=()=>dialog.close();
   try{
    while(Date.now()<until&&dialog.open){
     await new Promise(r=>setTimeout(r,5000));if(!dialog.open)break;
     const result=await call('poll',{code,secret});
     if(result.token&&dialog.open){sessionStorage.setItem(key,result.token);return await check()}
    }
    throw Error(dialog.open?'Request expired.':'Request cancelled.')
   }finally{dialog.remove()}
  }
  function button(after,done,target=()=>'',error=e=>alert(e.message)){
   const btn=el('button',scope==='monitor'?'Request approval to view activity':'Request App Monitor approval');btn.type='button';after.after(btn);
   btn.onclick=async()=>{btn.disabled=true;try{const r=await request(await target());await done(r)}catch(e){error(e)}finally{btn.disabled=false}};
   return btn
  }
  return {check,request,token,clear,button,progress:data=>call('progress',data,token())}
 }
 window.AppDevice={client,call}
})();
