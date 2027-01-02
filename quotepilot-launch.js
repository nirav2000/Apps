'use strict';
const button=document.getElementById('open'),status=document.getElementById('status'),auth=AppDevice.client('quotepilot-private');
button.onclick=async()=>{
 button.disabled=true; status.textContent='Checking device approval…';
 try{
  const grant=await auth.requireApproval();
  // Credentials go only in a TLS form POST to the fixed dedicated host, never a URL.
  const form=document.createElement('form');form.method='POST';form.action='https://quotepilot-private.myaeixa-cloudfaredomains.workers.dev/device/enter';
  const input=document.createElement('input');input.type='hidden';input.name='token';input.value=grant.token;form.append(input);document.body.append(form);form.submit();
 }catch(e){status.textContent=e.message;button.disabled=false;}
};
