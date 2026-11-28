// Dedicated owner-authenticated read-only endpoint; no administrator credential.
import {APP_ADAPTERS,comparisonRequest,buildComparison,REPORT_VERSION} from './report.js';
const ORIGIN='https://nirav2000.github.io',PROJECT='kk-syllabus',PAGE=400,MAX_PAGES=10;
const JWKS='https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const json=(data,status=200,origin=null)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin',...(origin===ORIGIN?{'Access-Control-Allow-Origin':ORIGIN}:{})}});
const decode=x=>Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-x.length%4)%4)),c=>c.charCodeAt(0));
const parse=x=>JSON.parse(new TextDecoder().decode(decode(x)));
class ReadFailure extends Error{constructor(code){super(code);this.code=code}}
async function upstream(url,init,fetcher){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{return await fetcher(url,{...init,redirect:'error',signal:controller.signal})}finally{clearTimeout(timer)}
}
export async function verifyOwner(token,env,{fetcher=fetch,now=Date.now()}={}){
 if(typeof token!=='string'||token.length>8192||!env.PARENT_UID||env.FIREBASE_PROJECT_ID!==PROJECT)throw Error('Authentication unavailable');
 const parts=token.split('.');if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p)))throw Error('Invalid token');
 const h=parse(parts[0]),p=parse(parts[1]),t=Math.floor(now/1000);
 if(h.alg!=='RS256'||typeof h.kid!=='string'||!h.kid||p.aud!==PROJECT||p.iss!=='https://securetoken.google.com/'+PROJECT||p.sub!==env.PARENT_UID||(p.user_id!=null&&p.user_id!==p.sub)||!Number.isFinite(p.exp)||!Number.isFinite(p.iat)||!Number.isFinite(p.auth_time)||p.exp<=t||p.iat>t+30||p.auth_time>t+30||p.exp-p.iat>3700)throw Error('Invalid claims');
 const response=await upstream(JWKS,{headers:{Accept:'application/json'},cf:{cacheTtl:300}},fetcher);
 if(!response.ok)throw Error('Signing keys unavailable');
 const jwk=(await response.json()).keys?.find(k=>k.kid===h.kid&&k.kty==='RSA');
 if(!jwk)throw Error('Unknown signing key');
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1])))throw Error('Invalid signature');
 return p.sub;
}
function unpack(v){
 if(!v||Object.hasOwn(v,'nullValue'))return null;
 if(Object.hasOwn(v,'stringValue'))return v.stringValue;
 if(Object.hasOwn(v,'integerValue'))return Number(v.integerValue);
 if(Object.hasOwn(v,'doubleValue'))return v.doubleValue;
 if(Object.hasOwn(v,'booleanValue'))return v.booleanValue;
 if(Object.hasOwn(v,'timestampValue'))return v.timestampValue;
 if(Object.hasOwn(v,'arrayValue'))return (v.arrayValue.values||[]).map(unpack);
 if(Object.hasOwn(v,'mapValue'))return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,unpack(x)]));
 return null;
}
export async function readApp({uid,learnerId,appId,token,fetcher=fetch}){
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(uid)||!['adult','sai'].includes(learnerId)||!Object.values(APP_ADAPTERS).some(a=>[a.answerApp,a.journeyApp,a.progressApp].includes(appId)))throw new ReadFailure('invalid_scope');
 const parent='projects/'+PROJECT+'/databases/(default)/documents/families/'+uid+'/learners/'+learnerId;
 const prefix=parent+'/progress/evidence-'+appId+'-v1-';
 const bound=(op,value)=>({fieldFilter:{field:{fieldPath:'__name__'},op,value:{referenceValue:value}}});
 const documents=[],seen=new Set();let after=null;
 for(let page=0;page<MAX_PAGES;page++){
  const structuredQuery={from:[{collectionId:'progress'}],where:{compositeFilter:{op:'AND',filters:[bound('GREATER_THAN_OR_EQUAL',prefix),bound('LESS_THAN',prefix+'\uf8ff')]}},orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:PAGE,...(after?{startAt:{values:[{referenceValue:after}],before:false}}:{})};
  const response=await upstream('https://firestore.googleapis.com/v1/'+parent+':runQuery',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({structuredQuery})},fetcher);
  if(!response.ok)throw new ReadFailure([401,403].includes(response.status)?'read_denied':'read_unavailable');
  const list=await response.json();if(!Array.isArray(list)||list.some(x=>x.error))throw new ReadFailure('read_unavailable');
  const docs=list.map(x=>x.document).filter(Boolean);
  if(docs.length>PAGE)throw new ReadFailure('invalid_response');
  for(const d of docs){
   if(typeof d.name!=='string'||!d.name.startsWith(prefix)||seen.has(d.name))throw new ReadFailure('scope_mismatch');
   const value=unpack({mapValue:{fields:d.fields}}),e=value.event;
   if(value.schema!==1||value.ownerUid!==uid||value.learnerId!==learnerId||value.app!==appId||!e||e.id!==d.name.slice(prefix.length)||e.appId!==appId||e.accountId!==uid||e.learnerId!==learnerId||typeof e.at!=='number'||!Number.isFinite(e.at))throw new ReadFailure('scope_mismatch');
   seen.add(d.name);documents.push(e);
  }
  if(docs.length<PAGE)return documents;
  const last=docs.at(-1).name;if(last===after)throw new ReadFailure('invalid_response');after=last;
 }
 throw new ReadFailure('scan_limit');
}
async function boundedBody(request){
 const reader=request.body?.getReader();if(!reader)throw Error('Missing body');
 let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();throw Error('Request too large')}chunks.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
 return JSON.parse(new TextDecoder().decode(bytes));
}
export function createHandler({fetcher=fetch,now=()=>Date.now()}={}){
 return async function handle(request,env){
  const origin=request.headers.get('origin'),path=new URL(request.url).pathname;
  if(origin&&origin!==ORIGIN)return json({error:'origin_denied'},403);
  if(request.method==='OPTIONS'){
   if(origin!==ORIGIN||path!=='/v1/session-comparison')return json({error:'not_found'},404,origin);
   return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'600','Vary':'Origin','Cache-Control':'no-store'}});
  }
  if(path==='/health'&&request.method==='GET')return json({service:'learning-analytics',version:REPORT_VERSION,readOnly:true,authentication:'Firebase owner ID token'},200,origin);
  if(path!=='/v1/session-comparison'||request.method!=='POST')return json({error:'not_found'},404,origin);
  const bearer=request.headers.get('authorization')||'';
  if(!bearer.startsWith('Bearer '))return json({error:'owner_sign_in_required'},401,origin);
  let input;try{input=comparisonRequest(await boundedBody(request),now())}catch{return json({error:'invalid_comparison',message:'Choose valid UTC windows, learner and course; maximum comparison span 31 days.'},400,origin)}
  const token=bearer.slice(7);let uid;
  try{uid=await verifyOwner(token,env,{fetcher,now:now()})}catch{return json({error:'owner_sign_in_required'},401,origin)}
  if(!env.RATE_LIMIT||typeof env.RATE_LIMIT.limit!=='function')return json({error:'service_unavailable'},503,origin);
  try{
   if(!(await env.RATE_LIMIT.limit({key:uid})).success)return json({error:'rate_limited'},429,origin);
   const a=APP_ADAPTERS[input.appId],args={uid,learnerId:input.learnerId,token,fetcher};
   const [answers,journey,progress]=await Promise.all([readApp({...args,appId:a.answerApp}),readApp({...args,appId:a.journeyApp}),readApp({...args,appId:a.progressApp})]);
   return json({...buildComparison(input,{answers,journey,progress}),readDocuments:answers.length+journey.length+progress.length},200,origin);
  }catch(e){
   const code=e instanceof ReadFailure?e.code:'read_unavailable';
   return json({error:code,message:'No report returned; records could not be read completely.'},code==='read_denied'?403:code==='scan_limit'?422:503,origin);
  }
 };
}
export default {fetch:createHandler()};
