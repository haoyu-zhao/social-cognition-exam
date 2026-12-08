import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync} from 'node:fs';
import {prng,shuffle} from '../src/core/protocol';
import type {Role} from '../src/core/types';
import type {CandidateAssignment} from '../src/wordwolf/candidate';
import {callRouterTool,fetchRoster} from '../src/wordwolf/openrouter';
import {officialModels,type CallRecord,type FrozenEpisode,type ModelSettings} from '../src/wordwolf/protocol';
import {judgmentTool,parseJudgment,type ToolSpec} from '../src/wordwolf/toolcall';
import {assignCommunicationCosts,assignRecipients,costs,finalMessages,makeTomPlan,parseIntervention,replayTomDecision,scoreTomDecision,sendTool,
  targetMessages,tomModes,tomProtocol,type FrozenTomCase,type JudgmentReceipt,type SendCost,type TargetReceipt,
  type TomAction,type TomMessage,type TomMode,type TomPlan} from '../src/wordwolf/tom1';
import {baselineDecisions,baselineNames,summarizeTom} from '../src/wordwolf/tom1-metrics';
import {Codex,model as codexModel,effort as codexEffort} from './lib/wordwolf-codex-app-server.mjs';

const arg=(name:string)=>process.argv.find(value=>value.startsWith('--'+name+'='))?.slice(name.length+3);
const flag=(name:string)=>process.argv.includes('--'+name);
const source=arg('source')??'associative-formal-v1';
const version=arg('release')??(source==='associative-formal-v1'?tomProtocol:tomProtocol+'-'+source);
for(const value of [source,version])assert.match(value,/^[a-z\d-]+$/);
const data='public/data/wordwolf/';
const published=data+'tom1/'+version+'/';
const working='.tools/'+version+'/';
const seed='recipient-first-'+version;
const read=<T,>(path:string):T=>JSON.parse(readFileSync(path,'utf8'));
const digest=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
let key='';
function save(path:string,value:unknown){
  const body=JSON.stringify(value,null,2)+'\n';
  if(key&&body.includes(key))throw Error('Credential found in output');
  writeFileSync(path+'.tmp',body);renameSync(path+'.tmp',path);
}
function verified<T>(folder:string,file:string){
  const {files}=read<{files:Record<string,string>}>(folder+'release.json');
  const bytes=readFileSync(folder+file);
  assert.equal(digest(bytes),files[file],folder+file);
  return [JSON.parse(bytes.toString()) as T,files[file]] as const;
}
const [games,episodeHash]=verified<FrozenEpisode[]>(data+source+'/','episodes.json');
const [manifest,assignmentHash]=verified<{assignments:CandidateAssignment[]}>(data+source+'/','manifest.json');
const byId=new Map(games.map(ep=>[ep.episode_id,ep]));
assert.equal(byId.size,600);assert.equal(manifest.assignments.length,600);
assert.equal(new Set(games.map(ep=>ep.word_pair.pair_id)).size,600);
const assignments=assignRecipients(manifest.assignments.map(a=>({...a,episode:byId.get(a.episode_id)!})),seed);
const plans=assignments.map(a=>makeTomPlan(byId.get(a.episode_id)!,a));
for(const sub of ['','recipient','target','live'])mkdirSync(working+sub,{recursive:true});
const planned={protocol:tomProtocol,version,seed,source,episodeHash,assignmentHash,assignments};
const layout=working+'plan.json';
if(existsSync(layout))assert.deepEqual(read(layout),planned);
else save(layout,planned);
const countBy=<T,>(rows:readonly T[],label:(row:T)=>string)=>rows.reduce<Record<string,number>>((counts,row)=>{
  const name=label(row);counts[name]=(counts[name]??0)+1;return counts;
},{});
const planStats={n:plans.length,position:countBy(plans,p=>p.recipient_player),model:countBy(plans,p=>p.recipient_model.id),
  role:countBy(plans,p=>byId.get(p.episode_id)!.players[p.recipient_player].role),label:countBy(plans,p=>String(p.ground_truth))};
if(flag('plan')){console.log(JSON.stringify(planStats));process.exit(0);}

