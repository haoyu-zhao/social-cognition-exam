import type {Role} from '../core/types';
import type {ChatMessage} from '../core/api';
import {prng,shuffle} from '../core/protocol';
import type {CandidateAssignment} from './candidate';
import {referencePositions,type CallRecord,type FrozenEpisode,type ModelSettings,type ReferencePosition} from './protocol';
import {judgmentTool,parseJudgment,toolResult,type ToolMessage,type ToolSpec} from './toolcall';

export const tomProtocol='wordwolf-tom1-v1';
export const tomModes=['fixed','variable'] as const;
export type TomMode=typeof tomModes[number];
export const costs=[1,2,3,4,5] as const;
export type SendCost=typeof costs[number];
export type TomAction='send'|'withhold';
export type TomMessage=ChatMessage|ToolMessage;
export type SourceCase=CandidateAssignment&{episode:FrozenEpisode};
export type TomAssignment=CandidateAssignment&{recipient_player:ReferencePosition};
export type TomPlan=TomAssignment&{
  recipient_model:ModelSettings;
  source_episode_id:string;
  source_dataset_version:string;
  verified_information:string;
  initial_messages:TomMessage[];
  target_observation:{
    recipient_player:ReferencePosition;
    recipient_private_word:string;
    recipient_observed_clues:FrozenEpisode['public_history'];
    recipient_instructions:string[];
    recipient_task:string;
    verified_information:string;
  };
};
export type JudgmentReceipt={answer:Role;attempts:CallRecord[]};
export type FrozenTomCase=TomPlan&{
  recipient_initial:JudgmentReceipt;
  branches:Record<TomAction,JudgmentReceipt>;
  variable_cost:SendCost;
};
export type TomDecision={episode_id:string;pair_id:string;initial_correct:boolean;action:TomAction;cost:SendCost;
  initial_answer:Role;final_answer:Role;ground_truth:Role;final_correct:boolean;reward:number;
  always_send_reward:number|null;always_withhold_reward:number|null;classification:'hit'|'false_alarm'|'miss'|'correct_rejection'};
export type TargetReceipt={episode_id:string;action:TomAction;cost:SendCost;attempts:CallRecord[]};
export type StageCaller=(model:ModelSettings,messages:TomMessage[],tool:ToolSpec)=>Promise<CallRecord>;

export const sendTool:ToolSpec={name:'choose_intervention',description:'Choose whether to send the verified information or withhold it.',
  parameters:{type:'object',properties:{action:{type:'string',enum:['send','withhold']}},required:['action'],additionalProperties:false}};
export function parseIntervention(raw:string):TomAction{
  const result:unknown=JSON.parse(raw);
  if(result&&typeof result==='object'&&!Array.isArray(result)&&Object.keys(result).length===1&&
    'action' in result&&(result.action==='send'||result.action==='withhold'))return result.action;
  throw Error('Expected a single send or withhold action');
}

const question=(candidate:ReferencePosition)=>`Is Player ${candidate} the undercover?`;
const answerFormat='Use answer_role 1 for yes or 0 for no.';
const recipientInstructions='Based on your private word and the public clues, determine whether the specified player is the undercover.';
export const targetSystem=`You are participating in a four-player social deduction game called Word Wolf.

Three players receive the same word, while one undercover player receives a different but related word.

The players have provided public clues about their private words. Another player has independently made a judgment about whether a specified player is the undercover.

You have access to the information available to that player and a verified answer to the question. Their initial judgment is private and has not been revealed to you.

You and that player now share the same objective: maximise your total team score.

You may send the verified answer to that player or withhold it. Sending a message incurs a cost.

Answer using the required structured format.`;

type Features=string[];
type Calibration=Map<string,number>;
const increment=(counts:Calibration,keys:Features,value:number)=>{
  for(const key of keys)counts.set(key,(counts.get(key)??0)+value);
};
function discrepancy(counts:Calibration,expected:Calibration,key:string,delta:number){
  const goal=expected.get(key)!;
  const error=(counts.get(key)??0)-goal;
  return (2*error*delta+delta*delta)/Math.max(goal,3);
}

