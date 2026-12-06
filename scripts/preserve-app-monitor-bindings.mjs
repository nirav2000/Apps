// Reuse active production bindings without copying credential values.
// Creates an undeployed version only; the normal deployment workflow owns promotion.
import {appendFileSync} from 'node:fs';
const ID=/^[a-f0-9-]{36}$/;
const required=['APP_MONITOR_DATA','FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON','BIZ_CATALOG_GITHUB_TOKEN','ALLOWED_ORIGIN','FCM_PROJECT_ID'];
export function buildPayload(active,staged,activeId,stagedId,tag,expectedBuild){
 if(!ID.test(activeId)||!ID.test(stagedId)||activeId===stagedId)throw Error('Invalid immutable version references');
 if(!Array.isArray(active?.bindings)||!Array.isArray(staged?.bindings))throw Error('Binding metadata missing');
 const a=new Map(active.bindings.map(b=>[b.name,b])),b=new Map(staged.bindings.map(b=>[b.name,b]));
 if(a.size!==active.bindings.length||b.size!==staged.bindings.length)throw Error('Duplicate binding names');
 for(const n of required)if(!a.has(n))throw Error('Active production binding missing: '+n);
 if(a.get('APP_MONITOR_DATA').type!=='r2_bucket'||a.get('FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON').type!=='secret_text'||!['plain_text','secret_text'].includes(a.get('BIZ_CATALOG_GITHUB_TOKEN').type))throw Error('Unexpected mandatory binding type');
 for(const n of b.keys())if(!a.has(n))throw Error('Unexpected new binding: '+n);
 const bindings=[];
 for(const [n,x] of a){
  if(x.type==='r2_bucket'){
   if(!x.bucket_name||b.get(n)?.type!=='r2_bucket'||b.get(n)?.bucket_name!==x.bucket_name)throw Error('R2 binding changed: '+n);
   bindings.push({name:n,type:x.type,bucket_name:x.bucket_name,...(x.jurisdiction?{jurisdiction:x.jurisdiction}:{})});
  }else if(['plain_text','secret_text','secret_key'].includes(x.type)){
   // Includes the legacy Biz token stored as plain_text. Never read .text.
   bindings.push({name:n,type:'inherit',version_id:activeId});
  }else throw Error('Unsupported active binding type: '+x.type);
 }
 if(!staged.main_module||!Array.isArray(staged.modules)||!staged.modules.length)throw Error('Staged modules unavailable');
 const modules=staged.modules.map(x=>{if(!x.name||!x.content_type||!x.content_base64)throw Error('Missing module content');return{name:x.name,content_type:x.content_type,content_base64:x.content_base64}});
 const main=modules.find(x=>x.name===staged.main_module);
 if(!main||!Buffer.from(main.content_base64,'base64').toString('utf8').includes(expectedBuild))throw Error('Staged bundle does not match expected build');
 return {compatibility_date:staged.compatibility_date,...(staged.compatibility_flags?.length?{compatibility_flags:staged.compatibility_flags}:{}),main_module:staged.main_module,modules,bindings,annotations:{'workers/tag':tag,'workers/message':'Explicit active-binding inheritance; preview tests required'}};
}
async function main(){
 const active=process.env.PREVIOUS_VERSION,staged=process.env.RAW_STAGED_VERSION,token=process.env.CLOUDFLARE_API_TOKEN,account=process.env.CLOUDFLARE_ACCOUNT_ID,tag='auth-preserved-'+process.env.GITHUB_SHA.slice(0,16);
 if(!token||!account||!ID.test(active||'')||!ID.test(staged||''))throw Error('Missing approved deployment inputs');
 const prefix='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/workers/apps-monitor-api/versions';
 async function call(suffix='',payload){
  const r=await fetch(prefix+suffix,{method:payload?'POST':'GET',headers:{Authorization:'Bearer '+token,...(payload?{'Content-Type':'application/json'}:{})},body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(30000)});
  const d=await r.json().catch(()=>null);if(!r.ok||d?.success===false)throw Error('Cloudflare version operation failed HTTP '+r.status+' codes '+(d?.errors||[]).map(x=>Number(x.code)).filter(Number.isFinite).join(','));
  return d?.result??d;
 }
 const [a,b]=await Promise.all([call('/'+active),call('/'+staged+'?include=modules')]);
 const {readFileSync}=await import('node:fs'),build=readFileSync('app-monitor-worker.js','utf8').match(/const WORKER_BUILD='([^']+)'/)[1];
 const created=await call('',buildPayload(a,b,active,staged,tag,build));
 if(!ID.test(created?.id||''))throw Error('Candidate ID missing');
 const checked=await call('/'+created.id),names=new Set((checked.bindings||[]).map(x=>x.name));
 if(a.bindings.some(x=>!names.has(x.name))||names.size!==a.bindings.length)throw Error('Candidate binding names differ from active production');
 appendFileSync(process.env.GITHUB_ENV,'STAGED_VERSION='+created.id+'\n');
 console.log('Created undeployed candidate with all active binding names preserved.');
}
if(process.argv[1]?.endsWith('preserve-app-monitor-bindings.mjs'))main().catch(e=>{console.error(e.message);process.exitCode=1});
