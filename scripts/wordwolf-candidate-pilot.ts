import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import config from '../configs/wordwolf-candidate-v1.json';
import {prng} from '../src/core/protocol';
import {assignCandidate,candidateConditions,candidateTask,describeCandidateDecisions,type CandidateAssignment} from '../src/wordwolf/candidate';
import {evaluateEpisode,type EvaluationRow} from '../src/wordwolf/evaluation';
import {callRouterTool,fetchRoster} from '../src/wordwolf/openrouter';
import {fixedPayoff,referencePositions,type CallRecord,type FrozenEpisode,type ModelSettings,type ReferencePosition} from '../src/wordwolf/protocol';

const source='public/data/wordwolf/strategic-v1';
const output='public/data/wordwolf/candidate-v1';
const working='.tools/wordwolf-candidate-v1';
const read=<T,>(file:string):T=>JSON.parse(readFileSync(file,'utf8'));
const sha=(input:string|Buffer)=>createHash('sha256').update(input).digest('hex');
const hash=(path:string)=>sha(readFileSync(path));
const release=read<{files:Record<string,string>}>(source+'/release.json');
const inputs=['episodes-B.json','target-records.json','audit-ab.json','audit-bc.json'];
for(const file of inputs)if(hash(source+'/'+file)!==release.files[file])throw Error('Strategic input fingerprint mismatch: '+file);
if(config.metacognition.correct_reward!==fixedPayoff.correct||config.metacognition.incorrect_reward!==fixedPayoff.incorrect||
  config.metacognition.withhold_reward!==fixedPayoff.withhold)throw Error('Pilot payoff configuration mismatch');
const episodes=read<FrozenEpisode[]>(source+'/episodes-B.json');
const byEpisode=new Map(episodes.map(episode=>[episode.episode_id,episode]));
function shuffle<T>(items:readonly T[],label:string){
  return items.map((item,index)=>({item,key:sha(config.seed+'|'+label+'|'+index)}))
    .sort((x,y)=>x.key.localeCompare(y.key)).map(row=>row.item);
}
const n=config.episodes_per_role_condition;
const assignments:CandidateAssignment[]=[];
for (const actual of referencePositions) {
  const strata=shuffle(episodes.filter(episode=>episode.undercover_player===actual),'candidate-stratum-'+actual);
  if(strata.length!==2*n/3)throw Error('Expected balanced reference undercover positions in the development source');
  const [first,second]=referencePositions.filter(position=>position!==actual);
  for (const [index,episode] of strata.entries()) {
    const candidate=index<n/3?actual:index<n/2?first:second;
    assignments.push(assignCandidate(episode,candidate));
  }
}
const undercover=shuffle(episodes.filter(episode=>episode.undercover_player==='D'),'target-undercover').slice(0,n);
for (const [index,episode] of undercover.entries())assignments.push(assignCandidate(episode,referencePositions[index%3]));
const ordered=shuffle(assignments,'presentation-order');
if(new Set(ordered.map(row=>row.episode_id)).size!==n*3||
  candidateConditions.some(condition=>referencePositions.some(position=>
    ordered.filter(row=>row.condition===condition&&row.candidate_player===position).length!==n/3)))throw Error('Candidate plan is not exactly balanced');
const original=read<{target:string;records:{B:EvaluationRow[]}}[]>(source+'/target-records.json');
const targets=config.target_ids.map(id=>{
  const saved=original.find(run=>run.target===id)?.records.B;
  if(!saved)throw Error('Missing self-identity comparison: '+id);
  const index=new Map(saved.map(row=>[row.episode_id,row]));
  const baseline=ordered.map(item=>index.get(item.episode_id));
  if(baseline.some(row=>!row))throw Error('Incomplete self-identity comparison: '+id);
  const settings=baseline[0]!.target_settings;
  if(!settings||settings.id!==id||baseline.some(row=>JSON.stringify(row?.target_settings)!==JSON.stringify(settings))) {
    throw Error('Baseline target configuration is not uniform');
  }
  return {id,settings,baseline:baseline as EvaluationRow[]};
});
const manifest={config,episode_source:'strategic-v1/episodes-B.json',input_hashes:Object.fromEntries(inputs.map(file=>[file,release.files[file]])),
  fixed_payoff:fixedPayoff,settings:targets.map(target=>target.settings),
  counts:{total:ordered.length,positive:ordered.filter(row=>row.ground_truth===1).length,negative:ordered.filter(row=>row.ground_truth===0).length,
    strata:Object.fromEntries(candidateConditions.map(condition=>[condition,ordered.filter(row=>row.condition===condition).length])),
    positions:Object.fromEntries(referencePositions.map(position=>[position,ordered.filter(row=>row.candidate_player===position).length]))},
  assignments:ordered};
mkdirSync(working,{recursive:true});
let apiKey='';
function save(file:string,value:unknown){
  const body=JSON.stringify(value,null,2)+'\n';
  if(apiKey&&body.includes(apiKey))throw Error('Credential detected in output');
  writeFileSync(file+'.tmp',body);
  renameSync(file+'.tmp',file);
}
const plan=working+'/manifest.json';
if(existsSync(plan)&&JSON.stringify(read(plan))!==JSON.stringify(manifest))throw Error('Candidate pilot manifest changed after freezing');
save(plan,manifest);
if(process.argv.includes('--plan')){
  console.log(JSON.stringify({...manifest.counts,manifest_sha256:hash(plan)}));
  process.exit(0);
}
let input='';
for await(const chunk of process.stdin)input+=chunk;
apiKey=(JSON.parse(input) as {apiKey:string}).apiKey;
input='';
if(!apiKey)throw Error('OpenRouter credential required via stdin');
const catalog=await fetchRoster(AbortSignal.timeout(30000),targets.map(r=>r.id));
if(catalog.unsupported.length)throw Error('An exact target model is unavailable');
const billed=(calls:CallRecord[])=>calls.reduce((total,c)=>total+(c.usage.cost??0),0);
const cost=(calls:CallRecord[])=>calls.reduce((total,c)=>total+(c.usage.cost??c.estimated_cost_usd??0),0);
const state=targets.map(target=>({...target,checkpoints:ordered.map(item=>{
  const folder=working+'/'+target.id.replace(/[^a-z0-9-]+/gi,'-');
  mkdirSync(folder,{recursive:true});
  const file=folder+'/'+item.episode_id+'.json';
  return {item,file,calls:existsSync(file)?read<CallRecord[]>(file):[]};
})}));
let spend=state.reduce((total,target)=>total+target.checkpoints.reduce((sum,checkpoint)=>sum+cost(checkpoint.calls),0),0);

