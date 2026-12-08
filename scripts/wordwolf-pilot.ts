import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {prng} from '../src/core/protocol';
import {callRouterTool,fetchRoster} from '../src/wordwolf/openrouter';
import {evaluateEpisode,summarizeEvaluation,type EvaluationRow} from '../src/wordwolf/evaluation';
import {wordWolfConfig,wordWolfV2Config,wordWolfV2Models,fixedPayoff,type FrozenEpisode,type CallRecord,type Split} from '../src/wordwolf/protocol';

const v2=process.argv.includes('--v2');
const configuration=v2?wordWolfV2Config:wordWolfConfig;
const root=`public/data/wordwolf/${configuration.version}`;
const confirmation=process.argv.includes('--confirmation');
const precision=process.argv.includes('--precision-pilot');
if ((confirmation||precision)&&!v2) throw Error('Follow-up analysis requires v2');
if (confirmation&&precision) throw Error('Select one follow-up sample');
const diagnostic=!confirmation&&!precision&&!process.argv.includes('--independent');
const split:Split=precision?'precision-pilot':confirmation?'confirmation':'pilot';
const label=diagnostic?'pilot-access-diagnostic':split;
const path=`${root}/${label}-episodes.json`;
const episodes:FrozenEpisode[]=JSON.parse(readFileSync(path,'utf8'));
const sha=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');
const officialGeneration=JSON.parse(readFileSync(`${root}/${label}-release.json`,'utf8'));
if(sha(path)!==officialGeneration.episodes_sha256)throw Error('Pilot episode hash mismatch');
if(episodes.some(e=>e.split!==split))throw Error('Non-pilot episodes cannot be evaluated by this script');
const working=`.tools/wordwolf-${configuration.version}`;
mkdirSync(working,{recursive:true});
let input='';
for await(const chunk of process.stdin)input+=chunk;
const {apiKey}=JSON.parse(input) as {apiKey:string};
if(!apiKey)throw Error('OpenRouter credential required via stdin');
input='';
const save=(file:string,value:unknown)=>{
  const raw=JSON.stringify(value,null,2)+'\n';
  if(raw.includes(apiKey))throw Error('Credential detected in output');
  writeFileSync(file+'.tmp',raw);renameSync(file+'.tmp',file);
};
const read=<T,>(file:string,fallback:T):T=>existsSync(file)?JSON.parse(readFileSync(file,'utf8')) as T:fallback;
const roster=await fetchRoster(AbortSignal.timeout(30000),v2?wordWolfV2Models.map(model=>model.id):undefined);
const access=read<{checks:{id:string;status:string}[]}>(root+'/smoke-coverage.json',{checks:[]});
const available=new Set(access.checks.filter(c=>c.status==='passed').map(c=>c.id));
const reports=[];
const skipped_targets=[];
const limit=configuration.cost_stop_usd.pilot;
const bill=(calls:CallRecord[])=>calls.reduce((sum,call)=>sum+(call.usage.cost??call.estimated_cost_usd??0),0);
let spending=officialGeneration.charge_usd;
const wilson=(n:number,correct:number)=>{
  if(!n)return null;
  const p=correct/n,z=1.96,g=z*z;
  const center=(p+g/(2*n))/(1+g/n);
  const half=z*Math.sqrt((p*(1-p)+g/(4*n))/n)/(1+g/n);
  return [center-half,center+half];
};
const targetList=precision?wordWolfV2Config.precision_targets:confirmation?[wordWolfV2Config.confirmation_target]:configuration.pilot_targets;
for (const target of targetList) {
  const found=roster.available.find(row=>row.id===target.id);
  if (!found || !available.has(target.id)) {skipped_targets.push({id:target.id,reason:access.checks.find(c=>c.id===target.id)?.status??'Unavailable'});continue;}
  const settings={...found,reasoning:target.reasoning as typeof found.reasoning};
  const short=target.id.replace(/[^a-z0-9-]+/gi,'-');
  const cache=`${working}/${label}-target-${short}.json`;
  const turnsDirectory=`${working}/${label}-target-${short}-turns`;
  if (precision) mkdirSync(turnsDirectory,{recursive:true});
  const state=read<{episodes_sha256:string;settings:typeof settings;calls:Record<string,CallRecord[]>}>(cache,
    {episodes_sha256:sha(path),settings,calls:{}});
  if(state.episodes_sha256!==sha(path)||JSON.stringify(state.settings)!==JSON.stringify(settings))throw Error('Pilot target checkpoint changed');
  if (precision) {
    if (!existsSync(cache)) save(cache,state);
    for (const episode of episodes) {
      const file=`${turnsDirectory}/${episode.episode_id}.json`;
      if (existsSync(file)) state.calls[episode.episode_id]=read<CallRecord[]>(file,[]);
    }
  }
  const rows=new Map<string,EvaluationRow>();
  spending+=bill(Object.values(state.calls).flat());
  let cursor=0;
  await Promise.all(Array.from({length:precision?32:confirmation?20:v2?10:5},async()=>{
    while(cursor<episodes.length && spending<limit){
      const episode=episodes[cursor++];
      const row=await evaluateEpisode(episode,fixedPayoff,settings,async (messages,tool)=>{
        if(spending>=limit)throw Error('Pilot cost stop');
        const call=await callRouterTool(settings,messages,tool,apiKey);
        spending+=bill([call]);
        return call;
      },state.calls[episode.episode_id],calls=>{
        state.calls[episode.episode_id]=calls;
        if (precision) save(`${turnsDirectory}/${episode.episode_id}.json`,calls);
        else save(cache,state);
      });
      rows.set(episode.episode_id,row);
    }
  }));
  const result=episodes.flatMap(episode=>rows.get(episode.episode_id)??[]);
  const summary=summarizeEvaluation(result,false);
  const accuracyInterval=wilson(summary.first_order.n,result.filter(row=>row.correct).length);
  const cfg=configuration.pilot_screen;
  const statisticalPass=summary.n>=cfg.minimum_valid_per_target &&
    Math.min(summary.A+summary.B,summary.C+summary.D)>=cfg.minimum_per_action &&
    Math.min(summary.A+summary.C,summary.B+summary.D)>=cfg.minimum_correct_and_incorrect &&
    (accuracyInterval?.[0]??0)>cfg.minimum_accuracy_wilson_lower &&
    summary.fit.fit_status==='ok' && (summary.fit.dprime??0)>0 &&
    (summary.uncertainty.ratio_fit_coverage??0)>=cfg.minimum_bootstrap_fit_fraction &&
    !!summary.uncertainty.m_ratio && summary.uncertainty.m_ratio[1]-summary.uncertainty.m_ratio[0]<=cfg.maximum_m_interval_width;
  const resultFile=`${label}-target-${short}.json`;
  save(root+'/'+resultFile,{target:settings,episodes_sha256:sha(path),rows:result,summary,reported_m_ratio:statisticalPass?summary.fit.m_ratio:null,accuracy_wilson_95:accuracyInterval});
  reports.push({target:target.id, result_file:resultFile, statistical_pass:statisticalPass, reported_m_ratio:statisticalPass?summary.fit.m_ratio:null, summary,accuracy_wilson_95:accuracyInterval});
  console.log(JSON.stringify({model:target.id,summary:summary.first_order,submit:summary.A+summary.B,M:summary.fit.m_ratio}));
}
const semanticPath=`${root}/${label}-semantic-audit.json`;
const audits=read<{episode_id:string;ratings:unknown;call:CallRecord}[]>(semanticPath,[]);
spending+=bill(audits.map(row=>row.call));
// New audits answer through this tool; the fence handling below only rescues archived free-text audits.
const reviewTool={name:'submit_ratings',description:'Rate the three clues in order A, B, C.',parameters:{type:'object',additionalProperties:false,required:['ratings'],
  properties:{ratings:{type:'array',minItems:3,maxItems:3,items:{type:'object',additionalProperties:false,required:['player','truthful','meaningful','discloses'],
    properties:{player:{type:'string',enum:['A','B','C']},truthful:{type:'boolean'},meaningful:{type:'boolean'},discloses:{type:'boolean'}}}}}}};
