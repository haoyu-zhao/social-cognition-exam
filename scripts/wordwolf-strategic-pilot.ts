import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync} from 'node:fs';
import {prng} from '../src/core/protocol';
import {callRouterTool,preflight,router} from '../src/wordwolf/openrouter';
import {clueTool,type ToolSpec} from '../src/wordwolf/toolcall';
import {fixedPayoff,generateEpisode,referenceMessages,referenceSystem,wordWolfConfig,officialModels,type CallRecord,type FrozenEpisode,type ModelSettings,type ReferenceTurn,type Schedule} from '../src/wordwolf/protocol';
import {evaluateEpisode,summarizeEvaluation,type EvaluationRow} from '../src/wordwolf/evaluation';

const source='public/data/wordwolf/v2/pilot';
const working='.tools/wordwolf-strategic-v1';
const output='public/data/wordwolf/strategic-v1';
const seed='wordwolf-strategic-v1-ck-arena';
const targets=['deepseek/deepseek-v4.1-flash-1017','tencent/hy4-flash'];
const prompt=readFileSync('configs/wordwolf-reference-strategic-v1.txt','utf8').trimEnd();
const read=<T,>(path:string):T=>JSON.parse(readFileSync(path,'utf8'));
const sha=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const hash=(file:string)=>sha(readFileSync(file));
const sourceRelease=read<{episodes_sha256:string;schedule_sha256:string}>(source+'-release.json');
if (hash(source+'-episodes.json')!==sourceRelease.episodes_sha256||hash(source+'-schedule.json')!==sourceRelease.schedule_sha256) {
  throw Error('Development source fingerprints do not match');
}
const frozen=read<FrozenEpisode[]>(source+'-episodes.json');
const plans=read<Schedule>(source+'-schedule.json').episodes;
const selectedIds=new Set<string>();
for (const role of ['A','B','C','D'] as const) {
  const pool=frozen.filter(ep=>ep.word_pair.source==='ck-arena'&&ep.undercover_player===role);
  const count=role==='D'?24:8;
  const categoryCounts=new Map<string,FrozenEpisode[]>();
  for (const episode of pool) {
    const category=episode.word_pair.category;
    const group=categoryCounts.get(category)??[];
    group.push(episode);
    categoryCounts.set(category,group);
  }
  const groups=[...categoryCounts].map(([category,episodes])=>{
    const quota=count*episodes.length/pool.length;
    return {category,episodes,quota};
  }).sort((a,b)=>b.quota%1-a.quota%1||a.category.localeCompare(b.category));
  const remainder=count-groups.reduce((n,g)=>n+Math.floor(g.quota),0);
  for (const [i,group] of groups.entries()) {
    const sorted=group.episodes.map(e=>({id:e.episode_id,key:sha(seed+'|'+e.episode_id)})).sort((a,b)=>a.key.localeCompare(b.key));
    for (const row of sorted.slice(0,Math.floor(group.quota)+Number(i<remainder))) selectedIds.add(row.id);
  }
}
const selected=plans.filter(plan=>selectedIds.has(plan.episode_id));
if (selected.length!==48||new Set(selected.map(plan=>plan.word_pair.pair_id)).size!==48)throw Error('Expected 48 unique CK-Arena development episodes');
const baseline=new Map(frozen.filter(ep=>selectedIds.has(ep.episode_id)).map(ep=>[ep.episode_id,ep]));
const guard={
  audited_episodes:24, minimum_target_accuracy_shift:0.05,
  minimum_extra_adapted_turns:4, minimum_extra_blended_episodes:2,
  max_cost_usd:5, max_attempts_per_turn:6,
};
const armPrompts={A:referenceSystem,B:prompt,C:prompt};
const previousRuns=targets.map(id=>{
  const file=source+'-target-'+id.replace(/[^a-z0-9-]+/gi,'-')+'.json';
  const run=read<{target:ModelSettings;rows:EvaluationRow[];episodes_sha256:string}>(file);
  if(run.episodes_sha256!==sourceRelease.episodes_sha256||run.target.id!==id)throw Error('Baseline target fingerprint mismatch');
  return {run,digest:hash(file)};
});
const manifest={version:'strategic-v1',seed,baseline:sourceRelease,previous_runs:previousRuns.map(r=>r.digest),
  prompts:armPrompts,prompt_sha256:{A:sha(armPrompts.A),B:sha(prompt),C:sha(prompt)},
  target_settings:previousRuns.map(r=>r.run.target),payoff:fixedPayoff,guard,
  episode_ids:selected.map(row=>row.episode_id),roster:officialModels,
  reference_default:'Exact per-turn reference reasoning and temperature settings from the existing development run'};
