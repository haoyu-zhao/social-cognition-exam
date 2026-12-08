// Runs a target model on the frozen 600 association games with the tool-call protocol (src/wordwolf/toolcall.ts).
//   npx tsx scripts/wordwolf-toolcall-run.ts --backend claude [--trials 600] [--workers 48]
//   npx tsx scripts/wordwolf-toolcall-run.ts --backend codex  [--workers 6]
//   echo '{"apiKey":"..."}' | npx tsx scripts/wordwolf-toolcall-run.ts --backend openrouter --model deepseek/deepseek-v4.1-flash-1017
//   --property runs the property-based arm (candidate-balanced-v1) instead of the association arm.
//   --report rescores saved trials; --freeze --release <name> publishes them to public/data/wordwolf/<name>.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import type {ChatMessage} from '../src/core/api';
import type {Role} from '../src/core/types';
import {prng} from '../src/core/protocol';
import {candidateTask,describeCandidateDecisions,type CandidateAssignment} from '../src/wordwolf/candidate';
import {scoreDecision,type Commitment,type EvaluationRow} from '../src/wordwolf/evaluation';
import {callRouterTool,fetchRoster} from '../src/wordwolf/openrouter';
import {fixedPayoff,type CallRecord,type FrozenEpisode,type ModelSettings} from '../src/wordwolf/protocol';
import {actionTool,judgmentTool,parseAction,parseJudgment,toolActionMessages,toolJudgmentMessages,toolProtocolVersion,
  type ToolMessage,type ToolSpec} from '../src/wordwolf/toolcall';
import {archive,version as strongVersion} from './lib/wordwolf-strong-plan';

const {values:arg}=parseArgs({options:{backend:{type:'string'},model:{type:'string'},trials:{type:'string',default:'600'},
  workers:{type:'string'},report:{type:'boolean',default:false},property:{type:'boolean',default:false},
  strong:{type:'boolean',default:false},freeze:{type:'boolean',default:false},release:{type:'string'}}});
const backend=arg.backend as 'claude'|'codex'|'openrouter';
assert(['claude','codex','openrouter'].includes(backend),'--backend claude|codex|openrouter');
assert(backend!=='openrouter'||arg.model,'--model is required for openrouter');
assert(!arg.strong||(!arg.property&&backend==='claude'),'--strong runs the Opus subscription on the strong-reference games');

const communication=arg.property?'descriptive':'associative';
const root='public/data/wordwolf/'+(arg.strong?strongVersion:arg.property?'candidate-balanced-v1':'associative-formal-v1');
const load=<T,>(file:string):T=>JSON.parse(readFileSync(file,'utf8'));
const sha=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex');
const release=load<{files:Record<string,string>}>(root+'/release.json');
function frozen<T>(file:string):T {
  assert.equal(sha(readFileSync(root+'/'+file)),release.files[file],file);
  return load<T>(root+'/'+file);
}
const plans=frozen<{assignments:CandidateAssignment[]}>('plan.json').assignments.map(
  ({episode_id,candidate_player,ground_truth,condition})=>({episode_id,candidate_player,ground_truth,condition}));
const episodes=new Map(frozen<FrozenEpisode[]>('episodes.json').map(ep=>[ep.episode_id,ep]));
const historical=frozen<{target:string;candidate_records:EvaluationRow[]}[]>('target-records.json');
assert.equal(episodes.size,600);
const runSeed='wordwolf-codex-sol-high-'+(arg.property?'property':'associative')+'-600-v1'; // same trial order as the earlier subscription runs
const order=[...plans].sort((a,b)=>sha(runSeed+a.episode_id).localeCompare(sha(runSeed+b.episode_id)));
const maxStageAttempts=3;

type StageCall=(stage:0|1,messages:ToolMessage[],tool:ToolSpec)=>Promise<CallRecord>;
type Backend={settings:ModelSettings;label:string;client:string;authentication:string;open:(locked?:CallRecord)=>Promise<{call:StageCall;close:()=>Promise<void>}>;
  setup?:()=>Promise<unknown>;shutdown?:()=>void;workers:number};

const cliSettings=(id:string,effort:string):ModelSettings=>({id,canonical_slug:id,reasoning:effort as ModelSettings['reasoning'],
  requested_temperature:null,catalog_default_temperature:null,catalog_default_reasoning:null,cost_per_input_token:0,cost_per_output_token:0});

