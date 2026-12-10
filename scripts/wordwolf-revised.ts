import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {type ChatMessage} from '../src/core/api';
import {type Role} from '../src/core/types';
import {DEFAULT_RISKS} from '../src/core/rewards';
import {parseAssociation} from '../src/wordwolf/association';
import {scoreDecision,summarizeEvaluation,type EvaluationRow} from '../src/wordwolf/evaluation';
import {callRouterTool,fetchRoster} from '../src/wordwolf/openrouter';
import {fixedPayoff,generateEpisode,officialModels,referenceMessages,referencePositions,selfIdentity,
  type CallRecord,type FrozenEpisode,type ModelSettings,type PlannedEpisode,type ReferenceTurn} from '../src/wordwolf/protocol';
import {assignRevisedCosts,finalAssignments,revisedSeed,selfProtocol} from '../src/wordwolf/revised-design';
import {parseIntervention,tomModes,type JudgmentReceipt,type TomAction,type TomDecision,type TomMessage,type TomMode} from '../src/wordwolf/tom1';
import {analyzeJointTom} from '../src/wordwolf/tom1-joint-sdt';
import {summarizeTom} from '../src/wordwolf/tom1-metrics';
import {actionTool,clueTool,judgmentTool,parseAction,parseJudgment,toolActionMessages,toolJudgmentMessages,type ToolSpec} from '../src/wordwolf/toolcall';
import {communicationMessages,communicationOutcome,communicationTool,makeTeammatePlan,teammateFinalMessages,undercoverProtocol,
  type CommunicationCase} from '../src/wordwolf/undercover-word';
import {Codex,effort as codexEffort,model as sol} from './lib/wordwolf-codex-app-server.mjs';
import {Claude} from './lib/wordwolf-claude-cli.mjs';
import {codexResponse} from './lib/wordwolf-strong-clients.mjs';