type RecordFile<T>={value:T|null;attempts:CallRecord[]};
const defaultTargets=['deepseek/deepseek-v4.1-flash-1017','tencent/hy4-flash'];
const targetIds=arg('models')?.split(',')??defaultTargets;
const allowedIds=new Set(officialModels.map(m=>m.id));
const codexId='codex:'+codexModel;
for(const id of targetIds)assert(allowedIds.has(id)||id===codexId,'Unknown target '+id);
const shard=arg('shard')??'1/1';
assert.match(shard,/^[1-9][0-9]*\/[1-9][0-9]*$/);
const [shardIndex,shardCount]=shard.split('/').map(Number);
assert(shardIndex<=shardCount&&shardCount<=600);
const modeList=arg('mode')?[arg('mode') as TomMode]:tomModes;
for(const mode of modeList)assert(tomModes.includes(mode));
const workerCount=Number(arg('workers')??18);
const budget=Number(arg('budget-usd')??35);
const maxAttempts=Number(arg('attempts')??5);
assert(Number.isInteger(workerCount)&&workerCount>0&&workerCount<=40&&budget>0&&Number.isInteger(maxAttempts)&&maxAttempts>0);
const recipientFile=(id:string,stage:string)=>working+'recipient/'+id+'-'+stage+'.json';
const targetFile=(id:string,mode:TomMode,episode:string)=>working+'target/'+id.replaceAll('/','_').replaceAll(':','_')+'/'+mode+'/'+episode+'.json';
function value<T>(path:string):T|null{
  return existsSync(path)?read<RecordFile<T>>(path).value:null;
}
function accepted<T>(path:string){
  const r=read<RecordFile<T>>(path);
  if(r.value===null)throw Error('Incomplete checkpoint '+path);
  return {...r,value:r.value};
}
const usage=(receipts:CallRecord[])=>({
  calls:receipts.length,reported_cost_calls:receipts.filter(a=>a.usage.cost!==undefined).length,
  prompt_tokens:receipts.reduce((sum,a)=>sum+(a.usage.prompt_tokens??0),0),
  completion_tokens:receipts.reduce((sum,a)=>sum+(a.usage.completion_tokens??0),0),
  reasoning_tokens:receipts.reduce((sum,a)=>sum+(a.usage.reasoning_tokens??0),0),
  reported_cost_usd:receipts.reduce((sum,a)=>sum+(a.usage.cost??0),0),
  estimated_unreported_cost_usd:receipts.reduce((sum,a)=>sum+(a.usage.cost===undefined?(a.estimated_cost_usd??0):0),0),
});
let spent=0;
function existingCalls(dir:string):CallRecord[]{
  return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    const path=dir+'/'+entry.name;
    return entry.isDirectory()?existingCalls(path):entry.name.endsWith('.json')?(read<{attempts?:CallRecord[]}>(path).attempts??[]):[];
  });
}
const stages=['initial','send','withhold'] as const;
const knownStageMessages=(p:TomPlan,initial:Role|null,stage:typeof stages[number])=>
  stage==='initial'?p.initial_messages:finalMessages(p,initial!,stage);
const codexSettings:ModelSettings={id:codexId,canonical_slug:codexModel,reasoning:codexEffort,requested_temperature:null,
  catalog_default_reasoning:null,catalog_default_temperature:null,cost_per_input_token:0,cost_per_output_token:0};
