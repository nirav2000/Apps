// Only the two fixed read routes below may access the private R2 prefix.
const root = 'https://api.github.com/repos/nirav2000/Biz/contents/ideas/french-stories/';
const prefix = '_app-monitor/v2/private/french-stories/v1/';
const limits = {layout: 524288, snapshot: 40 * 1024 * 1024};

export async function frenchStories(request, env, cors, session, fetcher = fetch) {
  const headers = {...cors, 'Cache-Control':'private, no-store', 'Content-Type':'text/plain; charset=utf-8',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
  const reply=(text,status)=>new Response(text,{status,headers});
  if (!session?.ok) return reply('Unauthorized',401);
  if (session.record?.method !== 'passkey') return reply('Passkey required',403);
  if (request.method !== 'GET') return reply('Read only',405);
  const url = new URL(request.url);
  const mode = /^\/app-monitor\/french-stories\/(layout|snapshot)$/.exec(url.pathname)?.[1];
  if (!mode || url.search) return reply('Unknown view',404);
  const bucket=env.APP_MONITOR_DATA, key=prefix+mode;
  const token=String(env.BIZ_CATALOG_GITHUB_TOKEN || env.REPOSITORY_PRIVACY_GITHUB_TOKEN || env.NOTES_GITHUB_ISSUES_TOKEN || '').trim();
  async function read(path, accept='raw') {
    if (!token) throw Error();
    const res=await fetcher(root+path+'?ref=main',{redirect:'manual',headers:{
      Authorization:'Bearer '+token,'User-Agent':'French-Stories-Reader',
      Accept:'application/vnd.github.'+accept+'+json','X-GitHub-Api-Version':'2022-11-28'}});
    if (res.status!==200) throw Error();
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
          const progress=await (await read('PROGRESS.md')).text();
          const id=/snapshots\/(\d{8}-\d{6}-\d{6})\/dashboard\.html/.exec(progress)?.[1];
          if(!id) throw Error();
          const dir='snapshots/'+id+'/';
          const listing=await (await read(dir,'object')).json();
          const file=(listing.entries || listing).find(x=>x.name==='dashboard.html' && x.type==='file');
          if (!file || !/^[a-f0-9]{40}$/.test(file.sha) || file.size<1000 || file.size>limits.snapshot) throw Error();
          if(file.sha!==cached?.customMetadata?.sha){
            const res=await read(dir+'dashboard.html');
            const bytes=await res.arrayBuffer();
            if(bytes.byteLength!==file.size || !new TextDecoder().decode(bytes.slice(0,64)).startsWith('<!doctype html>')) throw Error();
            await bucket.put(key,bytes,{customMetadata:{sha:file.sha}});
          }
        }
      } catch {
        if(!cached) return reply('Private snapshot unavailable',503);
        headers['X-French-Stories-Backup']='1';
        headers['Access-Control-Expose-Headers']='X-French-Stories-Backup';
      }
    }
    const obj=await bucket.get(key);
    if(!obj || obj.size>limits[mode]) throw Error();
    return reply(obj.body,200);
  } catch {return reply('Private storage unavailable',503)}
}