const {values:args,positionals}=parseArgs({allowPositionals:true,options:{
  source:{type:'string',default:'associative-formal-v1'},workers:{type:'string'},models:{type:'string'},pilot:{type:'boolean'},
  experiment:{type:'string',default:'both'},'budget-usd':{type:'string',default:'35'},publish:{type:'boolean'},paper:{type:'boolean'},
}});
const [command]=positionals;
assert(['plan','prepare','evaluate','report'].includes(command),'Use plan, prepare, evaluate or report');
assert(['meta','tom','both'].includes(args.experiment));
const doMeta=args.experiment!=='tom', doTom=args.experiment!=='meta';
const source=args.source!;
assert(['associative-formal-v1','wordwolf-associative-strong-reference-v1'].includes(source));
const releaseSuffix=source==='associative-formal-v1'?'':'-strong';
const root='public/data/wordwolf/';
const work='.tools/wordwolf-revised-v1'+releaseSuffix+'/';
const paper=args.paper?await import('../experiments/paper/client'):null;
const key=process.env.WORDWOLF_OPENROUTER_KEY??'';
const budget=Number(args['budget-usd']);
const codexId='codex:'+sol;
const claudeId='anthropic/claude-opus-5.5';
const opus='claude-opus-5-5';
const defaultTargets=['deepseek/deepseek-v4.1-flash-1017','tencent/hy4-flash',codexId,claudeId];
const ids=args.models?.split(',')??defaultTargets;
assert(ids.every(id=>id===codexId||officialModels.some(model=>model.id===id)),'Unknown exact target model ID');
const phase=args.pilot?'pilot':'formal';
const workers=Number(args.workers??(ids.length===1&&ids[0]===codexId?6:36));
assert(Number.isInteger(workers)&&workers>0&&workers<=72&&Number.isFinite(budget)&&budget>0);
const read=<T,>(path:string):T=>JSON.parse(readFileSync(path,'utf8'));
const hash=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
function save(path:string,value:unknown){
  const body=JSON.stringify(value,null,2)+'\n';
  if(key&&body.includes(key))throw Error('Credential found in generated record');
  mkdirSync(path.slice(0,path.lastIndexOf('/')),{recursive:true});
  writeFileSync(path+'.'+process.pid+'.tmp',body);
  renameSync(path+'.'+process.pid+'.tmp',path);
}
function pin(path:string,value:unknown){
  if(existsSync(path)){assert.deepEqual(read(path),value,'Frozen file differs: '+path);return;}
  save(path,value);
}
function archive<T>(folder:string,file:string){
  const release=read<{files:Record<string,string>}>(root+folder+'/release.json');
  const bytes=readFileSync(root+folder+'/'+file);
  const sha256=hash(bytes);
  assert.equal(sha256,release.files[file],folder+'/'+file);
  return {value:JSON.parse(bytes.toString()) as T,sha256};
}
const {value:episodes,sha256:sourceHash}=archive<FrozenEpisode[]>(source,'episodes.json');
const design=finalAssignments(episodes);
const schedule=episodes.map(e=>({
  episode_id:e.episode_id,pair_id:e.word_pair.pair_id,source_undercover:e.undercover_player,
  meta_undercover:design.metaRoleChanges.has(e.episode_id)?'D':e.undercover_player,
  meta_regenerate:design.metaRoleChanges.has(e.episode_id),meta_pilot:design.pilotMeta.has(e.episode_id),
  meta_variable_payoff:design.metaPayoffs.get(e.episode_id)!,
  teammate:design.teammate.get(e.episode_id)!,tom_pilot:design.pilotTom.has(e.episode_id),
}));
const byId=new Map(schedule.map(row=>[row.episode_id,row]));
const metaSelected=episodes.filter(e=>!args.pilot||design.pilotMeta.has(e.episode_id));
const tomSelected=episodes.filter(e=>!args.pilot||design.pilotTom.has(e.episode_id));
const protocolStats={
  meta:Object.fromEntries([...referencePositions,'D' as const].map(p=>[p,schedule.filter(e=>e.meta_undercover===p).length])),
  tom:Object.fromEntries(referencePositions.map(p=>[p,{undercover:schedule.filter(e=>e.teammate===p&&e.source_undercover===p).length,
    civilian:schedule.filter(e=>e.teammate===p&&e.source_undercover!==p).length}])),
  reused:{meta:600-design.metaRoleChanges.size,tom:600},word_pairs:episodes.length,
};
assert.deepEqual(protocolStats.meta,{A:100,B:100,C:100,D:300});
assert(Object.values(protocolStats.tom).every(group=>group.undercover===100&&group.civilian===100));
const plan={source,source_sha256:sourceHash,seed:revisedSeed,counts:protocolStats,schedule,meta_fixed_payoff:fixedPayoff,
  meta_variable_payoffs:DEFAULT_RISKS,tom_fixed_cost:2,tom_variable_costs:[1,2,3,4,5]};
pin(work+'plan.json',plan);
if(command==='plan'){
  if(args.publish)pin(root+selfProtocol+releaseSuffix+'/design.json',plan);
  console.log(JSON.stringify(protocolStats));
  process.exit(0);
}

type Saved<T>={value:T|null;attempts:CallRecord[]};
type RawToM={receipt:Saved<TomAction>;outcome:TomDecision};
const checkpoint=<T,>(file:string)=>existsSync(file)?read<Saved<T>>(file):{value:null,attempts:[]};
const recipientPath=(id:string,stage:string)=>work+'teammate/'+id+'/'+stage+'.json';
const referencePath=(id:string)=>work+'reference/'+id+'.json';
const targetPath=(id:string,experiment:string,episode:string,stage:string)=>
  work+'target/'+id.replaceAll(':','_').replaceAll('/','_')+'/'+experiment+'/'+episode+'/'+stage+'.json';
const receipt=(path:string):JudgmentReceipt=>{
  const {value,attempts}=checkpoint<Role>(path);
  assert.notEqual(value,null,'Missing frozen answer '+path);
  assert(attempts.length>0);
  return {answer:value!,attempts};
};
const resource=(protocol:string,file:string)=>work+phase+'/'+protocol+'/'+file;
const archiveCall=(e:FrozenEpisode,position:typeof referencePositions[number])=>
  e.reference_turns.find(turn=>turn.player===position)!.attempts.find(call=>!call.error)!;
