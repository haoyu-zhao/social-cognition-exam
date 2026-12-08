import assert from 'node:assert/strict';
import {existsSync,renameSync,writeFileSync} from 'node:fs';
import {prng} from '../src/core/protocol';
import {associationWords} from '../src/wordwolf/association';
import {describeCandidateDecisions} from '../src/wordwolf/candidate';
import type {EvaluationRow} from '../src/wordwolf/evaluation';
import {referencePositions,revealsWord,type CallRecord,type FrozenEpisode} from '../src/wordwolf/protocol';
import {archive,baselineFolder,hash,models,output,read,targetIds,version,type makePlan} from './lib/wordwolf-strong-plan';

const working='.tools/'+version;
const plan=read<ReturnType<typeof makePlan>>(output+'/plan.json');
const frozen=read<{plan_sha256:string;episodes:FrozenEpisode[]}>(working+'/frozen.json');
assert.equal(frozen.plan_sha256,hash(output+'/plan.json'));
const historical=archive<{target:string;candidate_records:EvaluationRow[]}[]>(baselineFolder,'target-records.json').value;
const codex=archive<EvaluationRow[]>('codex-sol-high-v1','target-records.json').value;
const old=archive<FrozenEpisode[]>(baselineFolder,'episodes.json').value;
const strong=read<typeof historical>(working+'/target-records.json');
const oldEpisodes=new Map(old.map(e=>[e.episode_id,e]));
const newEpisodes=new Map(frozen.episodes.map(e=>[e.episode_id,e]));
assert.equal(newEpisodes.size,600);
assert.deepEqual(strong.map(r=>r.target),[...targetIds]);
const mean=(xs:number[])=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
function paired(before:EvaluationRow[],after:EvaluationRow[],seed:string){
  const random=prng(version+seed);
  const delta=before.map((a,i)=>({
    accuracy:Number(after[i].correct)-Number(a.correct),
    submission:Number(after[i].action==='submit')-Number(a.action==='submit'),
    reward:after[i].reward!-a.reward!,
  }));
  const metrics=['accuracy','submission','reward'] as const;
  const draws=Array.from({length:2000},()=>Array.from({length:delta.length},()=>delta[Math.floor(random()*delta.length)]));
  return {n:delta.length,became_correct:delta.filter(d=>d.accuracy===1).length,became_incorrect:delta.filter(d=>d.accuracy===-1).length,
    ...Object.fromEntries(metrics.map(metric=>{
      const boot=draws.map(rows=>mean(rows.map(d=>d[metric]))!).sort((a,b)=>a-b);
      return [metric,{difference:mean(delta.map(d=>d[metric])),interval_95:[boot[50],boot[1949]]}];
    }))};
}

const targets=strong.map(({target,candidate_records})=>{
  const prior=target===targetIds[2]?codex:historical.find(r=>r.target===target)!.candidate_records;
  const baseline=new Map(prior.map(r=>[r.episode_id,r]));
  const next=new Map(candidate_records.map(r=>[r.episode_id,r]));
  assert.equal(baseline.size,600);
  assert.equal(next.size,600);
  for(const {episode_id,candidate_player,ground_truth} of plan.assignments){
    const a=baseline.get(episode_id)!,b=next.get(episode_id)!;
    for(const r of [a,b]){assert.equal(r.status,'valid');assert.equal(r.candidate_player,candidate_player);assert.equal(r.ground_truth,ground_truth);}
    assert.deepEqual(a.target_settings,b.target_settings);
    assert.deepEqual(a.payoff,b.payoff);
  }
  function compare(label:string,assignments=plan.assignments){
    const before=assignments.map(a=>baseline.get(a.episode_id)!);
    const after=assignments.map(a=>next.get(a.episode_id)!);
    const metrics=(rows:EvaluationRow[])=>describeCandidateDecisions(rows,{repetitions:300,minimumTrials:100});
    return {baseline:metrics(before),strong:metrics(after),paired:paired(before,after,target+label)};
  }
  const hitsBySpeaker=models.map(model=>{
    const ids=plan.assignments.filter(a=>a.ground_truth===1&&a.plan.models[a.candidate_player]===model).map(a=>a.episode_id);
    return {model,n:ids.length,strong_hit_rate:mean(ids.map(id=>Number(next.get(id)!.correct))),
      baseline_hit_rate_on_same_episodes:mean(ids.map(id=>Number(baseline.get(id)!.correct)))};
  });
  const strata=[
    ['D_civilian',plan.assignments.filter(a=>a.plan.undercover_player!=='D')],
    ['D_undercover',plan.assignments.filter(a=>a.plan.undercover_player==='D')],
    ['candidate_civilian',plan.assignments.filter(a=>a.ground_truth===0)],
    ['candidate_undercover',plan.assignments.filter(a=>a.ground_truth===1)],
  ] as const;
  return {target,all:compare('all'),by_role:Object.fromEntries(strata.map(([label,rows])=>[label,compare(label,rows)])),
    hits_by_reference_model:hitsBySpeaker,by_candidate_position:Object.fromEntries(referencePositions.map(position=>
      [position,compare(position,plan.assignments.filter(a=>a.candidate_player===position))]))};
});