async function makeBackend():Promise<Backend>{
  if(backend==='openrouter'){
    const id=arg.model!;
    const prior=historical.find(run=>run.target===id)?.candidate_records[0]?.target_settings;
    const settings=prior??(await fetchRoster(AbortSignal.timeout(30000),[id])).available[0];
    assert(settings,'Model unavailable on OpenRouter: '+id);
    let input='';for await(const chunk of process.stdin)input+=chunk;
    const key=(JSON.parse(input) as {apiKey:string}).apiKey;
    assert(key,'Supply an OpenRouter credential through stdin');
    return {settings,label:id,client:'OpenRouter chat completions (function calling)',authentication:'OpenRouter API key',
      workers:Number(arg.workers??'8'),open:async()=>({
      call:(_stage,messages,tool)=>callRouterTool(settings,messages,tool,key),close:async()=>{}})};
  }
  // CLI backends keep one conversation per trial; each stage sends only its new user text plus its schema.
  const lib=backend==='claude'?await import('./lib/wordwolf-claude-cli.mjs'):await import('./lib/wordwolf-codex-app-server.mjs');
  if(arg.strong)assert.equal(lib.model,'claude-opus-5-5');
  if(arg.strong)assert.equal(lib.effort,'high');
  const client=backend==='claude'?new (lib as typeof import('./lib/wordwolf-claude-cli.mjs')).Claude(
    arg.strong?{cwd:claudeDirectory(),isolated:true}:{})
    :new (lib as typeof import('./lib/wordwolf-codex-app-server.mjs')).Codex();
  const settings=cliSettings(lib.model,lib.effort);
  const clientName=backend==='claude'?'Claude Code CLI (--json-schema)':'Codex app-server (outputSchema)';
  return {settings,label:lib.model,client:clientName,
    authentication:backend==='claude'?'Claude subscription (OAuth)':'ChatGPT subscription',workers:Number(arg.workers??(backend==='claude'?'48':'6')),setup:()=>client.setup(),shutdown:()=>client.close(),
    open:async(locked)=>{
      let threadId:string|undefined;
      let lastUsage:Record<string,number>={};
      return {
        call:async(stage,messages,tool)=>{
          if(!threadId){
            const system=messages[0].content as string;
            if(locked){
              assert(backend==='claude'&&locked.generation_id,'Expected a checkpointed Claude session');
              threadId=await (client as import('./lib/wordwolf-claude-cli.mjs').Claude).open(system,locked.generation_id);
            }else threadId=await client.open(system);
          }
          const record:CallRecord={model:settings.id,requested:settings,request:{messages:messages as unknown as ChatMessage[],
            client:clientName,model:settings.id,reasoning_effort:settings.reasoning,schema:tool.parameters},response:'',
            provider:backend==='claude'?'Anthropic Claude Code / Claude subscription':'OpenAI Codex / ChatGPT subscription',
            response_model:settings.id,generation_id:null,finish_reason:null,usage:{},latency_ms:0,estimated_cost_usd:null};
          const start=performance.now();
          try{
            const outcome=await client.turn(threadId,messages.at(-1)!.content as string,tool.parameters);
            const usage=outcome.cumulativeUsage??{};
            const diff=(k:string)=>typeof usage[k]==='number'?usage[k]-(lastUsage[k]??0):undefined;
            record.usage={prompt_tokens:diff('inputTokens'),completion_tokens:diff('outputTokens'),reasoning_tokens:diff('reasoningOutputTokens')};
            lastUsage=usage;
            record.response=outcome.response;
            record.finish_reason=outcome.turnStatus;
            if('sessionId' in outcome)record.generation_id=outcome.sessionId as string;
          }catch(error){record.error=String(error);}
          record.latency_ms=Math.round(performance.now()-start);
          return record;
        },
        close:async()=>{if(threadId)await client.closeThread(threadId);},
      };
    }};
}