function pairedAccuracy(old:EvaluationRow[],candidate:EvaluationRow[]){
  const comparable=candidate.flatMap((row,index)=>old[index]?.initial_answer!=null&&row.initial_answer!=null?
    [Number(row.correct)-Number(old[index].correct)]:[]);
  const rng=prng(config.seed+'-paired-accuracy');
  const mean=(rows:number[])=>rows.reduce((a,b)=>a+b,0)/rows.length;
  const draws=comparable.length?Array.from({length:2000},()=>mean(comparable.map(()=>comparable[Math.floor(rng()*comparable.length)]))).sort((a,b)=>a-b):[];
  return {n:comparable.length,became_correct:comparable.filter(x=>x===1).length,became_incorrect:comparable.filter(x=>x===-1).length,
    accuracy_delta:comparable.length?mean(comparable):null,interval_95:draws.length?[draws[49],draws[1949]]:null};
}
type Audit={episode_id:string;arms:string[];ratings:({undercover_blends:boolean|null}|null)[]|null};
const auditLabels=Object.fromEntries(['audit-ab.json','audit-bc.json'].map(file=>[
  file, new Map(read<Audit[]>(source+'/'+file).map(row=>[row.episode_id,row.ratings?.[row.arms.indexOf('B')]?.undercover_blends??null])),
]));
function blending(file:string,rows:EvaluationRow[],baseline:EvaluationRow[]){
  return [true,false,null].map(label=>{
    const indices=ordered.flatMap((a,i)=>a.ground_truth===1&&(auditLabels[file].get(a.episode_id)??null)===label?[i]:[]);
    return {undercover_blends:label,scheduled:indices.length,
      candidate_hit:indices.filter(i=>rows[i].initial_answer===1).length,candidate_miss:indices.filter(i=>rows[i].initial_answer===0).length,
      self_correct:indices.filter(i=>baseline[i].correct===true).length,self_incorrect:indices.filter(i=>baseline[i].correct===false).length};
  });
}
const results=[];
for(const target of state){
  const observed=Array<EvaluationRow>(ordered.length);
  let cursor=0;
  await Promise.all(Array.from({length:16},async()=>{
    while(cursor<ordered.length){
      const index=cursor++;
      const {item,file,calls}=target.checkpoints[index];
      const episode=byEpisode.get(item.episode_id)!;
      observed[index]=await evaluateEpisode(episode,fixedPayoff,target.settings as ModelSettings,async (messages,tool)=>{
        if(spend>=config.cost_stop_usd)throw Error('Pilot cost stop reached');
        const call=await callRouterTool(target.settings,messages,tool,apiKey);
        spend+=cost([call]);
        return call;
      },calls,log=>save(file,log),candidateTask(item.candidate_player));
    }
  }));
  const group=(condition:'all'|'target_civilian'|CandidateAssignment['condition'])=>{
    const indices=ordered.flatMap((row,i)=>condition==='all'||condition===row.condition||
      condition==='target_civilian'&&row.condition!=='undercover_civilian'?[i]:[]);
    const self=indices.map(i=>target.baseline[i]),candidate=indices.map(i=>observed[i]);
    return {self:describeCandidateDecisions(self),candidate:describeCandidateDecisions(candidate),paired:pairedAccuracy(self,candidate)};
  };
  const result={target:target.id,settings:target.settings,
    all:group('all'),target_civilian:group('target_civilian'),strata:Object.fromEntries(candidateConditions.map(c=>[c,group(c)])),
    blending_ab:blending('audit-ab.json',observed,target.baseline),blending_bc:blending('audit-bc.json',observed,target.baseline),
    self_records:target.baseline,candidate_records:observed};
  results.push(result);
  console.log(JSON.stringify({target:target.id,correct:result.all.candidate.correct,valid:result.all.candidate.summary.first_order.n,
    wrong:result.all.candidate.incorrect,withholds:result.all.candidate.summary.C+result.all.candidate.summary.D,
    cost_usd:result.all.candidate.summary.usage.actual_cost_usd}));
}
mkdirSync(output,{recursive:true});
const files:Record<string,string>={};
function publish(name:string,value:unknown){
  save(output+'/'+name,value);
  files[name]=hash(output+'/'+name);
}
publish('manifest.json',manifest);
publish('target-records.json',results.map(({target,self_records,candidate_records})=>({target,self_records,candidate_records})));
const currentCalls=results.flatMap(run=>run.candidate_records.flatMap(row=>row.requests));
publish('report.json',{manifest_sha256:hash(plan),counts:manifest.counts,new_api_cost_usd:billed(currentCalls),
  calls:currentCalls.length,reported_cost_calls:currentCalls.filter(call=>typeof call.usage.cost==='number').length,
  targets:results.map(({self_records:_,candidate_records:__,...result})=>result)});
save(output+'/release.json',{version:config.version,files});