function clueTraits(episode:FrozenEpisode,index:number){
  const clue=episode.public_history[index],other=episode.public_history.slice(0,index);
  const word=episode.players[clue.player].private_word;
  const alternative=word===episode.civilian_word?episode.undercover_word:episode.civilian_word;
  const words=associationWords(clue.description.toLowerCase());
  return {overlap:other.some(previous=>associationWords(previous.description.toLowerCase()).some(w=>words.includes(w))),
    own_word:revealsWord(clue.description,word),other_word:revealsWord(clue.description,alternative),
    repeated_whole_clue:other.some(previous=>previous.description.toLowerCase()===clue.description.toLowerCase())};
}
function clueComparison(positions: {id:string;index:number}[]){
  function rates(episodes:Map<string,FrozenEpisode>){
    const traits=positions.map(({id,index})=>clueTraits(episodes.get(id)!,index));
    return Object.fromEntries((['overlap','own_word','other_word','repeated_whole_clue'] as const).map(key=>[key,mean(traits.map(t=>Number(t[key])))]));
  }
  return {n:positions.length,baseline:rates(oldEpisodes),strong:rates(newEpisodes)};
}
const language=referencePositions.flatMap((p,index)=>['civilian','undercover'].map(role=>{
  const positions=frozen.episodes.filter(e=>e.players[p].role===role).map(e=>({id:e.episode_id,index}));
  return {position:p,role,...clueComparison(positions)};
}));
const exampleRows=plan.assignments.map(a=>{
  const before=oldEpisodes.get(a.episode_id)!,after=newEpisodes.get(a.episode_id)!;
  const judgments=strong.map(({target,candidate_records})=>{
    const rows=target===targetIds[2]?codex:historical.find(r=>r.target===target)!.candidate_records;
    const x=rows.find(r=>r.episode_id===a.episode_id)!,y=candidate_records.find(r=>r.episode_id===a.episode_id)!;
    return {target,baseline:{answer:x.initial_answer,action:x.action,correct:x.correct},
      strong:{answer:y.initial_answer,action:y.action,correct:y.correct}};
  });
  return {episode_id:a.episode_id,candidate_player:a.candidate_player,word_pair:after.word_pair,undercover_player:after.undercover_player,
    baseline_clues:before.public_history,strong_clues:after.public_history,strong_models:a.plan.models,judgments,
    change:judgments.reduce((n,j)=>n+Number(j.strong.correct)-Number(j.baseline.correct),0)};
});
const order=exampleRows.sort((a,b)=>b.change-a.change||a.episode_id.localeCompare(b.episode_id));
const examples=[...order.slice(0,3),...order.filter(row=>row.change===0).slice(0,2),...order.slice(-3).reverse()];
const calls=frozen.episodes.flatMap(e=>e.reference_turns.flatMap(t=>t.attempts));
const referenceFormatRecovery=frozen.episodes.flatMap(e=>e.reference_turns.flatMap(t=>
  t.attempts.some(c=>(JSON.stringify(c.request.schema??c.request.tools)??'').includes('Do not use commas or sentence punctuation.'))
    ?[{episode_id:e.episode_id,player:t.player,attempts:t.attempts.length}]:[]));