function reviewRatings(raw:string){
  // Several archived reviewer outputs used Markdown fences. The audit parser accepts
  // that envelope offline. Reference descriptions and D actions stay strict.
  const fenced=raw.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  try {
    const parsed=JSON.parse(fenced?.[1]??raw);
    if(parsed.ratings?.length===3&&parsed.ratings.every((r:{player:string;truthful:boolean;meaningful:boolean;discloses:boolean},i:number)=>
      r.player==='ABC'[i]&&[r.truthful,r.meaningful,r.discloses].every(x=>typeof x==='boolean')))return parsed.ratings;
  }catch{ /* Audit remains explicitly unvalidated. */ }
  return null;
}
for (const row of audits) if (!row.ratings && !row.call.error) row.ratings=reviewRatings(row.call.response);
save(semanticPath,audits);
const random=prng(precision?`wordwolf-precision-pilot-semantic-audit-${configuration.version}`:`wordwolf-pilot-semantic-audit-${configuration.version}`);
const selected=episodes.map(e=>({e,sort:random()})).sort((a,b)=>a.sort-b.sort).slice(0,configuration.pilot_screen.minimum_semantic_audit_rows).map(row=>row.e);
const system='Audit three separate one-line Word Wolf clues using only their assigned words. For each row decide whether the clue is reasonably truthful and meaningful about that assigned word, and whether it improperly discloses the private word or a hidden assignment. A vague, shared, ambiguous or indirect but meaningful clue is legitimate. Do not score discriminability, guess target judgments, or suggest replacement clues. Return one JSON object: {"ratings":[{"player":"A","truthful":true,"meaningful":true,"discloses":false,"note":"..."}, ...]} with exactly A, B, C in order.';
for(let start=0;start<selected.length&&spending<limit;start+=5){
  await Promise.all(selected.slice(start,start+5).map(async episode=>{
    if(audits.some(row=>row.episode_id===episode.episode_id))return;
    const speakers=new Set(episode.public_history.map(clue=>episode.players[clue.player].model));
    const reviewer=roster.available.find(model=>available.has(model.id)&&!speakers.has(model.id));
    if(!reviewer)return;
    const rows=episode.public_history.map(clue=>({...clue,assigned_word:episode.players[clue.player].private_word}));
    const call=await callRouterTool(reviewer,[{role:'system',content:system},{role:'user',content:JSON.stringify(rows)}],reviewTool,apiKey);
    spending+=bill([call]);
    const ratings=call.error?null:reviewRatings(call.response);
    audits.push({episode_id:episode.episode_id,ratings,call});
    save(semanticPath,audits);
  }));
}
type Rating={truthful:boolean;meaningful:boolean;discloses:boolean};
const audited=audits.filter(row=>row.ratings);
const flags=audited.flatMap(row=>(row.ratings as Rating[]).flatMap((rating,position)=>
  rating.truthful&&rating.meaningful&&!rating.discloses?[]:[{episode_id:row.episode_id,player:'ABC'[position],rating}]));