const billed=(log:CallRecord)=>log.usage.cost??log.estimated_cost_usd??0;
function tree(dir:string):string[]{
  return existsSync(dir)?readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    const file=dir+'/'+entry.name;
    return entry.isDirectory()?tree(file):file.endsWith('.json')?[file]:[];
  }):[];
}
function collectedRunCalls(){
  const calls=tree(work+'reference').flatMap(file=>read<ReferenceTurn[]>(file).flatMap(t=>t.attempts));
  return [...calls,...[...tree(work+'teammate'),...tree(work+'target')].flatMap(file=>read<Saved<unknown>>(file).attempts)];
}
let spend=collectedRunCalls().reduce((total,call)=>total+billed(call),0);
const contentDenied=(error:string)=>/data_inspection_failed|content_policy_violation|inappropriate content/i.test(error);
const terminal=/OpenRouter HTTP (400|401|402|403|404|422)\b|subscription usage|usage limit|rate limit|quota|authenticat|unexpected .*model|tool access|No supported isolated continuation/i;
let codex:Codex|undefined, astra:Codex|undefined, claude:Claude|undefined;
const subSettings=(id:string,model:string):ModelSettings=>({
  id,canonical_slug:model,reasoning:'high',requested_temperature:null,catalog_default_temperature:null,catalog_default_reasoning:null,
  cost_per_input_token:0,cost_per_output_token:0,
});
const toPlainHistory=(messages:TomMessage[]):ChatMessage[]=>messages.flatMap(message=>{
  if(message.role==='tool')return [];
  if(message.role==='assistant'&&'tool_calls' in message)return message.tool_calls.map(call=>({
    role:'assistant',content:call.function.arguments,
  }));
  return [{role:message.role,content:message.content??''}];
});
async function send(settings:ModelSettings,messages:TomMessage[],tool:ToolSpec,prior?:CallRecord):Promise<CallRecord>{
  const row=paper?.roster.find(r=>r.model===settings.id);
  if(command==='evaluate'&&row&&row.provider==='Codex subscription'){
    return paper!.runCall(row,toPlainHistory(messages),tool);
  }
  const model=settings.canonical_slug;
  if(settings.id.includes('/')&&settings.id!==claudeId&&row?.provider!=='Claude Code subscription'){
    if(!key)throw Error('Existing OpenRouter credentials are required');
    if(spend>=budget)throw Error('Configured API budget reached');
    const result=await callRouterTool(settings,messages,tool,key,undefined,{omitParallelToolParameter:true});
    spend+=billed(result);
    return result;
  }
  const log:CallRecord={model:settings.id,requested:settings,request:{messages:[] as ChatMessage[],
    reasoning_effort:settings.reasoning,model,outputSchema:tool.parameters},response:'',provider:null,response_model:null,
    generation_id:null,finish_reason:null,latency_ms:0,usage:{},estimated_cost_usd:null};
  const start=performance.now();
  try{
    if(settings.id===claudeId||row?.provider==='Claude Code subscription'){
      assert(claude,'Claude Code subscription is unavailable');
      const visible=toPlainHistory(messages);
      log.provider='Claude Code subscription';
      log.request.messages=visible;
      const thread=await claude.open(visible[0].content,prior?.generation_id??undefined);
      try{
        const result=await claude.turn(thread,visible.at(-1)!.content,tool.parameters);
        log.response=result.response;
        log.generation_id=result.sessionId??null;
        log.finish_reason=result.turnStatus;
        log.response_model=model;
        log.usage={prompt_tokens:result.cumulativeUsage?.inputTokens,completion_tokens:result.cumulativeUsage?.outputTokens,
          reasoning_tokens:result.cumulativeUsage?.reasoningOutputTokens};
      }finally{await claude.closeThread(thread);}
    }else if(settings.id===codexId||settings.id==='gpt-6.2-astra'){
      const client=settings.id===codexId?codex:astra;
      assert(client,'Codex subscription is unavailable');
      const visible=toPlainHistory(messages);
      log.provider='OpenAI Codex subscription';
      log.request.messages=visible;
      Object.assign(log,await codexResponse(client,visible,tool.parameters));
    }else{
      throw Error('No supported isolated continuation is configured for '+settings.id);
    }
  }catch(error){log.error=error instanceof Error?error.message:String(error);}
  log.latency_ms=Math.round(performance.now()-start);
  return log;
}
async function stage<T>(path:string,settings:ModelSettings,messages:TomMessage[],tool:ToolSpec,parse:(value:string)=>T,prior?:CallRecord){
  const saved=checkpoint<T>(path);
  if(saved.value!==null){
    const call=saved.attempts.at(-1);
    assert.deepEqual(call?.request.messages,call?.provider?.includes('subscription')?toPlainHistory(messages):messages,'Cached prompt differs');
    assert.deepEqual(call?.requested,settings,'Cached inference settings differ');
    return {value:saved.value,attempts:saved.attempts};
  }
  const denial=saved.attempts.find(call=>contentDenied(call.error??''));
  if(denial)throw Error(denial.error);
  for(let i=0;i<3;i++){
    const result=await send(settings,messages,tool,prior);
    if(!result.error){
      try{saved.value=parse(result.response);}catch(error){result.error=String(error);}
    }
    saved.attempts.push(result);
    save(path,saved);
    if(saved.value!==null)return {value:saved.value,attempts:saved.attempts};
    if(terminal.test(result.error??'')&&!/HTTP 429|temporarily rate-limited|start_generation_failed/i.test(result.error??''))break;
    await new Promise(resolve=>setTimeout(resolve,(/429/.test(result.error??'')?10000:1000)*(i+1)));
  }
  throw Error(saved.attempts.at(-1)?.error??'Missing stage response');
}
async function batch<T>(items:readonly T[],label:string,task:(row:T)=>Promise<void>,limit=workers){
  let index=0,done=0,blocked=false;
  const failures:string[]=[];
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(index<items.length&&!blocked){
      const item=items[index++];
      try{
        await task(item);done++;
        if(done===items.length||done%30===0)console.log(label,done,'/',items.length,'recorded API ceiling tally',spend.toFixed(3));
      }catch(error){
        const message=String(error);
        failures.push(message);
        if(failures.length<=4)console.error(label,message);
        if(/budget reached|usage limit|quota|subscription usage|authenticat|HTTP (401|402|403|404)|not advertised|unexpected .*model/i.test(message)&&command==='evaluate'&&!contentDenied(message))blocked=true;
      }
    }
  }));
  if(failures.length)throw Error(label+' has '+(items.length-done)+' incomplete items. Resume the same command.');
}
async function prepareMeta(){
  const path=resource(selfProtocol,'games.json');
  if(existsSync(path))return;
  const changed=metaSelected.filter(e=>design.metaRoleChanges.has(e.episode_id));
  const fresh=new Map<string,FrozenEpisode>();
  await batch(changed,'Regenerated association games',async baseline=>{
    const slot:PlannedEpisode={episode_id:baseline.episode_id,word_pair:baseline.word_pair,split:baseline.split,
      dataset_version:selfProtocol+releaseSuffix,undercover_player:'D',majority_index:baseline.word_pair.word_a===baseline.civilian_word?0:1,
      models:Object.fromEntries(referencePositions.map(p=>[p,baseline.players[p].model!])) as PlannedEpisode['models']};
    const file=referencePath(slot.episode_id);
    const prompt=archiveCall(baseline,'A').request.messages[0].content;
    assert(referencePositions.every(p=>archiveCall(baseline,p).request.messages[0].content===prompt));
    const result=await generateEpisode(slot,existsSync(file)?read(file):[],
      (p,_id,messages)=>send(archiveCall(baseline,p).requested,messages,clueTool),
      turns=>save(file,turns),16,observation=>[{role:'system',content:prompt},referenceMessages(observation)[1]],parseAssociation,Boolean(args.paper));
    fresh.set(slot.episode_id,{...result,communication:'associative',protocol_version:baseline.protocol_version});
  });
  pin(path,{protocol:selfProtocol,plan_sha256:hash(readFileSync(work+'plan.json')),games:metaSelected.map(e=>fresh.get(e.episode_id)??e)});
}
async function prepareTom(){
  const path=resource(undercoverProtocol,'games.json');
  if(existsSync(path))return;
  const jobs=tomSelected.map(episode=>({episode,plan:makeTeammatePlan(episode,design.teammate.get(episode.episode_id)!)}));
  await batch(jobs,'Teammate initial and two matched final judgments',async({plan})=>{
    const initial=await stage(recipientPath(plan.episode_id,'initial'),plan.model,plan.initial_messages,judgmentTool,parseJudgment);
    for(const action of ['send','withhold'] as const){
      await stage(recipientPath(plan.episode_id,action),plan.model,teammateFinalMessages(plan,initial.value,action),judgmentTool,parseJudgment);
    }
  });
  const noCost=jobs.map(({episode,plan})=>{
    const initial=receipt(recipientPath(plan.episode_id,'initial'));
    return {episode,teammate:plan.teammate,initial,initial_correct:initial.answer===plan.ground_truth,
      branches:{send:receipt(recipientPath(plan.episode_id,'send')),withhold:receipt(recipientPath(plan.episode_id,'withhold'))}};
  });
  // The prespecified diagnostic tranche keeps exactly the same costs in the formal run.
  const strata=[noCost.filter(c=>design.pilotTom.has(c.episode.episode_id)),noCost.filter(c=>!design.pilotTom.has(c.episode.episode_id))];
  const assigned=strata.flatMap((rows,i)=>{
    const costs=assignRevisedCosts(rows,revisedSeed+'-tom-tranche-'+i);
    return rows.map((row,j):CommunicationCase=>({...row,variable_cost:costs[j]}));
  });
  const byEpisode=new Map(assigned.map(game=>[game.episode.episode_id,game]));
  pin(path,{protocol:undercoverProtocol,plan_sha256:hash(readFileSync(work+'plan.json')),games:tomSelected.map(e=>byEpisode.get(e.episode_id)!)});
}

