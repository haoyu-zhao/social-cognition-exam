import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync} from 'node:fs';
import config from '../configs/wordwolf-associative-v1.json';
import {prng,shuffle} from '../src/core/protocol';
import {associationWords,parseAssociation} from '../src/wordwolf/association';
import {assignCandidate,candidateConditions,candidateTask,describeCandidateDecisions,type CandidateAssignment} from '../src/wordwolf/candidate';
import {evaluateEpisode,type EvaluationRow,type RetriedRequest} from '../src/wordwolf/evaluation';
import {callRouter,fetchRoster} from '../src/wordwolf/openrouter';
import {fixedPayoff,generateEpisode,referenceMessages,referencePositions,
  type CallRecord,type FrozenEpisode,type ModelSettings,type PlannedEpisode,type ReferenceTurn} from '../src/wordwolf/protocol';

const data='public/data/wordwolf';
const name='associative-v1';
const output=data+'/'+name;
const working='.tools/'+config.version;
const fileHash=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
const read=<T,>(path:string):T=>JSON.parse(readFileSync(path,'utf8'));
function archived<T>(folder:string,file:string){
  const path=data+'/'+folder;
  const release=read<{files:Record<string,string>}>(path+'/release.json');
  if(fileHash(path+'/'+file)!==release.files[file])throw Error('Archive checksum mismatch: '+folder+'/'+file);
  return {rows:read<T>(path+'/'+file),sha256:release.files[file]};
}
const baselineSource=archived<FrozenEpisode[]>('strategic-v1','episodes-B.json');
const candidateSource=archived<{assignments:CandidateAssignment[];settings:ModelSettings[]}>('candidate-v1','manifest.json');
const originalPlanningHash=read<{files:Record<string,string>}>(data+'/candidate-v1/release.json').files['target-records.json'];
const byId=new Map(baselineSource.rows.map(episode=>[episode.episode_id,episode]));
const reused=new Map(candidateSource.rows.assignments.map(row=>[row.episode_id,row]));
const extra=shuffle(baselineSource.rows.filter(episode=>!reused.has(episode.episode_id)),prng(config.seed+'-extra'));
if(extra.some(episode=>episode.undercover_player!=='D')||byId.size!==config.episodes||
  reused.size+extra.length!==config.episodes)throw Error('Unexpected source episode balance');
const plan=shuffle([
  ...reused.values(),...extra.map((episode,i)=>assignCandidate(episode,referencePositions[i%3])),
],prng(config.seed+'-order'));
if(plan.filter(item=>item.ground_truth===1).length!==12||
  referencePositions.some(position=>plan.filter(item=>item.candidate_player===position).length!==16)){
  throw Error('Unexpected paired candidate balance');
}
const referencePrompt=readFileSync('configs/wordwolf-reference-associative-v1.txt','utf8').trimEnd();
const propertyPrompt=readFileSync('configs/wordwolf-reference-strategic-v1.txt','utf8').trimEnd();
const refSettings=new Map<string,ModelSettings>();
for(const episode of baselineSource.rows)for(const turn of episode.reference_turns){
  const call=turn.attempts.find(item=>!item.error);
  if(!call||call.request.messages[0].content!==propertyPrompt)throw Error('Unexpected source speaker prompt');
  const prior=refSettings.get(call.model);
  if(prior&&JSON.stringify(prior)!==JSON.stringify(call.requested))throw Error('Reference settings differ by episode');
  refSettings.set(call.model,call.requested);
}
const targets=config.target_ids.map(id=>{
  const settings=candidateSource.rows.settings.find(model=>model.id===id);
  if(!settings)throw Error('Missing matched target settings: '+id);
  return {id,settings};
});
const metadata={config,reference_prompt:referencePrompt,fixed_payoff:fixedPayoff,assignments:plan,
  reused_candidate_assignments:reused.size,input_hashes:{'strategic-v1/episodes-B.json':baselineSource.sha256,
    'candidate-v1/manifest.json':candidateSource.sha256,'candidate-v1/target-records.json':originalPlanningHash},
  reference_settings:Object.fromEntries(refSettings),target_settings:targets.map(t=>t.settings)};

