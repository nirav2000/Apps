// Accept verified administrator passkeys or the exact worksheet device scope.
const SOURCE='https://api.github.com/repos/nirav2000/Biz/contents/ideas/maths-coding-guides/private-data/guides.json?ref=main';
const MAX=1024*1024;
const safeHeaders=headers=>({...headers,'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
const json=(body,status,headers)=>Response.json(body,{status,headers:safeHeaders(headers)});
export async function mathsCodingGuides(request,env,headers,session,fetcher=fetch){
 if(!session?.ok)return json({error:'Authentication required'},401,headers);
 if(session.record?.method!=='passkey'&&!(session.record?.method==='device'&&session.record?.scope==='maths-coding-guides'))return json({error:'Worksheet approval required'},403,headers);
 if(request.method!=='GET')return json({error:'Method not allowed'},405,headers);
 const token=String(env.BIZ_CATALOG_GITHUB_TOKEN||'').trim();
 if(!token)return json({error:'Private content credential is not configured'},503,headers);
 try{
  const upstream=await fetcher(SOURCE,{method:'GET',redirect:'manual',headers:{Accept:'application/vnd.github.raw+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28','User-Agent':'apps-maths-coding-reader'}});
  if(!upstream.ok||Number(upstream.headers.get('Content-Length')||0)>MAX||!upstream.body)throw Error();
  const reader=upstream.body.getReader(),chunks=[];let size=0;
  for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();throw Error()}chunks.push(value)}
  const data=new Uint8Array(size);let offset=0;
  for(const part of chunks){data.set(part,offset);offset+=part.length}
  const decoded=JSON.parse(new TextDecoder().decode(data));
  if(decoded?.schema!==1||typeof decoded.version!=='string'||!Array.isArray(decoded.guides)||decoded.guides.length>50||typeof decoded.checklist!=='string')throw Error();
  for(const guide of decoded.guides){
   if(!/^[a-zA-Z0-9_-]+\.pdf$/.test(guide.filename)||typeof guide.pdf!=='string'||!guide.pdf.startsWith('JVBERi0')||!Array.isArray(guide.pages))throw Error();
   for(const page of guide.pages){
    if(typeof page.title!=='string'||typeof page.subtitle!=='string'||!Array.isArray(page.columns)||page.columns.length!==2)throw Error();
    for(const column of page.columns)if(!Array.isArray(column)||!column.every(b=>['heading','text','code'].includes(b.type)&&typeof b.text==='string'&&(!b.links||Array.isArray(b.links)&&b.links.every(l=>typeof l==='string'&&l.startsWith('https://')))))throw Error();
   }
  }
  return json(decoded,200,headers);
 }catch{return json({error:'Private guide collection unavailable'},503,headers)}
}
