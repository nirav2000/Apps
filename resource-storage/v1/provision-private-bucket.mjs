// This script only provisions and verifies the dedicated resource bucket.
// Never list unrelated buckets, alter existing resources or emit credentials.
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
if(!account||!token)throw Error("Existing Cloudflare deployment credentials unavailable");
const name="shared-resource-storage-private";
const root="https://api.cloudflare.com/client/v4/accounts/"+encodeURIComponent(account)+"/r2/buckets";
const headers={Authorization:"Bearer "+token,"Content-Type":"application/json"};
async function api(path,init={}){
  const response=await fetch(root+path,{...init,headers,redirect:"error"});
  const data=await response.json();
  return {status:response.status,ok:response.ok&&data.success===true,result:data.result,codes:(data.errors||[]).map(e=>e.code)};
}
let info=await api("/"+name);
if(info.status===404){
  const created=await api("",{method:"POST",body:JSON.stringify({name})});
  if(!created.ok)throw Error("Dedicated bucket creation denied or failed: HTTP "+created.status+" codes "+created.codes.join(","));
  info=await api("/"+name);
}
if(!info.ok||info.result?.name!==name)throw Error("Dedicated bucket verification failed: HTTP "+info.status+" codes "+info.codes.join(","));
const managed=await api("/"+name+"/domains/managed");
const custom=await api("/"+name+"/domains/custom");
if(!managed.ok||managed.result?.enabled!==false||!custom.ok||!Array.isArray(custom.result?.domains)||custom.result.domains.some(d=>d.enabled!==false))throw Error("Cannot verify dedicated bucket is private; refusing deployment");
console.log("Dedicated R2 bucket exists; public r2.dev and custom-domain access are disabled.");
