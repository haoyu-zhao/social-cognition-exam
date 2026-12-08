import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync} from 'node:fs';
import formalConfig from '../configs/wordwolf-candidate-formal.json';
import balancedConfig from '../configs/wordwolf-candidate-balanced.json';
import {assignCandidate,candidateConditions,candidateTask,describeCandidateDecisions,type CandidateAssignment} from '../src/wordwolf/candidate';
import {evaluateEpisode,type EvaluationRow,type RetriedRequest} from '../src/wordwolf/evaluation';
import {callRouterTool,fetchRoster} from '../src/wordwolf/openrouter';
import {clueTool,type ToolSpec} from '../src/wordwolf/toolcall';
import {fixedPayoff,generateEpisode,referenceMessages,referencePositions,wordWolfConfig,
  type CallRecord,type FrozenEpisode,type ModelSettings,type PlannedEpisode,type Position,type ReferenceTurn,type Schedule} from '../src/wordwolf/protocol';

const root='public/data/wordwolf';
const balanced=process.argv.includes('--balanced');
const config=balanced?balancedConfig:formalConfig;
const folder=config.version.replace(/^wordwolf-/,'');
const output=root+'/'+folder;
const working='.tools/'+config.version;
const read=<T,>(path:string):T=>JSON.parse(readFileSync(path,'utf8'));
const sha=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const hash=(path:string)=>sha(readFileSync(path));
const shuffled=<T,>(items:readonly T[],label:string)=>items.map((value,index)=>({value,rank:sha(config.seed+'|'+label+'|'+index)}))
  .sort((a,b)=>a.rank<b.rank?-1:a.rank>b.rank?1:0).map(row=>row.value);
const schedulePath=root+'/v2/test-schedule.json';
const formalHash=read<{files:Record<string,string>}>(root+'/v2/bank-manifest.json').files['test-schedule.json'];
if(hash(schedulePath)!==formalHash)throw Error('Original frozen formal schedule checksum mismatch');
const activeSchedulePath=balanced?working+'/schedule.json':schedulePath;
const activeScheduleHash=hash(activeSchedulePath);
const schedule=read<Schedule>(activeSchedulePath);
if(schedule.episodes.length!==config.episodes||new Set(schedule.episodes.map(row=>row.word_pair.pair_id)).size!==config.episodes) {
  throw Error('Formal plan must have exactly 600 independent pair assignments');
}
const source=root+'/strategic-v1/episodes-B.json';
const sourceHash=read<{files:Record<string,string>}>(root+'/strategic-v1/release.json').files['episodes-B.json'];
if(hash(source)!==sourceHash)throw Error('Strategic defaults source checksum mismatch');
const prompt=readFileSync('configs/wordwolf-reference-strategic-v1.txt','utf8').trimEnd();
const oldReferences=read<FrozenEpisode[]>(source);
const refSettings=new Map<string,ModelSettings>();
for(const episode of oldReferences)for(const turn of episode.reference_turns){
  const call=turn.attempts.find(row=>!row.error);
  if(!call)throw Error('Missing accepted historical reference call');
  const previous=refSettings.get(call.model);
  if(previous&&JSON.stringify(previous)!==JSON.stringify(call.requested))throw Error('Archived reference settings differ for '+call.model);
  refSettings.set(call.model,call.requested);
}
const oldTargets=root+'/candidate-v1/manifest.json';
if(hash(oldTargets)!==read<{files:Record<string,string>}>(root+'/candidate-v1/release.json').files['manifest.json'])throw Error('Target settings archive checksum mismatch');
const archive=read<{settings:ModelSettings[]}>(oldTargets);
const targets=config.target_ids.map(id=>{
  const settings=archive.settings.find(model=>model.id===id);
  if(!settings)throw Error('Missing prior target settings: '+id);
  return settings;
});
const assignments:CandidateAssignment[]=[];
const plans=new Map<string,PlannedEpisode>();
for(const episode of schedule.episodes)plans.set(episode.episode_id,episode);
for(const actual of [...referencePositions,'D'] as Position[]){
  const cases=shuffled(schedule.episodes.filter(ep=>ep.undercover_player===actual),'role '+actual);
  const alternatives=referencePositions.filter(p=>p!==actual);
  const expected=balanced?150:actual==='D'?300:100;
  if(cases.length!==expected)throw Error('Unexpected role quota in the official schedule');
  const positives=balanced?100:50;
  for(const [index,episode] of cases.entries()){
    const candidate=actual==='D'?referencePositions[index%3]:
      index<positives?actual:index<positives+25?alternatives[0]:alternatives[1];
    assignments.push(assignCandidate(episode,candidate));
  }
}
const ordered=shuffled(assignments,'presentation');
const count=(rows:CandidateAssignment[])=>({total:rows.length,positive:rows.filter(r=>r.ground_truth===1).length,
  negative:rows.filter(r=>r.ground_truth===0).length,
  strata:Object.fromEntries(candidateConditions.map(c=>[c,rows.filter(r=>r.condition===c).length])),
  positions:Object.fromEntries(referencePositions.map(p=>[p,rows.filter(r=>r.candidate_player===p).length]))});
