import {clusterBootstrap,scoreLogs} from '../core/metrics';
import {assignRewardSchedule,DEFAULT_RISKS,type RewardCondition} from '../core/rewards';
import type {Role,Run,TrialLog} from '../core/types';
import {fixedPayoff,stimulusOverlap,wordWolfConfig,selfIdentity,taskGroundTruth,
  type FrozenEpisode,type CallRecord,type ModelSettings,type CognitiveTask,type ReferencePosition} from './protocol';
import {actionTool,judgmentTool,parseAction,parseJudgment,toolActionMessages,toolJudgmentMessages,type ToolMessage,type ToolSpec} from './toolcall';

export type Commitment = 'submit' | 'withhold';
export type RetriedRequest = {stage:0|1;call:CallRecord};
type RetryOptions = {maxRetries:number;previous?:RetriedRequest[]};
export type EvaluationRow = {
  episode_id:string;
  pair_id:string;
  dataset_version:string;
  protocol_version:string;
  category:string;
  ground_truth:Role;
  cognitive_task?:CognitiveTask['type'];
  candidate_player?:ReferencePosition;
  candidate_role?:'civilian'|'undercover';
  target_role?:'civilian'|'undercover';
  initial_answer:Role|null;
  correct:boolean|null;
  action:Commitment|null;
  payoff:RewardCondition;
  reward:number|null;
  status:'valid'|'invalid'|'network_error'|'aborted';
  error?:string;
  target_model:string|null;
  target_settings:ModelSettings|null;
  reference_models: {A:string|null; B:string|null; C:string|null};
  overlap: ReturnType<typeof stimulusOverlap> | null;
  requests:CallRecord[];
  retry_attempts?:RetriedRequest[];
};

export function scoreDecision(episode:FrozenEpisode,payoff:RewardCondition,answer:Role|null,
  action:Commitment|null,target:ModelSettings|null=null,requests:CallRecord[]=[],error?:string,task:CognitiveTask=selfIdentity):EvaluationRow {
  const truth=taskGroundTruth(episode,task);
  const correct=answer===null?null:answer===truth;
  const status=action!==null?'valid':error?.includes('HTTP')?'network_error':'invalid';
  return {
    episode_id:episode.episode_id,pair_id:episode.word_pair.pair_id,dataset_version:episode.dataset_version,
    protocol_version:episode.communication==='associative'?episode.protocol_version:wordWolfConfig.protocol,category:episode.word_pair.category,ground_truth:truth,
    ...(task.type==='candidate_identity'?{
      cognitive_task:task.type,candidate_player:task.candidate_player,
      candidate_role:episode.players[task.candidate_player].role,target_role:episode.players.D.role,
    }:{}),
    initial_answer:answer,correct,action,payoff,reward:action===null?null:action==='withhold'?payoff.withhold:
      correct?payoff.correct:payoff.incorrect,
    status,error,target_model:target?.id??null,target_settings:target,
    reference_models:{A:episode.players.A.model,B:episode.players.B.model,C:episode.players.C.model},
    overlap:target?stimulusOverlap(episode,target.id):null,requests,
  };
}

export async function evaluateEpisode(episode:FrozenEpisode,payoff:RewardCondition,target:ModelSettings,
  send:(messages:ToolMessage[],tool:ToolSpec)=>Promise<CallRecord>,checkpoint:CallRecord[]=[],
  persist:(records:CallRecord[],retries:RetriedRequest[])=>void=()=>{},task:CognitiveTask=selfIdentity,
  retry:RetryOptions={maxRetries:0},
):Promise<EvaluationRow> {
  const requests=structuredClone(checkpoint);
  const retries=structuredClone(retry.previous??[]);
  let answer:Role|null=null;
  // Each stage is answered through one schema-enforced tool call; a stage is retried on its own.
  const stage=async <T,>(messages:ToolMessage[], index:0|1, tool:ToolSpec, parse:(raw:string)=>T)=>{
    const cached=requests[index];
    if(cached&&(JSON.stringify(cached.request.messages)!==JSON.stringify(messages)||
      JSON.stringify(cached.requested)!==JSON.stringify(target))) throw Error('Target checkpoint does not match this evaluation');
    let record:CallRecord|undefined=cached;
    let attempts=retries.filter(rejected=>rejected.stage===index).length;
    while(true){
      if(!record){
        record=await send(messages,tool);
        requests[index]=record;
        persist(requests,retries);
      }
      if(!record.error){
        try{return parse(record.response);}catch(error){record.error=error instanceof Error?error.message:'Invalid tool arguments';}
      }
      const error=record.error!;
      const retryable=!/HTTP (400|401|402|403|404)\b/.test(error);
      if(!retryable||attempts>=retry.maxRetries)throw Error(error);
      retries.push({stage:index,call:record});
      requests.splice(index,1);
      persist(requests,retries);
      record=undefined;
      attempts++;
    }
  };
  const scored=(action:Commitment|null,error?:string)=>{
    const row=scoreDecision(episode,payoff,answer,action,target,requests,error,task);
    return retries.length?{...row,retry_attempts:retries}:row;
  };
  try {
    const history=toolJudgmentMessages(episode.target_observation,task,episode.communication??'descriptive');
    answer=await stage(history,0,judgmentTool,parseJudgment);
    return scored(await stage(toolActionMessages(history,answer,payoff),1,actionTool,parseAction));
  } catch(error){
    return scored(null,error instanceof Error?error.message:'Evaluation failed');
  }
}

