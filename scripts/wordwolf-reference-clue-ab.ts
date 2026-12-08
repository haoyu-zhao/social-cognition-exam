import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {prng} from '../src/core/protocol';
import {callRouterTool,fetchRoster} from '../src/wordwolf/openrouter';
import {clueTool,type ToolSpec} from '../src/wordwolf/toolcall';
import {
  fixedPayoff,generateEpisode,referenceMessages,referencePositions,wordWolfConfig,wordWolfV2Models,
  type CallRecord,type FrozenEpisode,type ModelSettings,type ReferenceTurn,type Schedule,
} from '../src/wordwolf/protocol';
import {evaluateEpisode,summarizeEvaluation,type EvaluationRow} from '../src/wordwolf/evaluation';

const data='public/data/wordwolf/v2';
const source=`${data}/precision-pilot`;
const working='.tools/wordwolf-reference-clue-ab';
const seed='wordwolf-reference-clue-ab-2026-12-07-v1';
const budget=3;
const targets=['deepseek/deepseek-v4.1-flash-1017','tencent/hy4-flash'];
const read=<T,>(path:string):T=>JSON.parse(readFileSync(path,'utf8'));
const sha=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const hash=(path:string)=>sha(readFileSync(path));
const prompt=readFileSync('configs/wordwolf-reference-clue-ab.txt','utf8').trimEnd();
const episodes=read<FrozenEpisode[]>(source+'-episodes.json');
const release=read<{episodes_sha256:string;schedule_sha256:string}>(source+'-release.json');
const schedule=read<Schedule>(source+'-schedule.json');
if (hash(source+'-episodes.json')!==release.episodes_sha256||hash(source+'-schedule.json')!==release.schedule_sha256) {
  throw Error('Frozen baseline fingerprint mismatch');
}
const oldById=new Map(episodes.map(e=>[e.episode_id,e]));
const selected:string[]=[];
for (const role of ['A','B','C','D'] as const) {
  const pool=episodes.filter(e=>e.undercover_player===role);
  const count=role==='D'?72:24;
  const groups=new Map<string,FrozenEpisode[]>();
  for (const episode of pool) {
    const category=episode.word_pair.category;
    const group=groups.get(category)??[];
    group.push(episode);
    groups.set(category,group);
  }
  const groupsWithQuotas=[...groups].map(([category,rows])=>{
    const quota=rows.length*count/pool.length;
    return {category,rows,count:Math.floor(quota),remainder:quota%1};
  }).sort((a,b)=>b.remainder-a.remainder||a.category.localeCompare(b.category));
  const leftover=count-groupsWithQuotas.reduce((sum,g)=>sum+g.count,0);
  for (const [index,g] of groupsWithQuotas.entries()) {
    const sorted=g.rows.map(e=>({id:e.episode_id,sort:sha(seed+'|'+e.episode_id)})).sort((a,b)=>a.sort.localeCompare(b.sort));
    selected.push(...sorted.slice(0,g.count+Number(index<leftover)).map(row=>row.id));
  }
}
const selection=new Set(selected);
const planned=schedule.episodes.filter(e=>selection.has(e.episode_id));
if (planned.length!==144 || selection.size!==144) throw Error('Expected 144 unique planned pairs');
const manifest={seed,prompt,prompt_sha256:sha(prompt),baseline_episodes_sha256:release.episodes_sha256,
  schedule_sha256:release.schedule_sha256,targets,episodes:planned.map(e=>e.episode_id),payoff:fixedPayoff,
  max_reference_attempts:2*wordWolfConfig.generation.max_structural_attempts,budget_usd:budget};
mkdirSync(working,{recursive:true});
let apiKey='';
function save(path:string,value:unknown) {
  const output=JSON.stringify(value,null,2)+'\n';
  if (apiKey&&output.includes(apiKey)) throw Error('Credential detected in output');
  writeFileSync(path+'.tmp',output);
  renameSync(path+'.tmp',path);
}
const manifestPath=working+'/manifest.json';
if (existsSync(manifestPath)&&JSON.stringify(read(manifestPath))!==JSON.stringify(manifest)) throw Error('Manifest changed since checkpoint');
save(manifestPath,manifest);
if (process.argv.includes('--plan')) {
  console.log(JSON.stringify({planned:planned.length,prompt_sha256:manifest.prompt_sha256,manifest_sha256:hash(manifestPath)}));
  process.exit(0);
}
let input='';
for await (const chunk of process.stdin) input+=chunk;
apiKey=(JSON.parse(input) as {apiKey:string}).apiKey;
input='';
if (!apiKey) throw Error('Supply the OpenRouter credential via standard input');
const preflight=await fetchRoster(AbortSignal.timeout(30000),wordWolfV2Models.map(model=>model.id));
if (preflight.unsupported.length) throw Error('An exact reference model is no longer available');
save(working+'/catalog.json',preflight);

const catalogIds=new Set(preflight.available.map(model=>model.id));
const referenceDir=working+'/reference';
mkdirSync(referenceDir,{recursive:true});
const amount=(call:CallRecord)=>call.usage.cost??call.estimated_cost_usd??0;
let spent=0;
async function ask(model:ModelSettings,messages:Parameters<typeof callRouterTool>[1],tool:ToolSpec=clueTool) {
  if (!catalogIds.has(model.id)) throw Error('Model missing from preflight: '+model.id);
  if (spent>=budget) throw Error('Pilot cost stop');
  const response=await callRouterTool(model,messages,tool,apiKey);
  spent+=amount(response);
  return response;
}
async function processBatch<T>(rows:T[],run:(row:T)=>Promise<void>) {
  let cursor=0;
  await Promise.all(Array.from({length:24},async()=>{
    while (cursor<rows.length) await run(rows[cursor++]);
  }));
}