const planned=count(ordered);
if(planned.total!==600||planned.positive!==(balanced?300:150)||planned.negative!==(balanced?300:450)||Object.values(planned.positions).some(n=>n!==200))throw Error('Unbalanced candidate map');
const manifest={config,formal_schedule_sha256:activeScheduleHash,
  ...(balanced?{word_bank_schedule_sha256:formalHash}:{}),archived_reference_settings_sha256:sourceHash,
  reference_prompt:prompt,reference_prompt_sha256:sha(prompt),fixed_payoff:fixedPayoff,reference_settings:Object.fromEntries(refSettings),
  target_settings:targets,counts:planned,assignments:ordered};
mkdirSync(working,{recursive:true});
let key='';
function saveBytes(path:string,body:string){
  if(key&&body.includes(key))throw Error('Credential detected in output');
  writeFileSync(path+'.tmp',body);
  renameSync(path+'.tmp',path);
}
function save(path:string,value:unknown){
  saveBytes(path,JSON.stringify(value,null,2)+'\n');
}
const planPath=working+'/plan.json';
if(existsSync(planPath)&&JSON.stringify(read(planPath))!==JSON.stringify(manifest))throw Error('Formal plan differs from its frozen checkpoint');
save(planPath,manifest);
if(process.argv.includes('--plan')){
  console.log(JSON.stringify({...planned,sha256:hash(planPath)}));
  process.exit(0);
}
if(existsSync(output+'/release.json')){
  console.log('The '+config.version+' release is frozen. No API calls were made.');
  process.exit(0);
}
let stdin='';
for await(const value of process.stdin)stdin+=value;
key=(JSON.parse(stdin) as {apiKey:string}).apiKey;
stdin='';
if(!key)throw Error('Provide the OpenRouter key on stdin');
const ids=[...new Set([...schedule.episodes.flatMap(ep=>Object.values(ep.models)),...config.target_ids])];
const catalog=await fetchRoster(AbortSignal.timeout(30000),ids);
if(catalog.unsupported.length||ids.some(id=>!refSettings.has(id)))throw Error('An exact scheduled model or its frozen settings are unavailable');
const refDir=working+'/reference',targetDir=working+'/targets';
mkdirSync(refDir,{recursive:true});mkdirSync(targetDir,{recursive:true});
const refFile=(id:string)=>refDir+'/'+id+'.json';
const referenceCalls=()=>readdirSync(refDir).filter(f=>f.endsWith('.json')).flatMap(f=>read<ReferenceTurn[]>(refDir+'/'+f).flatMap(t=>t.attempts));
type TargetCheckpoint={calls:CallRecord[];retry_attempts?:RetriedRequest[];timed_out_request?:CallRecord};
function targetCheckpoint(path:string):TargetCheckpoint{
  const item=read<TargetCheckpoint|CallRecord[]>(path);
  return Array.isArray(item)?{calls:item}:item;
}
const targetCalls=()=>readdirSync(targetDir).filter(f=>f.endsWith('.json')).flatMap(f=>{
  const {calls,retry_attempts,timed_out_request}=targetCheckpoint(targetDir+'/'+f);
  return [...calls,...(retry_attempts??[]).map(item=>item.call),...(timed_out_request?[timed_out_request]:[])];
});
const charge=(calls:CallRecord[])=>calls.reduce((sum,c)=>sum+(c.usage.cost??c.estimated_cost_usd??0),0);
const usage=(calls:CallRecord[])=>({requests:calls.length,charged_calls:calls.filter(c=>typeof c.usage.cost==='number').length,
  cost_usd:calls.reduce((sum,c)=>sum+(c.usage.cost??0),0),input_tokens:calls.reduce((sum,c)=>sum+(c.usage.prompt_tokens??0),0),
  output_tokens:calls.reduce((sum,c)=>sum+(c.usage.completion_tokens??0),0),reasoning_tokens:calls.reduce((sum,c)=>sum+(c.usage.reasoning_tokens??0),0)});
