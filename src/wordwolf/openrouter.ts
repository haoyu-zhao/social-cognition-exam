import type {ChatMessage} from '../core/api';
import type {ToolMessage,ToolSpec} from './toolcall';
import {officialModels,wordWolfConfig,type CallRecord,type ModelSettings} from './protocol';

export const router = 'https://openrouter.ai/api/v1';
type CatalogModel = {
  id: string;
  canonical_slug?: string;
  supported_parameters: string[];
  endpoints?: string[];
  pricing: {prompt:string; completion:string};
  default_parameters?: {temperature?:number};
  reasoning?: {mandatory?:boolean; supported_efforts?:string[]; default_effort?:string};
};
export type Catalog = {data:CatalogModel[]};

export function preflight(catalog: Catalog, ids=officialModels.map(model=>model.id)) {
  const available: ModelSettings[] = [];
  const unsupported: {id:string;reason:string}[] = [];
  for (const id of ids) {
    const entry = catalog.data.find(model => model.id === id);
    if (!entry || !entry.endpoints?.includes('/api/v1/chat/completions')) {
      unsupported.push({id,reason:entry?'Chat completions is unavailable':'Exact ID missing from catalog'});
      continue;
    }
    const efforts = entry.reasoning?.supported_efforts ?? [];
    const reasoning = entry.reasoning?.mandatory ? (efforts.includes('low')?'low':'provider-default')
      : efforts.includes('none') ? 'disabled' : 'provider-default';
    available.push({
      id:entry.id,canonical_slug:entry.canonical_slug??entry.id,reasoning,
      requested_temperature:entry.supported_parameters.includes('temperature') ? wordWolfConfig.generation.temperature : null,
      catalog_default_temperature:entry.default_parameters?.temperature??null,
      catalog_default_reasoning:entry.reasoning?.default_effort??null,
      cost_per_input_token:Number(entry.pricing.prompt),cost_per_output_token:Number(entry.pricing.completion),
    });
  }
  return {available,unsupported};
}

export async function fetchRoster(signal?:AbortSignal, ids?:string[]) {
  const response=await fetch(router+'/models',{signal});
  if (!response.ok) throw Error(`OpenRouter catalog HTTP ${response.status}`);
  return preflight(await response.json() as Catalog,ids);
}

export function requestBody(model: ModelSettings, messages: ChatMessage[]) {
  return {
    model:model.id, messages,
    ...(model.requested_temperature!==null?{temperature:model.requested_temperature}:{}),
    ...(model.reasoning==='provider-default'?{}:model.reasoning==='disabled'?{reasoning:{enabled:false}}:{reasoning:{effort:model.reasoning}}),
    provider:{require_parameters:true},
  };
}

type RouterStreamChunk={
  id?:string;model?:string;provider?:string;usage?:Record<string,number|Record<string,number>>;
  error?:unknown;choices?:{delta?:{content?:string};finish_reason?:string}[];
};

async function readRouterStream(response:Response){
  if(!response.body)throw Error('Empty OpenRouter stream');
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  const data:RouterStreamChunk={};
  let content='',finish_reason:string|undefined,buffer='',finished=false;
  while(!finished){
    const part=await reader.read();
    if(part.done)break;
    buffer+=part.value;
    const lines=buffer.split('\n');
    buffer=lines.pop()??'';
    for(const line of lines){
      if(!line.startsWith('data:'))continue;
      const payload=line.slice(5).trim();
      if(payload==='[DONE]'){finished=true;break;}
      const chunk=JSON.parse(payload) as RouterStreamChunk;
      data.id=chunk.id??data.id;
      data.model=chunk.model??data.model;
      data.provider=chunk.provider??data.provider;
      data.usage=chunk.usage??data.usage;
      if(chunk.error)throw Error('OpenRouter stream: '+JSON.stringify(chunk.error).slice(0,650));
      const choice=chunk.choices?.[0];
      content+=choice?.delta?.content??'';
      finish_reason=choice?.finish_reason??finish_reason;
    }
  }
  if(!finished||!finish_reason)throw Error('Incomplete OpenRouter stream');
  await reader.cancel();
  return {...data,choices:[{message:{content},finish_reason}]};
}

type RouterTransport={timeoutMs?:number;stream?:boolean;providerOnly?:string;omitParallelToolCalls?:boolean};