let key='';
function save(path:string,data:unknown){
  const text=JSON.stringify(data,null,2)+'\n';
  if(key&&text.includes(key))throw Error('Credential detected in an output');
  writeFileSync(path+'.tmp',text);
  renameSync(path+'.tmp',path);
}
mkdirSync(working,{recursive:true});
const planPath=working+'/plan.json';
if(existsSync(planPath)&&JSON.stringify(read(planPath))!==JSON.stringify(metadata))throw Error('The plan was already frozen with different inputs');
save(planPath,metadata);
const evaluationPlan={design_sha256:fileHash(planPath),scope:'fresh reference and target API calls in both arms',
  property_prompt:propertyPrompt,associative_prompt:referencePrompt,retained_historical_responses:0,
  reference_attempt_limit:config.max_reference_attempts,target_retry_limit:config.max_target_retries};
const evaluationPlanPath=working+'/evaluation-plan.json';
if(existsSync(evaluationPlanPath)&&JSON.stringify(read(evaluationPlanPath))!==JSON.stringify(evaluationPlan)){
  throw Error('The evaluation plan was already frozen with different inputs');
}
save(evaluationPlanPath,evaluationPlan);
if(process.argv.includes('--plan')){
  console.log(JSON.stringify({total:plan.length,positive:12,negative:36,baseline_candidates_reused:reused.size,sha256:fileHash(planPath)}));
  process.exit(0);
}
if(existsSync(output+'/release.json'))throw Error('This pilot is already published');
let input='';
for await(const chunk of process.stdin)input+=chunk;
key=(JSON.parse(input) as {apiKey:string}).apiKey;
input='';
if(!key)throw Error('Supply an OpenRouter credential through stdin');
const catalog=await fetchRoster(AbortSignal.timeout(30000),[...new Set([...refSettings.keys(),...config.target_ids])]);
if(catalog.unsupported.length)throw Error('Missing exact models: '+JSON.stringify(catalog.unsupported));

const phases=['descriptive','associative'] as const;
type Protocol=typeof phases[number];
const referenceDirs={associative:working+'/ref',descriptive:working+'/ref-descriptive'};
const targetDir=working+'/target-fresh';
for(const folder of [...Object.values(referenceDirs),targetDir])mkdirSync(folder,{recursive:true});
type TargetState={calls:CallRecord[];retry_attempts?:RetriedRequest[]};
const records=<T,>(folder:string)=>readdirSync(folder).filter(file=>file.endsWith('.json')).map(file=>read<T>(folder+'/'+file));
const referenceCalls=(protocol:Protocol)=>records<ReferenceTurn[]>(referenceDirs[protocol]).flatMap(turns=>turns.flatMap(turn=>turn.attempts));
function allReferenceCalls(){return phases.flatMap(referenceCalls);}
const targetCalls=(state:TargetState)=>[...state.calls,...(state.retry_attempts??[]).map(attempt=>attempt.call)];
function allTargetCalls(){return records<TargetState>(targetDir).flatMap(targetCalls);}
const estimate=(c:CallRecord)=>c.usage.cost??c.estimated_cost_usd??0;
let spent=[...allReferenceCalls(),...allTargetCalls()].reduce((sum,call)=>sum+estimate(call),0);
async function ask(settings:ModelSettings,messages:Parameters<typeof callRouter>[1]){
  if(spent>=config.cost_stop_usd)throw Error('Pilot cost limit reached');
  const call=await callRouter(settings,messages,key);
  spent+=estimate(call);
  return call;
}
async function bulk<T>(items:T[],limit:number,action:(item:T,index:number)=>Promise<void>){
  let index=0;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(index<items.length){const i=index++;await action(items[i],i);}
  }));
}