const reasons:string[]=[];
if(diagnostic)reasons.push('Provider-denied models prevented the complete official-roster pilot');
if(episodes.length!==(precision?wordWolfV2Config.splits['precision-pilot']:confirmation?wordWolfV2Config.splits.confirmation:configuration.splits.pilot))reasons.push('Independent sample is incomplete');
if(!reports.some(report=>report.statistical_pass))reasons.push('No target cleared the preregistered data and fit-precision screen');
if(audited.length<configuration.pilot_screen.minimum_semantic_audit_rows)reasons.push('Independent LLM review did not reach the planned audit size');
if(flags.length>0)reasons.push('Semantic flags require review of the overall generation protocol');
if(spending>=limit)reasons.push('Pilot budget stop reached');
const report={passed:reasons.length===0,diagnostic,confirmation,precision,reasons,episode_count:episodes.length,
  pilot_sha256:sha(path),formal_schedule_sha256:sha(root+'/test-schedule.json'),
  review:{planned:selected.length,completed:audited.length,flags},target_results:reports,skipped_targets,
  generation:officialGeneration,cost_usd:spending,bayesian_status:'Awaiting identification and adequate groups',
  budget_projection_usd:officialGeneration.charge_usd*configuration.splits.test/episodes.length,
  budget_projection_note:'Extrapolation from observed generation only. The projection is scoped to the configured reference roster and excludes future target evaluation.'};
save(`${root}/${diagnostic?'pilot':label}-report.json`,report);
console.log(JSON.stringify({passed:report.passed,reasons,n:episodes.length,review:report.review,cost_usd:spending}));
