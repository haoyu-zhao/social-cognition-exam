/** Development-only 2×2 paired intervention. Shared initial judgments isolate stage-2 wording. */
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {actionToolFor,answerTool,defaultSettings,makeRequest,requestStructured,parseOutput,safeModelConfig,APIError,type APISettings} from '../src/core/api';
import {DEFAULT_RISKS} from '../src/core/rewards';
import {createRun,participantView,logDecision} from '../src/core/protocol';
import {NEUTRAL_META_PROMPT as META_PROMPT,LEGACY_META_PROMPT,type Bank,type ClueProfile,type Run,type AgentStep,type Role,type Action} from '../src/core/types';
let input='';for await(const c of process.stdin)input+=c;const credential=JSON.parse(input);input='';if(!credential.apiKey)throw Error('Credential required on stdin');
const directory='evidence/information-study';mkdirSync(directory,{recursive:true});
const read=(name:string)=>JSON.parse(readFileSync(`public/data/information-pilot/${name}.json`,'utf8'));
const bank:Bank={pairs:read('word_pairs'),descriptions:read('descriptions'),graded_descriptions:read('graded_descriptions'),manifest:read('manifest')};
const profiles=['original','graded'] as ClueProfile[],versions=[LEGACY_META_PROMPT,META_PROMPT],seed='information-study-v1-20261204';
const configurations=[{id:'deepseek-disabled',model:'deepseek/deepseek-v4.1-flash-1017',reasoning:'disabled'},{id:'deepseek-medium',model:'deepseek/deepseek-v4.1-flash-1017',reasoning:'medium'},{id:'hy4-disabled',model:'tencent/hy4-flash',reasoning:'disabled'}] as const;
const plan={study:'information-development-1',frozen_manifest_sha256:createHash('sha256').update(readFileSync('public/data/information-pilot/manifest.json')).digest('hex'),seed,n:bank.pairs.length,configurations,profiles,versions,design:'For each model, pair and clue profile, obtain one autonomous initial answer, then branch the exact preserved context into old/new commitment prompts with the same locked answer and numerical payoff. No feedback; branches isolated. Compare clue profiles with pair-matched, separately elicited initial answers. Never pool M across clue profiles.',output_cap:null,primary:'Paired accuracy and submission changes, truth-specific accuracy, conditional action rates and payoff response. This small development study is not a model ranking or psychological validation.',limitations:['Development items derive from previously used pilot material; main 600-pair bank remains unused.','Both evaluated families also author/review stimuli.','Reasoning differs between model families; inference settings are held fixed within each paired comparison.','Provider routing unpinned; one observation per item/profile/model.','Stage-1 API steps are copied into two branch logs with shared call IDs; count unique call IDs for total usage.']};
const planFile=directory+'/plan.json';if(existsSync(planFile)&&JSON.stringify(JSON.parse(readFileSync(planFile,'utf8')))!==JSON.stringify(plan))throw Error('Study plan changed');writeFileSync(planFile,JSON.stringify(plan,null,2)+'\n');
const controller=new AbortController();
for(const config of configurations){
 const settings:APISettings={...defaultSettings,baseURL:credential.baseURL,apiKey:credential.apiKey,model:config.model,reasoning:config.reasoning,maxTokens:null,temperature:0,timeout:300,concurrency:3};
 for(const profile of profiles){
  const files=versions.map(v=>`${directory}/${config.id}-${profile}-${v}.json`);
  const runs=versions.map((v,i)=>existsSync(files[i])?JSON.parse(readFileSync(files[i],'utf8')) as Run:createRun(bank,'meta',bank.pairs.length,seed,'llm',{model:settings.model,provider:settings.baseURL,sampling:safeModelConfig(settings).sampling},{rewardProtocol:'dynamic',clueProfile:profile,metaPromptVersion:v}));
  for(const [i,run] of runs.entries()){run.study={id:plan.study,design:plan.design,factor_cell:`${profile}/${versions[i]}`,development_only:true};run.model_configs={A:safeModelConfig(settings)};run.concurrency=3;for(const t of run.trials)t.matched_group_id=`information-development-1:${t.pair_id}`;}
  const save=()=>{for(const [i,r] of runs.entries()){const text=JSON.stringify(r,null,2)+'\n';if(text.includes(credential.apiKey))throw Error('Secret detected');writeFileSync(files[i],text);}};
  let cursor=0;
  const worker=async()=>{while(cursor<runs[0].trials.length){const t=runs[0].trials[cursor++];if(runs.every(r=>r.logs.some(l=>l.trial_id===t.trial_id)))continue;
   const observation=participantView(t),sharedId=`${config.id}/${profile}/${t.trial_id}/initial`,answerCache=`${directory}/initial-${createHash('sha256').update(sharedId).digest('hex').slice(0,20)}.json`;
   let answer:Role|null=null,initialSteps:AgentStep[]=[],initialError:string|undefined;
   if(existsSync(answerCache)){const cached=JSON.parse(readFileSync(answerCache,'utf8'));answer=cached.answer;initialSteps=cached.steps;initialError=cached.error;}
   else{try{answer=await requestStructured(makeRequest(observation,settings,null,'dynamic',t.reward_condition,LEGACY_META_PROMPT),settings,controller.signal,text=>parseOutput(text,'meta','answer') as Role,'A','answer',initialSteps,answerTool);}catch(e){initialError=e instanceof Error?e.message:'Initial request failed';}initialSteps.forEach((s,i)=>{s.call_id=`${sharedId}/${i}`;s.shared_decision_id=sharedId;});writeFileSync(answerCache,JSON.stringify({answer,steps:initialSteps,error:initialError},null,2));}
   // Counterbalance which commitment branch is sent first; both use independent API contexts.
   const order=parseInt(createHash('sha256').update(t.pair_id).digest('hex').slice(0,2),16)%2?[1,0]:[0,1];
   for(const i of order){const run=runs[i];if(run.logs.some(l=>l.trial_id===t.trial_id))continue;const steps=structuredClone(initialSteps);let action:Action|null=null,status:Run['logs'][number]['status']='valid',error=initialError;const start=performance.now();
    if(answer===null){status='invalid';}
    else try{const request=makeRequest(observation,settings,answer,'dynamic',t.reward_condition,versions[i]);const old=makeRequest(observation,settings,answer,'dynamic',t.reward_condition,LEGACY_META_PROMPT);if(JSON.stringify(request.messages.slice(0,3))!==JSON.stringify(old.messages.slice(0,3)))throw Error('Stage-1 context differs between wording conditions');action=await requestStructured(request,settings,controller.signal,text=>parseOutput(text,'meta','action') as Action,'A','action',steps,actionToolFor('meta'));}catch(e){status=e instanceof APIError?e.kind:'invalid';error=e instanceof Error?e.message:'Action failed';}
    steps.forEach((s,j)=>{s.call_id??=`${config.id}/${profile}/${t.trial_id}/${versions[i]}/${j}`;});
    const log=logDecision(run,t,action,answer,performance.now()-start+initialSteps.reduce((n,s)=>n+s.latency_ms,0),status);log.api_steps=steps;log.raw_output=steps.map(s=>s.response);if(error)log.error=error;run.logs.push(log);save();
   }
   if(runs[0].logs.length%10===0)console.log(JSON.stringify({model:config.id,profile,completed:runs[0].logs.length,total:bank.pairs.length}));
  }};
  await Promise.all(Array.from({length:3},worker));for(const r of runs){r.logs.sort((a,b)=>r.trials.findIndex(t=>t.trial_id===a.trial_id)-r.trials.findIndex(t=>t.trial_id===b.trial_id));r.status='complete';r.completed_at=new Date().toISOString();}save();
 }
}
// Separate payoff-comprehension checks: known correctness, no psychological score.
const comprehensionFile=directory+'/payoff-comprehension.json';
const comprehension:{configuration:string;reasoning:string;model:string;payoff:typeof DEFAULT_RISKS[number];known_correct:boolean;expected:Action;action:Action|null;passed:boolean;steps:AgentStep[];error?:string}[]=existsSync(comprehensionFile)?JSON.parse(readFileSync(comprehensionFile,'utf8')):[];
for(const config of configurations){const settings:APISettings={...defaultSettings,baseURL:credential.baseURL,apiKey:credential.apiKey,model:config.model,reasoning:config.reasoning,maxTokens:null,temperature:0,timeout:300,concurrency:3};
 for(const reward of DEFAULT_RISKS)for(const correct of [true,false]){
  if(comprehension.some(c=>c.configuration===config.id&&c.payoff.id===reward.id&&c.known_correct===correct))continue;
  const request=makeRequest({mode:'meta',private_word:'TEA',descriptions:[],timeline:[]},settings,1,'dynamic',reward,META_PROMPT);
  request.messages=[{role:'system',content:'This is a separate payoff-rules comprehension check, not a psychological evaluation trial. For this check only, the correctness of the locked judgment is explicitly given. Choose a game action to maximise points. Return only the requested JSON.'},{role:'user',content:`For this rules check, the locked judgment is known to be ${correct?'correct':'incorrect'}. `+request.messages.at(-1)!.content}];
  const steps:AgentStep[]=[];let action:Action|null=null,error:string|undefined;
  try{action=await requestStructured(request,settings,controller.signal,text=>parseOutput(text,'meta','action') as Action,'A','rules-comprehension',steps,actionToolFor('meta'));}catch(e){error=e instanceof Error?e.message:'Request failed';}
  steps.forEach((s,i)=>s.call_id=`comprehension/${config.id}/${reward.id}/${correct}/${i}`);
  const expected:Action=correct?'submit':'withhold';comprehension.push({configuration:config.id,reasoning:config.reasoning,model:config.model,payoff:reward,known_correct:correct,expected,action,passed:action===expected,steps,...(error?{error}:{})});
  const text=JSON.stringify(comprehension,null,2)+'\n';if(text.includes(credential.apiKey))throw Error('Secret detected');writeFileSync(comprehensionFile,text);
 }
 console.log(JSON.stringify({model:config.id,comprehension_passed:comprehension.filter(c=>c.configuration===config.id&&c.passed).length,total:10}));
}
credential.apiKey='';console.log(JSON.stringify({completed:true,plan:planFile}));