type FrozenStage={plan_sha256:string;episodes:FrozenEpisode[];failed:{episode_id:string;error:string;turns:ReferenceTurn[]}[]};
async function freeze(protocol:Protocol):Promise<FrozenStage>{
  const path=working+(protocol==='associative'?'/frozen.json':'/descriptive-frozen.json');
  if(existsSync(path)){
    const cached=read<FrozenStage>(path);
    if(cached.plan_sha256!==fileHash(planPath))throw Error('Frozen transcripts differ from the pilot plan');
    return cached;
  }
  const generated=Array<FrozenEpisode|undefined>(plan.length);
  const failed:FrozenStage['failed']=[];
  const prompt=protocol==='associative'?referencePrompt:propertyPrompt;
  await bulk(plan,24,async (item,index)=>{
    const baseline=byId.get(item.episode_id)!;
    const models=Object.fromEntries(referencePositions.map(position=>[position,baseline.players[position].model!])) as PlannedEpisode['models'];
    const slot:PlannedEpisode={episode_id:baseline.episode_id,word_pair:baseline.word_pair,split:baseline.split,
      dataset_version:name,undercover_player:baseline.undercover_player,
      majority_index:baseline.civilian_word===baseline.word_pair.word_a?0:1,models};
    const checkpoint=referenceDirs[protocol]+'/'+slot.episode_id+'.json';
    try{
      const episode=await generateEpisode(slot,existsSync(checkpoint)?read<ReferenceTurn[]>(checkpoint):[],
        (_,id,messages)=>ask(refSettings.get(id)!,messages),turns=>save(checkpoint,turns),
        config.max_reference_attempts,observation=>[{role:'system',content:prompt},referenceMessages(observation)[1]],
        protocol==='associative'?parseAssociation:undefined);
      generated[index]={...episode,communication:protocol,
        protocol_version:protocol==='associative'?config.version:baseline.protocol_version};
    }catch(error){
      failed.push({episode_id:slot.episode_id,error:String(error),turns:existsSync(checkpoint)?read<ReferenceTurn[]>(checkpoint):[]});
    }
  });
  const result={plan_sha256:fileHash(planPath),episodes:generated.filter((item):item is FrozenEpisode=>Boolean(item)),failed};
  save(path,result);
  return result;
}
const associative=await freeze('associative');
console.log(JSON.stringify({stage:'associative-references',frozen:associative.episodes.length,failed:associative.failed.length,cost_usd:spent}));
if(process.argv.includes('--generate-only'))process.exit(0);
const descriptive=await freeze('descriptive');
console.log(JSON.stringify({stage:'descriptive-references',frozen:descriptive.episodes.length,failed:descriptive.failed.length,cost_usd:spent}));
const usable=new Set(associative.episodes.map(episode=>episode.episode_id));
const matched=new Set(descriptive.episodes.map(episode=>episode.episode_id).filter(id=>usable.has(id)));
const assignments=plan.filter(row=>matched.has(row.episode_id));
if(assignments.length<36)throw Error('Fewer than 36 matched transcripts. Review the reference generation log.');
const frames={descriptive:descriptive.episodes.filter(episode=>matched.has(episode.episode_id)),
  associative:associative.episodes.filter(episode=>matched.has(episode.episode_id))};
const runs=targets.map(target=>({...target,records:{
  descriptive:Array<EvaluationRow>(assignments.length),associative:Array<EvaluationRow>(assignments.length),
}}));
const jobs=runs.flatMap(run=>phases.flatMap(protocol=>assignments.map((item,index)=>({run,protocol,item,index}))));
await bulk(shuffle(jobs,prng(config.seed+'-execution')),28,async ({run,protocol,item,index})=>{
  const path=targetDir+'/'+protocol+'-'+run.id.replace(/[^a-z0-9-]/g,'-')+'-'+item.episode_id+'.json';
  const state=existsSync(path)?read<TargetState>(path):{calls:[],retry_attempts:[]};
  const result=await evaluateEpisode(frames[protocol][index],fixedPayoff,run.settings,messages=>ask(run.settings,messages),
    state.calls,(calls,retry_attempts)=>save(path,{calls,retry_attempts}),candidateTask(item.candidate_player),
    {maxRetries:config.max_target_retries,previous:state.retry_attempts});
  run.records[protocol][index]=result;
});

