// Shared Resource Storage v1.0.0, dependency-free browser module.
const DB="apps-resource-storage-v1", STORE="objects";
const ID=/^[a-z0-9][a-z0-9_-]{0,63}$/, VERSION=/^[a-f0-9]{64}$/;
const validPath=p=>typeof p==="string"&&p.length<=1024&&!/[\u0000-\u001f\u007f\\]/.test(p)&&p.split("/").every(s=>s&&s!=="."&&s!=="..");
const requestResult=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const complete=t=>new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error("Storage aborted"))});
let database;
async function db(){
  if(!globalThis.indexedDB)throw Error("Offline storage unsupported");
  if(!database)database=new Promise((resolve,reject)=>{
    const r=indexedDB.open(DB,1);
    r.onupgradeneeded=()=>{r.result.createObjectStore(STORE,{keyPath:"key"}).createIndex("scope","scope")};
    r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();database=null};resolve(r.result)};
    r.onerror=()=>{database=null;reject(r.error)};
    r.onblocked=()=>{database=null;reject(Error("Offline storage is blocked"))};
  });
  return database;
}
async function diskGet(key){
  const d=await db(),t=d.transaction(STORE,"readonly"),done=complete(t);
  const value=await requestResult(t.objectStore(STORE).get(key));await done;return value;
}
async function diskWrite(records,maxBytes){
  records=Array.isArray(records)?records:[records];
  if(!records.length||records.reduce((n,r)=>n+r.size,0)>maxBytes)throw Error("Resource exceeds offline storage budget");
  const d=await db(),t=d.transaction(STORE,"readwrite"),done=complete(t),s=t.objectStore(STORE);
  const incoming=new Map(records.map(r=>[r.key,r])),rows=[];
  try{
    await new Promise((resolve,reject)=>{
      const r=s.index("scope").openCursor(IDBKeyRange.only(records[0].scope));
      r.onerror=()=>reject(r.error);
      r.onsuccess=()=>{const c=r.result;if(!c){resolve();return}const v=c.value;
        if(incoming.has(v.key)){if(v.pinned)incoming.get(v.key).pinned=true;}
        else rows.push({key:v.key,size:v.size,at:v.at,pinned:v.pinned});c.continue()};
    });
    let size=records.reduce((n,r)=>n+r.size,0)+rows.reduce((n,r)=>n+r.size,0);
    for(const r of rows.sort((a,b)=>a.at-b.at)){
      if(size<=maxBytes)break;
      if(!r.pinned){s.delete(r.key);size-=r.size}
    }
    if(size>maxBytes)throw Error("Offline budget full; remove a downloaded archive");
    for(const r of records)s.put(r);await done;
  }catch(e){try{t.abort()}catch{}await done.catch(()=>{});throw e}
}
async function diskRemove(scope,predicate=()=>true){
  const d=await db(),t=d.transaction(STORE,"readwrite"),done=complete(t);
  await new Promise((resolve,reject)=>{
    const r=t.objectStore(STORE).index("scope").openCursor(IDBKeyRange.only(scope));
    r.onerror=()=>reject(r.error);
    r.onsuccess=()=>{const c=r.result;if(!c){resolve();return}if(predicate(c.value))c.delete();c.continue()};
  });await done;
}
export class ResourceHTTPError extends Error{
  constructor(status){super("Resource request failed (HTTP "+status+")");this.status=status}
}
export function createResourceStorage({
  baseUrl,getToken,sessionKey,offlineEnabled=false,canReadOffline=()=>false,
  maxOfflineBytes=256*1024*1024,maxMemoryBytes=16*1024*1024,onCacheError=()=>{}
}){
  if(typeof getToken!=="function"||typeof sessionKey!=="string"||!sessionKey||sessionKey.length>256)throw Error("Authentication adapter and account-specific session key required");
  const base=new URL(baseUrl);
  if(base.protocol!=="https:"&&!(base.protocol==="http:"&&["localhost","127.0.0.1"].includes(base.hostname)))throw Error("HTTPS required");
  if(base.username||base.password||base.search||base.hash)throw Error("Invalid resource endpoint");
  const root=base.href.replace(/\/+$/,"")+"/";
  const scope=JSON.stringify([root,sessionKey]);
  const mem=new Map();let memSize=0,closed=false;
  const pending=new Set(),controller=new AbortController();
  const check=()=>{if(closed)throw Error("Resource session closed")};
  const key=(c,v,kind,p="")=>JSON.stringify([scope,c,v,kind,p]);
  const valid=(c,v)=>{if(!ID.test(c)||!VERSION.test(v))throw Error("Invalid collection/version")};
  const url=(c,v,kind,p)=>{valid(c,v);if(kind==="file"&&!validPath(p))throw Error("Invalid resource path");return root+c+"/"+v+"/"+kind+(kind==="file"?"/"+p.split("/").map(encodeURIComponent).join("/"):"")};
  function remember(k,b){
    if(!(b instanceof Blob)||b.size>maxMemoryBytes)return;
    if(mem.has(k)){memSize-=mem.get(k).size;mem.delete(k)}
    mem.set(k,b);memSize+=b.size;
    while(memSize>maxMemoryBytes||mem.size>128){const old=mem.keys().next().value;memSize-=mem.get(old).size;mem.delete(old)}
  }
  async function token(){
    check();
    const t=await getToken();check();
    if(typeof t!=="string"||!t)throw new ResourceHTTPError(401);
    return t;
  }
  async function offlineAllowed(){
    check();
    return offlineEnabled&&await canReadOffline()===true;
  }
  async function fetchResource(path,t,{signal,range}={}){
    check();
    const h={Authorization:"Bearer "+t};
    if(range)h.Range=range;
    const combined=new AbortController();
    const cancel=()=>combined.abort();
    if(signal?.aborted||controller.signal.aborted)cancel();
    signal?.addEventListener("abort",cancel,{once:true});
    controller.signal.addEventListener("abort",cancel,{once:true});
    try{
      const r=await fetch(path,{headers:h,cache:"no-store",credentials:"omit",redirect:"error",signal:combined.signal});
      if(!r.ok){await r.body?.cancel();throw new ResourceHTTPError(r.status)}
      return r;
    }finally{
      signal?.removeEventListener("abort",cancel);
      controller.signal.removeEventListener("abort",cancel);
    }
  }
  async function save(k,blob,{pinned=false,required=false}={}){
    if(!offlineEnabled||closed)return;
    const promise=diskWrite({key:k,scope,blob,size:blob.size,at:Date.now(),pinned},maxOfflineBytes);
    pending.add(promise);
    try{await promise}catch(e){onCacheError(e);if(required)throw e}finally{pending.delete(promise)}
  }
  async function stored(k){
    if(!offlineEnabled)return null;
    try{return (await diskGet(k))?.blob||null}catch(e){onCacheError(e);return null}
  }
  async function latest(collection,{offline=false}={}){
    check();if(!ID.test(collection))throw Error("Invalid collection");
    const k=key(collection,"latest","pointer");
    let b;
    if(offline){if(!await offlineAllowed())throw Error("Offline access not authorized");b=await stored(key(collection,"latest","offline-pointer"))||await stored(k);if(!b)throw Error("No offline version");}
    else {
      const r=await fetchResource(root+collection+"/latest",await token());
      b=await r.blob();
    }
    check();const p=JSON.parse(await b.text());check();
    if(p.collection!==collection||p.schema!==1||!VERSION.test(p.version))throw Error("Invalid version pointer");
    if(!offline)await save(k,b);
    return p.version;
  }
  async function getIndex(c,v,{offline=false}={}){
    valid(c,v);const k=key(c,v,"index");
    let b;
    if(offline){if(!await offlineAllowed())throw Error("Offline access not authorized");b=await stored(k);if(!b)throw Error("Index not downloaded")}
    else{const t=await token();b=mem.get(k)||await stored(k);if(!b)b=await (await fetchResource(url(c,v,"index"),t)).blob()}
    check();const index=JSON.parse(await b.text());check();
    if(index.schema!==1||index.collection!==c||index.version!==v||!Number.isSafeInteger(index.archiveSize)||index.archiveSize<0||!index.entries||typeof index.entries!=="object")throw Error("Invalid resource index");
    remember(k,b);if(!offline)await save(k,b);return index;
  }
  async function fromArchive(c,v,p){
    const b=await stored(key(c,v,"archive"));if(!b)return null;
    const ib=await stored(key(c,v,"index"));if(!ib)return null;
    const i=JSON.parse(await ib.text());
    if(i.collection!==c||i.version!==v||i.archiveSize!==b.size||!Object.hasOwn(i.entries,p))return null;
    const e=i.entries[p];
    if(!Number.isSafeInteger(e.offset)||!Number.isSafeInteger(e.length)||e.offset<0||e.length<0||e.offset+e.length>b.size)return null;
    return b.slice(e.offset,e.offset+e.length,e.type);
  }
  async function getFile(c,v,p,{offline=false,signal,refresh=false}={}){
    valid(c,v);if(!validPath(p))throw Error("Invalid resource path");check();
    const k=key(c,v,"file",p);
    const t=offline?null:await token();
    if(offline&&!await offlineAllowed())throw Error("Offline access not authorized");
    if(signal?.aborted)throw new DOMException("Aborted","AbortError");
    let b;
    if(!refresh)b=mem.get(k)||await stored(k)||await fromArchive(c,v,p);
    if(!b){
      if(offline)throw Error("File not available offline");
      b=await (await fetchResource(url(c,v,"file",p),t,{signal})).blob();
    }
    check();if(signal?.aborted)throw new DOMException("Aborted","AbortError");
    remember(k,b);
    if(!offline)await save(k,b);
    check();return b;
  }
  async function readRange(c,v,p,start,end,{signal}={}){
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start)throw Error("Invalid byte range");
    const r=await fetchResource(url(c,v,"file",p),await token(),{signal,range:"bytes="+start+"-"+end});
    if(r.status!==206){await r.body?.cancel();throw Error("Range not supported")}
    return r;
  }
  async function downloadArchive(c,v,{keepOffline=false,signal}={}){
    valid(c,v);if(keepOffline&&!offlineEnabled)throw Error("Enable offline storage first");
    const i=await getIndex(c,v);
    if(keepOffline&&i.archiveSize>maxOfflineBytes)throw Error("Archive exceeds offline storage budget");
    const r=await fetchResource(url(c,v,"archive"),await token(),{signal});
    const b=await r.blob();check();
    if(b.size!==i.archiveSize)throw Error("Incomplete archive");
    if(keepOffline){
      const ib=new Blob([JSON.stringify(i)],{type:"application/json"});
      const pointer=new Blob([JSON.stringify({schema:1,collection:c,version:v})],{type:"application/json"});
      const record=(k,blob)=>({key:k,scope,blob,size:blob.size,at:Date.now(),pinned:true});
      check();
      const promise=diskWrite([record(key(c,v,"index"),ib),record(key(c,v,"archive"),b),record(key(c,"latest","offline-pointer"),pointer)],maxOfflineBytes);
      pending.add(promise);
      try{await promise}catch(e){onCacheError(e);throw e}finally{pending.delete(promise)}
      check();
    }
    return b;
  }
  async function preload(resources){
    if(globalThis.navigator?.connection?.saveData)return [];
    const work=resources.slice(0,4),results=[];
    await Promise.all([0,1].map(async()=>{while(work.length&&!closed){const {collection,version,path}=work.shift();try{await getFile(collection,version,path);results.push({path,ok:true})}catch{results.push({path,ok:false})}}}));
    return results;
  }
  function mount(container,c,v,p,{lazy=true,offline=false,onError=()=>{}}={}){
    check();let disposed=false,objectURL,observer;const abort=new AbortController();
    const dispose=()=>{if(disposed)return;disposed=true;observer?.disconnect();abort.abort();controller.signal.removeEventListener("abort",dispose);if(objectURL)URL.revokeObjectURL(objectURL);container.replaceChildren()};
    controller.signal.addEventListener("abort",dispose,{once:true});
    const load=async()=>{
      try{
        const b=await getFile(c,v,p,{offline,signal:abort.signal});if(disposed)return;
        objectURL=URL.createObjectURL(b);
        if(/^image\/(png|jpeg|webp|gif|avif)$/.test(b.type)){
          const img=document.createElement("img");img.alt=p.split("/").at(-1);img.src=objectURL;img.decoding="async";img.style.maxWidth="100%";container.replaceChildren(img);
        }else if(b.type==="application/pdf"){
          const frame=document.createElement("iframe");frame.title=p.split("/").at(-1);frame.src=objectURL;frame.style.cssText="width:100%;min-height:420px;border:0";
          const link=document.createElement("a");link.href=objectURL;link.textContent="Open PDF";link.target="_blank";link.rel="noopener noreferrer";container.replaceChildren(link,frame);
        }else{
          const link=document.createElement("a");link.href=objectURL;link.download=p.split("/").at(-1);link.textContent="Download file";container.replaceChildren(link);
        }
      }catch(e){if(!disposed)onError(e)}
    };
    if(lazy&&globalThis.IntersectionObserver){
      observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();void load()}},{rootMargin:"150px"});observer.observe(container);
    }else void load();
    return dispose;
  }
  async function removeOfflineArchive(c,v){
    valid(c,v);mem.clear();memSize=0;
    const offlinePointer=await stored(key(c,"latest","offline-pointer"));
    const pinnedVersion=offlinePointer?JSON.parse(await offlinePointer.text()).version:null;
    await diskRemove(scope,r=>r.key===key(c,v,"archive")||r.key===key(c,v,"index")||(pinnedVersion===v&&r.key===key(c,"latest","offline-pointer")));
  }
  async function close(){
    if(!closed){closed=true;controller.abort();mem.clear();memSize=0}
    await Promise.allSettled([...pending]);
  }
  async function clearLocal(){
    await close();
    if(globalThis.indexedDB)await diskRemove(scope);
  }
  return {latest,getIndex,getFile,readRange,downloadArchive,preload,mount,removeOfflineArchive,close,clearLocal};
}