export async function callRouter(model:ModelSettings,messages:ChatMessage[],key:string,signal?:AbortSignal,
  {timeoutMs=150000,stream=false,providerOnly}:RouterTransport={}):Promise<CallRecord>{
  const request={...requestBody(model,messages),...(stream?{stream:true}:{}),
    ...(providerOnly?{provider:{require_parameters:true,only:[providerOnly]}}:{})};
  const start=performance.now();
  const log: CallRecord = {model:model.id, requested:model,request,response:'',provider:null,response_model:null,
    generation_id:null,finish_reason:null,usage:{},latency_ms:0,estimated_cost_usd:null};
  const redact=(value:string)=>key?value.replaceAll(key,'[redacted]'):value;
  try {
    const timeout = AbortSignal.timeout(timeoutMs);
    const response=await fetch(router+'/chat/completions',{
      method:'POST',signal:signal?AbortSignal.any([signal,timeout]):timeout,
      headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(request),
    });
    const data=stream&&response.ok?await readRouterStream(response):await response.json();
    if (!response.ok || data.error) throw Error(`OpenRouter HTTP ${response.status}: ${JSON.stringify(data.error??data).slice(0,650)}`);
    const choice=data.choices?.[0];
    log.generation_id=data.id??null;
    log.provider=data.provider??null;
    log.response_model=data.model??null;
    log.finish_reason=choice?.finish_reason??null;
    const usage=data.usage??{};
    log.usage={prompt_tokens:usage.prompt_tokens,completion_tokens:usage.completion_tokens,
      reasoning_tokens:usage.completion_tokens_details?.reasoning_tokens,cost:usage.cost};
    if (Number.isFinite(usage.prompt_tokens) && Number.isFinite(usage.completion_tokens)) {
      log.estimated_cost_usd=usage.prompt_tokens*model.cost_per_input_token+usage.completion_tokens*model.cost_per_output_token;
    }
    if (log.response_model!==model.id && log.response_model!==model.canonical_slug) {
      throw Error(`Unexpected response model: ${log.response_model}`);
    }
    if (typeof choice?.message?.content!=='string') throw Error('Provider returned no text');
    log.response=redact(choice.message.content);
  } catch (error) {
    log.error=redact(error instanceof Error?error.message:'OpenRouter request failed');
  } finally {
    log.latency_ms=Math.round(performance.now()-start);
  }
  return log;
}

// Function-calling variant used by the tool-call protocol: one tool, tool_choice=required, and the
// schema-validated arguments are stored as the response instead of free text.
export async function callRouterTool(model:ModelSettings,messages:(ChatMessage|ToolMessage)[],tool:ToolSpec,key:string,signal?:AbortSignal,
  {timeoutMs=150000,providerOnly,omitParallelToolCalls=false}:Omit<RouterTransport,'stream'>={}):Promise<CallRecord>{
  const request={...requestBody(model,messages as unknown as ChatMessage[]),
    tools:[{type:'function',function:{name:tool.name,description:tool.description,parameters:tool.parameters,strict:true}}],
    tool_choice:'required',...(omitParallelToolCalls?{}:{parallel_tool_calls:false}),
    ...(providerOnly?{provider:{require_parameters:true,only:[providerOnly]}}:{})};
  const start=performance.now();
  const log: CallRecord = {model:model.id, requested:model,request:request as CallRecord['request'],response:'',provider:null,response_model:null,
    generation_id:null,finish_reason:null,usage:{},latency_ms:0,estimated_cost_usd:null};
  const redact=(value:string)=>key?value.replaceAll(key,'[redacted]'):value;
  try {
    const timeout=AbortSignal.timeout(timeoutMs);
    const response=await fetch(router+'/chat/completions',{
      method:'POST',signal:signal?AbortSignal.any([signal,timeout]):timeout,
      headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(request),
    });
    const data=await response.json();
    if (!response.ok || data.error) throw Error(`OpenRouter HTTP ${response.status}: ${JSON.stringify(data.error??data).slice(0,650)}`);
    const choice=data.choices?.[0];
    log.generation_id=data.id??null;
    log.provider=data.provider??null;
    log.response_model=data.model??null;
    log.finish_reason=choice?.finish_reason??null;
    const usage=data.usage??{};
    log.usage={prompt_tokens:usage.prompt_tokens,completion_tokens:usage.completion_tokens,
      reasoning_tokens:usage.completion_tokens_details?.reasoning_tokens,cost:usage.cost};
    if (Number.isFinite(usage.prompt_tokens) && Number.isFinite(usage.completion_tokens)) {
      log.estimated_cost_usd=usage.prompt_tokens*model.cost_per_input_token+usage.completion_tokens*model.cost_per_output_token;
    }
    if (log.response_model!==model.id && log.response_model!==model.canonical_slug) {
      throw Error(`Unexpected response model: ${log.response_model}`);
    }
    const calls=choice?.message?.tool_calls??[];
    if (calls.length!==1 || calls[0].function?.name!==tool.name) throw Error(`Expected one ${tool.name} call, got ${calls.length}`);
    log.response=redact(String(calls[0].function.arguments));
  } catch (error) {
    log.error=redact(error instanceof Error?error.message:'OpenRouter request failed');
  } finally {
    log.latency_ms=Math.round(performance.now()-start);
  }
  return log;
}
