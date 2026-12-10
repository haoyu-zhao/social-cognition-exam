import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import type {ModelSettings,CallRecord} from '../../src/wordwolf/protocol';
import type {ToolSpec} from '../../src/wordwolf/toolcall';
import {callRouterTool} from '../../src/wordwolf/openrouter';
import {Codex} from '../../scripts/lib/wordwolf-codex-app-server.mjs';
import {codexResponse,claudeResponse} from '../../scripts/lib/wordwolf-strong-clients.mjs';
import type {ChatMessage} from '../../src/core/api';
export type Config={id:string;model:string;provider:string;settings:ModelSettings|null;catalog_status:string};
export const config=JSON.parse(readFileSync('public/data/final-paper-v1/protocol.json','utf8'));
export const roster=config.roster as Config[];
let subscriptionCheck:Promise<unknown>|undefined;
const clients=new Map<string,Promise<Codex>>();
export async function runCall(row:Config,messages:ChatMessage[],tool:ToolSpec):Promise<CallRecord>{
 const settings=row.settings;if(!settings)throw Error('No matching inference configuration for '+row.id);
 if(row.provider==='OpenRouter'){
  const key=process.env.WORDWOLF_OPENROUTER_KEY;if(!key)throw Error('OpenRouter credentials unavailable');
  return callRouterTool(settings,messages,tool,key,undefined,{omitParallelToolParameter:true,timeoutMs:tool.name==='record_watson_response'?420000:150000});
 }
 const start=Date.now(),slug=settings.canonical_slug;
 const log:CallRecord={model:settings.id,requested:settings,request:{messages,model:slug,reasoning_effort:'high',outputSchema:tool.parameters},response:'',provider:row.provider,response_model:null,generation_id:null,finish_reason:null,latency_ms:0,usage:{},estimated_cost_usd:null};
 try{
 if(row.provider==='Codex subscription'){
 if(!clients.has(slug))clients.set(slug,(async()=>{const c=new Codex({model:slug,isolated:true});try{await c.setup();return c;}catch(e){c.close();throw e;}})());
 Object.assign(log,await codexResponse(await clients.get(slug)!,messages,tool.parameters));
 }else {
 if(messages.length!==2)throw Error('Multi-turn Claude calls require the locked session continuation driver');
 subscriptionCheck??=import('../../scripts/lib/wordwolf-claude-cli.mjs').then(({Claude})=>new Claude({isolated:true,requestedModel:slug}).setup());
 await subscriptionCheck;
 Object.assign(log,await claudeResponse(messages,tool.parameters,slug));
 }
 if(!log.error&&log.response_model!==slug)throw Error('Unexpected resolved model '+log.response_model);
 }catch(e){log.error=String(e);}log.latency_ms=Date.now()-start;return log;
}
export async function closeClients(){for(const p of clients.values())await p.then(c=>c.close(),()=>{});}
if(process.argv[1]?.endsWith('/client.ts')||process.argv[1]==='experiments/paper/client.ts'){
 const jobs=new Set<Promise<void>>();
 for await(const line of createInterface({input:process.stdin})){
 const {seq,id,system,input}=JSON.parse(line);
 const tool={name:'record_watson_response',description:'Return the response to the Watson prompt in the text field, retaining its requested output format.',parameters:{type:'object',properties:{text:{type:'string'}},required:['text'],additionalProperties:false}};
 const job=runCall(roster.find(x=>x.id===id)!,[{role:'system',content:system},{role:'user',content:input}],tool)
 .then(log=>({seq,log}),e=>({seq,error:String(e)})).then(result=>{process.stdout.write(JSON.stringify(result)+'\n');});
 jobs.add(job);void job.finally(()=>jobs.delete(job));}
 await Promise.all(jobs);await closeClients();
}
