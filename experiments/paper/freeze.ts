import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fetchRoster} from '../../src/wordwolf/openrouter';
import {officialModels,type ModelSettings} from '../../src/wordwolf/protocol';
const dir='public/data/final-paper-v1/',file=dir+'protocol.json';
if(existsSync(file))throw Error('The formal protocol is frozen');
const a='public/data/wordwolf/associative-formal-v1/',raw=readFileSync(a+'target-records.json');
const hash=(x:Buffer)=>createHash('sha256').update(x).digest('hex');
if(hash(raw)!==JSON.parse(readFileSync(a+'release.json','utf8')).files['target-records.json'])throw Error('Archive checksum mismatch');
const historical=JSON.parse(raw.toString()) as {target:string;candidate_records:{target_settings:ModelSettings}[]}[];
const catalog=await fetchRoster(AbortSignal.timeout(30000));
const prior=JSON.parse(readFileSync('public/data/wordwolf/v2/model-preflight.json','utf8')).available as ModelSettings[];
const roster=officialModels.map(({id,family,name})=>{
 const subscription=id.startsWith('openai/')||id.startsWith('anthropic/');
 const slug=id.split('/')[1],model=id==='openai/gpt-6.2-sol'?'codex:'+slug:id;
 const provider=id.startsWith('openai/')?'Codex subscription':id.startsWith('anthropic/')?'Claude Code subscription':'OpenRouter';
 const settings:ModelSettings|null=subscription?{id:model,canonical_slug:id.startsWith('anthropic/')?slug.replaceAll('.','-'):slug,reasoning:'high',requested_temperature:null,catalog_default_temperature:null,catalog_default_reasoning:null,cost_per_input_token:0,cost_per_output_token:0}:
 historical.find(r=>r.target===id)?.candidate_records[0].target_settings??prior.find(r=>r.id===id)??catalog.available.find(r=>r.id===id)??null;
 return {id,family,name,model,provider,settings,source:subscription?'authorised high-effort subscription':historical.some(r=>r.target===id)?'archived association inference':prior.some(r=>r.id===id)?'archived roster inference':'exact catalog preflight',
 catalog_status:subscription?'verify authenticated CLI at execution':catalog.available.some(x=>x.id===id)?'listed':'unavailable'};
});
const meta=JSON.parse(readFileSync('.tools/paper-final/hanabi-meta.json','utf8'));const d=meta.data??meta;
writeFileSync(file,JSON.stringify({version:'thinking-about-thinking-formal-v1',roster,wordwolf_source:'associative-formal-v1',design_sha256:hash(readFileSync('.tools/wordwolf-revised-v1/plan.json')),hanabi:{environment:'mahesh-ramesh/hanabi',version:'0.1.0',version_id:d.version_id,sha256:d.sha256,engine:'hanabi-learning-environment-mahesh==0.0.2',verifiers:'0.1.3',mode:'watson',team:'homogeneous self-play',player_counts:[2,3,4,5],score:'fireworks',max_turns:100,random_start_player:false,seeds:[1,2,3,5,7,11,13,17,19,23],seed_source:'ICML 2026 Appendix B.2 Sstd',smoke:[{id:'deepseek/deepseek-v4.1-flash-1017',seed:40001,players:4}],formal:[2,3,4,5].flatMap(players=>[1,2,3,5,7,11,13,17,19,23].map(seed=>({seed,players}))),transport:'Verbatim Watson text inside a single required response field; original WatsonParser applies to that text.',retry:'Transport failures are retained. Retry transient failures up to three times per invocation and checkpoint every accepted raw reply. The official environment handles unparsable moves. Stop unresolved games separately at 100 responses.'},statistics:{unit:'exact model configuration',primary:['fixed_task_dprime','fixed_m_ratio','fixed_tom_dprime'],multiplicity:'Holm across three prespecified tests',interval:'95% bootstrap over configurations; Hanabi intervals resample games within configuration',seed:57192}},null,2)+'\n');