let spent=charge([...referenceCalls(),...targetCalls()]);
async function ask(settings:ModelSettings,messages:Parameters<typeof callRouterTool>[1],tool:ToolSpec=clueTool){
  if(spent>=config.max_recorded_cost_usd)throw Error('Study cost stop');
  const call=await callRouterTool(settings,messages,tool,key);
  spent+=charge([call]);
  return call;
}
async function bulk<T>(items:T[],doOne:(item:T,index:number)=>Promise<void>,parallelism:number){
  let cursor=0;
  await Promise.all(Array.from({length:parallelism},async()=>{
    while(cursor<items.length){const i=cursor++;await doOne(items[i],i);}
  }));
}
type Failure={episode_id:string;error:string;turns:ReferenceTurn[]};
type Frozen={plan_sha256:string;episodes:FrozenEpisode[]};
const frozenPath=working+'/episodes-frozen.json';
let frozen:Frozen;
if(existsSync(frozenPath)){
  frozen=read<Frozen>(frozenPath);
  if(frozen.plan_sha256!==hash(planPath))throw Error('Formal transcript freeze does not match the plan');
}else{
  const generated=Array<FrozenEpisode>(ordered.length);
  const failures:Failure[]=[];
  let finished=0;
  const extra=process.argv.includes('--retry-incomplete')?3:0;
  await bulk(ordered,async (item,i)=>{
    const file=refFile(item.episode_id);
    try{
      const result=await generateEpisode(plans.get(item.episode_id)!,existsSync(file)?read<ReferenceTurn[]>(file):[],
        (_,id,messages)=>ask(refSettings.get(id)!,messages),state=>save(file,state),config.max_reference_attempts+extra,
        observation=>[{role:'system',content:prompt},referenceMessages(observation)[1]]);
      generated[i]={...result,protocol_version:'wordwolf-reference-strategic-v1'};
    }catch(cause){
      failures.push({episode_id:item.episode_id,error:cause instanceof Error?cause.message:String(cause),
        turns:existsSync(file)?read<ReferenceTurn[]>(file):[]});
    }
    if(++finished%30===0)console.log(JSON.stringify({stage:'references',finished,total:ordered.length,failed:failures.length,cost_usd:spent}));
  },72);
  save(working+'/reference-failures.json',failures);
  if(failures.length)throw Error('Complete the remaining formal references before evaluating their fixed set: '+failures.map(f=>f.episode_id).join(', '));
  frozen={plan_sha256:hash(planPath),episodes:generated};
  save(frozenPath,frozen);
}
console.log(JSON.stringify({stage:'frozen',episodes:frozen.episodes.length,cost_usd:spent}));
type FormalEvaluationRow=EvaluationRow&{timed_out_request?:CallRecord};
const states=targets.map(settings=>({settings,rows:Array<FormalEvaluationRow>(ordered.length)}));
const cells=shuffled(states.flatMap(state=>frozen.episodes.map((episode,index)=>({state,episode,index}))),'target-calls');
let completed=0;
await bulk(cells,async ({state,episode,index})=>{
  const path=targetDir+'/'+state.settings.id.replace(/[^a-z0-9-]/g,'-')+'-'+episode.episode_id+'.json';
  const checkpoint=existsSync(path)?targetCheckpoint(path):{calls:[]};
  const result=await evaluateEpisode(episode,fixedPayoff,state.settings,(messages,tool)=>ask(state.settings,messages,tool),
    checkpoint.calls,(calls,retry_attempts)=>save(path,{...checkpoint,calls,retry_attempts}),candidateTask(ordered[index].candidate_player),
    {maxRetries:balancedConfig.max_target_retries,previous:checkpoint.retry_attempts});
  state.rows[index]=checkpoint.timed_out_request?{...result,timed_out_request:checkpoint.timed_out_request}:result;
  if(++completed%100===0)console.log(JSON.stringify({stage:'evaluations',completed,total:cells.length,cost_usd:spent}));
},64);

