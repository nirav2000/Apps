// Only these fixed read routes may access the private R2 prefix.
const root = 'https://api.github.com/repos/nirav2000/Biz/contents/ideas/french-stories/';
const prefix = '_app-monitor/v2/private/french-stories/v1/';
const limits = {layout: 524288, snapshot: 40 * 1024 * 1024, update: 1024 * 1024};

export async function frenchStories(request, env, cors, session, fetcher = fetch) {
  const headers = {...cors, 'Cache-Control':'private, no-store', 'Content-Type':'text/plain; charset=utf-8',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
  const reply=(text,status)=>new Response(text,{status,headers});
  if (!session?.ok) return reply('Unauthorized',401);
  if (session.record?.method !== 'passkey' && !(session.record?.method==='device' && session.record.scope==='frenchstories-dashboard')) return reply('Passkey required',403);
  if (request.method !== 'GET') return reply('Read only',405);
  const url = new URL(request.url);
  const mode = /^\/app-monitor\/french-stories\/(layout|snapshot|update)$/.exec(url.pathname)?.[1];
  if (!mode || url.search) return reply('Unknown view',404);
  const bucket=env.APP_MONITOR_DATA, key=prefix+mode;
  const token=String(env.BIZ_CATALOG_GITHUB_TOKEN || env.REPOSITORY_PRIVACY_GITHUB_TOKEN || env.NOTES_GITHUB_ISSUES_TOKEN || '').trim();
  async function read(path, etag) {
    if (!token) throw Error('repository-credential');
    const res=await fetcher(root+path+'?ref=main',{redirect:'manual',headers:{
      Authorization:'Bearer '+token,'User-Agent':'French-Stories-Reader',
      Accept:'application/vnd.github.raw+json',...(etag?{'If-None-Match':etag}:{}),'X-GitHub-Api-Version':'2022-11-28'}});
    if (res.status!==200 && !(etag && res.status===304)) throw Error('repository-'+res.status);
    return res;
  }
  try {
    const cached=await bucket.head(key);
    if (!cached || Date.now()-cached.uploaded.getTime()>90000) {
      try {
        if (mode==='layout') {
          const files=['dashboard.template.html','map.js','explore.js','explore.css'];
          const [template,map,js,css]=await Promise.all(files.map(async file=>(await read(file)).text()));
          const layout=template.replace('/*ATLAS_JS*/',()=>map).replace('/*EXPLORE_JS*/',()=>js).replace('/*EXPLORE_CSS*/',()=>css);
          if (!layout.includes('__SNAPSHOT__') || layout.length>limits.layout) throw Error();
          await bucket.put(key,layout);
        } else {
          const isUpdate=mode==='update';
          const index=isUpdate?'UPDATE.md':'PROGRESS.md';
          const progress=await (await read(index)).text();
          const id=(isUpdate?/updates\/(\d{8}-\d{6}-\d{6})\/report\.html/:/snapshots\/(\d{8}-\d{6}-\d{6})\/dashboard\.html/).exec(progress)?.[1];
          if(!id) throw Error(mode+'-index');
          const dir=(isUpdate?'updates/':'snapshots/')+id+'/';
          const tag=cached?.customMetadata?.folder===id ? cached.customMetadata.etag : null;
          const res=await read(dir+(isUpdate?'report.html':'dashboard.html'),tag);
          if(res.status===200){
            if(Number(res.headers.get('content-length'))>limits[mode]) throw Error(mode+'-size');
            const bytes=await res.arrayBuffer();
            const head=new TextDecoder().decode(bytes.slice(0,isUpdate?2048:64));
            if(bytes.byteLength<1000 || bytes.byteLength>limits[mode] ||
                !head.startsWith('<!doctype html>') ||
                (isUpdate&&!head.includes('<title>French Stories · Community update</title>'))) throw Error(mode+'-format');
            const etag=res.headers.get('etag')||'';
            await bucket.put(key,bytes,{customMetadata:{etag,folder:id}});
          }
        }
      } catch (e) {
        if(!cached) return reply(/^(repository-(credential|[0-9]{3})|(snapshot|update)-(index|size|format))$/.test(e.message)?e.message:'storage-unavailable',503);
        headers['X-French-Stories-Backup']='1';
        headers['Access-Control-Expose-Headers']='X-French-Stories-Backup';
      }
    }
    const obj=await bucket.get(key);
    if(!obj || obj.size>limits[mode]) throw Error();
    return reply(obj.body,200);
  } catch {return reply('Private storage unavailable',503)}
}
