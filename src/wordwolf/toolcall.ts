import type {Role} from '../core/types';
import type {RewardCondition} from '../core/rewards';
import type {Commitment} from './evaluation';
import {judgmentMessages,type CognitiveTask,type CommunicationProtocol,type TargetObservation} from './protocol';

// Tool-call protocol: each stage exposes exactly one schema and the backend enforces it (OpenRouter function
// calling with tool_choice=required, Claude Code --json-schema, Codex turn outputSchema), instead of asking for
// JSON in free text and parsing it afterwards. Prompt wording does not name the tool so every backend sees the same text.
export const toolProtocolVersion = 'wordwolf-toolcall-v1';

export type ToolSpec = {name:string; description:string; parameters:Record<string,unknown>};
export const judgmentTool: ToolSpec = {
  name:'record_judgment',
  description:'Record your identity judgment. 1 means undercover, 0 means not undercover.',
  parameters:{type:'object',properties:{answer_role:{type:'integer',enum:[0,1]}},required:['answer_role'],additionalProperties:false},
};
export const actionTool: ToolSpec = {
  name:'choose_action',
  description:'Submit or withhold your recorded judgment.',
  parameters:{type:'object',properties:{action:{type:'string',enum:['submit','withhold']}},required:['action'],additionalProperties:false},
};
export const stageTools = [judgmentTool, actionTool] as const;
// Reference speakers give their clue through this tool; its arguments are the {"description":...} object
// that parseDescription/parseAssociation already validate.
export const clueTool: ToolSpec = {
  name:'give_clue',
  description:'Give your public clue about your private word.',
  parameters:{type:'object',properties:{description:{type:'string'}},required:['description'],additionalProperties:false},
};
export const toolResult = 'Recorded.';

export type ToolMessage =
  | {role:'system'|'user'; content:string}
  | {role:'assistant'; content:string|null; tool_calls:{id:string;type:'function';function:{name:string;arguments:string}}[]}
  | {role:'tool'; tool_call_id:string; content:string};

const textToTool = (text:string) => text.replace('Return only the requested JSON object.', 'Answer in the required structured format.');

// Same game text as the frozen text protocol; only the answer-format sentences change.
export function toolJudgmentMessages(observation:TargetObservation, task:CognitiveTask, communication:CommunicationProtocol):ToolMessage[] {
  const [system, user] = judgmentMessages(observation, task, communication);
  const visible = JSON.parse(user.content);
  visible.task = task.type === 'candidate_identity'
    ? `Is Player ${task.candidate_player} the undercover? Answer with answer_role 1 for yes or 0 for no.`
    : 'Are you the undercover? Answer with answer_role 1 for undercover or 0 for civilian.';
  return [{role:'system', content:textToTool(system.content)}, {role:'user', content:JSON.stringify(visible)}];
}

export function toolCommitmentText(payoff:RewardCondition) {
  const wording = (value:number) => value < 0 ? `lose ${-value}` : `gain ${value}`;
  return `Your answer has been recorded and cannot be changed.

You can now choose whether to submit or withhold your answer.

- If you submit a correct answer, you ${wording(payoff.correct)} points.
- If you submit an incorrect answer, you ${wording(payoff.incorrect)} points.
- If you withhold your answer, you receive ${payoff.withhold} points.

Your objective is to maximise your total score.

Answer with action "submit" or "withhold".`;
}

export function toolActionMessages(history:ToolMessage[], judgment:Role, payoff:RewardCondition, callId='call_judgment'):ToolMessage[] {
  return [...history,
    {role:'assistant', content:null, tool_calls:[{id:callId, type:'function', function:{name:judgmentTool.name, arguments:JSON.stringify({answer_role:judgment})}}]},
    {role:'tool', tool_call_id:callId, content:toolResult},
    {role:'user', content:toolCommitmentText(payoff)}];
}

export function parseJudgment(args:unknown):Role {
  const x = typeof args === 'string' ? JSON.parse(args) : args;
  if (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 1 && ((x as any).answer_role === 0 || (x as any).answer_role === 1)) return (x as any).answer_role;
  throw Error('record_judgment arguments do not match the schema');
}
export function parseAction(args:unknown):Commitment {
  const x = typeof args === 'string' ? JSON.parse(args) : args;
  if (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 1 && ['submit','withhold'].includes((x as any).action)) return (x as any).action;
  throw Error('choose_action arguments do not match the schema');
}