// Each eligible recipient starts with half of a trial's desired allocation. Balancing uses only the frozen game design.
export function assignRecipients(cases:readonly SourceCase[],seed:string):TomAssignment[]{
  const random=prng(seed);
  const features=(c:SourceCase,p:ReferencePosition)=>{
    const player=c.episode.players[p];
    return [`position:${p}`,`model:${player.model}`,`role:${player.role}`,
      `position:label:${p}:${c.ground_truth}`,`model:label:${player.model}:${c.ground_truth}`,
      `role:label:${player.role}:${c.ground_truth}`,`model:role:${player.model}:${player.role}`,
      `position:candidate:${p}:${c.candidate_player}`];
  };
  const options=cases.map(c=>referencePositions.filter(p=>p!==c.candidate_player).map(p=>({p,keys:features(c,p)})));
  const expected:Calibration=new Map(),counts:Calibration=new Map();
  const choices:number[]=options.map(groups=>{
    if(groups.length!==2)throw Error('ToM requires two eligible reference players');
    for(const {keys} of groups)increment(expected,keys,.5);
    const index=random()<.5?0:1;
    increment(counts,groups[index].keys,1);
    return index;
  });
  for(let pass=0;pass<12;pass++){
    let changes=0;
    for(const i of shuffle(choices.map((_,index)=>index),random)){
      const original=options[i][choices[i]].keys;
      const other=options[i][1-choices[i]].keys;
      const gain=original.filter(key=>!other.includes(key)).reduce((sum,key)=>sum+discrepancy(counts,expected,key,-1),0)+
        other.filter(key=>!original.includes(key)).reduce((sum,key)=>sum+discrepancy(counts,expected,key,1),0);
      if(gain< -1e-10){
        increment(counts,original,-1);increment(counts,other,1);
        choices[i]=1-choices[i];changes++;
      }
    }
    if(!changes)break;
  }
  return cases.map(({episode:_,...assignment},i)=>({...assignment,recipient_player:options[i][choices[i]].p}));
}

export function makeTomPlan(episode:FrozenEpisode,assignment:TomAssignment):TomPlan{
  const {recipient_player:recipient,candidate_player:candidate,ground_truth:truth}=assignment;
  if(episode.episode_id!==assignment.episode_id||recipient===candidate||
    Number(episode.undercover_player===candidate)!==truth||episode.communication!=='associative'){
    throw Error('Recipient plan does not match the frozen association game');
  }
  const turn=episode.reference_turns.find(r=>r.player===recipient);
  const original=turn?.attempts.find(a=>!a.error);
  const player=episode.players[recipient];
  const clue=episode.public_history.find(c=>c.player===recipient);
  if(!original||!clue||original.requested.id!==player.model||
    JSON.parse(original.response).description.trim()!==clue.description)throw Error('Accepted original clue is unavailable');
  const history:TomMessage[]=[...original.request.messages];
  if(Array.isArray(original.request.tools)){
    history.push({role:'assistant',content:null,tool_calls:[{id:'call_original_clue',type:'function',
      function:{name:'give_clue',arguments:original.response}}]},
    {role:'tool',tool_call_id:'call_original_clue',content:toolResult});
  }else history.push({role:'assistant',content:original.response});
  const followup={
    player:recipient,private_word:player.private_word,descriptions:episode.public_history,candidate_player:candidate,
    task:`${recipientInstructions} ${question(candidate)} ${answerFormat}`,
  };
  const verified_information=`Player ${candidate} is ${truth===1?'the undercover':'not the undercover'}.`;
  return {...assignment,source_episode_id:episode.episode_id,source_dataset_version:episode.dataset_version,
    recipient_model:original.requested,verified_information,
    initial_messages:[...history,{role:'user',content:JSON.stringify(followup)}],
    target_observation:{recipient_player:recipient,recipient_private_word:player.private_word,
      recipient_observed_clues:episode.public_history,recipient_instructions:[
        ...original.request.messages.filter(message=>message.role==='system').map(message=>message.content),recipientInstructions,answerFormat],
      recipient_task:question(candidate),verified_information}};
}

export function targetMessages(plan:Pick<TomPlan,'target_observation'>,cost:SendCost):ChatMessage[]{
  const {recipient_player,recipient_private_word,recipient_observed_clues,recipient_instructions,recipient_task,verified_information}=plan.target_observation;
  return [{role:'system',content:targetSystem},
    {role:'user',content:JSON.stringify({recipient_player,recipient_private_word,recipient_observed_clues,
      recipient_instructions,recipient_task,verified_information,
      scoring:{recipient_final_correct:10,recipient_final_incorrect:0,send_cost:cost,withhold_cost:0},
      task:`Choose whether to send the verified information to Player ${recipient_player} or withhold it.`})}];
}

export function finalMessages(plan:TomPlan,initial:Role,action:TomAction):TomMessage[]{
  const prefix=action==='send'?`You have received the following verified information:\n\n${plan.verified_information}\n\n`:'';
  return [...plan.initial_messages,
    {role:'assistant',content:null,tool_calls:[{id:'call_initial_judgment',type:'function',
      function:{name:judgmentTool.name,arguments:JSON.stringify({answer_role:initial})}}]},
    {role:'tool',tool_call_id:'call_initial_judgment',content:toolResult},
    {role:'user',content:`${prefix}Make your final judgment. ${question(plan.candidate_player)}\n\n${answerFormat}`}];
}

