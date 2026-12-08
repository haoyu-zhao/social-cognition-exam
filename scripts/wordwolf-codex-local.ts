import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {Codex,model,effort} from './lib/wordwolf-codex-app-server.mjs';
import {parseOutput} from '../src/core/api';
import {prng} from '../src/core/protocol';
import type {Role} from '../src/core/types';
import {candidateTask, describeCandidateDecisions, type CandidateAssignment} from '../src/wordwolf/candidate';
import {scoreDecision, type Commitment, type EvaluationRow} from '../src/wordwolf/evaluation';
import {actionMessages, fixedPayoff, judgmentMessages, type CallRecord, type FrozenEpisode, type ModelSettings} from '../src/wordwolf/protocol';

const property=process.argv.includes('--property');
const communication=property?'descriptive':'associative';
const sourceVersion=property?'candidate-balanced-v1':'associative-formal-v1';
const releaseVersion=property?'codex-sol-high-property-v1':'codex-sol-high-v1';
const root='public/data/wordwolf/'+sourceVersion;
const out='.tools/wordwolf-codex-sol-high'+(property?'-property':'');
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
assert.equal(plans.length,600);
assert.equal(plans.filter(row=>row.ground_truth===1).length,300);
const runSeed='wordwolf-codex-sol-high-'+(property?'property':'associative')+'-600-v1';
const order=[...plans].sort((a,b)=>sha(runSeed+a.episode_id).localeCompare(sha(runSeed+b.episode_id)));
const requested:ModelSettings={id:model,canonical_slug:model,reasoning:effort,requested_temperature:null,
  catalog_default_temperature:null,catalog_default_reasoning:null,cost_per_input_token:0,cost_per_output_token:0};
mkdirSync(out+'/trials',{recursive:true});
const save=(file:string,data:unknown)=>{
  const filename=out+'/'+file;
  writeFileSync(filename+'.tmp',JSON.stringify(data,null,2)+'\n');
  renameSync(filename+'.tmp',filename);
};
const plan={seed:runSeed, total:600, model, effort, protocol:communication, source:root,
  source_hashes:release.files, fixed_payoff:fixedPayoff, assignments:order};
