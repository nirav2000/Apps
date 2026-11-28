// Existing owner sign-in is the only authorization used by this client.
// Reports stay in memory; copying an aggregate report is an explicit action.
const URL='https://learning-analytics-api.nirav2000-github.workers.dev/v1/session-comparison';
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const field=t=>new Date(t).toISOString().slice(0,19);
const utc=s=>new Date(s+(s.length===16?':00Z':'Z')).toISOString();
export function defaultComparison(now=Date.now()){
 const cutoff=now-86400000,start=cutoff-1800000;
 return {baselineStart:field(start),baselineEnd:field(cutoff),since:field(cutoff),until:field(now),session:'first'};
}
export async function requestComparison({auth,learnerId,track,form,fetcher=fetch}){
 const user=auth?.currentUser;
 if(!user||typeof user.getIdToken!=='function')throw Error('Sign in to your existing Firebase account first.');
 const payload={appId:'next-french',learnerId,track,baselineStart:utc(form.baselineStart),baselineEnd:utc(form.baselineEnd),since:utc(form.since),until:utc(form.until),session:form.session};
 let response,data;
 for(let attempt=0;attempt<2;attempt++){
  // Reuse the existing Firebase identity. A rejected cached token is
  // refreshed once by the SDK; never silently change account or sign out.
  let token;
  try{token=await user.getIdToken(attempt===1)}catch{throw Error('Your existing Firebase session could not be refreshed. Reopen Next and sign in with your usual method only if prompted.')}
  if(auth.currentUser!==user)throw Error('The active account changed.');
  response=await fetcher(URL,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},credentials:'omit',cache:'no-store',redirect:'error',body:JSON.stringify(payload),signal:AbortSignal.timeout(45000)});
  data=await response.json();
  if(auth.currentUser!==user)throw Error('The active account changed.');
  if(response.status===401&&data.error==='owner_sign_in_required'&&attempt===0)continue;
  break;
 }
 if(!response.ok)throw Error(({owner_sign_in_required:'The analytics service rejected your existing Firebase session even after refresh. Your saved learning data has not been changed. Reopen Next and use your usual sign-in only if prompted.',auth_service_unavailable:'The analytics service cannot verify your sign-in because its authentication service is temporarily unavailable. You do not need to sign out.',auth_configuration_unavailable:'The analytics service authentication configuration is unavailable. Your app sign-in is unchanged.',invalid_comparison:'Check UTC dates: baseline 1–120 minutes, followed by a search within 31 days.',rate_limited:'Too many requests. Try again in a minute.',scan_limit:'Saved history exceeds the safe scan limit. No partial report was produced.',read_denied:'Firebase rejected the scoped read.'})[data.error]||'The cloud report is unavailable. No missing data has been treated as zero.');

 if(data.version!=='1.0.0'||data.appId!=='next-french'||data.learnerId!==learnerId||data.track!==track||!data.baseline||!Array.isArray(data.limitations))throw Error('Report scope did not match the request.');
 if(auth.currentUser!==user)throw Error('The active account changed.');
 return data;
}
export function comparisonMarkup({form=defaultComparison(),busy=false,report=null,error=''}={}){
 const input=(name,label)=>'<label>'+h(label)+'<input name="'+name+'" type="datetime-local" step="1" required value="'+h(form[name])+'"></label>';
 const val=x=>x==null?'Not measured':String(x);
 const nPct=(n,p)=>val(n)+(p==null?'':' ('+p+'%)');
 const metrics=[['Recorded exercises',s=>s.exercises],['Distinct French prompts',s=>s.distinctFrenchPrompts],['Exact repeat occurrences',s=>nPct(s.exactRepeatOccurrences,s.exactRepeatPercent)],['Similar multiword occurrences',s=>nPct(s.similarMultiwordOccurrences,s.similarMultiwordPercent)],['Meal/booking-related',s=>nPct(s.mealBookingRelated,s.mealBookingRelatedPercent)],['Scheduled assessment exercises',s=>s.activity?.assessment],['Extra adaptive exercises',s=>s.activity?.adaptive],['Supported repair exercises',s=>s.activity?.repair],['Adaptive insert plans',s=>s.adaptive?.plans],['Old-chapter inserts (recorded source)',s=>s.adaptive?.olderChapterPlans],['Mean words per sentence',s=>s.meanSentenceWords],['Independent translation',s=>s.independentTranslation?.attempts?nPct(s.independentTranslation.correct+'/'+s.independentTranslation.attempts,s.independentTranslation.percent):null],['Delayed translation',s=>s.delayedTranslation?.attempts?nPct(s.delayedTranslation.correct+'/'+s.delayedTranslation.attempts,s.delayedTranslation.percent):null],['Completed teaching steps',s=>s.progress?.teaching],['Protected steps completed',s=>s.progress?.protected],['Repairs completed',s=>s.progress?.repair],['Redundant steps bypassed',s=>s.progress?.bypass]];
 const table=report?'<p class="ft-small">Cloud report · '+h(report.track)+' · '+h(report.eligibleSessions)+' eligible session(s).</p>'+(report.next?'<p>Selected session began '+h(report.next.startedAt)+' UTC. Recorded span: '+h(report.next.recordedSpanMinutes)+' min. Compare the matched time windows below; a shorter session may contain fewer attempts.</p><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse"><thead><tr><th scope="col">Measure</th><th scope="col">Earlier</th><th scope="col">Next session</th></tr></thead><tbody>'+metrics.map(([label,fn])=>'<tr><th scope="row" style="text-align:left;padding:6px 4px">'+h(label)+'</th><td style="padding:6px 4px">'+h(val(fn(report.baseline)))+'</td><td style="padding:6px 4px">'+h(val(fn(report.next.matchedWindow)))+'</td></tr>').join('')+'</tbody></table></div>':'<p>No qualifying new session in this period. A missing session is not a zero score.</p>')+'<details><summary>Measurement notes</summary>'+report.limitations.map(x=>'<p class="ft-small">'+h(x)+'</p>').join('')+'</details><button type="button" data-act="analytics-copy">Copy aggregate report</button>':'';
 return '<section class="ft-card"><p class="ft-eyebrow">AUTHENTICATED CLOUD ANALYTICS</p><h2>Compare learning sessions</h2><p>Compare repetition, sentence variety, independent accuracy and new teaching. Reads your selected learner and course from Firebase; does not change any records. All dates are UTC.</p><form id="ft-analytics-compare">'+input('baselineStart','Earlier window starts (UTC)')+input('baselineEnd','Earlier window ends (UTC)')+input('since','Search for a new session after (UTC)')+input('until','Search until (UTC)')+'<label>Session<select name="session"><option value="first"'+(form.session==='first'?' selected':'')+'>First session</option><option value="latest"'+(form.session==='latest'?' selected':'')+'>Latest session</option></select></label><button type="submit" data-act="analytics-compare"'+(busy?' disabled':'')+'>'+(busy?'Reading cloud records…':'Compare sessions')+'</button></form>'+(error?'<p role="status">'+h(error)+'</p>':'')+table+'</section>';
}
