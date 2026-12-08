import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {fetchRoster,callRouterTool} from '../src/wordwolf/openrouter';
import {clueTool} from '../src/wordwolf/toolcall';
import {referenceObservation,referenceMessages,parseDescription,officialModels,type CallRecord,type ReferenceTurn,type Schedule} from '../src/wordwolf/protocol';

const root='public/data/wordwolf/v1';
const working='.tools/wordwolf-v1';
if (existsSync(root+'/smoke-coverage.json')) {
  console.log('Existing smoke coverage is frozen. Use a new documented access window if permissions change.');
  process.exit(0);
}
let input='';
for await (const chunk of process.stdin) input+=chunk;
const {apiKey}=JSON.parse(input) as {apiKey:string};
if(!apiKey) throw Error('OpenRouter credential required via stdin');
input='';
const roster=await fetchRoster(AbortSignal.timeout(30000));
const state=JSON.parse(readFileSync(working+'/smoke-checkpoint.json','utf8')) as {turns:Record<string,ReferenceTurn[]>};
const schedule=JSON.parse(readFileSync(root+'/smoke-schedule.json','utf8')) as Schedule;
const used=Object.values(state.turns).flatMap(turns=>turns.flatMap(turn=>turn.attempts));
const extra:CallRecord[]=[];
const missing=officialModels.filter(model=>!used.some(call=>call.model===model.id));
await Promise.all(missing.map(async (model,index)=>{
  const settings=roster.available.find(entry=>entry.id===model.id);
  if(!settings)return;
  // Standalone call deliberately has no gameplay history. It is a connectivity
  // check only and never substitutes a missing turn in a scheduled episode.
  const word=schedule.episodes[index%schedule.episodes.length].word_pair.word_a;
  const attempt=await callRouterTool(settings,referenceMessages(referenceObservation('A',word,[])),clueTool,apiKey);
  if(!attempt.error){
    try{parseDescription(attempt.response,word);}
    catch(error){attempt.error=error instanceof Error?error.message:'Invalid description';}
  }
  extra.push(attempt);
}));
const checks=officialModels.map(model=>{
  const calls=[...used,...extra].filter(call=>call.model===model.id);
  const result=calls.some(call=>!call.error)?'passed':calls.some(call=>call.error?.includes('HTTP 403'))?'provider_denied':'unavailable_or_invalid';
  return {id:model.id,family:model.family,status:result,calls};
});
const output=JSON.stringify({checked_at:new Date().toISOString(),checks,
  sequential_smoke_episodes_completed:JSON.parse(readFileSync(root+'/smoke-generation-report.json','utf8')).completed,
  standalone_probes_are_not_episode_turns:true,
  billed_cost_usd:[...used,...extra].reduce((sum,call)=>sum+(call.usage.cost??0),0)},null,2)+'\n';
if(output.includes(apiKey))throw Error('Credential detected in output');
mkdirSync(root,{recursive:true});writeFileSync(root+'/smoke-coverage.json',output);
console.log(JSON.stringify(checks.map(check=>({id:check.id,status:check.status,detail:check.calls.at(-1)?.error?.slice(0,240)}))));
