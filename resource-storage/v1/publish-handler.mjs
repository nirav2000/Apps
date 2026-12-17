// Owner-approved uploads. No credentials leave the existing auth/storage services.
const ORIGIN="https://nirav2000.github.io";
export const isDownloaderCollection=c=>typeof c==="string"&&/^rd-[a-z0-9][a-z0-9_-]{0,59}$/.test(c);
const HASH=/^[0-9a-f]{64}$/;
const UUID=/^[0-9a-f-]{36}$/;
const PART=8*1024*1024, MAX=1024*1024*1024, JSONMAX=2*1024*1024;
const MIME=new Set(["application/pdf","image/jpeg","image/png","image/webp","image/gif","image/avif","application/octet-stream"]);
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const pathOK=p=>typeof p==="string"&&p.length<=1024&&!/[\u0000-\u001f\u007f\\]/.test(p)&&p.split("/").every(x=>x&&x!=="."&&x!=="..");
export function validatePublicationIndex(i,c,v){
 return !!(i&&i.schema===1&&i.collection===c&&i.version===v&&integer(i.archiveSize)&&i.archiveSize>0&&i.archiveSize<=MAX&&i.entries&&typeof i.entries==="object"&&!Array.isArray(i.entries)&&Object.keys(i.entries).length>0&&Object.entries(i.entries).every(([p,e])=>pathOK(p)&&e&&integer(e.offset)&&integer(e.length)&&e.offset<=i.archiveSize&&e.length<=i.archiveSize-e.offset&&MIME.has(e.type)));
}
async function jsonBody(r,max=JSONMAX){
 const n=Number(r.headers.get("Content-Length"));
 if(n>max)throw Error("Body exceeds limit");
 // Bound even requests without Content-Length.
 const reader=r.body?.getReader();if(!reader)throw Error("Body required");
 let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)throw Error("Body exceeds limit");chunks.push(value)}}finally{await reader.cancel().catch(()=>{});}
 const b=new Uint8Array(size);let k=0;for(const x of chunks){b.set(x,k);k+=x.length}
 return JSON.parse(new TextDecoder().decode(b));
}
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
async function sha(b){return hex(await crypto.subtle.digest("SHA-256",b))}
export async function handleResourcePublish(request,env,verify){
 const origin=request.headers.get("Origin"),headers={"Cache-Control":"private, no-store","Vary":"Origin, Authorization","X-Content-Type-Options":"nosniff",...(origin===ORIGIN?{"Access-Control-Allow-Origin":ORIGIN}:{})};
 const json=(data,status=200)=>Response.json(data,{status,headers});
 if(origin!==ORIGIN)return json({error:"Origin denied"},403);
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{...headers,"Access-Control-Allow-Methods":"POST, PUT, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type, X-Upload-Id","Access-Control-Max-Age":"600"}});
 const parts=new URL(request.url).pathname.slice("/resource-publish/v1/".length).split("/");
 const [c,v,action,id,number]=parts;
 if(!isDownloaderCollection(c)||!HASH.test(v||"")||!["begin","part","finish","abort"].includes(action))return json({error:"Not found"},404);
 if(action==="begin"?parts.length!==3:action==="part"?parts.length!==5||!UUID.test(id||""):parts.length!==4||!UUID.test(id||""))return json({error:"Not found"},404);
 if(request.method!==(action==="part"?"PUT":"POST"))return json({error:"Method not allowed"},405);
 try{await verify(request,env.APP_MONITOR_AUTH,c,true)}catch{return json({error:"Passkey required"},401)}
 const b=env.RESOURCE_BUCKET,base="resource-storage/"+c+"/",root=base+v+"/";
 const staging=id?"resource-storage-staging/"+c+"/"+v+"/"+id+"/archive.zip":null;
 try{
  if(action==="begin"){
   const x=await jsonBody(request,4096);
   if(!integer(x.archiveSize)||x.archiveSize<1||x.archiveSize>MAX)return json({error:"Archive must be 1 byte to 1 GiB"},400);
   const upload=crypto.randomUUID(),key="resource-storage-staging/"+c+"/"+v+"/"+upload+"/archive.zip";
   const mp=await b.createMultipartUpload(key,{httpMetadata:{contentType:"application/zip"}});
   return json({id:upload,uploadId:mp.uploadId,partSize:PART});
  }
  const uploadId=request.headers.get("X-Upload-Id");
  if(!uploadId||uploadId.length>2048)return json({error:"Upload ID required"},400);
  const mp=b.resumeMultipartUpload(staging,uploadId);
  if(action==="abort"){
   await mp.abort().catch(()=>{});await b.delete(staging);return json({ok:true});
  }
  if(action==="part"){
   const n=Number(number),size=Number(request.headers.get("Content-Length"));
   if(!Number.isInteger(n)||n<1||n>MAX/PART||size<1||size>PART||!request.body)return json({error:"Invalid part"},400);
   // Browser supplies a Blob, hence Content-Length is known. Read at most 8 MiB.
   const data=await request.arrayBuffer();if(data.byteLength<1||data.byteLength>PART||(size&&size!==data.byteLength))return json({error:"Invalid part length"},400);
   return json(await mp.uploadPart(n,data));
  }
  const x=await jsonBody(request);
  if(!validatePublicationIndex(x.index,c,v))return json({error:"Invalid index"},400);
  const expected=Math.ceil(x.index.archiveSize/PART);
  if(!Array.isArray(x.parts)||x.parts.length!==expected||!x.parts.every((p,i)=>p.partNumber===i+1&&typeof p.etag==="string"&&p.etag.length<=128))return json({error:"Incomplete parts"},400);
  // Complete into a unique staging key, never directly into an immutable release.
  let stage=await b.head(staging);
  if(!stage)stage=await mp.complete(x.parts);
  if(stage.size!==x.index.archiveSize){await b.delete(staging);return json({error:"Archive size mismatch"},400)}
  const object=await b.get(staging);
  if(!object)throw Error("Staged object missing");
  // Copy only with the declared SHA-256 verified by R2. A conditional write
  // prevents replacement of a previously published immutable version.
  const archiveKey=root+"archive.zip";
  let archive=await b.head(archiveKey);
  if(!archive){
   archive=await b.put(archiveKey,object.body,{sha256:v,onlyIf:{etagDoesNotMatch:"*"},customMetadata:{sha256:v},httpMetadata:{contentType:"application/zip"}});
   if(!archive)archive=await b.head(archiveKey);
  }else await object.body?.cancel();
  if(!archive||archive.size!==x.index.archiveSize||archive.customMetadata?.sha256!==v)throw Error("Immutable archive mismatch");
  const index={schema:1,collection:c,version:v,archiveSize:x.index.archiveSize,entries:x.index.entries};
  const bytes=new TextEncoder().encode(JSON.stringify(index));if(bytes.byteLength>JSONMAX)throw Error("Index too large");
  const indexHash=await sha(bytes),indexKey=root+"index.json";
  let saved=await b.head(indexKey);
  if(!saved){saved=await b.put(indexKey,bytes,{sha256:indexHash,onlyIf:{etagDoesNotMatch:"*"},customMetadata:{sha256:indexHash},httpMetadata:{contentType:"application/json"}});if(!saved)saved=await b.head(indexKey)}
  if(!saved||saved.size!==bytes.byteLength||saved.customMetadata?.sha256!==indexHash)throw Error("Immutable index mismatch");
  // The pointer is the publication boundary. No other collection is writable.
  await b.put(base+"latest.json",JSON.stringify({schema:1,collection:c,version:v}),{httpMetadata:{contentType:"application/json",cacheControl:"no-store"}});
  await b.delete(staging);
  return json({ok:true,collection:c,version:v,archiveSize:archive.size});
 }catch{return json({error:"Publication failed; no successful release is reported. Retry or abort the staged upload."},503)}
}