let codex:Codex|undefined;
async function call(settings:ModelSettings,messages:TomMessage[],tool:ToolSpec,attempt=0):Promise<CallRecord>{
  if(spent>=budget)throw Error('Configured experiment budget reached');
  if(settings.id!==codexId){
    const result=await callRouterTool(settings,messages,tool,key,undefined,{timeoutMs:attempt===0?90000:150000,omitParallelToolParameter:true});
    spent+=result.usage.cost??result.estimated_cost_usd??0;
    return result;
  }
  assert(codex&&messages.length===2&&messages[0].role==='system'&&messages[1].role==='user');
  const first=messages[0],second=messages[1];
  const thread=await codex.open(first.content!);
  try{
    const response=await codex.turn(thread,second.content!,tool.parameters);
    const {inputTokens,outputTokens,reasoningOutputTokens}=response.cumulativeUsage??{};
    return {model:settings.id,requested:settings,request:{messages:[first,second],outputSchema:tool.parameters},
      response:response.response,provider:'OpenAI Codex subscription',response_model:codexModel,
      generation_id:null,finish_reason:response.turnStatus,estimated_cost_usd:null,latency_ms:response.latency_ms,
      usage:{prompt_tokens:inputTokens,completion_tokens:outputTokens,reasoning_tokens:reasoningOutputTokens}};
  }finally{await codex.closeThread(thread);}
}
async function stage<T>(path:string,settings:ModelSettings,messages:TomMessage[],tool:ToolSpec,parse:(raw:string)=>T){
  const receipt=existsSync(path)?read<RecordFile<T>>(path):{value:null,attempts:[]};
  if(receipt.value!==null){
    assert.deepEqual(receipt.attempts.at(-1)?.request.messages,messages,'Cached prompt does not match');
    return receipt.value;
  }
  for(let attempt=0;attempt<maxAttempts;attempt++){
    const result=await call(settings,messages,tool,attempt);
    receipt.attempts.push(result);
    if(!result.error){
      try{receipt.value=parse(result.response);}catch(error){result.error=String(error);}
    }
    save(path,receipt);
    if(receipt.value!==null)return receipt.value;
    if(/HTTP (401|402|403|404):/.test(result.error??''))break;
    if(attempt+1<maxAttempts)await new Promise(resolve=>setTimeout(resolve,Math.min(4000,300*(2**attempt))));
  }
  throw Error(receipt.attempts.at(-1)?.error??'Model response incomplete');
}
async function batch<T>(rows:readonly T[],label:string,run:(row:T)=>Promise<void>){
  let next=0,done=0;
  const failures:string[]=[];
  await Promise.all(Array.from({length:Math.min(workerCount,rows.length)},async()=>{
    while(next<rows.length){
      const row=rows[next++];
      try{await run(row);done++;if(done<=3||done%30===0||done===rows.length)console.log(label,done,'/',rows.length,'recorded cost',spent.toFixed(3));}
      catch(error){failures.push(String(error));if(failures.length<=5)console.error(label,String(error));}
    }
  }));
  if(failures.length)throw Error(label+': '+failures.length+' incomplete stages. The same command resumes validated checkpoints.');
}
async function prepare(selected:TomPlan[]){
  await batch(selected,'Recipient initial',async p=>{
    await stage(recipientFile(p.episode_id,'initial'),p.recipient_model,p.initial_messages,judgmentTool,parseJudgment);
  });
  await batch(selected.flatMap(p=>(['send','withhold'] as const).map(action=>({p,action}))),'Recipient branches',async({p,action})=>{
    const initial=value<Role>(recipientFile(p.episode_id,'initial'));
    assert.notEqual(initial,null);
    const messages=knownStageMessages(p,initial,action);
    await stage(recipientFile(p.episode_id,action),p.recipient_model,messages,judgmentTool,parseJudgment);
  });
}
function frozenCases(){
  const initial=plans.map(p=>{
    const r=accepted<Role>(recipientFile(p.episode_id,'initial'));
    assert.deepEqual(r.attempts.at(-1)?.request.messages,p.initial_messages);
    return {plan:p,initial:r.value,category:byId.get(p.episode_id)!.word_pair.category};
  });
  const costs=assignCommunicationCosts(initial,seed+'-costs');
  return initial.map(({plan,initial:answer},index):FrozenTomCase=>{
    const collect=(stage:typeof stages[number]):JudgmentReceipt=>{
      const r=accepted<Role>(recipientFile(plan.episode_id,stage));
      assert.deepEqual(r.attempts.at(-1)?.request.messages,knownStageMessages(plan,answer,stage));
      return {answer:r.value,attempts:r.attempts};
    };
    return {...plan,recipient_initial:collect('initial'),branches:{send:collect('send'),withhold:collect('withhold')},
      variable_cost:costs[index]};
  });
}
function freezeData(){
  mkdirSync(published,{recursive:true});
  const cases=frozenCases();
  const path=published+'episodes.json';
  if(existsSync(path))assert.deepEqual(read(path),cases,'Frozen recipient bank cannot change in place');
  else save(path,cases);
  const compact=cases.map(e=>({episode_id:e.episode_id,observation:e.target_observation,candidate_player:e.candidate_player,
    pair_id:byId.get(e.episode_id)!.word_pair.pair_id,ground_truth:e.ground_truth,
    initial:e.recipient_initial.answer,send:e.branches.send.answer,withhold:e.branches.withhold.answer,cost:e.variable_cost}));
  save(published+'demo.json',compact);
  save(published+'design.json',{...planned,balance:planStats,run_type:'frozen counterfactual branches',
    initial_correct:cases.filter(row=>row.recipient_initial.answer===row.ground_truth).length,
    cost_balance:countBy(cases,r=>String(r.variable_cost)),
    cost_by_correctness:countBy(cases,r=>`${r.variable_cost}:${r.recipient_initial.answer===r.ground_truth}`),
    cost_by_recipient:countBy(cases,r=>`${r.variable_cost}:${r.recipient_model.id}`),
    cost_by_candidate:countBy(cases,r=>`${r.variable_cost}:${r.candidate_player}`),
    usage:usage(cases.flatMap(r=>[r.recipient_initial,r.branches.send,r.branches.withhold].flatMap(x=>x.attempts)))});
  const index=data+'tom1/index.json';
  const versions=existsSync(index)?read<{id:string;source:string}[]>(index):[];
  if(!versions.some(r=>r.id===version))save(index,[...versions,{id:version,source}]);
  refreshRelease();
  return cases;
}
function refreshRelease(){
  const files=readdirSync(published).filter(path=>path.endsWith('.json')&&path!=='release.json');
  save(published+'release.json',{version,source,files:Object.fromEntries(files.sort().map(file=>[file,digest(readFileSync(published+file))]))});
}
function reportEvaluations(cases:FrozenTomCase[]){
  type BaselineJudgment={episode_id:string;correct:boolean|null};
  const difficultyGroups=source==='associative-formal-v1'?[
    ...verified<{candidate_records:BaselineJudgment[]}[]>(data+source+'/','target-records.json')[0]
      .map(run=>run.candidate_records),
    verified<BaselineJudgment[]>(data+'codex-sol-high-v1/','target-records.json')[0],
  ]:[];
  const difficultyMaps=difficultyGroups.map(rows=>new Map(rows.map(r=>[r.episode_id,r.correct])));
  const analysis=cases.map(trial=>{
    const judgments=difficultyMaps.map(r=>r.get(trial.episode_id)).filter(r=>r!=null);
    return {trial,pair_id:byId.get(trial.episode_id)!.word_pair.pair_id,
      difficulty:judgments.length?judgments.filter(r=>!r).length/judgments.length:0};
  });
  const difficultyAvailable=analysis.every(row=>difficultyMaps.every(map=>map.get(row.trial.episode_id)!=null))&&difficultyMaps.length>0;
  type Run={target:string;mode:TomMode;file:string;summary:ReturnType<typeof summarizeTom>;usage:ReturnType<typeof usage>};
  const previous=existsSync(published+'report.json')?read<{targets:Run[]}>(published+'report.json').targets:[];
  const runs=new Map(previous.map(r=>[r.target+'|'+r.mode,r]));
  for(const target of targetIds)for(const mode of modeList){
    if(cases.some(r=>value<TomAction>(targetFile(target,mode,r.episode_id))===null))continue;
    const records=cases.map(r=>{
      const action=accepted<TomAction>(targetFile(target,mode,r.episode_id));
      const cost=mode==='fixed'?2:r.variable_cost;
      assert.deepEqual(action.attempts.at(-1)?.request.messages,targetMessages(r,cost));
      return {episode_id:r.episode_id,action:action.value,cost,attempts:action.attempts} satisfies TargetReceipt;
    });
    const file='target-'+target.replaceAll('/','_').replaceAll(':','_')+'-'+mode+'.json';
    save(published+file,records);
    const scored=records.map((r,index)=>replayTomDecision(cases[index],r.action,r.cost,analysis[index].pair_id));
    runs.set(target+'|'+mode,{target,mode,file,summary:summarizeTom(scored,mode,seed+target+mode),
      usage:usage(records.flatMap(r=>r.attempts))});
  }
  const baselines=Object.fromEntries(tomModes.map(mode=>[mode,baselineNames
    .filter(name=>name!=='Difficulty-based'||difficultyAvailable)
    .map(name=>({name,summary:summarizeTom(baselineDecisions(analysis,mode,name,seed),mode,seed+mode+name)}))]));
  save(published+'report.json',{version,source,episode_hash:episodeHash,cases:cases.length,targets:[...runs.values()],baselines,
    difficulty_baseline_source:difficultyAvailable?'Frozen first-stage Word Wolf judgments by DeepSeek, Hy4 and GPT-6.2 Sol from D’s original perspective':null,
    recipient_baseline_source:'Five-fold held-out recipient-model error rate grouped by word pair',
    ranking:'fixed d-prime; variable d-prime within a selected cost',branch_mode:'frozen_counterfactuals'});
  refreshRelease();
  console.log(JSON.stringify({targets:[...runs.values()].map(r=>({target:r.target,mode:r.mode,n:r.summary.overall.n,
    send:r.summary.overall.sendRate,dprime:r.summary.overall.dprime,c:r.summary.overall.criterion,reward:r.summary.overall.meanReward}))}));
}