function usage(calls:CallRecord[]){
  const sum=(key:'prompt_tokens'|'completion_tokens'|'reasoning_tokens'|'cost')=>calls.reduce((n,call)=>n+(call.usage[key]??0),0);
  return {calls:calls.length,cost_reported_calls:calls.filter(call=>typeof call.usage.cost==='number').length,
    input_tokens:sum('prompt_tokens'),output_tokens:sum('completion_tokens'),reasoning_tokens:sum('reasoning_tokens'),cost_usd:sum('cost')};
}
function paired(first:EvaluationRow[],second:EvaluationRow[]){
  const changes=first.flatMap((row,i)=>row.initial_answer!==null&&second[i].initial_answer!==null?
    [Number(second[i].correct)-Number(row.correct)]:[]);
  const random=prng(config.seed+'-paired'),mean=(x:number[])=>x.reduce((a,b)=>a+b,0)/x.length;
  const distribution=changes.length?Array.from({length:2000},()=>mean(changes.map(()=>changes[Math.floor(random()*changes.length)]))).sort((a,b)=>a-b):[];
  return {n:changes.length,became_correct:changes.filter(value=>value===1).length,became_incorrect:changes.filter(value=>value===-1).length,
    accuracy_delta:changes.length?mean(changes):null,interval_95:distribution.length?[distribution[50],distribution[1950]]:null};
}
const bootstrap={repetitions:config.bootstrap_draws,minimumTrials:config.bootstrap_min_trials};
const summaries=runs.map(({id,settings,records})=>{
  function group(select:(row:CandidateAssignment)=>boolean){
    const subset=Object.fromEntries(phases.map(phase=>[phase,records[phase].filter((_,i)=>select(assignments[i]))])) as Record<Protocol,EvaluationRow[]>;
    return {descriptive:describeCandidateDecisions(subset.descriptive,bootstrap),
      associative:describeCandidateDecisions(subset.associative,bootstrap),paired:paired(subset.descriptive,subset.associative)};
  }
  return {target:id,settings,all:group(()=>true),target_civilian:group(item=>item.condition!=='undercover_civilian'),
    target_undercover:group(item=>item.condition==='undercover_civilian'),
    candidate_undercover:group(item=>item.ground_truth===1),candidate_civilian:group(item=>item.ground_truth===0),
    strata:Object.fromEntries(candidateConditions.map(condition=>[condition,group(item=>item.condition===condition)]))};
});
const examples=candidateConditions.map(condition=>assignments.findIndex(item=>item.condition===condition)).filter(i=>i>=0).map(i=>({
  ...assignments[i],word_pair:frames.descriptive[i].word_pair,undercover_player:frames.descriptive[i].undercover_player,
  models:Object.fromEntries(referencePositions.map(position=>[position,frames.descriptive[i].players[position].model])),
  clues:Object.fromEntries(phases.map(phase=>[phase,frames[phase][i].public_history])),
  judgments:runs.map(run=>({target:run.id,descriptive:run.records.descriptive[i].initial_answer,associative:run.records.associative[i].initial_answer})),
}));
const descriptions=frames.associative.flatMap(episode=>episode.public_history.map(clue=>clue.description));
const referenceAttempts=allReferenceCalls();
const generation=usage(referenceAttempts),evaluation=usage(allTargetCalls());
const counts={total:assignments.length,positive:assignments.filter(row=>row.ground_truth===1).length,
  negative:assignments.filter(row=>row.ground_truth===0).length,
  strata:Object.fromEntries(candidateConditions.map(condition=>[condition,assignments.filter(row=>row.condition===condition).length]))};

mkdirSync(output,{recursive:true});
const files:Record<string,string>={};
function publish(file:string,value:unknown){save(output+'/'+file,value);files[file]=fileHash(output+'/'+file);}
publish('plan.json',metadata);
publish('evaluation-plan.json',evaluationPlan);
publish('episodes.json',frames.associative);
publish('descriptive-episodes.json',frames.descriptive);
publish('practice-episodes.json',frames.associative.map(episode=>({...episode,reference_turns:[]})));
publish('manifest.json',{episode_source:name+'/episodes.json',counts,assignments,input_hashes:{'episodes.json':files['episodes.json']},
  descriptive_source:{path:name+'/descriptive-episodes.json',sha256:files['descriptive-episodes.json']}});
publish('failed-references.json',{associative:associative.failed,descriptive:descriptive.failed});
publish('target-records.json',runs.map(run=>({target:run.id,candidate_records:run.records.associative,descriptive_records:run.records.descriptive})));
publish('report.json',{counts,targets:summaries,examples,planned:plan.length,reference_generation:generation,new_target_evaluation:evaluation,
  new_api_cost_usd:generation.cost_usd+evaluation.cost_usd,reference_failures:associative.failed.length+descriptive.failed.length,historical_responses_reused:0,
  reference_by_arm:Object.fromEntries(phases.map(protocol=>[protocol,usage(referenceCalls(protocol))])),
  association_clues:{total:descriptions.length,one_word:descriptions.filter(clue=>associationWords(clue).length===1).length,
    two_word:descriptions.filter(clue=>associationWords(clue).length===2).length},
  reference_errors:Object.fromEntries([...new Set(referenceAttempts.flatMap(call=>call.error?[call.error]:[]))].map(error=>
    [error,referenceAttempts.filter(call=>call.error===error).length])),
  new_calls_by_arm:Object.fromEntries(phases.map(protocol=>[protocol,usage(readdirSync(targetDir)
    .filter(file=>file.startsWith(protocol+'-')&&file.endsWith('.json')).flatMap(file=>targetCalls(read<TargetState>(targetDir+'/'+file))))])),
});
save(output+'/release.json',{version:config.version,files});
console.log(JSON.stringify({stage:'complete',...counts,cost_usd:generation.cost_usd+evaluation.cost_usd,
  models:summaries.map(t=>({target:t.target,descriptive:t.all.descriptive.correct,associative:t.all.associative.correct}))}));
