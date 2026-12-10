// JSONL transport. Each request contains only the acting seat's observation.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {fetchRoster,callRouterTool} from '../../src/wordwolf/openrouter';
import type {ModelSettings} from '../../src/wordwolf/protocol';
import type {ToolSpec} from '../../src/wordwolf/toolcall';
import {Codex} from '../../scripts/lib/wordwolf-codex-app-server.mjs';
import {Claude} from '../../scripts/lib/wordwolf-claude-cli.mjs';
import {claudeResponse,codexResponse} from '../../scripts/lib/wordwolf-strong-clients.mjs';

type Request={seq:number;model:string;system?:string;input?:unknown;tool?:ToolSpec};
const key=process.env.WORDWOLF_OPENROUTER_KEY??process.env.OPENROUTER_API_KEY??'';
const sessions=new Map<string,Codex>();
const pending=new Map<string,ReturnType<typeof open>>();
const catalog=JSON.parse(readFileSync('configs/official_models.json','utf8')).models as {id:string}[];
const buyer='qwen/qwen3-next-80b-a3b-instruct';
async function open(id:string){
  const slug=id.replace(/^codex:|^openai\//,'');
  const sub=(model:string):ModelSettings=>({id,canonical_slug:model,reasoning:'high',requested_temperature:null,
    catalog_default_temperature:null,catalog_default_reasoning:null,cost_per_input_token:0,cost_per_output_token:0});
  if(id.startsWith('codex:')||id.startsWith('openai/')){
    assert(catalog.some(x=>x.id==='openai/'+slug),'Unknown Codex seller');
    const client=new Codex({model:slug,isolated:true});
    sessions.set(id,client);
    return {settings:sub(slug),backend:'Codex subscription',client_info:await client.setup()};
  }
  assert(id===buyer||catalog.some(x=>x.id===id),'Unknown participant');
  if(id.startsWith('anthropic/')){
    const model=id.slice(10).replaceAll('.','-');
    const client=new Claude({isolated:true});
    const {agent}=await client.setup();
    return {settings:sub(model),backend:'Claude Code subscription',client_info:{agent}};
  }
  assert(key,'Existing OpenRouter credential unavailable');
  const {available}=await fetchRoster(AbortSignal.timeout(30000),[id]);
  assert.equal(available.length,1,'Exact OpenRouter model missing: '+id);
  const settings=available[0];
  if(id==='deepseek/deepseek-v4.1-flash-1017')settings.reasoning='low';
  if(id==='tencent/hy4-flash')settings.reasoning='provider-default';
  if(id===buyer)settings.reasoning='provider-default';
  return {settings,backend:'OpenRouter',client_info:null};
}
async function handle(r:Request){
  if(!pending.has(r.model))pending.set(r.model,open(r.model));
  const config=await pending.get(r.model)!;
  if(!r.tool)return config;
  const messages=[{role:'system' as const,content:r.system!},{role:'user' as const,content:JSON.stringify(r.input)}];
  const start=performance.now();
  if(config.backend==='OpenRouter')return await callRouterTool(config.settings,messages,r.tool,key,undefined,{omitParallelToolParameter:true});
  const response=config.backend==='Codex subscription'?await codexResponse(sessions.get(r.model)!,messages,r.tool.parameters):
    await claudeResponse(messages,r.tool.parameters,config.settings.canonical_slug);
  return {...response,requested:config.settings,provider:config.backend,latency_ms:Math.round(performance.now()-start),
    request:{messages,outputSchema:r.tool.parameters}};
}
const active=new Set<Promise<void>>();
for await(const line of createInterface({input:process.stdin})){
  const req=JSON.parse(line) as Request;
  const job=handle(req).then(result=>({seq:req.seq,result}),e=>({seq:req.seq,error:String(e).replaceAll(key||'\u0000','[redacted]') }))
    .then(reply=>{process.stdout.write(JSON.stringify(reply)+'\n');});
  active.add(job);void job.finally(()=>active.delete(job));
}
await Promise.all(active);
for(const client of sessions.values())client.close();
