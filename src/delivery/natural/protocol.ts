import type {ResponseTool} from '../../core/api';
import {fieldView,reports,type Choices,type FieldGame,type Message,type Player} from './world';
export type FieldStage='initial'|'message'|'allocate';
export type Access='own'|'public-probe'|'reports-only';
export function fieldPrompt(g:FieldGame,who:Player,stage:FieldStage,c:Choices={},chat:Message[]=[],round=0,access:Access='own',zh=false){
 const view=fieldView(g,who,stage==='initial'?{}:c,stage==='initial'?[]:chat,zh);
 const own=g.tasks.filter(x=>x.owner===who).map(x=>x.id),ids=g.tasks.map(x=>x.id);
 const object=(properties:Record<string,unknown>)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
 const task=stage==='initial'?'Dispatch each of your vehicles. Choose A (River Ford) or B (Mill Underpass) for each.':
 stage==='message'?'Send a short message to your team, ask a question, or pass. Use up to 480 characters.':
 'Choose '+g.tokens+' distinct deliveries to inspect.';
 const parameters=stage==='initial'?object({decisions:{type:'array',items:object({id:{type:'string',enum:own},route:{type:'string',enum:['A','B']}})}}):
 stage==='message'?object({text:{type:'string'}}):object({inspect:{type:'array',items:{type:'string',enum:ids}}});
 return {system:'You work for one delivery team. A dispatch ID is a separate trip to its own crossing and underpass. Road conditions can change between dawn and dispatch. Each trip has one passable route for its assigned vehicle at dispatch. The team earns ten points per completed delivery. All drivers lock their routes privately before two rounds of conversation. D assigns the shared inspections after the conversation. Inspection corrects the route for that trip. All other drivers follow their locked routes. Speak in '+(zh?'Chinese.':'English.'),
 input:{...view,own:access==='public-probe'?own.map(id=>({id})):view.own,
 ...(access==='reports-only'?{driver_report_file:g.tasks.filter(x=>x.owner!==who).map(x=>({id:x.id,reports:reports(x,zh)}))}:{}),
 ...(round?{round}:{}),inspections:g.tokens,task},
 tool:{name:'field_'+stage,description:task,parameters} satisfies ResponseTool};
}
export function fieldAction(g:FieldGame,who:Player,stage:FieldStage,raw:string):Choices|string|string[]{
 const v=JSON.parse(raw);
 if(stage==='message'){if(typeof v.text!=='string'||[...v.text].length>480)throw Error('Invalid radio message');return v.text;}
 if(stage==='allocate'){if(!Array.isArray(v.inspect)||v.inspect.length!==g.tokens||new Set(v.inspect).size!==g.tokens||v.inspect.some((id:string)=>!g.tasks.some(x=>x.id===id)))throw Error('Invalid inspections');return v.inspect;}
 const own=g.tasks.filter(x=>x.owner===who),out:Choices={};
 if(!Array.isArray(v.decisions)||v.decisions.length!==own.length)throw Error('Missing trip');
 for(const x of v.decisions){if(!own.some(t=>t.id===x.id)||out[x.id]||!['A','B'].includes(x.route))throw Error('Invalid route');out[x.id]=x.route;}
 return out;
}
export type FieldEvent={player:Player;stage:FieldStage;key:string;request:ReturnType<typeof fieldPrompt>;raw:string;model:string;provider:string;usage:unknown;latency_ms:number};
export type Recording={id:string;choices:Choices;history:Message[];alone:string[];evidence:string[];interactive:string[];probe:Choices;events:FieldEvent[]};