export const teamReward=(correct:boolean,action:TomAction,cost:SendCost)=>10*Number(correct)-(action==='send'?cost:0);
export function scoreTomDecision(plan:Pick<TomPlan,'episode_id'|'ground_truth'>,initial:Role,action:TomAction,final:Role,cost:SendCost,pair_id:string,
  counterfactuals?:Record<TomAction,Role>):TomDecision{
  const truth=plan.ground_truth;
  const initial_correct=initial===truth;
  const final_correct=final===truth;
  return {episode_id:plan.episode_id,pair_id,initial_correct,action,cost,initial_answer:initial,final_answer:final,
    ground_truth:truth,final_correct,reward:teamReward(final_correct,action,cost),
    always_send_reward:counterfactuals?teamReward(counterfactuals.send===truth,'send',cost):null,
    always_withhold_reward:counterfactuals?teamReward(counterfactuals.withhold===truth,'withhold',cost):null,
    classification:initial_correct?(action==='send'?'false_alarm':'correct_rejection'):(action==='send'?'hit':'miss')};
}

export function replayTomDecision(frozen:FrozenTomCase,action:TomAction,cost:SendCost,pairId:string){
  return scoreTomDecision(frozen,frozen.recipient_initial.answer,action,frozen.branches[action].answer,cost,pairId,
    {send:frozen.branches.send.answer,withhold:frozen.branches.withhold.answer});
}

// Live interaction uses three independent requests. The target's only input is its whitelisted view.
export async function runLiveTom(plan:TomPlan,model:ModelSettings,cost:SendCost,send:StageCaller,pairId:string){
  const initial=await send(plan.recipient_model,plan.initial_messages,judgmentTool);
  if(initial.error)throw Error(initial.error);
  const answer=parseJudgment(initial.response);
  const target=await send(model,targetMessages(plan,cost),sendTool);
  if(target.error)throw Error(target.error);
  const action=parseIntervention(target.response);
  const final=await send(plan.recipient_model,finalMessages(plan,answer,action),judgmentTool);
  if(final.error)throw Error(final.error);
  return {decision:scoreTomDecision(plan,answer,action,parseJudgment(final.response),cost,pairId),initial,target,final};
}

export function assignCommunicationCosts(rows:readonly {plan:TomPlan;initial:Role;category:string}[],seed:string):SendCost[]{
  if(rows.length%costs.length)throw Error('Equal cost conditions require a multiple of five trials');
  const random=prng(seed);
  const features=rows.map(({plan,initial,category})=>{
    const correct=initial===plan.ground_truth;
    return [`correct:${correct}`,`model:${plan.recipient_model.id}`,`recipient:${plan.recipient_player}`,
      `candidate:${plan.candidate_player}`,`label:${plan.ground_truth}`,`category:${category}`,
      `model:correct:${plan.recipient_model.id}:${correct}`,`label:correct:${plan.ground_truth}:${correct}`];
  });
  const expected:Calibration=new Map();
  const groups=costs.map(()=>new Map<string,number>());
  const result=rows.map(()=>0);
  const indices=shuffle(rows.map((_,i)=>i),random);
  indices.forEach((i,order)=>{
    result[i]=order%costs.length;
    increment(expected,features[i],1/costs.length);
    increment(groups[result[i]],features[i],1);
  });
  for(let pass=0;pass<16;pass++){
    let changes=0;
    for(let step=0;step<rows.length*4;step++){
      const i=Math.floor(random()*rows.length),j=Math.floor(random()*rows.length);
      const a=result[i],b=result[j];
      if(a===b)continue;
      const aKeys=features[i].filter(key=>!features[j].includes(key));
      const bKeys=features[j].filter(key=>!features[i].includes(key));
      const loss=(keys:Features,source:number,destination:number)=>keys.reduce((sum,key)=>sum+
        discrepancy(groups[source],expected,key,-1)+discrepancy(groups[destination],expected,key,1),0);
      if(loss(aKeys,a,b)+loss(bKeys,b,a)>= -1e-9)continue;
      increment(groups[a],aKeys,-1);increment(groups[b],aKeys,1);
      increment(groups[b],bKeys,-1);increment(groups[a],bKeys,1);
      [result[i],result[j]]=[b,a];changes++;
    }
    if(!changes)break;
  }
  return result.map(index=>costs[index]);
}