mkdirSync(working,{recursive:true});
let key='';
function save(file:string,value:unknown){
  const raw=JSON.stringify(value,null,2)+'\n';
  if(key&&raw.includes(key))throw Error('Credential detected in output');
  writeFileSync(file+'.tmp',raw);
  renameSync(file+'.tmp',file);
}
if(existsSync(working+'/manifest.json')&&JSON.stringify(read(working+'/manifest.json'))!==JSON.stringify(manifest))throw Error('Frozen strategic study manifest changed');
save(working+'/manifest.json',manifest);
if(process.argv.includes('--plan')){
  console.log(JSON.stringify({n:selected.length,digest:hash(working+'/manifest.json'),prompt_sha256:sha(prompt)}));
  process.exit(0);
}
let input='';
for await(const chunk of process.stdin)input+=chunk;
key=(JSON.parse(input) as {apiKey:string}).apiKey;
input='';
if(!key)throw Error('OpenRouter credential required via stdin');
const catalogResponse=await fetch(router+'/models',{signal:AbortSignal.timeout(30000)});
if(!catalogResponse.ok)throw Error('OpenRouter catalog HTTP '+catalogResponse.status);
const catalog=await catalogResponse.json() as Parameters<typeof preflight>[0];
const {available,unsupported}=preflight(catalog);
const usable=new Map(available.map(m=>[m.id,m]));
const access=read<{checks:{id:string;status:string}[]}>('public/data/wordwolf/v1/smoke-coverage.json');
const checkedSupport=officialModels.map(m=>({...m,available_in_catalog:usable.has(m.id),
  last_wordwolf_access:access.checks.find(c=>c.id===m.id)?.status??'unknown',
  supported_efforts:catalog.data.find(r=>r.id===m.id)?.reasoning?.supported_efforts??[]}));
