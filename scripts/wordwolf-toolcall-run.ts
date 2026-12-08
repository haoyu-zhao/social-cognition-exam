// Runs a target model on the frozen 600 association games with the tool-call protocol (src/wordwolf/toolcall.ts).
//   npx tsx scripts/wordwolf-toolcall-run.ts --backend claude [--trials 600] [--workers 48]
//   npx tsx scripts/wordwolf-toolcall-run.ts --backend codex  [--workers 6]
//   echo '{"apiKey":"..."}' | npx tsx scripts/wordwolf-toolcall-run.ts --backend openrouter --model deepseek/deepseek-v4.1-flash-1017
//   add --report to rebuild report.json from saved trials.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import type {ChatMessage} from '../src/core/api';
import type {Role} from '../src/core/types';
import {candidateTask,describeCandidateDecisions,type CandidateAssignment} from '../src/wordwolf/candidate';
import {scoreDecision,type Commitment,type EvaluationRow} from '../src/wordwolf/evaluation';
import {callRouterTool,fetchRoster} from '../src/wordwolf/openrouter';
import {fixedPayoff,type CallRecord,type FrozenEpisode,type ModelSettings} from '../src/wordwolf/protocol';
import {actionTool,judgmentTool,parseAction,parseJudgment,toolActionMessages,toolJudgmentMessages,toolProtocolVersion,
  type ToolMessage,type ToolSpec} from '../src/wordwolf/toolcall';

const {values:arg}=parseArgs({options:{backend:{type:'string'},model:{type:'string'},trials:{type:'string',default:'600'},
  workers:{type:'string'},report:{type:'boolean',default:false}}});
const backend=arg.backend as 'claude'|'codex'|'openrouter';
assert(['claude','codex','openrouter'].includes(backend),'--backend claude|codex|openrouter');
assert(backend!=='openrouter'||arg.model,'--model is required for openrouter');

const root='public/data/wordwolf/associative-formal-v1';
const load=<T,>(file:string):T=>JSON.parse(readFileSync(file,'utf8'));
const sha=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex');
const release=load<{files:Record<string,string>}>(root+'/release.json');
function frozen<T>(file:string):T {
  assert.equal(sha(readFileSync(root+'/'+file)),release.files[file],file);
  return load<T>(root+'/'+file);
}
const plans=frozen<{assignments:CandidateAssignment[]}>('plan.json').assignments;
const episodes=new Map(frozen<FrozenEpisode[]>('episodes.json').map(ep=>[ep.episode_id,ep]));
const historical=frozen<{target:string;candidate_records:EvaluationRow[]}[]>('target-records.json');
assert.equal(episodes.size,600);
const runSeed='wordwolf-codex-sol-high-associative-600-v1'; // same trial order as the earlier Codex/Claude runs
const order=[...plans].sort((a,b)=>sha(runSeed+a.episode_id).localeCompare(sha(runSeed+b.episode_id)));
const maxStageAttempts=3;

type StageCall=(stage:0|1,messages:ToolMessage[],tool:ToolSpec)=>Promise<CallRecord>;
type Backend={settings:ModelSettings;label:string;open:()=>Promise<{call:StageCall;close:()=>Promise<void>}>;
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
    return {settings,label:id,workers:Number(arg.workers??'8'),open:async()=>({
      call:(_stage,messages,tool)=>callRouterTool(settings,messages,tool,key),close:async()=>{}})};
  }
  // CLI backends keep one conversation per trial; each stage sends only its new user text plus its schema.
  const lib=backend==='claude'?await import('./lib/wordwolf-claude-cli.mjs'):await import('./lib/wordwolf-codex-app-server.mjs');
  const client=backend==='claude'?new (lib as typeof import('./lib/wordwolf-claude-cli.mjs')).Claude()
    :new (lib as typeof import('./lib/wordwolf-codex-app-server.mjs')).Codex();
  const settings=cliSettings(lib.model,lib.effort);
  const clientName=backend==='claude'?'Claude Code CLI (--json-schema)':'Codex app-server (outputSchema)';
  return {settings,label:lib.model,workers:Number(arg.workers??(backend==='claude'?'48':'6')),setup:()=>client.setup(),shutdown:()=>client.close(),
    open:async()=>{
      let threadId:string|undefined;
      let lastUsage:Record<string,number>={};
      return {
        call:async(stage,messages,tool)=>{
          threadId??=await client.open(messages[0].content as string);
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
          }catch(error){record.error=String(error);}
          record.latency_ms=Math.round(performance.now()-start);
          return record;
        },
        close:async()=>{if(threadId)await client.closeThread(threadId);},
      };
    }};
}

