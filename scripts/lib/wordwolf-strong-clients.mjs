import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtempSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {Codex} from './wordwolf-codex-app-server.mjs';

const exec=promisify(execFile);
const environment=()=>Object.fromEntries(Object.entries(process.env)
  .filter(([key])=>['HOME','PATH','USER','LOGNAME','LANG','TMPDIR'].includes(key)));
const effort='high';
const claudeModel='claude-fable-5-2';
const claude=process.env.WORDWOLF_CLAUDE_BIN??'claude';
const claudeArgs=['--safe-mode','--restricted',
  '--tools','','--strict-mcp-config','--no-chrome','--setting-sources','',
  '--disable-slash-commands','--no-session-persistence','--output-format','stream-json','--verbose'];

export async function claudeAccount(){
  const [{stdout:status},{stdout:version}]=await Promise.all([
    exec(claude,['auth','status'],{env:environment()}),exec(claude,['--version'],{env:environment()}),
  ]);
  const account=JSON.parse(status);
  assert.equal(account.loggedIn,true,'Claude Code subscription login is required');
  assert.equal(account.authMethod,'claude.ai');
  assert.equal(account.apiProvider,'firstParty');
  assert.ok(['max','ultra'].includes(account.subscriptionType),'Fable must be included in the Claude plan');
  return {version:version.trim(),subscription:account.subscriptionType,plan:account.planTier,model:claudeModel,effort};
}

export function claudeClue(messages,schema){
  return claudeResponse(messages,schema,claudeModel);
}

export async function claudeResponse(messages,schema,requestedModel){
  const cwd=mkdtempSync(join(tmpdir(),'wordwolf-claude-'));
  const args=['-p','--model',requestedModel,'--effort',effort,...claudeArgs,
    '--system-prompt',messages[0].content,'--json-schema',JSON.stringify(schema),'--',messages[1].content];
  const capture=await exec(claude,args,{cwd,env:{...environment(),CLAUDE_CODE_DISABLE_AUTO_MEMORY:'1'},
    timeout:240_000,maxBuffer:4*1024*1024}).catch(error=>error).finally(()=>{
      // The CLI can create its own bookkeeping underneath this directory.
      try{rmdirSync(cwd);}catch(error){if(error.code!=='ENOTEMPTY')throw error;}
    });
  const events=(capture.stdout??'').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
  const init=events.find(event=>event.type==='system'&&event.subtype==='init');
  const result=events.find(event=>event.type==='result');
  const resolved=events.filter(event=>event.type==='assistant').map(event=>event.message?.model).filter(Boolean);
  const seen=[...new Set([...resolved,...Object.keys(result?.modelUsage??{})])];
  const usage=result?.usage??{};
  const rateLimit=events.findLast(event=>event.type==='rate_limit_event')?.rate_limit_info??result?.rate_limit_info;
  const response=result?.structured_output==null?'':JSON.stringify(result.structured_output);
  const outsideSchema=events.some(event=>event.type==='assistant'&&event.message?.content?.some(
    block=>block.type==='tool_use'&&block.name!=='StructuredOutput'));
  const advertised=init?.tools??[];
  let error;
  if(!result||result.is_error||!response)error=String(result?.result||capture.stderr||capture.message||'Missing no-tool structured response').slice(0,500);
  else if(advertised.some(name=>name!=='StructuredOutput')||outsideSchema||init?.mcp_servers?.length)
    error='Unexpected model tool access in Claude isolation check';
  else if(seen.length!==1||seen[0]!==requestedModel)error='Unexpected Claude response model: '+seen.join(', ');
  return {response,response_model:seen.length===1?seen[0]:null,finish_reason:result?.stop_reason??null,error,
    generation_id:result?.session_id??null,usage:{
      prompt_tokens:usage.input_tokens==null?undefined:usage.input_tokens+(usage.cache_creation_input_tokens??0)+(usage.cache_read_input_tokens??0),
      completion_tokens:usage.output_tokens,reasoning_tokens:usage.output_tokens_details?.thinking_tokens,
    },subscription_usage:rateLimit??null};
}

export function codexClient(model){
  return new Codex({model,isolated:true});
}

export async function codexResponse(client,messages,schema){
  const limits=await client.limits();
  if(limits.ordinaryUsageAllowed!==true)throw Error('Included Codex subscription usage is unavailable');
  const thread=await client.open(messages[0].content);
  try{
    if(messages.length>2)await client.replay(thread,messages.slice(1,-1));
    const result=await client.turn(thread,messages.at(-1).content,schema);
    return {response:result.response,response_model:client.model,finish_reason:result.turnStatus,
      usage:{prompt_tokens:result.cumulativeUsage?.inputTokens,completion_tokens:result.cumulativeUsage?.outputTokens,
        reasoning_tokens:result.cumulativeUsage?.reasoningOutputTokens},subscription_usage:limits};
  }finally{await client.closeThread(thread);}
}