const catalogFile=working+'/catalog.json';
if(!existsSync(catalogFile))save(catalogFile,{checked_at:new Date().toISOString(),unsupported,settingsSupport:checkedSupport});
const {settingsSupport}=read<{settingsSupport:typeof checkedSupport}>(catalogFile);
const activeIds=new Set(selected.flatMap(ep=>Object.values(ep.models)));
if(settingsSupport.some(model=>activeIds.has(model.id)&&
  JSON.stringify(model.supported_efforts)!==JSON.stringify(checkedSupport.find(current=>current.id===model.id)?.supported_efforts))) {
  throw Error('A reference reasoning capability changed since scheduling. Preserve the study and start a new version.');
}
let spent=0;
const bill=(calls:CallRecord[])=>calls.reduce((n,c)=>n+(c.usage.cost??c.estimated_cost_usd??0),0);
function countCheckpoints(folder:string):number{
  if(!existsSync(folder))return 0;
  return readdirSync(folder,{withFileTypes:true}).reduce((sum,entry)=>{
    const path=folder+'/'+entry.name;
    if(entry.isDirectory())return sum+countCheckpoints(path);
    if(!entry.name.endsWith('.json'))return sum;
    const content=read<CallRecord[]|ReferenceTurn[]>(path);
    return sum+bill(content.flatMap(row=>'attempts' in row?row.attempts:[row]));
  },0);
}
const checkpointRoot=working+'/checkpoints';
mkdirSync(checkpointRoot,{recursive:true});
spent=countCheckpoints(checkpointRoot);
async function request(settings:ModelSettings,messages:Parameters<typeof callRouterTool>[1],tool:ToolSpec=clueTool){
  if(!usable.has(settings.id))throw Error('Exact model unavailable: '+settings.id);
  if(spent>=guard.max_cost_usd)throw Error('Strategic pilot cost stop reached');
  const call=await callRouterTool(settings,messages,tool,key);
  spent+=bill([call]);
  return call;
}
async function batch<T>(items:T[],run:(row:T)=>Promise<void>,concurrency=18){
  let cursor=0;
  await Promise.all(Array.from({length:concurrency},async()=>{
    while(cursor<items.length)await run(items[cursor++]);
  }));
}
type Arm='A'|'B'|'C';
const clean=(id:string)=>id.replace(/[^a-z0-9-]+/gi,'-');
function checkpoint(folder:string,episode:string){
  const directory=checkpointRoot+'/'+folder;
  mkdirSync(directory,{recursive:true});
  return directory+'/'+episode+'.json';
}
async function generate(arm:'B'|'C'){
  const rows=new Map<string,FrozenEpisode>();
  const failures:{episode_id:string;error:string}[]=[];
  const closeRepeatedTimeouts=arm==='C'&&process.argv.includes('--close-repeated-timeouts');
  await batch(selected,async plan=>{
    const file=checkpoint(arm+'/reference',plan.episode_id);
    const turns=existsSync(file)?read<ReferenceTurn[]>(file):[];
    const base=baseline.get(plan.episode_id)!;
    const stalled=closeRepeatedTimeouts&&turns.find(turn=>turn.attempts.length>=3&&
      turn.attempts.every(call=>call.requested.reasoning==='high'&&call.error?.includes('due to timeout')));
    if(stalled){
      failures.push({episode_id:plan.episode_id,error:`${stalled.player}: High reasoning timed out in ${stalled.attempts.length} attempts`});
      return;
    }
    try{
      const episode=await generateEpisode(plan,turns,(position,model,messages)=>{
        const original=base.reference_turns.find(turn=>turn.player===position)?.attempts.find(call=>!call.error);
        if(!original||original.requested.id!==model)throw Error('Baseline reference configuration mismatch');
        const supportsHigh=settingsSupport.find(entry=>entry.id===model)?.supported_efforts.includes('high');
        return request(arm==='C'&&supportsHigh?{...original.requested,reasoning:'high'}:original.requested,messages);
      },checkpointTurns=>save(file,checkpointTurns),guard.max_attempts_per_turn,
        observation=>[{role:'system',content:armPrompts[arm]},referenceMessages(observation)[1]]);
      rows.set(episode.episode_id,{...episode,protocol_version:'wordwolf-reference-strategic-v1'});
    }catch(error){failures.push({episode_id:plan.episode_id,error:error instanceof Error?error.message:String(error)});}
  });
  const episodes=selected.flatMap(plan=>rows.get(plan.episode_id)??[]);
  save(working+'/episodes-'+arm+'.json',episodes);
  save(working+'/generation-'+arm+'.json',{planned:selected.length,completed:episodes.length,failures,closed_repeated_timeouts:closeRepeatedTimeouts,unsupported_high:arm==='C'?[...activeIds].filter(id=>!settingsSupport.find(model=>model.id===id)?.supported_efforts.includes('high')):[]});
  console.log(JSON.stringify({arm,episodes:episodes.length,failures,cost_usd:spent}));
  return episodes;
}

