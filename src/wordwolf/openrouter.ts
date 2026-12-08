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

type RouterTransport={timeoutMs?:number;providerOnly?:string;omitParallelToolParameter?:boolean};

// Every OpenRouter request answers through one tool (tool_choice=required); the schema-validated
// arguments are stored as the response instead of free text. The optional provider flag can be omitted
// where an endpoint supports required tool calls but does not advertise parallel tool configuration.
export async function callRouterTool(model:ModelSettings,messages:(ChatMessage|ToolMessage)[],tool:ToolSpec,key:string,signal?:AbortSignal,
  {timeoutMs=150000,providerOnly,omitParallelToolParameter=false}:RouterTransport={}):Promise<CallRecord>{
  const request={...requestBody(model,messages as unknown as ChatMessage[]),
    tools:[{type:'function',function:{name:tool.name,description:tool.description,parameters:tool.parameters,strict:true}}],
    tool_choice:'required',...(omitParallelToolParameter?{}:{parallel_tool_calls:false}),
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
    const retryAfter=response.headers.get('Retry-After');
    if(response.status===429&&retryAfter){
      const seconds=Number(retryAfter);
      const delay=Number.isFinite(seconds)?seconds*1000:Date.parse(retryAfter)-Date.now();
      if(Number.isFinite(delay))log.retry_after_ms=Math.max(0,delay);
    }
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
    if (calls.length!==1 || calls[0].function?.name!==tool.name) {
      throw Error(`Expected one ${tool.name} call, got ${calls.length?calls.map((call:{function?:{name?:string}})=>call.function?.name).join(', '):'none'}`);
    }
    log.response=redact(String(calls[0].function.arguments));
  } catch (error) {
    log.error=redact(error instanceof Error?error.message:'OpenRouter request failed');
  } finally {
    log.latency_ms=Math.round(performance.now()-start);
  }
  return log;
}