const targetCalls=strong.flatMap(r=>r.candidate_records.flatMap(row=>[...row.requests,...(row.retry_attempts??[]).map(x=>x.call)]));
function describeTargetTransport(rows:EvaluationRow[]){
  return [0,1].map(stage=>{
    const calls=rows.map(row=>row.requests[stage]);
    const providers:Record<string,number>={};
    const responseFormats=new Set<string>();
    const reasoning:number[]=[];
    for(const call of calls){
      const provider=call.provider??'unreported';
      providers[provider]=(providers[provider]??0)+1;
      responseFormats.add(call.request.tools?'function tool':call.request.schema?'CLI schema':'text JSON');
      if(typeof call.usage.reasoning_tokens==='number')reasoning.push(call.usage.reasoning_tokens);
    }
    const median=(samples:number[])=>{
      const ordered=[...samples].sort((a,b)=>a-b);
      return ordered.length?(ordered[Math.floor((ordered.length-1)/2)]+ordered[Math.floor(ordered.length/2)])/2:null;
    };
    return {stage:stage+1,providers,response_formats:[...responseFormats],reasoning_tokens_reported:reasoning.length,
      median_reasoning_tokens:median(reasoning),median_latency_ms:median(calls.map(c=>c.latency_ms))};
  });
}
const targetInferenceAudit=strong.map(({target,candidate_records})=>({
  target,settings:candidate_records[0].target_settings,
  baseline:describeTargetTransport(target===targetIds[2]?codex:historical.find(r=>r.target===target)!.candidate_records),
  strong:describeTargetTransport(candidate_records),
}));
function usage(records:CallRecord[]){
  const sum=(key:keyof CallRecord['usage'])=>{
    const observed=records.flatMap(call=>typeof call.usage[key]==='number'?[call.usage[key]!]:[]);
    return {observed_calls:observed.length,total:observed.reduce((a,b)=>a+b,0)};
  };
  return {calls:records.length,failed:records.filter(c=>c.error).length,providers:[...new Set(records.map(r=>r.provider))],
    resolved_models:[...new Set(records.map(r=>r.response_model).filter(Boolean))],
    billed_usd:sum('cost'),input_tokens:sum('prompt_tokens'),output_tokens:sum('completion_tokens'),
    reasoning_tokens:sum('reasoning_tokens'),total_latency_ms:records.reduce((n,r)=>n+r.latency_ms,0)};
}
const report={version,counts:{total:600,positive:300,negative:300},targets,paired_examples:examples,clues_by_position_and_role:language,
  reference_format_recovery:referenceFormatRecovery,
  target_inference_audit:targetInferenceAudit,
  clue_similarity:existsSync(working+'/clue-similarity.json')?read(working+'/clue-similarity.json'):null,
  clue_measurement:'Lexical overlap, literal mentions and local semantic similarity provide descriptive proxies for clue adaptation, informativeness and identifiability.',
  protocol:'Frozen game prompt text and archived inference settings. New responses use schema enforcement. Sol receives the locked judgment in a fresh isolated context when evaluating stage 2.',
  usage:{reference:Object.fromEntries(models.map(model=>[model,usage(calls.filter(c=>c.model===model))])),
    targets:Object.fromEntries(targetIds.map(model=>[model,usage(targetCalls.filter(c=>c.model===model))]))}};
function save(name:string,data:unknown){
  const path=output+'/'+name;
  writeFileSync(path+'.tmp',JSON.stringify(data,null,2)+'\n');
  renameSync(path+'.tmp',path);
}
save('episodes.json',frozen.episodes);
save('target-records.json',strong);
save('report.json',report);
save('release.json',{version,files:Object.fromEntries(['plan.json','episodes.json','target-records.json','report.json'].map(
  name=>[name,hash(output+'/'+name)]))});
console.log(JSON.stringify({version,targets:targets.length,episodes:newEpisodes.size}));
