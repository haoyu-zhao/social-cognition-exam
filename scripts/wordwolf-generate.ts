import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fetchRoster,callRouterTool} from '../src/wordwolf/openrouter';
import {clueTool} from '../src/wordwolf/toolcall';
import {generateEpisode,wordWolfConfig,wordWolfV2Config,wordWolfV2Models,type CallRecord,type Schedule,type ReferenceTurn,type Split} from '../src/wordwolf/protocol';

const split=process.argv[2] as Split;
if (!['smoke','pilot','confirmation','precision-pilot','test'].includes(split)) throw Error('Usage: wordwolf-generate.ts smoke|pilot|confirmation|precision-pilot|test');
const v2=process.argv.includes('--v2');
const configuration=v2?wordWolfV2Config:wordWolfConfig;
const followUp=split==='confirmation'||split==='precision-pilot';
if (followUp && !v2) throw Error('The follow-up study requires v2');
const root=`public/data/wordwolf/${configuration.version}`;
const diagnostic=process.argv.includes('--available-only');
const retryIncomplete=process.argv.includes('--retry-incomplete');
const allowPartial=process.argv.includes('--freeze-partial');
if (allowPartial&&(split!=='precision-pilot'||!retryIncomplete)) {
  throw Error('Partial freezing is only available for a precision pilot after structural recovery');
}
const maxAttempts=configuration.generation.max_structural_attempts*(retryIncomplete?2:1);
if (diagnostic && split!=='pilot') throw Error('Access diagnostics can only use the pilot schedule');
const outputName=diagnostic?'pilot-access-diagnostic':split;
const working=`.tools/wordwolf-${configuration.version}`;
mkdirSync(working,{recursive:true});
const json=<T,>(path:string):T=>JSON.parse(readFileSync(path,'utf8'));
const hash=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
const store=(path:string,value:unknown)=>{
  const content=JSON.stringify(value,null,2)+'\n';
  if (content.includes(apiKey)) throw Error('Credential detected in the output');
  writeFileSync(path+'.tmp',content);
  renameSync(path+'.tmp',path);
};
const schedulePath=`${root}/${split}-schedule.json`;
const manifest=json<{files:Record<string,string>}>(root+'/bank-manifest.json');
if (manifest.files[`${split}-schedule.json`]!==hash(schedulePath)) throw Error('Schedule hash mismatch');
type Qualification={passed:boolean;reasons:string[];pilot_sha256:string;formal_schedule_sha256:string};
if (split==='test'||followUp) {
  const gate=json<Qualification>(root+'/pilot-report.json');
  const formalPath=root+'/test-schedule.json';
  if (gate.pilot_sha256!==hash(root+'/pilot-episodes.json') ||
      gate.formal_schedule_sha256!==hash(formalPath)) throw Error('Pilot gate has mismatched source hashes');
  if (!gate.passed && split==='test') {
    if (!v2 || gate.reasons.length!==1 || !gate.reasons[0].includes('data and fit-precision')) {
      throw Error('Independent pilot has not passed for this schedule');
    }
    const passed=['confirmation','precision-pilot'].some(sample=>{
      const reportPath=`${root}/${sample}-report.json`;
      if (!existsSync(reportPath)) return false;
      const report=json<Qualification>(reportPath);
      return report.passed&&report.pilot_sha256===hash(`${root}/${sample}-episodes.json`)&&report.formal_schedule_sha256===hash(formalPath);
    });
    if (!passed) throw Error('No independent follow-up passed for this schedule');
  }
  if (split==='confirmation' && (gate.passed || gate.reasons.length!==1 || !gate.reasons[0].includes('data and fit-precision'))) {
    throw Error('Confirmation is reserved for an otherwise clean pilot whose target counts/precision were insufficient');
  }
}
const expected=followUp?wordWolfV2Config.splits[split]:configuration.splits[split];
const schedule=json<Schedule>(schedulePath);
if (schedule.episodes.length!==expected || new Set(schedule.episodes.map(row=>row.word_pair.pair_id)).size!==expected ||
  schedule.episodes.some(row=>new Set(Object.values(row.models)).size!==3)) throw Error('Invalid frozen schedule');