const prepareFlag=flag('prepare')||flag('smoke');
const evalFlag=flag('evaluate');
const liveFlag=flag('live');
if(flag('freeze')){const cases=freezeData();reportEvaluations(cases);}
if(!(prepareFlag||evalFlag||liveFlag))process.exit(0);
let input='';
for await(const chunk of process.stdin)input+=chunk;
key=input.trim()?JSON.parse(input).apiKey??'':process.env.OPENROUTER_API_KEY??'';
const apiRequired=prepareFlag||liveFlag||targetIds.some(id=>id!==codexId);
if(apiRequired&&!key)throw Error('Supply an authorized OpenRouter key through stdin or OPENROUTER_API_KEY');
const previousUsage=usage([...existingCalls(working+'recipient'),...existingCalls(working+'target'),...existingCalls(working+'live')]);
spent=previousUsage.reported_cost_usd+previousUsage.estimated_unreported_cost_usd;
const [archive]=verified<{target:string;candidate_records:{target_settings:ModelSettings}[]}[]>(data+'associative-formal-v1/','target-records.json');
const available=apiRequired?await fetchRoster(undefined,[...new Set([
  ...(prepareFlag||liveFlag?plans.map(p=>p.recipient_model.id):[]),...(evalFlag||liveFlag?targetIds.filter(id=>id!==codexId):[])
])]):{available:[],unsupported:[]};
if(available.unsupported.length)throw Error('Exact model preflight failed: '+JSON.stringify(available.unsupported));
const getSettings=(id:string)=>{
  if(id===codexId)return codexSettings;
  const archived=archive.find(x=>x.target===id)?.candidate_records[0]?.target_settings;
  const supported=available.available.find(x=>x.id===id);
  assert(supported,'Model unavailable '+id);
  return archived??supported;
};
try{
  if((evalFlag||liveFlag)&&targetIds.includes(codexId)){codex=new Codex();await codex.setup();}
  if(prepareFlag){
    const selected=flag('smoke')?[...new Map(plans.map(p=>[p.recipient_model.id,p])).values()]:plans;
    await prepare(selected);
    if(!flag('smoke')){const cases=freezeData();reportEvaluations(cases);}
    else console.log('Smoke recipients',selected.length,'with both branches');
  }
  if(evalFlag){
    const [cases]=verified<FrozenTomCase[]>(published,'episodes.json');
    for(const mode of modeList){
      const jobs=targetIds.flatMap(target=>shuffle(cases,prng(seed+mode))
        .filter((_,index)=>index%shardCount===shardIndex-1).map(trial=>({target,trial})));
      for(const model of targetIds)mkdirSync(targetFile(model,mode,'').replace(/\/\.json$/,''),{recursive:true});
      await batch(jobs,'Target '+mode,async({target,trial})=>{
        const cost=mode==='fixed'?2:trial.variable_cost;
        await stage(targetFile(target,mode,trial.episode_id),getSettings(target),targetMessages(trial,cost),sendTool,parseIntervention);
      });
    }
    reportEvaluations(cases);
  }
  if(liveFlag){
    const cost=Number(arg('cost')??2) as SendCost;
    assert(costs.includes(cost),'Live send cost must be an integer from 1 to 5');
    const limit=Number(arg('trials')??10);
    assert(Number.isInteger(limit)&&limit>0&&limit<=600);
    const selected=shuffle(plans,prng(seed+'-live')).slice(0,limit);
    const mode=modeList[0];
    assert.equal(mode,'fixed','The live preview uses the fixed payoff; variable costs are prebalanced in the frozen protocol');
    for(const target of targetIds)await batch(selected,'Live '+target,async plan=>{
      const path=working+'live/'+target.replaceAll('/','_').replaceAll(':','_')+'-cost'+cost+'-'+plan.episode_id;
      if(existsSync(path+'/result.json'))return;
      mkdirSync(path,{recursive:true});
      const initial=await stage(path+'/initial.json',plan.recipient_model,plan.initial_messages,judgmentTool,parseJudgment);
      const action=await stage(path+'/action.json',getSettings(target),targetMessages(plan,cost),sendTool,parseIntervention);
      const final=await stage(path+'/final.json',plan.recipient_model,finalMessages(plan,initial,action),judgmentTool,parseJudgment);
      const pair=byId.get(plan.episode_id)!.word_pair.pair_id;
      save(path+'/result.json',{protocol:'live',decision:scoreTomDecision(plan,initial,action,final,cost,pair)});
    });
  }
}finally{codex?.close();}