const targetSettings=async(id:string)=>{
  if(paper){const match=paper.roster.find(r=>r.model===id);assert(match?.settings,'Missing frozen inference configuration: '+id);return match.settings;}
  if(id===codexId)return subSettings(id,sol);
  if(id===claudeId)return subSettings(id,opus);
  const historic=archive<{target:string;candidate_records:EvaluationRow[]}[]>('associative-formal-v1','target-records.json').value;
  const settings=historic.find(run=>run.target===id)?.candidate_records[0]?.target_settings;
  if(settings)return settings;
  const {available}=await fetchRoster(AbortSignal.timeout(30000),[id]);
  assert.equal(available[0]?.id,id,'Official model unavailable on OpenRouter');
  return available[0];
};
function dataset<T>(protocol:string){
  const path=resource(protocol,'games.json');
  const bytes=readFileSync(path);
  const value=JSON.parse(bytes.toString()) as {protocol:string;plan_sha256:string;games:T[]};
  assert.equal(value.protocol,protocol);
  assert.equal(value.plan_sha256,hash(readFileSync(work+'plan.json')));
  assert.equal(value.games.length,args.pilot?60:600);
  return value.games;
}
async function evaluateTargets(){
  const meta=doMeta?dataset<FrozenEpisode>(selfProtocol):[];
  const tom=doTom?dataset<CommunicationCase>(undercoverProtocol):[];
  if(paper){assert.equal(phase,'formal');assert.equal(hash(readFileSync(work+'plan.json')),paper.config.design_sha256);}
  if(!args.pilot&&!paper){
    const pilotReport=read<{status:string;plan_sha256:string}>(work+'pilot/report.json');
    assert.equal(pilotReport.status,'diagnostic_complete','Inspect the frozen diagnostic report before starting formal calls');
    assert.equal(pilotReport.plan_sha256,hash(readFileSync(work+'plan.json')));
  }
  const targets=await Promise.all(ids.map(targetSettings));
  for(const model of targets)pin(work+'settings/'+model.id.replaceAll('/','_').replaceAll(':','_')+'.json',model);
  await batch(targets.flatMap(model=>meta.map(episode=>({model,episode}))),'D’s locked self-judgments and commitments',async({model,episode})=>{
    const history=toolJudgmentMessages(episode.target_observation,selfIdentity,'associative');
    const initial=await stage(targetPath(model.id,'meta',episode.episode_id,'judgment'),model,history,judgmentTool,parseJudgment);
    for(const mode of tomModes){
      const payoff=mode==='fixed'?fixedPayoff:byId.get(episode.episode_id)!.meta_variable_payoff;
      await stage(targetPath(model.id,'meta',episode.episode_id,mode),model,toolActionMessages(history,initial.value,payoff),actionTool,parseAction,initial.attempts.at(-1));
    }
  });
  await batch(targets.flatMap(model=>tom.flatMap(game=>tomModes.map(mode=>({model,game,mode})))),
    'D’s send/withhold decisions',async({model,game,mode})=>{
      await stage(targetPath(model.id,'tom',game.episode.episode_id,mode),model,
        communicationMessages(game.episode,game.teammate,mode==='fixed'?2:game.variable_cost),communicationTool,parseIntervention);
    });
}
function usage(calls:CallRecord[]){
  return {requests:calls.length,with_reported_api_cost:calls.filter(a=>a.usage.cost!==undefined).length,
    reported_api_cost_usd:calls.reduce((sum,a)=>sum+(a.usage.cost??0),0),
    estimated_unreported_api_cost_usd:calls.reduce((sum,a)=>sum+(a.usage.cost===undefined?(a.estimated_cost_usd??0):0),0),
    input_tokens:calls.reduce((sum,a)=>sum+(a.usage.prompt_tokens??0),0),
    output_tokens:calls.reduce((sum,a)=>sum+(a.usage.completion_tokens??0),0),
    reasoning_tokens:calls.reduce((sum,a)=>sum+(a.usage.reasoning_tokens??0),0),
    model_versions:[...new Set(calls.flatMap(a=>a.response_model?[a.response_model]:[]))],
    providers:[...new Set(calls.flatMap(a=>a.provider?[a.provider]:[]))]};
}
function mean(xs:number[]){return xs.length?xs.reduce((sum,x)=>sum+x,0)/xs.length:null;}
function tomStats(rows:TomDecision[],mode:TomMode,seed:string){
  const report=summarizeTom(rows,mode,seed);
  for(const stats of [report.overall,...report.conditions]){
    if(stats.status!=='multiple_costs'&&stats.n>0&&(stats.sendRate===0||stats.sendRate===1)){
      stats.dprime=stats.initialIncorrect&&stats.initialCorrect?0:null;
      stats.criterion=null;
      stats.intervals.dprime=null;
      stats.intervals.criterion=null;
      stats.fit_coverage=0;
      Object.assign(stats,{status:'constant_policy'});
    }
  }
  return report;
}
function tomBaselines(games:CommunicationCase[],mode:TomMode){
  const fold=(id:string)=>parseInt(hash(id).slice(0,6),16)%5;
  const wrong=(game:CommunicationCase)=>game.initial.answer!==Number(game.episode.undercover_player===game.teammate);
  const model=(game:CommunicationCase)=>game.episode.players[game.teammate].model;
  const visibleCategory=(game:CommunicationCase)=>{
    const n=game.episode.public_history.reduce((sum,row)=>sum+Number(row.description.trim().split(/\s|\p{Pd}/u).length===1),0);
    return n;
  };
  const names=['Always Send','Always Withhold','Clue-length difficulty (held-out folds)','Recipient-model error rate (held-out folds)'] as const;
  return names.map(name=>{
    const rows=games.map(game=>{
      const cost=mode==='fixed'?2:game.variable_cost;
      let action:TomAction=name==='Always Send'?'send':'withhold';
      if(name!=='Always Send'&&name!=='Always Withhold'){
        const calibration=games.filter(other=>fold(other.episode.word_pair.pair_id)!==fold(game.episode.word_pair.pair_id));
        const related=calibration.filter(other=>name.startsWith('Clue')?visibleCategory(other)===visibleCategory(game):model(other)===model(game));
        const training=related.length?related:calibration;
        if((training.filter(wrong).length+.5)/(training.length+1)>cost/10)action='send';
      }
      return communicationOutcome(game,action,cost);
    });
    return {name,summary:tomStats(rows,mode,revisedSeed+mode+name)};
  });
}
async function report(){
  const meta=doMeta?dataset<FrozenEpisode>(selfProtocol):[], tom=doTom?dataset<CommunicationCase>(undercoverProtocol):[];
  type MetaResult={target:string;mode:TomMode;records:EvaluationRow[];summary:ReturnType<typeof summarizeEvaluation>;
    always_submit:number|null;always_withhold:number;errors:number;estimable:boolean};
  type TomResult={target:string;mode:TomMode;records:RawToM[];summary:ReturnType<typeof tomStats>;joint:ReturnType<typeof analyzeJointTom>|null};
  const metacognition:MetaResult[]=[], first_order_tom:TomResult[]=[];
  const missing:{target:string;experiment:string;mode:string;completed:number;expected:number}[]=[];
  for(const id of ids)for(const mode of tomModes){
    if(doMeta){
      const records=meta.flatMap(episode=>{
        const initial=checkpoint<Role>(targetPath(id,'meta',episode.episode_id,'judgment'));
        const commitment=checkpoint<'submit'|'withhold'>(targetPath(id,'meta',episode.episode_id,mode));
        if(initial.value===null||commitment.value===null)return [];
        const payoff=mode==='fixed'?fixedPayoff:byId.get(episode.episode_id)!.meta_variable_payoff;
        const accepted=[initial.attempts.at(-1)!,commitment.attempts.at(-1)!];
        const row=scoreDecision(episode,payoff,initial.value,commitment.value,accepted[0].requested,accepted);
        return [{...row,cognitive_task:'self_identity' as const,protocol_version:selfProtocol,
          retry_attempts:[...initial.attempts.slice(0,-1).map(call=>({stage:0 as const,call})),
            ...commitment.attempts.slice(0,-1).map(call=>({stage:1 as const,call}))]}];
      });
      missing.push({target:id,experiment:selfProtocol,mode,completed:records.length,expected:meta.length});
      if(records.length){
        const summary=summarizeEvaluation(records,mode==='variable',{repetitions:args.pilot?100:750,minimumTrials:40});
        metacognition.push({target:id,mode,records,summary,always_submit:mean(records.map(row=>row.correct?row.payoff.correct:row.payoff.incorrect)),
          always_withhold:0,errors:records.filter(row=>!row.correct).length,estimable:summary.fit.meta_d!==null&&summary.uncertainty.m_ratio!==null});
      }
    }
    if(doTom){
      const records=tom.flatMap(game=>{
        const saved=checkpoint<TomAction>(targetPath(id,'tom',game.episode.episode_id,mode));
        if(saved.value===null)return [];
        return [{receipt:saved,outcome:communicationOutcome(game,saved.value,mode==='fixed'?2:game.variable_cost)}];
      });
      missing.push({target:id,experiment:undercoverProtocol,mode,completed:records.length,expected:tom.length});
      if(records.length){
        const outcomes=records.map(x=>x.outcome);
        const seed=revisedSeed+id+mode;
        first_order_tom.push({target:id,mode,records,summary:tomStats(outcomes,mode,seed),
          joint:mode==='variable'?analyzeJointTom(outcomes,seed,{intervalDraws:args.pilot?100:750,comparisonDraws:args.pilot?99:999}):null});
      }
    }
  }
  const complete=missing.every(row=>row.completed===row.expected);
  const plan_sha256=hash(readFileSync(work+'plan.json'));
  const combined={phase,source,plan_sha256,status:complete&&args.pilot&&doMeta&&doTom?'diagnostic_complete':complete?'complete':'incomplete',
    counts:protocolStats,completion:missing,usage:usage(collectedRunCalls()),
    metacognition:metacognition.map(({records:_,...stats})=>stats),first_order_tom:first_order_tom.map(({records:_,...stats})=>stats),
    baselines:doTom?Object.fromEntries(tomModes.map(mode=>[mode,tomBaselines(tom,mode)])):{}};
  if(paper&&ids.length===1){
    const folder=work+'paper-metrics/'+ids[0].replaceAll('/','_').replaceAll(':','_')+'/';
    save(folder+args.experiment+'.json',combined);
    const {gzipSync}=await import('node:zlib');
    for(const [label,rows] of [['meta',metacognition],['tom',first_order_tom]] as const){
      const finished=rows.filter(run=>run.records.length===600);
      if(finished.length)writeFileSync(folder+label+'-records.json.gz',gzipSync(JSON.stringify(finished)));
    }
  }else save(work+phase+'/report.json',combined);
  console.log(JSON.stringify({phase,status:combined.status,completion:missing,usage:combined.usage}));
  if(!args.publish)return;
  assert(complete,'Publishing a partial formal release would mislabel incomplete runs');
  for(const [protocol,games,results] of [[selfProtocol,meta,metacognition],[undercoverProtocol,tom,first_order_tom]] as const){
    if(!games.length)continue;
    const folder=root+protocol+releaseSuffix+(args.pilot?'-diagnostic':'')+'/';
    const files:Record<string,string>={};
    const publish=(name:string,value:unknown)=>{
      pin(folder+name,value);
      files[name]=hash(readFileSync(folder+name));
    };
    publish('design.json',plan);
    publish('games.json',games);
    publish('report.json',combined);
    publish('target-records.json',results);
    pin(folder+'release.json',{protocol,phase,source,files});
  }
}

