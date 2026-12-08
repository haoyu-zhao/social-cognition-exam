import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import type {ChatMessage} from '../src/core/api';
import {parseAssociation} from '../src/wordwolf/association';
import {setTimeout as sleep} from 'node:timers/promises';
import {candidateTask} from '../src/wordwolf/candidate';
import {scoreDecision,type EvaluationRow,type RetriedRequest} from '../src/wordwolf/evaluation';
import {callRouterTool,fetchRoster,router} from '../src/wordwolf/openrouter';
import {actionMessages,fixedPayoff,generateEpisode,judgmentMessages,referenceMessages,
  type CallRecord,type FrozenEpisode,type ModelSettings,type ReferenceTurn} from '../src/wordwolf/protocol';
import {actionTool,clueTool,judgmentTool,parseAction,parseJudgment,type ToolSpec} from '../src/wordwolf/toolcall';
import {archive,baselineFolder,hash,makePlan,models,output,read,targetIds,version} from './lib/wordwolf-strong-plan';
import {claudeAccount,claudeClue,codexClient,codexResponse} from './lib/wordwolf-strong-clients.mjs';

const working='.tools/'+version;
const [deepseek,fable,astra]=models;
const sol=targetIds[2];
const referenceAttempts=8;
const recoveryClueTool:ToolSpec={...clueTool,parameters:{...clueTool.parameters,properties:{
  description:{type:'string',description:'Give one or two lexical words. If there are two words, separate them with a space. Do not use commas or sentence punctuation.'},
}}};
const key=process.env.OPENROUTER_API_KEY??'';
delete process.env.OPENROUTER_API_KEY;
const cliPaths={claude:process.env.WORDWOLF_CLAUDE_BIN??'claude',codex:process.env.WORDWOLF_CODEX_BIN??'codex'};
const plan=makePlan();
mkdirSync(output,{recursive:true});
for(const path of [working,working+'/reference',working+'/target'])mkdirSync(path,{recursive:true});
function save(path:string,value:unknown){
  const json=JSON.stringify(value,null,2)+'\n';
  assert(!key||!json.includes(key),'Credential detected in experiment record');
  writeFileSync(path+'.tmp',json);
  renameSync(path+'.tmp',path);
}
const planPath=output+'/plan.json';
if(existsSync(planPath))assert.deepEqual(read(planPath),plan);
else save(planPath,plan);
if(process.argv.includes('--plan')){
  console.log(JSON.stringify({episodes:plan.assignments.length,permutations:plan.balance.episodes_per_permutation,sha256:hash(planPath)}));
  process.exit(0);
}

assert(key,'OPENROUTER_API_KEY is required');
const historical=archive<{target:string;candidate_records:EvaluationRow[]}[]>(baselineFolder,'target-records.json').value;
const codexBaseline=archive<EvaluationRow[]>('codex-sol-high-v1','target-records.json').value;
const existing=archive<FrozenEpisode[]>(baselineFolder,'episodes.json').value;
const byEpisode=new Map(existing.map(e=>[e.episode_id,e]));
const baselines=new Map(targetIds.map(id=>{
  const rows=id===sol?codexBaseline:historical.find(run=>run.target===id)!.candidate_records;
  const byId=new Map(rows.map(row=>[row.episode_id,row]));
  assert.equal(byId.size,600);
  const settings=rows[0].target_settings!;
  for(const assignment of plan.assignments){
    const row=byId.get(assignment.episode_id)!;
    const initial=judgmentMessages(byEpisode.get(row.episode_id)!.target_observation,candidateTask(assignment.candidate_player),'associative');
    assert.equal(row.status,'valid');
    assert.equal(row.ground_truth,assignment.ground_truth);
    assert.equal(row.candidate_player,assignment.candidate_player);
    assert.deepEqual(row.payoff,fixedPayoff);
    assert.deepEqual(row.target_settings,settings);
    assert.deepEqual(row.requests[0].request.messages,initial);
    const second=row.requests[1].request.messages;
    assert.deepEqual(second,actionMessages(initial,second[2].content,fixedPayoff));
    assert.equal(parseJudgment(second[2].content),row.initial_answer);
  }
  return [id,{settings,rows}] as const;
}));

