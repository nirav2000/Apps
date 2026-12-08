// Private, immutable, content-addressed recording parts in the existing shared R2 bucket.
const ORIGIN="https://nirav2000.github.io", MAX=24*1024*1024;
const TYPES=new Set(["video/mp4","video/webm","video/quicktime"]);
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
export function createRecordingHandler({bucket,authorize,cryptoImpl=globalThis.crypto}){
 return async request=>{
  const headers={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"GET, HEAD, PUT, DELETE, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type","Access-Control-Expose-Headers":"Content-Length","Cache-Control":"private, no-store","Vary":"Origin","X-Content-Type-Options":"nosniff"};
  const reply=(status,data)=>new Response(data===null?null:JSON.stringify(data),{status,headers:{...headers,"Content-Type":"application/json"}});
  if(request.headers.get("Origin")&&request.headers.get("Origin")!==ORIGIN)return reply(403,{error:"Origin denied"});
  const path=new URL(request.url).pathname;
  if(path==="/health"&&request.method==="GET"){
   try{await bucket.head("inclass-recordings/v1/__health__");return reply(200,{ok:true,build:"inclass-recordings-20261208.1"})}catch{return reply(503,{ok:false})}
  }
  const match=/^\/v1\/recordings\/([a-zA-Z0-9-]{8,100})\/(\d{1,5})\/([a-f0-9]{64})$/.exec(path);
  if(!match)return reply(404,{error:"Not found"});
  if(request.method==="OPTIONS")return reply(204,null);
  try{if(await authorize(request)!==true)return reply(403,{error:"Owner access required"})}catch{return reply(401,{error:"Authentication required"})}
  const [,id,part,sha]=match,key="inclass-recordings/v1/"+id+"/"+part+"/"+sha;
  try{
   if(request.method==="PUT"){
    const type=(request.headers.get("Content-Type")||"").split(";")[0];
    if(!TYPES.has(type))return reply(415,{error:"Unsupported media type"});
    if(Number(request.headers.get("Content-Length"))>MAX)return reply(413,{error:"Recording part exceeds limit"});
    if(!request.body)return reply(400,{error:"Missing part"});
    const reader=request.body.getReader(),chunks=[];let bytes=0;
    for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX){await reader.cancel();return reply(413,{error:"Recording part exceeds limit"})}chunks.push(value)}
    if(!bytes)return reply(400,{error:"Empty recording"});
    const blob=new Blob(chunks,{type});
    if(hex(await cryptoImpl.subtle.digest("SHA-256",await blob.arrayBuffer()))!==sha)return reply(422,{error:"Checksum mismatch"});
    const old=await bucket.head(key);
    if(!old||old.size!==bytes||old.customMetadata?.sha256!==sha)
     await bucket.put(key,blob,{httpMetadata:{contentType:type},customMetadata:{sha256:sha}});
    const saved=await bucket.head(key);
    if(!saved||saved.size!==bytes||saved.customMetadata?.sha256!==sha)return reply(503,{error:"Storage verification failed"});
    return reply(200,{ok:true,sha256:sha,bytes});
   }
   if(request.method==="DELETE"){await bucket.delete(key);return reply(200,{ok:true})}
   if(!["GET","HEAD"].includes(request.method))return reply(405,{error:"Method not allowed"});
   const obj=request.method==="HEAD"?await bucket.head(key):await bucket.get(key);
   if(!obj||obj.customMetadata?.sha256!==sha)return reply(404,{error:"Recording part not found"});
   return new Response(request.method==="HEAD"?null:obj.body,{headers:{...headers,"Content-Type":obj.httpMetadata?.contentType||"application/octet-stream","Content-Length":String(obj.size)}});
  }catch{return reply(503,{error:"Private recording storage unavailable"})}
 };
}
