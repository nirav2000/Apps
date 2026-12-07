// Read-only shared Worker handler. The host MUST supply a trusted authorizer.
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const VERSION = /^[a-f0-9]{64}$/;
const TYPES = new Set(["application/pdf","image/jpeg","image/png","image/webp","image/gif","image/avif","application/octet-stream"]);
const safeInt = n => Number.isSafeInteger(n) && n >= 0;
const safePath = p => typeof p === "string" && p.length <= 1024 && !/[\u0000-\u001f\u007f\\]/.test(p) &&
  p.split("/").every(s => s && s !== "." && s !== "..");
const indexes = new WeakMap();
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
function decode(s){try{return decodeURIComponent(s)}catch{return null}}
function response(status, headers, message, extra={}){
  return new Response(message === null ? null : JSON.stringify({error:message}),
    {status,headers:{...headers,"Content-Type":"application/json",...extra}});
}
function validIndex(i,c,v){
  if (!i || i.schema !== 1 || i.collection !== c || i.version !== v ||
      !safeInt(i.archiveSize) || (i.archiveETag!==undefined&&!/^[a-f0-9]{32}(?:-\d+)?$/.test(i.archiveETag)) || !i.entries || typeof i.entries !== "object" || Array.isArray(i.entries)) return false;
  return Object.entries(i.entries).every(([p,e])=>safePath(p) && e &&
    safeInt(e.offset) && safeInt(e.length) && e.offset <= i.archiveSize &&
    e.length <= i.archiveSize-e.offset && TYPES.has(e.type));
}
async function readJson(bucket,key,max=2*1024*1024){
  const obj=await bucket.get(key);
  if(!obj) return null;
  if(obj.size>max){await obj.body?.cancel();throw Error("Index too large")}
  return obj.json();
}
async function indexFor(bucket,key,c,v){
  let cache=indexes.get(bucket);
  if(!cache){cache=new Map();indexes.set(bucket,cache)}
  if(cache.has(key)){const i=cache.get(key);cache.delete(key);cache.set(key,i);return i}
  const i=await readJson(bucket,key);
  if(!i || !validIndex(i,c,v))return null;
  cache.set(key,i);while(cache.size>4)cache.delete(cache.keys().next().value);
  return i;
}
// Strict single HTTP range, relative to the logical resource (not the archive).
export function parseRange(header,size){
  if(!header)return {start:0,length:size,partial:false};
  const m=/^bytes=(\d*)-(\d*)$/.exec(header);
  if(!m || (!m[1]&&!m[2]) || !size)return null;
  let start,end;
  if(!m[1]){
    const suffix=Number(m[2]);if(!safeInt(suffix)||suffix===0)return null;
    start=Math.max(0,size-suffix);end=size-1;
  }else{
    start=Number(m[1]);end=m[2]?Number(m[2]):size-1;
    if(!safeInt(start)||!safeInt(end)||start>=size||end<start)return null;
    end=Math.min(end,size-1);
  }
  return {start,length:end-start+1,partial:true};
}
export function createResourceHandler({bucket,authorize,allowedOrigins=[],prefix="resource-storage/",route="/resources/v1/"}){
  if(!bucket||typeof authorize!=="function")throw Error("Private bucket and authorizer required");
  return async function handle(request){
    const headers={"Cache-Control":"private, no-store","Vary":"Origin, Authorization",
      "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox",
      "Referrer-Policy":"no-referrer"};
    const origin=request.headers.get("Origin");
    if(origin){
      if(!allowedOrigins.includes(origin))return response(403,headers,"Origin not allowed");
      headers["Access-Control-Allow-Origin"]=origin;
      headers["Access-Control-Expose-Headers"]="Content-Length, Content-Range, Accept-Ranges, Content-Disposition, ETag";
    }
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{...headers,
      "Access-Control-Allow-Methods":"GET, HEAD, OPTIONS","Access-Control-Allow-Headers":"Authorization, Range, If-Range, If-None-Match","Access-Control-Max-Age":"600"}});
    if(!["GET","HEAD"].includes(request.method))return response(405,headers,"Method not allowed",{Allow:"GET, HEAD, OPTIONS"});
    const path=new URL(request.url).pathname;
    if(!path.startsWith(route))return response(404,headers,"Not found");
    const [collection,version,action,...parts]=path.slice(route.length).split("/").map(decode);
    if(!ID.test(collection||""))return response(404,headers,"Not found");
    // Only server-verified identity and collection permissions count. No client UID trust.
    try{
      if(await authorize(request,collection)!==true)return response(403,headers,"Access denied");
    }catch{return response(401,headers,"Authentication required")}
    const base=prefix+collection+"/";
    try{
      if(version==="latest" && action===undefined){
        const pointer=await readJson(bucket,base+"latest.json",4096);
        if(!pointer||pointer.schema!==1||pointer.collection!==collection||!VERSION.test(pointer.version))return response(404,headers,"Collection not found");
        return new Response(request.method==="HEAD"?null:JSON.stringify(pointer),{headers:{...headers,"Content-Type":"application/json"}});
      }
      if(!VERSION.test(version||"")||!["index","archive","file"].includes(action)||
         (action!=="file"&&parts.length))return response(404,headers,"Not found");
      const root=base+version+"/";
      const index=await indexFor(bucket,root+"index.json",collection,version);
      if(!index)return response(404,headers,"Version not found");
      if(action==="index")return new Response(request.method==="HEAD"?null:JSON.stringify(index),{headers:{...headers,"Content-Type":"application/json"}});
      let entry={offset:0,length:index.archiveSize,type:"application/zip"};
      let name=collection+"-"+version.slice(0,12)+".zip";
      if(action==="file"){
        const p=parts.join("/");
        if(parts.some(s=>s===null||s.includes("/"))||!safePath(p)||!own(index.entries,p))return response(404,headers,"Resource not found");
        entry=index.entries[p];name=parts.at(-1);
      }
      const tag='"'+version+(action==="file"?"-"+entry.offset+"-"+entry.length:"")+'"';
      const h={...headers,"Content-Type":entry.type,"Accept-Ranges":"bytes","ETag":tag,
        "Content-Disposition":(action==="archive"||entry.type==="application/octet-stream"?"attachment":"inline")+"; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase())};
      const requested=request.headers.get("If-Range") && request.headers.get("If-Range")!==tag ? null : request.headers.get("Range");
      const range=parseRange(requested,entry.length);
      if(!range)return response(416,h,"Range not satisfiable",{"Content-Range":"bytes */"+entry.length});
      if(range.partial)h["Content-Range"]="bytes "+range.start+"-"+(range.start+range.length-1)+"/"+entry.length;
      h["Content-Length"]=String(range.length);
      // For normal GET only one R2 range read after the index is cached. Never read the ZIP into memory.
      const key=root+"archive.zip";
      const obj=request.method==="HEAD"||range.length===0
        ? await bucket.head(key)
        : await bucket.get(key,{range:{offset:entry.offset+range.start,length:range.length}});
      if(!obj)return response(404,headers,"Archive not found");
      // A trusted CI publisher may bind the verified archive by immutable ETag instead.
      if(obj.size!==index.archiveSize||(obj.customMetadata?.sha256!==version&&(!index.archiveETag||obj.etag!==index.archiveETag))){
        await obj.body?.cancel();return response(503,headers,"Archive/index mismatch");
      }
      if(request.method!=="HEAD"&&range.length>0&&(!obj.body||
         (obj.range&&(obj.range.offset!==entry.offset+range.start||obj.range.length!==range.length)))){
        await obj.body?.cancel();return response(503,headers,"Archive range mismatch");
      }
      return new Response(request.method==="HEAD"||!range.length?null:obj.body,{status:range.partial?206:200,headers:h});
    }catch{return response(503,headers,"Resource storage unavailable")}
  };
}