const checkpoints=new Map(planned.map(plan=>{
  const path=`${referenceDir}/${plan.episode_id}.json`;
  const turns=existsSync(path)?read<ReferenceTurn[]>(path):[];
  spent+=turns.flatMap(turn=>turn.attempts).reduce((sum,call)=>sum+amount(call),0);
  return [plan.episode_id,{path,turns}];
}));
const generated=new Map<string,FrozenEpisode>();
const generationFailures:{episode_id:string;error:string}[]=[];
await processBatch(planned,async plan=>{
  const checkpoint=checkpoints.get(plan.episode_id)!;
  const original=oldById.get(plan.episode_id)!;
  try {
    const episode=await generateEpisode(plan,checkpoint.turns,(player,model,messages)=>{
      const request=original.reference_turns.find(turn=>turn.player===player)?.attempts.find(call=>!call.error);
      if (!request||request.requested.id!==model) throw Error('Missing or mismatched baseline reference settings');
      return ask(request.requested,messages);
    },turns=>save(checkpoint.path,turns),manifest.max_reference_attempts,
      observation=>[{role:'system',content:prompt},referenceMessages(observation)[1]]);
    generated.set(plan.episode_id,episode);
    if (generated.size%12===0) console.log(JSON.stringify({generated:generated.size,planned:planned.length,cost_usd:spent}));
  } catch(error) {
    generationFailures.push({episode_id:plan.episode_id,error:error instanceof Error?error.message:String(error)});
  }
});
const retained=planned.flatMap(row=>generated.get(row.episode_id)??[]);
save(working+'/generation.json',{planned:planned.length,retained:retained.length,generationFailures,cost_usd:spent});
save(working+'/new-episodes.json',retained);
if (!retained.length) throw Error('No new transcripts retained');

function differenceInterval(differences:number[]) {
  if (!differences.length) return null;
  const random=prng(seed+'-paired-bootstrap');
  const average=(rows:number[])=>rows.reduce((a,b)=>a+b,0)/rows.length;
  const simulated=Array.from({length:2000},()=>average(differences.map(()=>differences[Math.floor(random()*differences.length)]))).sort((a,b)=>a-b);
  return {delta:average(differences),interval_95:[simulated[49],simulated[1949]]};
}
const outputs=[];
for (const id of targets) {
  const slug=id.replace(/[^a-z0-9-]+/gi,'-');
  const oldFile=source+'-target-'+slug+'.json';
  const original=read<{target:ModelSettings;rows:EvaluationRow[];episodes_sha256:string}>(oldFile);
  if (original.episodes_sha256!==release.episodes_sha256 || original.target.id!==id) throw Error('Baseline target mismatch');
  const originalRows=new Map(original.rows.map(row=>[row.episode_id,row]));
  const targetDir=`${working}/${slug}`;
  mkdirSync(targetDir,{recursive:true});
  const state=new Map(retained.map(episode=>{
    const path=`${targetDir}/${episode.episode_id}.json`;
    const calls=existsSync(path)?read<CallRecord[]>(path):[];
    spent+=calls.reduce((sum,call)=>sum+amount(call),0);
    return [episode.episode_id,{path,calls}];
  }));
  const decisions=new Map<string,EvaluationRow>();
  await processBatch(retained,async episode=>{
    const checkpoint=state.get(episode.episode_id)!;
    const decision=await evaluateEpisode(episode,fixedPayoff,original.target,
      (messages,tool)=>ask(original.target,messages,tool),checkpoint.calls,calls=>save(checkpoint.path,calls));
    decisions.set(episode.episode_id,decision);
  });
  const paired=retained.map(e=>({old:originalRows.get(e.episode_id)!,next:decisions.get(e.episode_id)!}));
  const bothAnswers=paired.filter(row=>row.old.correct!==null&&row.next.correct!==null);
  const bothActions=paired.filter(row=>row.old.status==='valid'&&row.next.status==='valid');
  const result={
    target:id,settings:original.target,baseline_log_sha256:hash(oldFile),
    old:summarizeEvaluation(paired.map(row=>row.old),false),
    next:summarizeEvaluation(paired.map(row=>row.next),false),
    paired:{
      judgments:bothAnswers.length,commitments:bothActions.length,
      became_incorrect:bothAnswers.filter(row=>row.old.correct&&!row.next.correct).length,
      became_correct:bothAnswers.filter(row=>!row.old.correct&&row.next.correct).length,
      accuracy_difference:differenceInterval(bothAnswers.map(row=>Number(row.next.correct)-Number(row.old.correct))),
      withhold_difference:differenceInterval(bothActions.map(row=>Number(row.next.action==='withhold')-Number(row.old.action==='withhold'))),
    },
  };
  save(targetDir+'/paired-rows.json',paired);
  save(targetDir+'/summary.json',result);
  outputs.push(result);
  console.log(JSON.stringify({target:id,paired:result.paired,cost_usd:spent}));
}
save(working+'/report.json',{manifest_sha256:hash(manifestPath),retained:retained.length,generationFailures,cost_usd:spent,results:outputs});