const slug=(arg.model??backend).replace(/[^a-z0-9.-]+/gi,'-');
const out=`.tools/wordwolf-toolcall-${backend}-${slug}`;
mkdirSync(out+'/trials',{recursive:true});
const save=(file:string,data:unknown)=>{
  writeFileSync(out+'/'+file+'.tmp',JSON.stringify(data,null,2)+'\n');
  renameSync(out+'/'+file+'.tmp',out+'/'+file);
};
const trialPath=(id:string)=>out+'/trials/'+id+'.json';
const completed=()=>order.flatMap(a=>{
  if(!existsSync(trialPath(a.episode_id)))return [];
  const saved=load<{row?:EvaluationRow}>(trialPath(a.episode_id));
  return saved.row?.status==='valid'?[saved.row]:[];
});

function summarize(label:string){
  const rows=completed();
  const retried=rows.filter(row=>row.retry_attempts?.length).length;
  const result={protocol:toolProtocolVersion,seed:runSeed,backend,n:rows.length,
    positive:rows.filter(row=>row.ground_truth===1).length,trials_with_stage_retries:retried,
    target:{target:label,...describeCandidateDecisions(rows,{repetitions:300,minimumTrials:24})}};
  save('report.json',result);
  if(rows.length===order.length)save('target-records.json',rows);
  const t=result.target, s=t.summary;
  console.log(JSON.stringify({completed:rows.length,retried,accuracy:s.first_order.accuracy,dprime:s.first_order.dprime,
    withholds:s.C+s.D,H2:s.H2,F2:s.F2,fit:t.exploratory_fit,fit_limit:t.fit_limit}));
}

const engine=await makeBackend();
if(arg.report){summarize(engine.label);process.exit(0);}
const cap=Number(arg.trials);
assert(Number.isInteger(cap)&&cap>0&&cap<=600);
try{
  if(engine.setup)save('client-start.json',await engine.setup());
  const pending=order.slice(0,cap).filter(a=>!completed().some(row=>row.episode_id===a.episode_id));
  console.log(JSON.stringify({ready:true,backend,model:engine.label,protocol:toolProtocolVersion,pending:pending.length,workers:engine.workers}));
  let done=cap-pending.length, next=0;
  async function stage<T>(n:0|1,call:StageCall,messages:ToolMessage[],tool:ToolSpec,parse:(raw:string)=>T,failed:{stage:0|1;call:CallRecord}[]){
    for(let attempt=1;;attempt++){
      const record=await call(n,messages,tool);
      if(!record.error){
        try{return {value:parse(record.response),record};}catch(error){record.error=String(error);}
      }
      failed.push({stage:n,call:record});
      if(attempt>=maxStageAttempts)throw Error(`stage ${n} failed ${attempt} times: ${record.error}`);
    }
  }
  async function trial(a:CandidateAssignment){
    const ep=episodes.get(a.episode_id)!;
    const task=candidateTask(a.candidate_player);
    const history=toolJudgmentMessages(ep.target_observation,task,'associative');
    const failed:{stage:0|1;call:CallRecord}[]=[];
    const session=await engine.open();
    try{
      const first=await stage(0,session.call,history,judgmentTool,raw=>parseJudgment(raw) as Role,failed);
      const second=await stage(1,session.call,toolActionMessages(history,first.value,fixedPayoff),actionTool,raw=>parseAction(raw) as Commitment,failed);
      const row={...scoreDecision(ep,fixedPayoff,first.value,second.value,engine.settings,[first.record,second.record],undefined,task),
        protocol_version:toolProtocolVersion,...(failed.length?{retry_attempts:failed}:{})};
      assert.equal(row.status,'valid');
      save('trials/'+a.episode_id+'.json',{row});
    }catch(error){
      save('trials/'+a.episode_id+'.json',{error:String(error),retry_attempts:failed});
      throw error;
    }finally{await session.close();}
  }
  await Promise.all(Array.from({length:engine.workers},async()=>{
    while(next<pending.length){
      const a=pending[next++];
      for(let tries=1;;tries++){
        try{await trial(a);break;}
        catch(error){console.error('retry trial',a.episode_id,String(error).slice(0,200));if(tries>=3)break;}
      }
      if(++done%50===0||done===cap)console.log(JSON.stringify({complete:done,planned:cap}));
    }
  }));
  summarize(engine.label);
}finally{engine.shutdown?.();}