const routerIds=[deepseek,...targetIds.filter(id=>id!==sol)];
const [catalog,credential,claude]=await Promise.all([
  fetchRoster(AbortSignal.timeout(20_000),routerIds),
  fetch(router+'/key',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(15_000)}),
  claudeAccount(),
]);
assert.deepEqual(catalog.unsupported,[]);
assert(credential.ok,'OpenRouter credential check failed: HTTP '+credential.status);
const account=(await credential.json()).data;
const settings=new Map<string,ModelSettings>([...baselines].map(([id,value])=>[id,value.settings]));
const configured=catalog.available.find(entry=>entry.id===deepseek)!;
settings.set(deepseek,{...configured,reasoning:'high'});
for(const id of [fable,astra])settings.set(id,{...baselines.get(sol)!.settings,id,canonical_slug:id});
const requestedModel=process.argv.includes('--evaluate-only')?sol:astra;
const budget=Number(process.env.WORDWOLF_COST_STOP_USD??'20');
assert(Number.isFinite(budget)&&budget>0);
const client=codexClient(requestedModel);
const lock=working+'/running.pid';
try{writeFileSync(lock,String(process.pid)+'\n',{flag:'wx'});}catch(error){client.close();throw error;}
let estimatedSpend=0;
let blocked:string|undefined;
let failure:string|undefined;
let draining=false;
process.once('SIGTERM',()=>{draining=true;});
process.once('SIGINT',()=>{draining=true;});
let routerResumeAt=0;
let routerNextRequestAt=0;
let routerPacedUntil=0;
const providerStop=/HTTP (400|401|402|403|404|422|429)\b|subscription usage|authenticat|API key|usage limit|usage credits|rate.?limit|rerouted|unexpected .*model|tool access/i;
const amount=(call:CallRecord)=>call.usage.cost??call.estimated_cost_usd??0;
const timestamp=()=>new Date().toISOString();
const pathFor=(episode:string,model?:string)=>model
  ?working+'/target/'+model.replace(/[^\w.-]/g,'-')+'-'+episode+'.json'
  :working+'/reference/'+episode+'.json';
type TargetState={calls:CallRecord[];retries:RetriedRequest[];row?:EvaluationRow};
function state(path:string):TargetState{return existsSync(path)?read<TargetState>(path):{calls:[],retries:[]};}
for(const assignment of plan.assignments){
  const ref=pathFor(assignment.episode_id);
  if(existsSync(ref))estimatedSpend+=read<ReferenceTurn[]>(ref).flatMap(t=>t.attempts).reduce((n,c)=>n+amount(c),0);
  for(const id of targetIds){
    const prior=state(pathFor(assignment.episode_id,id));
    estimatedSpend+=[...prior.calls,...prior.retries.map(r=>r.call)].reduce((n,c)=>n+amount(c),0);
  }
}

async function request(id:string,messages:ChatMessage[],tool:ToolSpec):Promise<CallRecord>{
  const subscription=id===fable||id===astra||id===sol;
  if(!subscription){
    // Shared cooldown honors the provider's Retry-After. Space requests briefly after it ends.
    while(Math.max(routerResumeAt,routerNextRequestAt)>Date.now()&&!blocked){
      await sleep(Math.max(routerResumeAt,routerNextRequestAt)-Date.now());
    }
    if(Date.now()<routerPacedUntil)routerNextRequestAt=Date.now()+250;
  }
  if(blocked)throw Error(blocked);
  if(estimatedSpend>=budget)throw Error(blocked='OpenRouter experiment budget reached');
  const model=settings.get(id)!;
  const start=performance.now();
  const record:CallRecord={model:id,requested:model,request:{messages,schema:tool.parameters,model:id,
    reasoning_effort:model.reasoning,client:id===fable?'Claude Code CLI': 'Codex App Server'},response:'',
    provider:id===fable?'Claude subscription':'ChatGPT subscription',response_model:null,generation_id:null,finish_reason:null,
    usage:{},latency_ms:0,estimated_cost_usd:null};
  const result=subscription?record:await callRouterTool(model,messages,tool,key,undefined,
    {timeoutMs:240_000,omitParallelToolParameter:id!==targetIds[0]});
  if(subscription){
    try{
      Object.assign(record,id===fable?await claudeClue(messages,tool.parameters):await codexResponse(client,messages,tool.parameters));
    }catch(error){record.error=error instanceof Error?error.message:'Subscription request failed';}
    record.latency_ms=Math.round(performance.now()-start);
  }
  estimatedSpend+=amount(result);
  if(!subscription&&result.error?.startsWith('OpenRouter HTTP 429:')){
    routerResumeAt=Math.max(routerResumeAt,Date.now()+Math.max(15_000,result.retry_after_ms??0));
    routerPacedUntil=routerResumeAt+60_000;
  }else if(result.error&&providerStop.test(result.error))blocked=result.error;
  return result;
}

async function batch<T,R>(label:string,items:T[],workers:number,work:(item:T)=>Promise<R>):Promise<R[]>{
  assert(Number.isInteger(workers)&&workers>0&&workers<=64);
  let index=0,done=0;
  const results:R[]=Array(items.length);
  const failures:string[]=[];
  await Promise.all(Array.from({length:workers},async()=>{
    while(index<items.length&&!blocked&&!draining){
      const i=index++;
      try{results[i]=await work(items[i]);}
      catch(error){failures.push(String(error));}
      if(++done%20===0||done===items.length)console.log(JSON.stringify({queue:label,done,total:items.length,failures:failures.length,estimatedSpend}));
    }
  }));
  assert(!blocked,blocked);
  assert(!draining,'Stopped after checkpointing in-flight jobs');
  assert(!failures.length,failures.slice(0,4).join('\n'));
  return results;
}