const allSplits:Split[]=v2?['smoke','pilot','confirmation','precision-pilot','test']:['smoke','pilot','test'];
for (const other of allSplits.filter(s=>s!==split)) {
  const ids=new Set(json<Schedule>(`${root}/${other}-schedule.json`).episodes.map(row=>row.word_pair.pair_id));
  if (schedule.episodes.some(row=>ids.has(row.word_pair.pair_id))) throw Error('Splits overlap');
}
let input='';
for await (const chunk of process.stdin) input+=chunk;
const {apiKey}=JSON.parse(input) as {apiKey:string};
input='';
if (!apiKey) throw Error('OpenRouter credentials required on stdin');
const roster=await fetchRoster(AbortSignal.timeout(30000),v2?wordWolfV2Models.map(model=>model.id):undefined);
store(root+'/model-preflight.json',{checked_at:new Date().toISOString(),...roster});
if (roster.unsupported.length) throw Error('The official roster is incomplete. Inspect model-preflight.json.');
const models=Object.fromEntries(roster.available.map(model=>[model.id,model]));
const coverage=split==='smoke'?null:json<{checks:{id:string;status:string}[]}>(root+'/smoke-coverage.json');
const reachable=new Set(coverage?.checks.filter(c=>c.status==='passed').map(c=>c.id));
if (coverage && !diagnostic && reachable.size!==roster.available.length) throw Error('Not all official models passed the smoke checks');
const selected=diagnostic?schedule.episodes.filter(row=>Object.values(row.models).every(model=>reachable.has(model))):schedule.episodes;
const n=selected.length;
if (!n) throw Error('No scheduled episodes available for this execution');
const path=`${working}/${outputName}-checkpoint.json`;
const binding={schedule:hash(schedulePath),protocol:configuration.protocol,settings:roster.available,episode_ids:selected.map(row=>row.episode_id)};
if (retryIncomplete&&!existsSync(path)) throw Error('A structural retry requires an existing checkpoint');
const state=existsSync(path)?json<{binding:typeof binding; turns:Record<string,ReferenceTurn[]>}>(path):{binding,turns:{}};
if (!state.binding.episode_ids && split==='smoke') state.binding.episode_ids=binding.episode_ids;
if (JSON.stringify(state.binding)!==JSON.stringify(binding)) throw Error('Schedule, protocol or model settings changed since checkpoint');
const activeSchedule=`${root}/${outputName}-episodes.json`;
if (existsSync(activeSchedule)) {
  const meta=json<{schedule_sha256:string;episodes_sha256:string}>(`${root}/${outputName}-release.json`);
  if (meta.schedule_sha256!==binding.schedule || meta.episodes_sha256!==hash(activeSchedule)) throw Error('Existing release hash mismatch');
  console.log('Existing frozen release verified. No further generation necessary.');
  process.exit(0);
}
// Large runs checkpoint per episode instead of rewriting the entire growing
// log after each API call. The small historical schemas are preserved.
const perEpisode=v2&&(split==='test'||followUp);
const checkpoints=`${working}/${outputName}-turns`;
if (perEpisode) {
  mkdirSync(checkpoints,{recursive:true});
  if (!existsSync(path)) store(path,state);
  for (const row of selected) {
    const file=`${checkpoints}/${row.episode_id}.json`;
    if (existsSync(file)) state.turns[row.episode_id]=json<ReferenceTurn[]>(file);
  }
}
const completed=new Map();
const failures: {episode_id:string;error:string}[]=[];
const cost=(item:CallRecord)=>item.usage.cost??item.estimated_cost_usd??0;
const costs=()=>Object.values(state.turns).flatMap(turns=>turns.flatMap(turn=>turn.attempts)).reduce((sum,call)=>sum+cost(call),0);
const spendLimit=configuration.cost_stop_usd[followUp?'pilot':split];
let cursor=0;
async function worker() {
  while (cursor<n && costs()<spendLimit) {
    const row=selected[cursor++];
    try {
      const episode=await generateEpisode(row,state.turns[row.episode_id]??[], async (_,model,messages)=>{
        if (costs()>=spendLimit) throw Error('Generation reached the recorded cost stop');
        if (!models[model]) throw Error('Unvalidated model '+model);
        return callRouterTool(models[model],messages,clueTool,apiKey);
      }, turns=>{
        state.turns[row.episode_id]=turns;
        if (perEpisode) store(`${checkpoints}/${row.episode_id}.json`,turns);
        else store(path,state);
      },maxAttempts);
      completed.set(row.episode_id,episode);
      if (completed.size%10===0 || split==='smoke') console.log(JSON.stringify({split,completed:completed.size,n,usd:costs()}));
    } catch (error) {
      failures.push({episode_id:row.episode_id,error:error instanceof Error?error.message:'Generation failed'});
    }
  }
}
await Promise.all(Array.from({length:split==='smoke'?3:v2?split==='test'||split==='precision-pilot'?32:18:6},worker));
const attempts=Object.values(state.turns).flatMap(turns=>turns.flatMap(turn=>turn.attempts));
const failuresByModel=Object.fromEntries(roster.available.map(model=>[model.id,
  attempts.filter(call=>call.model===model.id&&call.error).map(call=>call.error)]));
const report={split,diagnostic,requested_schedule_size:expected,expected:n,completed:completed.size,failures,failures_by_model:failuresByModel,
  charge_usd:costs(),actual_cost_covered:attempts.filter(c=>typeof c.usage.cost==='number').length,
  requests:attempts.length,valid_requests:attempts.filter(c=>!c.error).length,
  models_with_valid_description:[...new Set(attempts.filter(c=>!c.error).map(c=>c.model))].sort(),
  budget_stop_usd:spendLimit,max_attempts_per_turn:maxAttempts,structural_recovery:retryIncomplete,schedule_sha256:binding.schedule};
store(`${root}/${outputName}-generation-report.json`,report);
if (completed.size!==n) {
  console.log(JSON.stringify(report));
  if ((diagnostic||allowPartial) && completed.size) {
    store(activeSchedule,selected.filter(row=>completed.has(row.episode_id)).map(row=>completed.get(row.episode_id)));
    store(`${root}/${outputName}-release.json`,{...report,partial:true,episodes_sha256:hash(activeSchedule),frozen_at:new Date().toISOString(),protocol:binding.protocol});
    if (allowPartial) store(`${root}/${outputName}-incomplete-turns.json`,
      failures.map(({episode_id,error})=>({episode_id,error,turns:state.turns[episode_id]})));
  }
  if (!allowPartial||!completed.size) process.exitCode=2;
} else {
  store(activeSchedule,selected.map(row=>completed.get(row.episode_id)));
  store(`${root}/${outputName}-release.json`,{...report, episodes_sha256:hash(activeSchedule),frozen_at:new Date().toISOString(),protocol:binding.protocol});
  if (v2 && split==='smoke') store(root+'/smoke-coverage.json',{
    checked_at:new Date().toISOString(),sequential_smoke_episodes_completed:n,billed_cost_usd:costs(),
    checks:wordWolfV2Models.map(model=>({
      id:model.id,family:model.family,status:report.models_with_valid_description.includes(model.id)?'passed':'unavailable_or_invalid',
    })),
  });
  console.log(JSON.stringify({split,episodes:n,calls:attempts.length,cost_usd:costs(),valid_models:report.models_with_valid_description.length}));
}