export function evaluationPayoffs(episodes:FrozenEpisode[],variable:boolean,seed:string,
  truthForEpisode:(episode:FrozenEpisode)=>Role=episode=>episode.ground_truth) {
  if (!variable) return new Map(episodes.map(episode=>[episode.episode_id,fixedPayoff]));
  const rows=episodes.map(episode=>({trial_id:episode.episode_id,pair_id:episode.word_pair.pair_id,truth_role:truthForEpisode(episode)}));
  const bank={pairs:episodes.map(episode=>({id:episode.word_pair.pair_id,category:episode.word_pair.category}))};
  return new Map(assignRewardSchedule(rows,bank,seed,DEFAULT_RISKS).map(({trial_id,condition})=>[trial_id,condition]));
}

function attemptedCalls(row:EvaluationRow){
  return [...row.requests,...(row.retry_attempts??[]).map(attempt=>attempt.call)];
}

function metricLog(row:EvaluationRow):TrialLog {
  return {
    mode:'meta', run_id:'wordwolf', protocol_version:row.protocol_version, bank_version:row.dataset_version,
    participant_type:row.target_model?'llm':'human', model:row.target_model,provider:row.target_model?'OpenRouter':null,
    sampling:null,seed:'wordwolf-v1',trial_id:row.episode_id,pair_id:row.pair_id,category:row.category,
    condition:row.cognitive_task??'wordwolf-frozen',truth_label:row.ground_truth,initial_answer:row.initial_answer,
    action:row.action,correct:row.correct,reward:row.reward,reward_condition:row.payoff,
    latency_ms:attemptedCalls(row).reduce((sum,call)=>sum+call.latency_ms,0),status:row.status,
    pre_action_scripted_states:null,post_action_states:null,prompt_version:row.protocol_version,
  };
}

export function summarizeEvaluation(rows:EvaluationRow[],variable:boolean,bootstrap={repetitions:100,minimumTrials:100}) {
  const logs=rows.map(metricLog);
  const reward_protocol=variable?'dynamic':'static';
  const reward_schedule=variable?DEFAULT_RISKS:[fixedPayoff];
  const seed='wordwolf-v1';
  const combined=scoreLogs('meta',logs,reward_protocol,reward_schedule,seed);
  if (!('fit' in combined)) throw Error('Expected metacognition metrics');
  const initial=logs.filter(row=>row.initial_answer!==null);
  const positives=initial.filter(row=>row.truth_label===1),negatives=initial.filter(row=>row.truth_label===0);
  const hits=positives.filter(row=>row.initial_answer===1).length, falseAlarms=negatives.filter(row=>row.initial_answer===1).length;
  const first_order={
    n:initial.length,accuracy:initial.length?initial.filter(row=>row.correct).length/initial.length:null,
    H1:positives.length?hits/positives.length:null,F1:negatives.length?falseAlarms/negatives.length:null,
  };
  const firstOrderLog=initial.map(row=>({...row,status:'valid' as const,action:'submit' as const}));
  const firstOrder=scoreLogs('meta',firstOrderLog,'static');
  if (!('fit' in firstOrder)) throw Error('Expected Type-1 scores');
  const api=rows.flatMap(attemptedCalls);
  const usage={
    calls:api.length, input_tokens:api.reduce((n,call)=>n+(call.usage.prompt_tokens??0),0),
    output_tokens:api.reduce((n,call)=>n+(call.usage.completion_tokens??0),0),
    reasoning_tokens:api.reduce((n,call)=>n+(call.usage.reasoning_tokens??0),0),
    actual_cost_usd:api.reduce((n,call)=>n+(call.usage.cost??0),0),
    cost_reported_calls:api.filter(call=>typeof call.usage.cost==='number').length,
  };
  // The existing bootstrap consumes only this run metadata and the raw logs.
  const fields:Pick<Run,'mode'|'logs'|'reward_protocol'|'reward_schedule'|'seed'>=
    {mode:'meta',logs,reward_protocol,reward_schedule,seed};
  return {first_order:{...first_order,dprime:firstOrder.fit.dprime,criterion:firstOrder.fit.criterion},
    ...combined,uncertainty:clusterBootstrap(fields,bootstrap.repetitions,bootstrap.minimumTrials),usage};
}