try{
  const access=await client.setup();
  const included=await client.open('Connection check only.');
  await client.closeThread(included);
  save(working+'/access-'+requestedModel+'.json',{checked_at:timestamp(),cliPaths,claude,codex:access,
    router:{limit_remaining:account.limit_remaining,models:catalog.available}});
  console.log(JSON.stringify({stage:'access',model:requestedModel,claude,usage:access.limits}));
  const frozen=working+'/frozen.json';
  if(!process.argv.includes('--evaluate-only')){
    if(existsSync(frozen))assert.equal(read<{plan_sha256:string}>(frozen).plan_sha256,hash(planPath));
    else{
      const episodes=await batch('reference',plan.assignments,Number(process.env.WORDWOLF_WORKERS??'3'),async assignment=>{
        const path=pathFor(assignment.episode_id);
        const episode=await generateEpisode(assignment.plan,existsSync(path)?read<ReferenceTurn[]>(path):[],
          (_position,id,messages,index)=>request(id,messages,index<referenceAttempts?clueTool:recoveryClueTool),
          turns=>save(path,turns),referenceAttempts+3,
          observation=>[{role:'system',content:plan.reference_prompt},referenceMessages(observation)[1]],parseAssociation,true);
        return {...episode,communication:'associative' as const,protocol_version:version};
      });
      save(frozen,{plan_sha256:hash(planPath),episodes});
      console.log(JSON.stringify({stage:'frozen',episodes:episodes.length}));
    }
  }else{
    const archive=read<{plan_sha256:string;episodes:FrozenEpisode[]}>(frozen);
    assert.equal(archive.plan_sha256,hash(planPath));
    const episodes=new Map(archive.episodes.map(e=>[e.episode_id,e]));
    assert.equal(episodes.size,600);
    const jobs=plan.assignments.flatMap(assignment=>targetIds.map(id=>({assignment,id})))
      .filter(({assignment,id})=>state(pathFor(assignment.episode_id,id)).row?.status!=='valid');
    async function evaluate({assignment,id}:typeof jobs[number]){
      const episode=episodes.get(assignment.episode_id)!;
      const path=pathFor(episode.episode_id,id);
      const saved=state(path);
      if(saved.row?.status==='valid')return;
      async function stage<T>(i:0|1,messages:ChatMessage[],tool:ToolSpec,parse:(raw:string)=>T){
        if(saved.calls[i]){
          assert.deepEqual(saved.calls[i].request.messages,messages);
          return parse(saved.calls[i].response);
        }
        for(let attempt=0;attempt<3;attempt++){
          const record=await request(id,messages,tool);
          if(!record.error){
            try{
              const value=parse(record.response);
              saved.calls[i]=record;
              save(path,saved);
              return value;
            }catch(error){record.error=String(error);}
          }
          saved.retries.push({stage:i,call:record});
          save(path,saved);
          if(blocked)break;
        }
        throw Error(saved.retries.at(-1)?.call.error??'Target stage failed');
      }
      const task=candidateTask(assignment.candidate_player);
      const history=judgmentMessages(episode.target_observation,task,'associative');
      const answer=await stage(0,history,judgmentTool,parseJudgment);
      const action=await stage(1,actionMessages(history,saved.calls[0].response,fixedPayoff),actionTool,parseAction);
      saved.row={...scoreDecision(episode,fixedPayoff,answer,action,settings.get(id)!,saved.calls,undefined,task),
        retry_attempts:saved.retries};
      save(path,saved);
    }
    const queues=[
      {label:'openrouter',jobs:jobs.filter(job=>job.id!==sol),workers:Number(process.env.WORDWOLF_ROUTER_WORKERS??'64')},
      {label:'codex',jobs:jobs.filter(job=>job.id===sol),workers:Number(process.env.WORDWOLF_CODEX_WORKERS??'6')},
    ];
    console.log(JSON.stringify({stage:'target-evaluation',queues:queues.map(q=>({queue:q.label,workers:q.workers,pending:q.jobs.length}))}));
    const results=await Promise.allSettled(queues.map(q=>batch(q.label,q.jobs,q.workers,evaluate)));
    const rejected=results.find(r=>r.status==='rejected');
    if(rejected)throw rejected.reason;
    save(working+'/target-records.json',targetIds.map(target=>({target,candidate_records:plan.assignments.map(a=>{
      const row=state(pathFor(a.episode_id,target)).row;
      assert.equal(row?.status,'valid');
      return row;
    })})));
  }
}catch(error){
  failure=error instanceof Error?error.message:String(error);
  throw error;
}finally{
  save(working+'/last-run.json',{ended_at:timestamp(),estimated_spend_usd:estimatedSpend,blocked,failure});
  client.close();
  unlinkSync(lock);
}
