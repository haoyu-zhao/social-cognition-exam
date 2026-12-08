import {expect,it,vi} from 'vitest';
import {callRouterTool,requestBody} from '../src/wordwolf/openrouter';
import type {ModelSettings} from '../src/wordwolf/protocol';
import {actionTool} from '../src/wordwolf/toolcall';

const id='tencent/hy4-flash';
const settings:ModelSettings={id,canonical_slug:id,reasoning:'provider-default',requested_temperature:0,
  catalog_default_temperature:null,catalog_default_reasoning:null,cost_per_input_token:0.001,cost_per_output_token:0.002};
const messages=[{role:'user' as const,content:'Choose to submit or withhold.'}];
const reply=(name:string)=>new Response(JSON.stringify({id:'gen-fixture',model:id,provider:'Tencent',
  choices:[{finish_reason:'tool_calls',message:{content:null,tool_calls:[{id:'call_1',type:'function',function:{name,arguments:'{"action":"withhold"}'}}]}}],
  usage:{prompt_tokens:100,completion_tokens:40,completion_tokens_details:{reasoning_tokens:36},cost:0.18}}));

it('requires the stage tool and stores its arguments as the response',async()=>{
  const mock=vi.spyOn(globalThis,'fetch').mockResolvedValue(reply(actionTool.name));
  try{
    const record=await callRouterTool(settings,messages,actionTool,'fixture-only',undefined,{timeoutMs:450000,providerOnly:'tencent'});
    expect(JSON.parse(String(mock.mock.calls[0][1]?.body))).toEqual({...requestBody(settings,messages),
      tools:[{type:'function',function:{...actionTool,strict:true}}],tool_choice:'required',parallel_tool_calls:false,
      provider:{require_parameters:true,only:['tencent']}});
    expect(record).toMatchObject({response:'{"action":"withhold"}',generation_id:'gen-fixture',provider:'Tencent',
      finish_reason:'tool_calls',usage:{prompt_tokens:100,completion_tokens:40,reasoning_tokens:36,cost:0.18}});
    expect(record.error).toBeUndefined();
  }finally{mock.mockRestore();}
});

it('records an error instead of a response when the declared tool is not called',async()=>{
  const mock=vi.spyOn(globalThis,'fetch').mockResolvedValue(reply('some_other_tool'));
  try{
    const record=await callRouterTool(settings,messages,actionTool,'fixture-only');
    expect(record.response).toBe('');
    expect(record.error).toBe('Expected one choose_action call, got some_other_tool');
  }finally{mock.mockRestore();}
});

it('requires one accepted tool call even when the provider lacks parallel-tool configuration',async()=>{
  const mock=vi.spyOn(globalThis,'fetch').mockResolvedValue(reply(actionTool.name));
  try{
    const receipt=await callRouterTool(settings,messages,actionTool,'fixture-only',undefined,{omitParallelToolParameter:true});
    const request=JSON.parse(String(mock.mock.calls[0][1]?.body));
    expect(request).toMatchObject({tool_choice:'required',provider:{require_parameters:true}});
    expect(request).not.toHaveProperty('parallel_tool_calls');
    expect(receipt.error).toBeUndefined();
  }finally{mock.mockRestore();}
});