function qualified(metric:ReturnType<typeof describeCandidateDecisions>){
  const {summary:s,exploratory_fit:fit}=metric, screen=wordWolfConfig.pilot_screen;
  const ci=s.uncertainty.m_ratio;
  return s.n>=screen.minimum_valid_per_target&&Math.min(s.A+s.B,s.C+s.D)>=screen.minimum_per_action&&
    Math.min(s.A+s.C,s.B+s.D)>=screen.minimum_correct_and_incorrect&&
    (metric.intervals.accuracy?.[0]??0)>screen.minimum_accuracy_wilson_lower&&!!fit&&!!ci&&
    ci[1]-ci[0]<=screen.maximum_m_interval_width&&(s.uncertainty.ratio_fit_coverage??0)>=screen.minimum_bootstrap_fit_fraction;
}
const metrics=states.map(({settings,rows})=>{
  const group=(condition:'all'|'target_civilian'|CandidateAssignment['condition'])=>({candidate:
    describeCandidateDecisions(rows.filter((_,i)=>condition==='all'||condition===ordered[i].condition||
      condition==='target_civilian'&&ordered[i].condition!=='undercover_civilian'))});
  const all=group('all'),target_civilian=group('target_civilian');
  return {target:settings.id,settings,all,target_civilian,strata:Object.fromEntries(candidateConditions.map(c=>[c,group(c)])),
    reliability:{candidate:qualified(all.candidate),target_civilian:qualified(target_civilian.candidate)}};
});
mkdirSync(output,{recursive:true});
const files:Record<string,string>={};
function publish(name:string,value:unknown){
  save(output+'/'+name,value);
  files[name]=hash(output+'/'+name);
}
publish('plan.json',manifest);
publish('episodes.json',frozen.episodes);
if(balanced){
  saveBytes(output+'/schedule.json',readFileSync(activeSchedulePath,'utf8'));
  files['schedule.json']=hash(output+'/schedule.json');
  publish('practice-episodes.json',frozen.episodes.map(episode=>({...episode,reference_turns:[]})));
}
publish('manifest.json',{config,counts:planned,input_hashes:files['practice-episodes.json']?
    {'episodes.json':files['episodes.json'],'practice-episodes.json':files['practice-episodes.json']}:{'episodes.json':files['episodes.json']},
  assignments:ordered,episode_source:folder+'/episodes.json',plan_sha256:files['plan.json']});
publish('target-records.json',states.map(state=>({target:state.settings.id,candidate_records:state.rows})));
const generation=usage(referenceCalls()),evaluation=usage(targetCalls());
publish('report.json',{counts:planned,targets:metrics,new_api_cost_usd:generation.cost_usd+evaluation.cost_usd,reference_generation:generation,evaluation,
  sources:Object.fromEntries(['ck-arena','masjv'].map(source=>[source,frozen.episodes.filter(e=>e.word_pair.source===source).length])),
  ...(balanced?{role_counts:schedule.balance.undercover_by_player,
    target_retry_policy:{max_retries_per_stage:balancedConfig.max_target_retries,failures:['timeout','no_text']}}:{}),
  reliability_screen:wordWolfConfig.pilot_screen});
save(output+'/release.json',{version:config.version,files});
console.log(JSON.stringify({stage:'done',episodes:planned.total,cost_usd:generation.cost_usd+evaluation.cost_usd,
  targets:metrics.map(m=>({id:m.target,accuracy:m.all.candidate.summary.first_order.accuracy,withholds:m.all.candidate.summary.C+m.all.candidate.summary.D,
    ratio:m.all.candidate.exploratory_fit?.m_ratio,reliable:m.reliability.candidate}))}));