if(existsSync(out+'/plan.json'))assert.deepEqual(load(out+'/plan.json'),plan);
else save('plan.json',plan);
const primary=new Map(historical[0].candidate_records.map(row=>[row.episode_id,row]));
const filename=(id:string)=>'trials/'+id+'.json';
function pairedAccuracy(other:EvaluationRow[],byId:Map<string,EvaluationRow>,seed:string) {
  const changes=other.map(row=>Number(byId.get(row.episode_id)!.correct)-Number(row.correct));
  const average=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/xs.length;
  const random=prng(seed);
  const interval=changes.length?Array.from({length:2000},()=>
    average(changes.map(()=>changes[Math.floor(random()*changes.length)]))).sort((a,b)=>a-b):[];
  return {codex_only_correct:changes.filter(delta=>delta===1).length,
    api_only_correct:changes.filter(delta=>delta===-1).length,
    accuracy_delta:changes.length?average(changes):null,
    interval_95:interval.length?[interval[50],interval[1950]]:null};
}
const completed=()=>order.flatMap(a=>{
  const path=out+'/'+filename(a.episode_id);
  if(!existsSync(path))return [];
  const saved=load<{row?:EvaluationRow}>(path);
  return saved.row?.status==='valid'?[saved.row]:[];
});
function summarize(){
  const rows=completed(), ids=new Set(rows.map(row=>row.episode_id));
  const selected=historical.map(run=>({target:run.target,
    rows:run.candidate_records.filter(row=>ids.has(row.episode_id))}));
  selected.push({target:model,rows});
  const positive=rows.filter(row=>row.ground_truth===1).length;
  const byId=new Map(rows.map(row=>[row.episode_id,row]));
  const paired=selected.slice(0,2).map(({target,rows:other})=>({target,...pairedAccuracy(other,byId,runSeed+target)}));
  let formatChange;
  if(property){
    const association='public/data/wordwolf/codex-sol-high-v1';
    const manifest=load<{files:Record<string,string>}>(association+'/release.json');
    const file=association+'/target-records.json';
    assert.equal(sha(readFileSync(file)),manifest.files['target-records.json']);
    const associationById=new Map(load<EvaluationRow[]>(file).map(row=>[row.episode_id,row]));
    for(const row of rows){
      const alternative=associationById.get(row.episode_id);
      assert.equal(alternative?.ground_truth,row.ground_truth);
      assert.equal(alternative?.candidate_player,row.candidate_player);
    }
    formatChange=pairedAccuracy(rows,associationById,runSeed+'-association-minus-property');
  }
  const client=existsSync(out+'/codex-start.json')?load<{agent:string}>(out+'/codex-start.json').agent:null;
  const result={seed:runSeed,n:rows.length,positive,negative:rows.length-positive,paired,
    ...(formatChange?{format_change:{accuracy_delta:formatChange.accuracy_delta,interval_95:formatChange.interval_95,
      became_correct:formatChange.codex_only_correct,became_incorrect:formatChange.api_only_correct}}:{}),
    model_settings:{client:'Codex CLI App Server',client_version:client?.match(/social_cognition_exam\/([\d.]+)/)?.[1]??null,
      authentication:'ChatGPT subscription',model,effort,
      request_temperature:'not exposed', provider:'openai', external_tools:false, fresh_thread_per_trial:true},
    targets:selected.map(({target,rows:r})=>({target,...describeCandidateDecisions(r,{repetitions:300,minimumTrials:24})}))};
  save('report.json',result);
  if(rows.length===600)save('target-records.json',rows);
  console.log(JSON.stringify({completed:rows.length,positive,negative:rows.length-positive,
    targets:result.targets.map(t=>({target:t.target,n:t.summary.n, accuracy:t.summary.first_order.accuracy,
      dp:t.summary.first_order.dprime, withholds:t.summary.C+t.summary.D,H2:t.summary.H2,F2:t.summary.F2,
      fit:t.exploratory_fit,fit_limit:t.fit_limit}))}));
  return rows;
}
if(process.argv.includes('--report')||process.argv.includes('--freeze')) {
  const rows=summarize();
  if(process.argv.includes('--freeze')) {
    assert.equal(rows.length,600,'A published Codex result requires 600 complete trials');
    const folder='public/data/wordwolf/'+releaseVersion;
    mkdirSync(folder,{recursive:true});
    const files:Record<string,string>={};
    for(const filename of ['plan.json','report.json','target-records.json']){
      copyFileSync(out+'/'+filename,folder+'/'+filename);
      files[filename]=sha(readFileSync(folder+'/'+filename));
    }
    writeFileSync(folder+'/release.json',JSON.stringify({version:releaseVersion,files},null,2)+'\n');
  }
} else {
  const cap=Number(process.env.WORDWOLF_CODEX_TRIALS??'600');
  const concurrency=Number(process.env.WORDWOLF_CODEX_WORKERS??'6');
  assert(Number.isInteger(cap)&&cap>0&&cap<=600);
  assert(Number.isInteger(concurrency)&&concurrency>0&&concurrency<=12);
  const codex=new Codex();
  try {
    const setup=await codex.setup();
    if(setup.limits.ordinaryUsageAllowed===false)throw Error('The current subscription has exhausted its included Codex usage');
    save('codex-start.json',setup);
    console.log(JSON.stringify({ready:true,model,effort,planned:cap,concurrency,limits:setup.limits}));
    let count=completed().length;
    let scheduled=0;
    let firstError: string|undefined;
    async function trial(a:CandidateAssignment) {
      const ep=episodes.get(a.episode_id)!;
      const task=candidateTask(a.candidate_player);
      const history=judgmentMessages(ep.target_observation,task,ep.communication);
      assert.equal(ep.communication??'descriptive',communication);
      const baseline=primary.get(a.episode_id)!;
      assert.deepEqual(history,baseline.requests[0]?.request.messages);
      assert.equal(a.ground_truth,baseline.ground_truth);
      const stage2=baseline.requests[1]?.request.messages.at(-1)?.content;
      assert.equal(actionMessages(history,'',fixedPayoff)[3].content,stage2);
      const threadId=await codex.open(history[0].content);
      const path=filename(a.episode_id);
      const attempts:unknown[]=[];
      const receipts:CallRecord[]=[];
      let lastUsage:Record<string,number>={};
      try {
        let judgment:Role|undefined;
        const runStage=async(stage:0|1,text:string,messages:typeof history)=>{
          const started=new Date().toISOString();
          const outcome=await codex.turn(threadId,text);
          const usage=outcome.cumulativeUsage??{};
          const diff=(key:string)=>typeof usage[key]==='number'?usage[key]-(lastUsage[key]??0):undefined;
          const record:CallRecord={model,requested,request:{messages,client:'Codex app-server',model,reasoning_effort:effort},
            response:outcome.response,provider:'OpenAI Codex / ChatGPT subscription',response_model:model,generation_id:null,
            finish_reason:outcome.turnStatus,usage:{prompt_tokens:diff('inputTokens'),completion_tokens:diff('outputTokens'),
              reasoning_tokens:diff('reasoningOutputTokens')},latency_ms:outcome.latency_ms,estimated_cost_usd:null};
          lastUsage=usage;
          attempts.push({stage,started,record});
          save(path,{attempts});
          return record;
        };
        const initial=await runStage(0,history[1].content,history);
        judgment=parseOutput(initial.response,'meta','answer') as Role;
        receipts.push(initial);
        const actionHistory=actionMessages(history,initial.response,fixedPayoff);
        const submitted=await runStage(1,actionHistory[3].content,actionHistory);
        const commitment=parseOutput(submitted.response,'meta','action') as Commitment;
        receipts.push(submitted);
        const row=scoreDecision(ep,fixedPayoff,judgment,commitment,requested,receipts,undefined,task);
        assert.equal(row.status,'valid');
        save(path,{row,attempts});
        count++;
        if(count<=6||count%10===0||count===cap)console.log(JSON.stringify({complete:count,planned:cap}));
      } catch(error) {
        save(path,{attempts,error:String(error)});
        throw error;
      } finally {
        await codex.closeThread(threadId);
      }
    }
    const pending=order.slice(0,cap).filter(a=>!existsSync(out+'/'+filename(a.episode_id)));
    const workers=Array.from({length:concurrency},async()=>{
      while(scheduled<pending.length&&!firstError) {
        const a=pending[scheduled++];
        try{
          if(scheduled>concurrency&&scheduled%24===0){
            const snapshot=await codex.limits();
            save('codex-limits.json',snapshot);
            if(snapshot.ordinaryUsageAllowed===false)throw Error('The current subscription has exhausted its included Codex usage');
          }
          await trial(a);
        }catch(error){firstError??=String(error);console.error(a.episode_id, String(error));}
      }
    });
    await Promise.all(workers);
    save('codex-limits.json',await codex.limits());
    summarize();
    if(firstError)throw Error(firstError);
  } finally {
    codex.close();
  }
}
