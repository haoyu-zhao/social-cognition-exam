import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export const model = 'gpt-6.2-sol';
export const effort = 'high';

export class Codex {
  #id = 0;
  #pending = new Map();
  #threads = new Map();
  #proc;
  #empty = mkdtempSync(join(tmpdir(),'wordwolf-codex-player-'));

  constructor({model: requestedModel = model, isolated = false} = {}) {
    this.model = requestedModel;
    this.isolated = isolated;
    const env = isolated ? Object.fromEntries(Object.entries(process.env)
      .filter(([key])=>['HOME','PATH','USER','LOGNAME','LANG','TMPDIR','CODEX_HOME'].includes(key))) : {...process.env};
    delete env.OPENAI_API_KEY;
    delete env.CODEX_API_KEY;
    delete env.OPENAI_BASE_URL;
    delete env.OPENROUTER_API_KEY;
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;
    this.#proc = spawn(process.env.WORDWOLF_CODEX_BIN ?? 'codex', [
      'app-server', '--listen', 'stdio://', '--disable', 'apps', '--disable', 'plugins',
      '--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'memories',
      '--disable', 'skill_search', '-c', 'web_search="disabled"', '-c', 'model_provider="openai"',
      '-c', 'model_reasoning_effort="high"',
      ...(isolated ? ['--disable', 'collaboration_modes', '--disable', 'multi_agent', '--disable', 'hooks',
        '-c', 'mcp_servers={}', '-c', 'service_tier="standard"'] : []),
    ], {env, cwd: this.#empty, stdio: ['pipe', 'pipe', 'ignore']});
    createInterface({input:this.#proc.stdout}).on('line', line => this.#receive(JSON.parse(line)));
    this.#proc.on('error', error => this.#stop(error));
    this.#proc.on('exit', (code, signal) => this.#stop(Error(`Codex app server closed (${code ?? signal})`)));
  }

  #stop(error) {
    for (const call of this.#pending.values()) call.reject(error);
    for (const turn of this.#threads.values()) turn.reject(error);
    this.#pending.clear();
    this.#threads.clear();
  }

  #receive(message) {
    const {method, id, params, result, error} = message;
    if (method && id !== undefined) {
      this.#proc.stdin.write(JSON.stringify({id,error:{code:-32601,message:'No interactive operations are enabled'}})+'\n');
    } else if (id !== undefined) {
      const call = this.#pending.get(id);
      this.#pending.delete(id);
      if (error) call?.reject(Error(error.message));
      else call?.resolve(result);
    } else {
      const active = this.#threads.get(params?.threadId);
      if (!active) return;
      if (method === 'item/completed') {
        if (params.item.type === 'agentMessage') active.messages.push(params.item.text);
        else if (!['userMessage','reasoning'].includes(params.item.type)) active.other.push(params.item.type);
      }
      if (method === 'model/rerouted') active.other.push(`model rerouted to ${params.toModel}`);
      if (method === 'thread/tokenUsage/updated') active.usage = params.tokenUsage.total;
      if (method === 'turn/completed') {
        this.#threads.delete(params.threadId);
        if (params.turn.status !== 'completed') {
          active.reject(Error(params.turn.error?.message ?? `Turn ${params.turn.status}`));
        } else if (active.other.length || active.messages.length !== 1) {
          active.reject(Error(`Unexpected trial outputs: ${JSON.stringify(active.other)}; ${active.messages.length} assistant messages`));
        } else active.resolve({response:active.messages[0], cumulativeUsage:active.usage,
          turnStatus:params.turn.status, latency_ms:Math.round(performance.now()-active.start)});
      }
    }
  }

  rpc(method, params) {
    const id = ++this.#id;
    return new Promise((resolve,reject) => {
      const timeout = setTimeout(() => {
        this.#pending.delete(id);
        reject(Error(`Timed out during ${method}`));
      }, 45000);
      this.#pending.set(id,{resolve:value=>{clearTimeout(timeout);resolve(value);},
        reject:error=>{clearTimeout(timeout);reject(error);}});
      this.#proc.stdin.write(JSON.stringify({method, id, params})+'\n');
    });
  }

  async setup() {
    const hello = await this.rpc('initialize',{
      clientInfo:{name:'social_cognition_exam',title:'Social Cognition Exam',version:'1.0.0'},
      capabilities:{experimentalApi:true}
    });
    this.#proc.stdin.write(JSON.stringify({method:'initialized',params:{}})+'\n');
    const [{account}, catalog, limits] = await Promise.all([
      this.rpc('account/read', {refreshToken:false}),
      this.rpc('model/list',{limit:100,modelProvider:'openai'}),
      this.limits(),
    ]);
    assert.equal(account?.type,'chatgpt','The active Codex login must use ChatGPT');
    const selected = catalog.data.find(item => item.model === this.model || item.id === this.model);
    assert(selected?.supportedReasoningEfforts?.some(item => item.reasoningEffort === effort),
      'The active account has not advertised the requested model and effort');
    if (this.isolated) assert.equal(limits.ordinaryUsageAllowed,true,'Included Codex subscription usage is unavailable');
    return {accountType:account.type, planType:account.planType, model:this.model, effort, agent:hello.userAgent,
      limits};
  }

  async limits() {
    const snapshot = await this.rpc('account/rateLimits/read', {});
    const limit = snapshot.rateLimitsByLimitId?.codex ?? snapshot.rateLimits;
    return {ordinaryUsageAllowed:snapshot.ordinaryUsageAllowed,
      primary:limit?.primary ?? null, secondary:limit?.secondary ?? null};
  }

  async open(system) {
    const result = await this.rpc('thread/start', {
      model:this.model, modelProvider:'openai', allowProviderModelFallback:false, approvalPolicy:'never',
      sandbox:'read-only', ephemeral:true, cwd:this.#empty, baseInstructions:system,
      developerInstructions:'', dynamicTools:[], environments:[]
    });
    assert.equal(result.model,this.model);
    assert.equal(result.reasoningEffort,effort);
    assert.equal(result.thread.ephemeral,true);
    assert.deepEqual(result.instructionSources,[], 'Local instruction files modified the environment');
    return result.thread.id;
  }

  async replay(threadId, messages) {
    await this.rpc('thread/inject_items',{threadId,items:messages.map(({role,content})=>({
      type:'message',role,content:[{type:role==='assistant'?'output_text':'input_text',text:content}],
    }))});
  }

  // schema: when given, the turn's final message is constrained by Codex structured output (outputSchema).
  async turn(threadId, text, schema) {
    let timeout;
    const completion = new Promise((resolve,reject) => {
      this.#threads.set(threadId,{resolve,reject,start:performance.now(),messages:[],other:[]});
      timeout = setTimeout(() => {
        this.#threads.delete(threadId);
        reject(Error('Timed out waiting for the Codex turn'));
      }, 180000);
    });
    try {
      const start = this.rpc('turn/start',{
        threadId,input:[{type:'text',text,text_elements:[]}],model:this.model,effort,summary:'none',environments:[],
        ...(schema ? {outputSchema:schema} : {})
      });
      const [,output] = await Promise.all([start,completion]);
      return output;
    } finally {
      clearTimeout(timeout);
      this.#threads.delete(threadId);
    }
  }

  async closeThread(threadId) {
    await this.rpc('thread/unsubscribe',{threadId}).catch(() => {});
  }

  close() {
    this.#proc.stdin.end();
    this.#proc.kill();
    rmSync(this.#empty,{recursive:true,force:true});
  }
}