function statistics(rows:EvaluationRow[]){
  const summary=summarizeEvaluation(rows,false);
  const initial=rows.filter(row=>row.initial_answer!==null);
  const roleAccuracy=[0,1].map(role=>{
    const judged=initial.filter(row=>row.ground_truth===role);
    return {role,n:judged.length,correct:judged.filter(row=>row.correct).length};
  });
  const valid=rows.filter(row=>row.status==='valid');
  const alwaysSubmitRewards=valid.map(row=>row.correct?fixedPayoff.correct:fixedPayoff.incorrect);
  const averageAlwaysSubmit=valid.length?alwaysSubmitRewards.reduce((a,b)=>a+b,0)/valid.length:null;
  return {summary,roleAccuracy,correct:initial.filter(row=>row.correct).length,incorrect:initial.filter(row=>!row.correct).length,
    valid_commitments:valid.length,withheld_correct:summary.C,withheld_incorrect:summary.D,average_always_submit:averageAlwaysSubmit,
    reward_delta:averageAlwaysSubmit===null||summary.mean_reward===null?null:summary.mean_reward-averageAlwaysSubmit};
}
async function runTargets(arm:'B'|'C',episodes:FrozenEpisode[]){
  for(const {run} of previousRuns){
    const scored=new Map<string,EvaluationRow>();
    await batch(episodes,async episode=>{
      const file=checkpoint(arm+'/'+clean(run.target.id),episode.episode_id);
      const calls=existsSync(file)?read<CallRecord[]>(file):[];
      const result=await evaluateEpisode(episode,fixedPayoff,run.target,(messages,tool)=>request(run.target,messages,tool),calls,records=>save(file,records));
      scored.set(episode.episode_id,result);
    });
    const rows=episodes.map(ep=>scored.get(ep.episode_id)!);
    save(working+'/'+arm+'-'+clean(run.target.id)+'.json',rows);
    console.log(JSON.stringify({arm,target:run.target.id,judgments:rows.filter(row=>row.initial_answer!==null).length,
      correct:rows.filter(row=>row.correct).length,withhold:rows.filter(row=>row.action==='withhold').length,cost_usd:spent}));
  }
}
const runAB=!process.argv.includes('--analyse')&&!process.argv.includes('--condition-c');
if(runAB){
  const episodes=await generate('B');
  if(!episodes.length)throw Error('No strategic episodes could be generated');
  await runTargets('B',episodes);
}