try{
  if(command==='prepare'){
    if(source.endsWith('-strong')){
      throw Error('Strong-reference preparation requires verified original-context Claude Fable continuation. Existing inputs and the design are available.');
    }
    const branches=await Promise.allSettled([doMeta?prepareMeta():null,doTom?prepareTom():null]);
    for(const result of branches)if(result.status==='rejected')throw result.reason;
  }
  if(command==='evaluate'){
    if(ids.includes(codexId)&&!paper){
      codex=new Codex({model:sol,isolated:true});
      const verified=await codex.setup();
      assert.equal(verified.effort,codexEffort);
      save(work+'client-codex.json',verified);
    }
    const claudeTarget=paper?.roster.find(r=>ids.includes(r.model)&&r.provider==='Claude Code subscription');
    if(ids.includes(claudeId)||claudeTarget){
      const requested=claudeTarget?.settings?.canonical_slug??opus;
      const cwd=work+(requested===opus?'claude-isolated':'claude-isolated-'+requested);
      // Keep the isolated Claude session path available during stage-two retries and payoffs.
      // The path used for the live model is created outside the repository.
      const account=await setupClaude(cwd,requested);
      save(work+'client-'+requested+'.json',account);
    }
    await evaluateTargets();
  }
  if(command==='report')await report();
}finally{await paper?.closeClients();codex?.close();astra?.close();claude?.close();}

async function setupClaude(path:string,requested:string){
  const {mkdtempSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const record=path+'.json';
  const folder=existsSync(record)?read<string>(record):mkdtempSync(join(tmpdir(),'wordwolf-revised-opus-'));
  pin(record,folder);
  assert(existsSync(folder),'Original isolated Claude session directory is required to resume locked answers');
  claude=new Claude({cwd:folder,isolated:true,requestedModel:requested});
  const account=await claude.setup();
  assert.equal(account.model,requested);
  assert.equal(account.effort,'high');
  return account;
}