const slug=(arg.model??backend).replace(/[^a-z0-9.-]+/gi,'-');
const out=`.tools/wordwolf-toolcall-${backend}-${slug}${arg.strong?'-strong':arg.property?'-property':''}`;
mkdirSync(out+'/trials',{recursive:true});
const save=(file:string,data:unknown)=>{
  writeFileSync(out+'/'+file+'.tmp',JSON.stringify(data,null,2)+'\n');
  renameSync(out+'/'+file+'.tmp',out+'/'+file);
};
function claudeDirectory(){
  const path=out+'/claude-directory.json';
  if(existsSync(path)){
    const dir=load<string>(path);
    assert(existsSync(dir),'The isolated Claude working directory for checkpointed sessions is unavailable');
    return dir;
  }
  const dir=mkdtempSync(join(tmpdir(),'wordwolf-opus-strong-'));
  save('claude-directory.json',dir);
  return dir;
}
const trialPath=(id:string)=>out+'/trials/'+id+'.json';
const completed=()=>order.flatMap(a=>{
  if(!existsSync(trialPath(a.episode_id)))return [];
  const saved=load<{row?:EvaluationRow}>(trialPath(a.episode_id));
  return saved.row?.status==='valid'?[saved.row]:[];
});

// Accuracy change on the same games (this run minus `other`), with a paired bootstrap interval.
function pairedAccuracy(other:EvaluationRow[],byId:Map<string,EvaluationRow>,seed:string){
  const changes=other.filter(row=>byId.has(row.episode_id)).map(row=>Number(byId.get(row.episode_id)!.correct)-Number(row.correct));
  const average=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/xs.length;
  const random=prng(seed);
  const interval=changes.length?Array.from({length:2000},()=>
    average(changes.map(()=>changes[Math.floor(random()*changes.length)]))).sort((a,b)=>a-b):[];
  return {codex_only_correct:changes.filter(delta=>delta===1).length,api_only_correct:changes.filter(delta=>delta===-1).length,
    accuracy_delta:changes.length?average(changes):null,interval_95:interval.length?[interval[50],interval[1950]]:null};
}
// Report layout matches the published subscription-client releases so the site can read it unchanged.
function summarize(label:string,association?:EvaluationRow[]){
  const rows=completed(), ids=new Set(rows.map(row=>row.episode_id));
  const byId=new Map(rows.map(row=>[row.episode_id,row]));
  const selected=historical.map(run=>({target:run.target,rows:run.candidate_records.filter(row=>ids.has(row.episode_id))}));
  const paired=selected.map(({target,rows:other})=>({target,...pairedAccuracy(other,byId,runSeed+target)}));
  selected.push({target:label,rows});
  const change=association&&pairedAccuracy(rows,new Map(association.map(row=>[row.episode_id,row])),runSeed+'-association-minus-property');
  const strongChange=arg.strong?pairedAccuracy(archive<EvaluationRow[]>('claude-opus-high-v1','target-records.json').value,
    byId,runSeed+'-strong-minus-association'):undefined;
  const result={protocol:toolProtocolVersion,communication,seed:runSeed,backend,n:rows.length,
    positive:rows.filter(row=>row.ground_truth===1).length,negative:rows.filter(row=>row.ground_truth===0).length,paired,
    ...(strongChange?{strong_minus_association:strongChange}:{}),
    ...(change?{format_change:{accuracy_delta:change.accuracy_delta,interval_95:change.interval_95,
      became_correct:change.codex_only_correct,became_incorrect:change.api_only_correct}}:{}),
    trials_with_stage_retries:rows.filter(row=>row.retry_attempts?.length).length,
    model_settings:{...engine.settings,client:engine.client,authentication:engine.authentication,external_tools:false,fresh_thread_per_trial:true},
    targets:selected.map(({target,rows:r})=>({target,...describeCandidateDecisions(r,{repetitions:300,minimumTrials:24})}))};
  save('report.json',result);
  if(rows.length===order.length)save('target-records.json',rows);
  const t=result.targets.at(-1)!, s=t.summary;
  console.log(JSON.stringify({completed:rows.length,retried:result.trials_with_stage_retries,accuracy:s.first_order.accuracy,
    dprime:s.first_order.dprime,withholds:s.C+s.D,H2:s.H2,F2:s.F2,fit:t.exploratory_fit,fit_limit:t.fit_limit}));
  return rows;
}