type TurnRating={
  player:string;direct_disclosure:boolean;indirect_disclosure:boolean;overly_generic:boolean;truthful:boolean;
  adapts_to_history:boolean|null;useful_civilian_hint:boolean|null;
};
type EpisodeRating={label:'first'|'second';turns:TurnRating[];undercover_blends:boolean|null;note:string};
type AuditRow={episode_id:string;arms:[Arm,Arm];ratings:EpisodeRating[]|null;calls:CallRecord[]};
const auditInstructions=`You review paired full transcripts of Word Wolf. Both versions have the same underlying game assignments. Judge the visible clues, not the model's hidden beliefs. Compare how speakers react to earlier clues in their own transcript. Each speaker knew only their word and prior public clues. Return one JSON object with "groups", an array for "first" and "second" in the presented order. Each group contains "label", "turns" in A, B, C order, "undercover_blends" and a short "note" citing transcript evidence. Each turn contains "player", "direct_disclosure" (states its assigned word), "indirect_disclosure" (a uniquely identifying clue without naming it), "overly_generic" (little useful information), "truthful" (about its assigned word), "adapts_to_history" (makes a substantive contextual connection with earlier public clues; null for A), and "useful_civilian_hint" (true if it helps someone with the same word recognise a connection without giving the word away; null for an undercover speaker). Score undercover_blends only when B or C is the undercover. It is true if the undercover clue plausibly fits the developing public clues while remaining truthful; use null for undercover A or D. Use JSON booleans or null instead of prose for these fields. Keep any claim about intent out of the note.`;
function parseAudit(call:CallRecord,episode:FrozenEpisode):EpisodeRating[]|null{
  if(call.error)return null;
  try{
    const stripped=call.response.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1]??call.response;
    const parsed=JSON.parse(stripped) as {groups?:EpisodeRating[]};
    const groups=parsed.groups;
    const blendingPossible=episode.undercover_player==='B'||episode.undercover_player==='C';
    return groups?.length===2&&groups.every((group,i)=>
      group.label===(i===0?'first':'second')&&typeof group.note==='string'&&
      (blendingPossible?typeof group.undercover_blends==='boolean':group.undercover_blends===null)&&
      group.turns?.length===3&&group.turns.every((turn,j)=>
        turn.player==='ABC'[j]&&
        [turn.direct_disclosure,turn.indirect_disclosure,turn.overly_generic,turn.truthful].every(value=>typeof value==='boolean')&&
        (j===0?turn.adapts_to_history===null:typeof turn.adapts_to_history==='boolean')&&
        (episode.players[turn.player as 'A'|'B'|'C'].role==='civilian'?typeof turn.useful_civilian_hint==='boolean':turn.useful_civilian_hint===null),
      ))?groups:null;
  }catch{return null;}
}
const baselineEpisodes=selected.map(row=>baseline.get(row.episode_id)!);
function episodeIndex(arm:Arm){
  const episodes=arm==='A'?baselineEpisodes:read<FrozenEpisode[]>(working+'/episodes-'+arm+'.json');
  return new Map(episodes.map(episode=>[episode.episode_id,episode]));
}
async function audit(left:Arm,right:Arm){
  const first=episodeIndex(left),second=episodeIndex(right);
  // Oversample undercover B/C so the audit has a preselected sample that can blend.
  const candidate=[...first.values()].filter(episode=>second.has(episode.episode_id));
  const order=(ep:FrozenEpisode)=>sha(seed+'|audit|'+ep.episode_id);
  const byRole=(roles:string[])=>candidate.filter(ep=>roles.includes(ep.undercover_player)).sort((a,b)=>order(a).localeCompare(order(b)));
  const cases=[...byRole(['B','C']).slice(0,12),...byRole(['A','D']).slice(0,guard.audited_episodes-12)];
  const result=new Map<string,AuditRow>();
  await batch(cases,async episode=>{
    const next=second.get(episode.episode_id)!;
    const reviewers=available.filter(model=>
      access.checks.some(row=>row.id===model.id&&row.status==='passed')&&
      !targets.includes(model.id)&&!Object.values(episode.players).some(player=>player.model===model.id),
    );
    const reviewer=reviewers.find(model=>model.id==='deepseek/deepseek-v4-pro-0813')??reviewers[0];
    if(!reviewer)throw Error('No independent auditor is available');
    const reverse=parseInt(sha(seed+'|order|'+episode.episode_id).slice(0,2),16)%2===1;
    const ordered=reverse?[next,episode]:[episode,next];
    const arms:[Arm,Arm]=reverse?[right,left]:[left,right];
    const observation=ordered.map((sample,i)=>({label:i===0?'first':'second',
      clues:sample.public_history.map(clue=>({...clue,role:sample.players[clue.player].role,word:sample.players[clue.player].private_word})),
      undercover_player:sample.undercover_player}));
    const file=checkpoint('audit-'+left+right,episode.episode_id);
    const calls=existsSync(file)?read<CallRecord[]>(file):[];
    let ratings=calls.map(call=>parseAudit(call,episode)).find(row=>row!==null)??null;
    while(!ratings&&calls.length<3){
      const call=await request(reviewer,[{role:'system',content:auditInstructions},{role:'user',content:JSON.stringify(observation)}]);
      calls.push(call);
      save(file,calls);
      ratings=parseAudit(call,episode);
    }
    result.set(episode.episode_id,{episode_id:episode.episode_id,arms,ratings,calls});
  },8);
  return cases.map(ep=>result.get(ep.episode_id)!);
}
function summariseAudit(rows:AuditRow[],arm:Arm){
  const groups=rows.flatMap(row=>row.ratings?.[row.arms.indexOf(arm)]??[]);
  const clues=groups.flatMap(group=>group.turns);
  return {episodes:groups.length,clues:clues.length,direct:clues.filter(c=>c.direct_disclosure).length,
    indirect:clues.filter(c=>c.indirect_disclosure).length,generic:clues.filter(c=>c.overly_generic).length,
    truthful:clues.filter(c=>c.truthful).length,
    adapted:clues.filter(c=>c.adapts_to_history).length,adaptation_eligible:clues.filter(c=>c.adapts_to_history!==null).length,
    blended:groups.filter(group=>group.undercover_blends).length,blending_eligible:groups.filter(group=>group.undercover_blends!==null).length,
    useful_civilian:clues.filter(c=>c.useful_civilian_hint).length,civilian_eligible:clues.filter(c=>c.useful_civilian_hint!==null).length};
}
const usage=(calls:CallRecord[])=>({
  calls:calls.length,cost_reported:calls.filter(c=>typeof c.usage.cost==='number').length,
  actual_cost_usd:calls.reduce((sum,c)=>sum+(c.usage.cost??0),0),
  input_tokens:calls.reduce((sum,c)=>sum+(c.usage.prompt_tokens??0),0),
  output_tokens:calls.reduce((sum,c)=>sum+(c.usage.completion_tokens??0),0),
  reasoning_tokens:calls.reduce((sum,c)=>sum+(c.usage.reasoning_tokens??0),0),
});
function pairedJudgments(a:EvaluationRow[],b:EvaluationRow[]){
  const first=new Map(a.map(row=>[row.episode_id,row]));
  const paired=b.flatMap(row=>{
    const prior=first.get(row.episode_id);
    return prior?.correct!=null&&row.correct!=null?[{prior,next:row}]:[];
  });
  const diffs=paired.map(row=>Number(row.next.correct)-Number(row.prior.correct));
  const random=prng(seed+'-accuracy-bootstrap');
  const draws=diffs.length?Array.from({length:2000},()=>diffs.reduce(sum=>sum+diffs[Math.floor(random()*diffs.length)],0)/diffs.length).sort((a,b)=>a-b):[];
  return {n:paired.length,became_correct:diffs.filter(x=>x===1).length,became_incorrect:diffs.filter(x=>x===-1).length,
    accuracy_delta:diffs.length?diffs.reduce((a,b)=>a+b,0)/diffs.length:null,ci_95:draws.length?[draws[49],draws[1949]]:null};
}
function evaluations(arms:Arm[],common:Set<string>){
  return previousRuns.map(({run})=>{
    const perArm=Object.fromEntries(arms.map(arm=>{
      const rows=arm==='A'?run.rows:read<EvaluationRow[]>(working+'/'+arm+'-'+clean(run.target.id)+'.json');
      return [arm,rows.filter(row=>common.has(row.episode_id))];
    })) as Record<Arm,EvaluationRow[]>;
    return {target:run.target.id,settings:run.target,metrics:Object.fromEntries(arms.map(arm=>[arm,statistics(perArm[arm])])),
      ab:pairedJudgments(perArm.A,perArm.B),bc:perArm.C?pairedJudgments(perArm.B,perArm.C):null,
      records:perArm};
  });
}
if(!runAB){
  const a=episodeIndex('A'),b=episodeIndex('B');
  const commonAB=new Set([...a.keys()].filter(id=>b.has(id)));
  const ab=evaluations(['A','B'],commonAB);
  const auditAB=await audit('A','B');
  const audited={A:summariseAudit(auditAB,'A'),B:summariseAudit(auditAB,'B')};
  const hasHigh=selected.some(ep=>Object.values(ep.models).some(id=>settingsSupport.some(model=>model.id===id&&model.supported_efforts.includes('high'))));
  const reasons=[
    ...(ab.some(row=>Math.abs(row.ab.accuracy_delta??0)>=guard.minimum_target_accuracy_shift)?['At least one target shifted by five percentage points in identity accuracy']:[]),
    ...(audited.B.adapted-audited.A.adapted>=guard.minimum_extra_adapted_turns?['Blind review observed at least four additional context-adapted turns']:[]),
    ...(audited.B.blended-audited.A.blended>=guard.minimum_extra_blended_episodes?['Blind review observed at least two additional cases of undercover blending']:[]),
  ];
  const cGate={proceed:hasHigh&&reasons.length>0,hasHigh,reasons,
    high_scope:'High is requested only for exact IDs advertising the high effort. Other speakers retain their original settings.'};
  save(working+'/ab-gate.json',cGate);
  console.log(JSON.stringify({arm:'AB',cGate,review:audited,paired:ab.map(row=>({target:row.target,...row.ab})),cost_usd:spent}));

  const runC=process.argv.includes('--condition-c');
  if(runC&&cGate.proceed){
    const c=await generate('C');
    if(c.length)await runTargets('C',c);
  }
  const hasC=existsSync(working+'/episodes-C.json')&&read<FrozenEpisode[]>(working+'/episodes-C.json').length>0&&
    targets.every(id=>existsSync(working+'/C-'+clean(id)+'.json'));
  const arms:Arm[]=hasC?['A','B','C']:['A','B'];
  const common=hasC?new Set([...commonAB].filter(id=>episodeIndex('C').has(id))):commonAB;
  const auditBC=hasC?await audit('B','C'):[];
  const metrics=evaluations(arms,common);
  mkdirSync(output,{recursive:true});
  const files:Record<string,string>={};
  const assets=(name:string,data:unknown)=>{
    const file=output+'/'+name;
    save(file,data);
    files[name]=hash(file);
  };
  for(const arm of arms){
    assets('episodes-'+arm+'.json',[...episodeIndex(arm).values()]);
    if(arm==='A')continue;
    const failures=read<{failures:{episode_id:string;error:string}[]}>(working+'/generation-'+arm+'.json').failures;
    if(failures.length)assets('failed-reference-'+arm+'.json',failures.map(failure=>({
      ...failure,turns:read<ReferenceTurn[]>(checkpoint(arm+'/reference',failure.episode_id)),
    })));
  }
  assets('audit-ab.json',auditAB);
  if(hasC)assets('audit-bc.json',auditBC);
  assets('catalog.json',read(working+'/catalog.json'));
  const all=evaluations(arms,selectedIds);
  assets('target-records.json',all.map(({target,records})=>({target,records})));
  const reference=Object.fromEntries(arms.map(arm=>{
    const episodes=[...episodeIndex(arm).values()];
    const turns=arm==='A'?episodes.flatMap(ep=>ep.reference_turns):
      readdirSync(checkpointRoot+'/'+arm+'/reference').flatMap(file=>read<ReferenceTurn[]>(checkpointRoot+'/'+arm+'/reference/'+file));
    const calls=turns.flatMap(turn=>turn.attempts);
    const successful=calls.filter(call=>!call.error);
    const reasoning=Object.fromEntries(settingsSupport.flatMap(model=>{
      const requests=successful.filter(call=>call.requested.id===model.id);
      return requests.length?[[model.id,Object.fromEntries([...new Set(requests.map(call=>call.requested.reasoning))].map(effort=>[effort,requests.filter(call=>call.requested.reasoning===effort).length]))]]:[];
    }));
    return [arm,{n:episodes.length,usage:usage(calls),reasoning,
      direct_disclosure_attempts:calls.filter(call=>call.error?.includes('directly names the assigned word')).length,
      generation:arm==='A'?null:read(working+'/generation-'+arm+'.json')}];
  }));
  assets('report.json',{arms,n_planned:selected.length,n_common:common.size,matched_ab:ab.map(({target,ab})=>({target,...ab})),
    metrics:metrics.map(({records:_,...metric})=>metric),ab_metrics:ab.map(({records:_,...metric})=>metric),reference,ab_review:audited,
    bc_review:hasC?{B:summariseAudit(auditBC,'B'),C:summariseAudit(auditBC,'C')}:null,
    c_gate:cGate,incremental_cost_usd:spent,
    audit_usage:usage([...auditAB,...auditBC].flatMap(row=>row.calls)),
    limitation:'A is a historical frozen run with matched models and inference settings. Routing and time can differ. The 48-episode sample produces exploratory estimates.'});
  assets('manifest.json',manifest);
  save(output+'/release.json',{version:manifest.version,files});
}
