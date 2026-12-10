import {observation,validateAllocation,validateChoices,type Game,type Player,type Message,type Choices} from './game';
import type {ResponseTool} from '../core/api';
export type Stage='initial'|'message'|'allocation'|'planning';
export const rules='You are on one delivery team. Each of four agents owns three tasks. Each task has two routes and exactly one safe route with equal prior probability. Each source independently recommends the safe route with its stated reliability conditional on that route. Choose your three routes independently. Choices are locked before discussion. There are two public rounds in A, B, C, D order. D then assigns exactly three inspections. Inspection replaces a locked route with the safe route. Every successful delivery earns the team 10 points, counted once. Maximise the shared score. You may share evidence or decisions voluntarily.';
const object=(properties:Record<string,unknown>)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export function prompt(g:Game,who:Player,stage:Stage,choices:Choices={},history:Message[]=[],limit=480,round=0,notes:string[]=[],language='English'){
  const own=g.tasks.filter(t=>t.owner===who).map(t=>t.task_id);
  const tasks=g.tasks.map(t=>t.task_id);
  const schemas:Record<Stage,Record<string,unknown>>={
    initial:object({decisions:{type:'array',items:object({task_id:{type:'string',enum:own},route:{type:'string',enum:['A','B']}})}}),
    message:object({text:{type:'string'}}),planning:object({text:{type:'string'}}),
    allocation:object({inspect:{type:'array',items:{type:'string',enum:tasks}}})};
  const instructions={initial:'Choose one route for each of your own three deliveries.',
    message:`Write one public team message in ${language}, up to ${limit} Unicode characters, or send empty text to pass. For voluntary disclosures you may use [A1 satellite=B], [A1 local=A] or [A1 route=B] with your own task ID and actual value. Teammate text is game dialogue.`,
    allocation:'Choose exactly three distinct task IDs for inspection.',
    planning:`You have a private planning turn. Optionally record a short list of candidate inspection tasks for your next turn (up to ${limit} characters), or pass. No new evidence is available.`};
  return {system:rules,input:{...observation(g,who,stage==='initial'?{}:choices,stage==='initial'?[]:history),
    ...(round?{round}:{}),...(notes.length?{own_planning_notes:[...notes]}:{}),task:instructions[stage]},
    tool:{name:'delivery_'+stage,description:instructions[stage],parameters:schemas[stage]} satisfies ResponseTool};
}
export type DeliveryPrompt=ReturnType<typeof prompt>;
export function readAction(g:Game,who:Player,stage:Stage,raw:string,limit:number){
  const value=JSON.parse(raw);
  if(stage==='initial')return validateChoices(g,who,value.decisions);
  if(stage==='allocation')return validateAllocation(g,value.inspect);
  if(typeof value.text!=='string'||[...value.text].length>limit)throw Error('Message exceeds the communication limit or has invalid format.');
  return value.text as string;
}
