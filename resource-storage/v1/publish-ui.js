"use strict";
const $=id=>document.getElementById(id);
const auth=AppsPasskeyAuth.create({baseUrl:"https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor",sessionStoreKey:"app-monitor.admin-session.v2"});
const base="https://shared-resource-storage.nirav2000-github.workers.dev/resource-publish/v1/";
let busy=false,ready=false,cancelled=false,selectionValid=false,selectionEpoch=0;
function status(s){$("status").textContent=s}
function buttons(){$("publish").disabled=busy||!ready||!$("permission").checked||!selectionValid;$("abort").disabled=!busy;$("login").disabled=busy;$("archive").disabled=busy;$("index").disabled=busy;$("permission").disabled=busy}

let monitorStarted=false;
function startOwnerMonitor(){
 if(monitorStarted)return;
 monitorStarted=true;window.APP_MONITOR_APP="resource-downloader";
 // Only the verified publisher page is monitored; never send acquisition URLs, filenames, or auth tokens.
 const script=document.createElement("script");script.src="../../app-monitor.js";
 script.onload=()=>window.AppMonitor?.identify({provider:"passkey",authState:"verified"});
 document.head.appendChild(script);
}
let approval;
import('../../device-client.js').then(()=>{
 approval=AppDevice.client('resource-publish');
 approval.button($('login'),verify,async()=>{
  const i=await readSelection($('archive').files[0],$('index').files[0]);
  return i.collection
 });
}).catch(()=>{});
async function verify(){
 if(approval?.token()){
  try{const x=await approval.check();ready=x.target===(await readSelection($('archive').files[0],$('index').files[0])).collection;
  $('authStatus').textContent=ready?'Approved for '+x.target:'Request approval for this collection.';buttons();return ready}catch(e){ready=false;$('authStatus').textContent=e.message||'Unable to verify approval. Try again.';buttons();return false}
 }
 const data=await auth.validateSession();ready=data?.ok===true&&data?.method==="passkey";$("authStatus").textContent=ready?"App Monitor passkey verified":"Sign in with your existing passkey";if(ready)startOwnerMonitor();buttons();return ready}
$("login").onclick=async()=>{try{await auth.passkeyLogin();await verify()}catch{$("authStatus").textContent="Passkey sign-in failed"}};
async function readSelection(file,idxFile){
 if(!file||!idxFile)throw Error("Select the ZIP and its matching index.");
 if(idxFile.size>2*1024*1024)throw Error("Index file exceeds the 2 MiB limit.");
 let i;try{i=JSON.parse(await idxFile.text())}catch{throw Error("The selected index is not valid JSON: "+idxFile.name)}
 return ResourcePublishValidation.checkSelection(file,i);
}
async function previewSelection(){
 const at=++selectionEpoch;selectionValid=false;buttons();
 const file=$("archive").files[0],idxFile=$("index").files[0],out=$("selectionStatus");
 if(!file||!idxFile){out.textContent="Select the ZIP and its matching index.";return}
 out.textContent="Checking selected files...";
 try{const i=await readSelection(file,idxFile);if(at!==selectionEpoch)return;selectionValid=true;out.textContent="Size match: "+file.name+" ("+ResourcePublishValidation.format(file.size)+")\nIndex: "+idxFile.name+"\nCollection: "+i.collection+" · "+Object.keys(i.entries).length+" indexed files\nFull checksum verification occurs before the private version is published."}
 catch(e){if(at!==selectionEpoch)return;out.textContent="Index: "+idxFile.name+"\n"+e.message}
 finally{if(at===selectionEpoch)buttons()}
}
for(const id of ["archive","index"])$(id).onchange=previewSelection;
$("permission").onchange=buttons;
$("abort").onclick=()=>{cancelled=true;status("Cancellation requested; finishing current request.")};
async function call(path,method,body,uploadId){
 const h={Authorization:"Bearer "+(approval?.token()||auth.session.token)};
 if(uploadId)h["X-Upload-Id"]=uploadId;
 if(!(body instanceof Blob)){h["Content-Type"]="application/json";body=JSON.stringify(body)}
 const r=await fetch(base+path,{method,headers:h,body,cache:"no-store",redirect:"error"});
 const d=await r.json().catch(()=>({error:"HTTP "+r.status}));
 if(!r.ok)throw Error(d.error||"HTTP "+r.status);return d;
}
$("publish").onclick=async()=>{
 if(busy)return;busy=true;cancelled=false;buttons();let path,upload;
 try{
  if(!await verify())throw Error("Passkey required");
  const file=$("archive").files[0],idxFile=$("index").files[0];
  const i=await readSelection(file,idxFile);
  if(!confirm("Publish "+i.collection+" ("+Math.round(file.size/1024/1024)+" MiB) to private R2?"))return;
  path=i.collection+"/"+i.version+"/";status("Starting staged upload...");upload=await call(path+"begin","POST",{archiveSize:file.size});
  if(upload.partSize!==8*1024*1024)throw Error("Unexpected part size");
  const parts=[];$("bar").max=file.size;$("bar").value=0;
  for(let p=0;p<file.size;p+=upload.partSize){
   if(cancelled)throw Error("Cancelled");
   const n=parts.length+1;status("Uploading part "+n+" of "+Math.ceil(file.size/upload.partSize));
   parts.push(await call(path+"part/"+upload.id+"/"+n,"PUT",file.slice(p,p+upload.partSize),upload.uploadId));
   $("bar").value=Math.min(p+upload.partSize,file.size);
  }
  if(cancelled)throw Error("Cancelled");
  status("Verifying archive and committing private version...");
  const result=await call(path+"finish/"+upload.id,"POST",{index:i,parts},upload.uploadId);upload=null;
  status("Published and verified: "+result.collection+"\nVersion: "+result.version+"\n"+result.archiveSize+" bytes");
 }catch(e){status(e.message);if(upload&&path){try{await call(path+"abort/"+upload.id,"POST",{},upload.uploadId)}catch{status(e.message+"\nStaged upload cleanup could not be confirmed.")}}}
 finally{busy=false;buttons()}
};
auth.restoreSession();verify().catch(()=>{$("authStatus").textContent="Unable to verify session. Try signing in.";buttons()});