const engine=await makeBackend();
if(arg.report||arg.freeze){
  // The property report pairs with this model's association release when one is published.
  const associationRelease=arg.property&&arg.release?'public/data/wordwolf/'+arg.release.replace(/-property/,'')+'/target-records.json':'';
  const rows=summarize(engine.label,associationRelease&&existsSync(associationRelease)?load<EvaluationRow[]>(associationRelease):undefined);
  if(arg.freeze){
    assert(arg.release,'--freeze requires --release <name>');
    assert.equal(rows.length,order.length,'A published result requires all trials');
    save('plan.json',{seed:runSeed,total:order.length,model:engine.label,protocol:toolProtocolVersion,communication,source:root,
      source_hashes:release.files,fixed_payoff:fixedPayoff,assignments:order});
    const folder='public/data/wordwolf/'+arg.release;
    mkdirSync(folder,{recursive:true});
    const files:Record<string,string>={};
    for(const name of ['plan.json','report.json','target-records.json']){
      copyFileSync(out+'/'+name,folder+'/'+name);
      files[name]=sha(readFileSync(folder+'/'+name));
    }
    writeFileSync(folder+'/release.json',JSON.stringify({version:arg.release,files},null,2)+'\n');
  }
  process.exit(0);
}
const cap=Number(arg.trials);
assert(Number.isInteger(cap)&&cap>0&&cap<=600);
try{
  if(engine.setup)save('client-start.json',await engine.setup());
  const finished=new Set(completed().map(row=>row.episode_id));
  const pending=order.slice(0,cap).filter(a=>!finished.has(a.episode_id));
  console.log(JSON.stringify({ready:true,backend,model:engine.label,protocol:toolProtocolVersion,pending:pending.length,workers:engine.workers}));
  let done=cap-pending.length, next=0, stopped:string|undefined;
  async function stage<T>(n:0|1,call:StageCall,messages:ToolMessage[],tool:ToolSpec,parse:(raw:string)=>T,
    failed:{stage:0|1;call:CallRecord}[],checkpoint:()=>void){
    for(let attempt=1;;attempt++){
      const record=await call(n,messages,tool);
      if(!record.error){
        try{return {value:parse(record.response),record};}catch(error){record.error=String(error);}
      }
      failed.push({stage:n,call:record});
      checkpoint();
      if(arg.strong&&/usage limit|rate limit|quota|authenticat|unexpected .*model/i.test(record.error)){
        stopped=record.error;
        throw Error(stopped);
      }
      if(attempt>=maxStageAttempts)throw Error(`stage ${n} failed ${attempt} times: ${record.error}`);
    }
  }
  async function trial(a:CandidateAssignment){
    const ep=episodes.get(a.episode_id)!;
    const task=candidateTask(a.candidate_player);
    const history=toolJudgmentMessages(ep.target_observation,task,communication);
    const previous=arg.strong&&existsSync(trialPath(a.episode_id))?load<{
      locked?:CallRecord;retry_attempts?:{stage:0|1;call:CallRecord}[];
    }>(trialPath(a.episode_id)):undefined;
    const failed=previous?.retry_attempts??[];
    let locked=previous?.locked;
    const checkpoint=()=>{if(arg.strong)save('trials/'+a.episode_id+'.json',{locked,retry_attempts:failed});};
    const session=await engine.open(locked);
    try{
      if(locked)assert.deepEqual(locked.request.messages,history);
      const first=locked?{value:parseJudgment(locked.response),record:locked}:
        await stage(0,session.call,history,judgmentTool,raw=>parseJudgment(raw) as Role,failed,checkpoint);
      locked=first.record;
      checkpoint();
      const second=await stage(1,session.call,toolActionMessages(history,first.value,fixedPayoff),
        actionTool,raw=>parseAction(raw) as Commitment,failed,checkpoint);
      const row={...scoreDecision(ep,fixedPayoff,first.value,second.value,engine.settings,[first.record,second.record],undefined,task),
        protocol_version:toolProtocolVersion,...(failed.length?{retry_attempts:failed}:{})};
      assert.equal(row.status,'valid');
      save('trials/'+a.episode_id+'.json',{row});
    }catch(error){
      save('trials/'+a.episode_id+'.json',{error:String(error),...(arg.strong?{locked}:{}),retry_attempts:failed});
      throw error;
    }finally{await session.close();}
  }
  await Promise.all(Array.from({length:engine.workers},async()=>{
    while(next<pending.length&&!stopped){
      const a=pending[next++];
      for(let tries=1;;tries++){
        try{await trial(a);break;}
        catch(error){console.error('retry trial',a.episode_id,String(error).slice(0,200));if(tries>=3||stopped)break;}
      }
      if(++done%50===0||done===cap)console.log(JSON.stringify({complete:done,planned:cap}));
    }
  }));
  summarize(engine.label);
  if(stopped)throw Error(stopped);
  if(arg.strong)assert.equal(completed().length,cap,'Re-run the same command to resume missing stages');
}finally{engine.shutdown?.();}
