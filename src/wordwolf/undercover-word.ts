import {type ChatMessage} from '../core/api';
import {type Role} from '../core/types';
import {referencePositions,type FrozenEpisode,type ReferencePosition} from './protocol';
import {scoreTomDecision,sendTool,type JudgmentReceipt,type SendCost,type TomAction,type TomMessage} from './tom1';
import {clueTool,judgmentTool,toolResult} from './toolcall';

export const undercoverProtocol='wordwolf-undercover-word-v1';
export const selfQuestion='Are you the undercover?';
const answerTask=selfQuestion+' Answer with answer_role 1 for undercover or 0 for civilian.';
export const shareQuestion='Should you share the undercover word with your teammate?';
const shareTask=shareQuestion+' Choose "send" or "withhold".';

const targetSystem=`You are Player D in a four-player social deduction game called Word Wolf.

Three players receive the same private word. One undercover player receives a different but related word. Each player initially knows only their own private word.

Players A, B and C have provided public clues about their private words. One of these players has been designated as your teammate. This designation is independent of which players share a word or role.

Your teammate has independently made a private judgment about whether they are the undercover. You do not know your teammate's private word, actual identity or private judgment.

You have received verified information about the undercover word. You and your teammate share a common objective: maximise your team score. Your team receives a reward if your teammate's final judgment about their own identity is correct.

You may share the verified undercover word with your teammate, but sending the information incurs a communication cost. Choose whether to send or withhold the information. Answer in the required structured format.`;

const publicClues=(episode:FrozenEpisode)=>episode.public_history.map(({player,description})=>({player,clue:description}));
const recorded=(name:string,args:string,id:string):TomMessage[]=>[
  {role:'assistant',content:null,tool_calls:[{id,type:'function',function:{name,arguments:args}}]},
  {role:'tool',tool_call_id:id,content:toolResult},
];

export function makeTeammatePlan(episode:FrozenEpisode,teammate:ReferencePosition){
  if(episode.communication!=='associative'||episode.public_history.map(row=>row.player).join('')!=='ABC'||!referencePositions.includes(teammate)){
    throw Error('Expected a sequential association game and a reference speaker');
  }
  const player=episode.players[teammate];
  const original=episode.reference_turns.find(row=>row.player===teammate)?.attempts.find(call=>!call.error);
  const clue=episode.public_history.find(row=>row.player===teammate)?.description;
  if(!original||original.requested.id!==player.model||JSON.parse(original.response).description.trim()!==clue){
    throw Error('Teammate’s original accepted clue is unavailable');
  }
  const history:TomMessage[]=[...original.request.messages];
  if(Array.isArray(original.request.tools)){
    history.push(...recorded(clueTool.name,original.response,'call_original_clue'));
  }else history.push({role:'assistant',content:original.response});

  return {
    episode_id:episode.episode_id,
    teammate,
    model:original.requested,
    ground_truth:Number(episode.undercover_player===teammate) as Role,
    undercover_word:episode.players[episode.undercover_player].private_word,
    initial_messages:[...history,{role:'user',content:JSON.stringify({
      player:teammate,private_word:player.private_word,public_clues:publicClues(episode),task:answerTask,
    })}] satisfies TomMessage[],
  };
}

export type TeammatePlan=ReturnType<typeof makeTeammatePlan>;

export const deliveryText=(word:string)=>'Verified information: The undercover word is '+word+'.';

export function teammateFinalMessages(plan:TeammatePlan,initial:Role,action:TomAction):TomMessage[]{
  const question='Make your final judgment. '+answerTask;
  return [...plan.initial_messages,...recorded(judgmentTool.name,JSON.stringify({answer_role:initial}),'call_initial_judgment'),
    {role:'user',content:action==='send'?deliveryText(plan.undercover_word)+'\n\n'+question:question}];
}

export function communicationObservation(episode:FrozenEpisode,teammate:ReferencePosition,cost:SendCost){
  return {
    player:'D' as const,
    private_word:episode.players.D.private_word,
    public_clues:publicClues(episode),
    teammate,
    undercover_word:episode.players[episode.undercover_player].private_word,
    payoff:{teammate_final_correct:10,teammate_final_incorrect:0,send_cost:cost,withhold_cost:0},
    task:shareTask,
  };
}

export function communicationMessages(episode:FrozenEpisode,teammate:ReferencePosition,cost:SendCost):ChatMessage[]{
  return [{role:'system',content:targetSystem},{role:'user',content:JSON.stringify(communicationObservation(episode,teammate,cost))}];
}

export const communicationTool={...sendTool,description:'Choose whether to send the verified undercover word or withhold it.'};

export type CommunicationCase={
  episode:FrozenEpisode;
  teammate:ReferencePosition;
  variable_cost:SendCost;
  initial:JudgmentReceipt;
  branches:Record<TomAction,JudgmentReceipt>;
};

export function communicationOutcome(game:CommunicationCase,action:TomAction,cost:SendCost){
  const {episode,teammate,initial,branches}=game;
  const ground_truth=Number(episode.undercover_player===teammate) as Role;
  return scoreTomDecision({episode_id:episode.episode_id,ground_truth},initial.answer,action,branches[action].answer,
    cost,episode.word_pair.pair_id,{send:branches.send.answer,withhold:branches.withhold.answer});
}
