import {expect,it,vi} from 'vitest';
import {callRouter,requestBody} from '../src/wordwolf/openrouter';
import type {ModelSettings} from '../src/wordwolf/protocol';

it('retains the identical task request and collects the complete streamed commitment and usage',async()=>{
  const id='tencent/hy4-flash';
  const settings:ModelSettings={id,canonical_slug:id,reasoning:'provider-default',requested_temperature:0,
    catalog_default_temperature:null,catalog_default_reasoning:null,cost_per_input_token:0.001,cost_per_output_token:0.002};
  const messages=[{role:'user' as const,content:'Choose to submit or withhold.'}];
  const event=(chunk:object)=>'data: '+JSON.stringify(chunk)+'\n\n';
  const frames=[': OPENROUTER PROCESSING\n\n',
    event({id:'gen-fixture',model:id,provider:'Tencent',choices:[{delta:{content:'{"action":'}}]}),
    event({choices:[{delta:{content:'"withhold"}'},finish_reason:'stop'}]}),
    event({usage:{prompt_tokens:100,completion_tokens:40,completion_tokens_details:{reasoning_tokens:36},cost:0.18},choices:[]}),
    'data: [DONE]\n\n'];
  const stream=new ReadableStream<Uint8Array>({start(controller){
    for(const frame of frames){
      const encoder=new TextEncoder();
      controller.enqueue(encoder.encode(frame.slice(0,8)));
      controller.enqueue(encoder.encode(frame.slice(8)));
    }
    controller.close();
  }});
  const mock=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(stream));
  try{
    const record=await callRouter(settings,messages,'fixture-only',undefined,{timeoutMs:450000,stream:true,providerOnly:'tencent'});
    expect(JSON.parse(String(mock.mock.calls[0][1]?.body))).toEqual({...requestBody(settings,messages),stream:true,provider:{require_parameters:true,only:['tencent']}});
    expect(record).toMatchObject({response:'{"action":"withhold"}',generation_id:'gen-fixture',provider:'Tencent',
      finish_reason:'stop',usage:{prompt_tokens:100,completion_tokens:40,reasoning_tokens:36,cost:0.18}});
    expect(record.error).toBeUndefined();
  }finally{mock.mockRestore();}
});
