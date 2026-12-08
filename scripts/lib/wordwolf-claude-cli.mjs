import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export const model = process.env.WORDWOLF_CLAUDE_MODEL ?? 'claude-opus-5-5';
export const effort = process.env.WORDWOLF_CLAUDE_EFFORT ?? 'high';

// Same interface as the Codex app-server driver: one fresh Claude Code session per trial,
// no tools, no MCP, no settings/memory, the game system prompt replaces Claude Code's default.
export class Claude {
  #threads = new Map();
  #empty = mkdtempSync(join(tmpdir(),'wordwolf-claude-player-'));

  #run(args, input) {
    const env = {...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY:'1'};
    delete env.ANTHROPIC_API_KEY;
    return new Promise((resolve,reject) => {
      const proc = spawn(process.env.WORDWOLF_CLAUDE_BIN ?? 'claude', ['-p', '--model', model, '--effort', effort,
        '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--exclude-dynamic-system-prompt-sections',
        '--disable-slash-commands', '--output-format', 'json', ...args], {env, cwd:this.#empty, stdio:['pipe','pipe','pipe']});
      let out = '', err = '';
      proc.stdout.on('data', d => out += d);
      proc.stderr.on('data', d => err += d);
      const timer = setTimeout(() => proc.kill('SIGKILL'), 600_000);
      proc.on('error', reject);
      proc.on('close', code => {
        clearTimeout(timer);
        try {
          const result = JSON.parse(out);
          if (result.is_error || (input.schema ? result.structured_output == null : typeof result.result !== 'string' || !result.result.trim()))
            reject(Error(`claude error: ${result.subtype} ${result.api_error_status ?? ''} ${String(result.result).slice(0,200)}`));
          else resolve(result);
        } catch { reject(Error(`claude exited ${code}: ${(err || out).slice(0,300)}`)); }
      });
      proc.stdin.end(input.text);
    });
  }

  async setup() {
    const version = await new Promise(resolve => {
      const p = spawn('claude', ['--version']); let s=''; p.stdout.on('data', d => s += d); p.on('close', () => resolve(s.trim()));
    });
    return {client:'Claude Code CLI (-p)', agent:`social_cognition_exam/${version}`, model, effort,
      limits:{ordinaryUsageAllowed:true}};
  }

  async limits() { return {ordinaryUsageAllowed:true}; }

  async open(system) {
    const id = randomUUID();
    this.#threads.set(id, {system, sid:randomUUID(), started:false, usage:{inputTokens:0, outputTokens:0, reasoningOutputTokens:0}});
    return id;
  }

  // schema: when given, the answer is enforced through Claude Code's structured output tool (--json-schema)
  // and stage 2+ forks from the previous session, so retrying a later stage never re-samples an earlier one.
  async turn(threadId, text, schema) {
    const thread = this.#threads.get(threadId);
    const start = performance.now();
    let result, lastError;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const json = schema ? ['--json-schema', JSON.stringify(schema)] : [];
        result = await this.#run([...json, ...(thread.started
          ? ['--system-prompt', thread.system, '--resume', thread.sid, ...(schema ? ['--fork-session'] : [])]
          : ['--system-prompt', thread.system, '--session-id', thread.sid])], {text, schema});
        break;
      } catch (error) {
        lastError = error;
        // A failed first turn may still have created the session; start a clean one.
        if (!thread.started) thread.sid = randomUUID();
        await new Promise(r => setTimeout(r, 5000 * (attempt + 1)));
      }
    }
    if (!result) throw lastError;
    thread.started = true;
    if (schema) thread.sid = result.session_id;
    const u = result.usage ?? {};
    thread.usage.inputTokens += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    thread.usage.outputTokens += u.output_tokens ?? 0;
    thread.usage.reasoningOutputTokens += u.output_tokens_details?.thinking_tokens ?? 0;
    return {response:schema ? JSON.stringify(result.structured_output) : result.result.trim(), cumulativeUsage:{...thread.usage}, turnStatus:result.stop_reason,
      latency_ms:Math.round(performance.now() - start), sessionId:thread.sid};
  }

  async closeThread(threadId) { this.#threads.delete(threadId); }
  close() {}
}
