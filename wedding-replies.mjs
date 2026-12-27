import {grant} from './device-approval.mjs';
import {registeredApp} from './app-registry.mjs';

// Live, read-only projection for this dashboard. Never return a Google credential.
export async function weddingReplies(request,env,headers,google,fetcher=fetch){
 const send=(data,status=200)=>Response.json(data,{status,headers:{...headers,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 let stage='approval';
 const fail=status=>send({error:'Replies unavailable',stage},status);
 const url=new URL(request.url);
 if(request.method!=='GET'||url.search||url.pathname!=='/app-monitor/wedding-rsvp/replies')return fail(400);
 if(request.headers.get('Origin')!=='https://nirav2000.github.io')return fail(403);
 try{
  const access=await grant(request,env);
  if(!access)return fail(401);
  if(access.scope!=='wedding-rsvp')return fail(403);
  const app=await registeredApp(env.APP_MONITOR_DATA,'wedding-rsvp');
  if(!app?.enabled||app.revision!==access.revision||app.source!=='github'||!app.resources.includes('event.json')||app.url!=='https://nirav2000.github.io/WeddingRSVP/')return fail(403);
  stage='google';
  const token=await google(env);
  if(!token)return fail(503);
  const endpoint=new URL('https://firestore.googleapis.com/v1/projects/kk-syllabus/databases/(default)/documents/weddingReplies');
  endpoint.searchParams.set('pageSize','300');
  for(const key of ['names','attending','count','stay','dietary','received'])endpoint.searchParams.append('mask.fieldPaths',key);
  const rows=[];
  for(let page=0;page<30;page++){
   // The deployed compatibility date predates fetch_redirect_error. Never forward a bearer token.
   stage='firestore';
   const response=await fetcher(endpoint.href,{method:'GET',redirect:'manual',headers:{Authorization:'Bearer '+token}});
   if(!response.ok){stage='firestore-'+response.status;return fail(502)}
   stage='decode';
   const data=await response.json();
   for(const doc of data.documents||[]){
    const f=doc.fields;
    rows.push({names:f.names.stringValue,attending:f.attending.booleanValue,count:Number(f.count.integerValue),stay:f.stay.booleanValue,dietary:f.dietary.stringValue,received:f.received.timestampValue});
   }
   if(!data.nextPageToken){
    stage='recheck';
    const current=await grant(request,env);
    if(!current||current.scope!==access.scope||current.revision!==access.revision)return fail(401);
    return send({rows});
   }
   endpoint.searchParams.set('pageToken',data.nextPageToken);
  }
  return fail(503);
 }catch{return fail(503)}
}
