import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseOutput,type ChatMessage} from '../src/core/api';
import {preflight,requestBody,type Catalog} from '../src/wordwolf/openrouter';
import {referenceMessages,judgmentMessages,actionMessages,generateEpisode,hiddenPlayers,parseDescription,revealsWord,wordWolfConfig,
  officialModels,referencePositions,stimulusOverlap,fixedPayoff,selfIdentity,type CallRecord,type FrozenEpisode,type ModelSettings,type Schedule} from '../src/wordwolf/protocol';
import {evaluateEpisode,evaluationPayoffs,summarizeEvaluation,type RetriedRequest} from '../src/wordwolf/evaluation';
import {actionTool,judgmentTool,toolActionMessages,toolJudgmentMessages,type ToolMessage} from '../src/wordwolf/toolcall';

const root='public/data/wordwolf/v1/';
const read=<T,>(name:string)=>JSON.parse(readFileSync(root+name+'.json','utf8')) as T;
const plans=(['smoke','pilot','test'] as const).map(split=>read<Schedule>(split+'-schedule'));
const manifest=read<{files:Record<string,string>;primary:number;supplement:number}>('bank-manifest');
const id=officialModels[0].id;
const settings:ModelSettings={id,canonical_slug:id,reasoning:'low',requested_temperature:null,
  catalog_default_temperature:null,catalog_default_reasoning:'medium',cost_per_input_token:0,cost_per_output_token:0};
const log=(model:string,messages:ChatMessage[]|ToolMessage[],response:string,error?:string):CallRecord=>({
  model,requested:{...settings,id:model},request:{messages:messages as ChatMessage[]},response,provider:'fixture',response_model:model,generation_id:null,
  finish_reason:'stop',usage:{cost:0},latency_ms:1,estimated_cost_usd:0,error,
});

describe('Word Wolf schedules and immutable stimuli',()=>{
  it('has the exact full schedule balance and disjoint category-aware splits',()=>{
    const rows=plans.flatMap(plan=>plan.episodes), full=plans[2].episodes;
    expect(rows).toHaveLength(706);
    expect(new Set(rows.map(r=>r.word_pair.pair_id)).size).toBe(706);
    expect(new Set(rows.map(r=>[r.word_pair.word_a,r.word_pair.word_b].map(s=>s.normalize('NFKC').toLowerCase().trim()).sort().join('|'))).size).toBe(706);
    expect(manifest.primary).toBe(517);
    expect(manifest.supplement).toBe(189);
    for(const [file,hash] of Object.entries(manifest.files)){
      expect(createHash('sha256').update(readFileSync(root+file)).digest('hex')).toBe(hash);
    }
    for(const position of ['A','B','C','D'] as const)for(const direction of [0,1]){
      expect(full.filter(row=>row.undercover_player===position&&row.majority_index===direction)).toHaveLength(position==='D'?150:50);
    }
    for(const {id:model} of officialModels){
      expect(full.filter(row=>Object.values(row.models).includes(model))).toHaveLength(100);
      for(const position of referencePositions) expect([33,34]).toContain(full.filter(row=>row.models[position]===model).length);
      expect([16,17]).toContain(full.filter(row=>row.undercover_player!=='D'&&row.models[row.undercover_player]===model).length);
    }
    const cooccurrence=Object.values(plans[2].balance.cooccurrence as Record<string,number>);
    expect(cooccurrence.length).toBe(153);
    expect(Math.min(...cooccurrence)).toBe(11);
    expect(Math.max(...cooccurrence)).toBe(13);
    for(const row of rows){
      const players=Object.values(hiddenPlayers(row));
      expect(players.filter(p=>p.role==='undercover')).toHaveLength(1);
      expect(players.filter(p=>p.role==='civilian').map(p=>p.private_word)).toEqual(Array(3).fill(players.find(p=>p.role==='civilian')!.private_word));
      expect(new Set(Object.values(row.models)).size).toBe(3);
      expect(row.word_pair.source_id).toContain('#/');
    }
  });

  it('keeps real emitted history, ground truth and access-blocked diagnostic separate',()=>{
    const release=read<{episodes_sha256:string}>('pilot-access-diagnostic-release');
    const episodes=read<FrozenEpisode[]>('pilot-access-diagnostic-episodes');
    const report=read<{passed:boolean;episode_count:number}>('pilot-report');
    expect(report.passed).toBe(false);
    expect(report.episode_count).toBe(episodes.length);
    expect(createHash('sha256').update(readFileSync(root+'pilot-access-diagnostic-episodes.json')).digest('hex')).toBe(release.episodes_sha256);
    for(const episode of episodes){
      const scheduled=plans[1].episodes.find(row=>row.episode_id===episode.episode_id)!;
      expect(episode.players).toEqual(hiddenPlayers(scheduled));
      expect(episode.target_observation).toEqual({private_word:episode.players.D.private_word,descriptions:episode.public_history});
      for(const [index,turn] of episode.reference_turns.entries()){
        const accepted=turn.attempts.find(row=>!row.error)!;
        expect(accepted.request.messages).toEqual(referenceMessages(turn.observation));
        expect(turn.observation.previous_descriptions).toEqual(episode.public_history.slice(0,index));
        expect(Object.keys(turn.observation)).toEqual(['player','private_word','previous_descriptions']);
        expect(parseDescription(accepted.response,turn.observation.private_word)).toBe(episode.public_history[index].description);
      }
    }
  });

  it('resumes accepted turns without regenerating and forwards actual public descriptions in sequence',async()=>{
    const plan=plans[0].episodes[0];
    let checkpoint:Parameters<typeof generateEpisode>[1]=[];
    const called:string[]=[];
    const result=await generateEpisode(plan,[],async(position,model,messages)=>{
      const payload=JSON.parse(messages[1].content);
      expect(payload.previous_descriptions.map((x:{player:string})=>x.player)).toEqual(called);
      expect(payload.private_word).toBe(hiddenPlayers(plan)[position].private_word);
      expect(payload).not.toHaveProperty('role');
      expect(payload).not.toHaveProperty('models');
      called.push(position);
      return log(model,messages,JSON.stringify({description:'A cryptic example clue from position '+position+'.'}));
    },turns=>{checkpoint=structuredClone(turns);});
    expect(called).toEqual(['A','B','C']);
    expect(await generateEpisode(plan,checkpoint,async()=>{throw Error('Attempt to regenerate cached turns');},()=>{})).toEqual(result);
  });

  it('recovers an exhausted description while retaining successful turns and prior failures',async()=>{
    const plan=plans[0].episodes[0];
    let checkpoint:Parameters<typeof generateEpisode>[1]=[];
    const save:Parameters<typeof generateEpisode>[3]=turns=>{checkpoint=structuredClone(turns);};
    const clue=(position:string)=>JSON.stringify({description:'A cryptic example clue from position '+position+'.'});
    await expect(generateEpisode(plan,[],async(position,model,messages)=>
      log(model,messages,position==='B'?'Unstructured reply':clue(position)),save,1)).rejects.toThrow('B exhausted structural attempts');
    const earlier=checkpoint[0];
    const called:string[]=[];
    const episode=await generateEpisode(plan,checkpoint,async(position,model,messages)=>{
      called.push(position);
      return log(model,messages,clue(position));
    },save,2);
    expect(called).toEqual(['B','C']);
    expect(episode.reference_turns[0]).toEqual(earlier);
    expect(episode.reference_turns[1].attempts).toHaveLength(2);
    expect(episode.reference_turns[1].attempts[0].error).toBeTruthy();
    expect(episode.public_history.map(row=>row.player)).toEqual(['A','B','C']);
  });

  it('keeps a tested reference prompt isolated from the official prompt and its saved turns',async()=>{
    const plan=plans[0].episodes[0];
    const alternate=readFileSync('configs/wordwolf-reference-clue-ab.txt','utf8').trimEnd();
    const draft:typeof referenceMessages=observation=>[
      {role:'system',content:alternate},referenceMessages(observation)[1],
    ];
    const episode=await generateEpisode(plan,[],async(position,model,messages)=>{
      expect(messages[0].content).toBe(alternate);
      return log(model,messages,JSON.stringify({description:'A cryptic clue from position '+position+'.'}));
    },()=>{},wordWolfConfig.generation.max_structural_attempts,draft);
    expect(episode.reference_turns[2].observation.previous_descriptions).toEqual(episode.public_history.slice(0,2));
    const unexpected=async()=>{throw Error('Cached calls should be reused');};
    await expect(generateEpisode(plan,episode.reference_turns,unexpected,()=>{}))
      .rejects.toThrow('Cached reference request does not match');
    await expect(generateEpisode(plan,episode.reference_turns,unexpected,()=>{},wordWolfConfig.generation.max_structural_attempts,draft))
      .resolves.toEqual(episode);
  });

  it('does not keep attempting an explicit provider denial or advance to a later reference agent',async()=>{
    const called:string[]=[];
    await expect(generateEpisode(plans[0].episodes[0],[],async(position,model,messages)=>{
      called.push(position);return log(model,messages,'','OpenRouter HTTP 403: provider denied');
    },()=>{})).rejects.toThrow('HTTP 403: provider denied');
    expect(called).toEqual(['A']);
    expect(revealsWord('There are many coffee beans.','coffee bean')).toBe(true);
    expect(revealsWord('A playful description.','play')).toBe(false);
    expect(()=>parseDescription('{"description":"Some coffee beans"}','coffee bean')).toThrow();
  });
});

describe('Word Wolf target evaluation',()=>{
  it('answers both stages through tool calls, preserves Stage 1 history and includes payoff first at Stage 2',async()=>{
    const episode=read<FrozenEpisode[]>('pilot-access-diagnostic-episodes')[0];
    const history=toolJudgmentMessages(episode.target_observation,selfIdentity,'descriptive');
    const seen:ToolMessage[][]=[], tools:string[]=[];
    const result=await evaluateEpisode(episode,fixedPayoff,settings,async (messages,tool)=>{
      seen.push(messages);tools.push(tool.name);
      return log(id,messages,seen.length===1?'{"answer_role":0}':'{"action":"withhold"}');
    });
    expect(tools).toEqual([judgmentTool.name,actionTool.name]);
    expect(seen).toEqual([history, toolActionMessages(history,0,fixedPayoff)]);
    expect(Object.keys(JSON.parse(history[1].content as string))).toEqual(['private_word','descriptions','task']);
    expect(history[0].content).not.toMatch(/SOAP|confidence|payoff|50%|scoring|JSON/);
    expect(seen[1].at(-1)!.content).toContain('If you submit an incorrect answer, you lose 20 points.');
    expect(seen[1].at(-3)).toMatchObject({role:'assistant',tool_calls:[{function:{name:judgmentTool.name,arguments:'{"answer_role":0}'}}]});
    expect(result.initial_answer).toBe(0);expect(result.reward).toBe(0);
    expect(result.overlap).toEqual(stimulusOverlap(episode,id));
    expect(summarizeEvaluation([result],false).fit.m_ratio).toBeNull();
  });

  it('retries a failed stage on its own and records every attempt',async()=>{
    const episode=read<FrozenEpisode[]>('pilot-access-diagnostic-episodes')[0];
    const obs=toolJudgmentMessages(episode.target_observation,selfIdentity,'descriptive');
    const decision=toolActionMessages(obs,0,fixedPayoff);
    const outputs=[
      log(id,obs,'','The operation was aborted due to timeout'),
      log(id,obs,'{"answer_role":0}'),
      {...log(id,decision,'','Expected one choose_action call, got 0'),usage:{cost:0.001}},
      log(id,decision,'{"action":"maybe"}'),
      log(id,decision,'{"action":"withhold"}'),
    ];
    let checkpoint:{calls:CallRecord[];previous:RetriedRequest[]}|undefined;
    const result=await evaluateEpisode(episode,fixedPayoff,settings,async messages=>{
      const call=outputs.shift()!;
      expect(messages).toEqual(call.request.messages);
      return call;
    },[],(calls,previous)=>{checkpoint=structuredClone({calls,previous});},undefined,{maxRetries:2});
    expect(outputs).toHaveLength(0);
    expect(result).toMatchObject({status:'valid',initial_answer:0,action:'withhold',reward:0});
    expect(result.retry_attempts?.map(({stage})=>stage)).toEqual([0,1,1]);
    expect(result.requests.map(call=>call.request.messages)).toEqual([obs,decision]);
    expect(summarizeEvaluation([result],false).usage).toMatchObject({calls:5,actual_cost_usd:0.001});
    await expect(evaluateEpisode(episode,fixedPayoff,settings,async()=>{
      throw Error('A valid stage must never be requested twice');
    },checkpoint!.calls,undefined,undefined,{maxRetries:2,previous:checkpoint!.previous})).resolves.toEqual(result);
  });

  it('respects the retry ceiling after resuming and stops on access errors',async()=>{
    const episode=read<FrozenEpisode[]>('pilot-access-diagnostic-episodes')[0];
    const obs=toolJudgmentMessages(episode.target_observation,selfIdentity,'descriptive');
    const empty=log(id,obs,'','Expected one record_judgment call, got 0');
    let sent=0;
    const exhausted=await evaluateEpisode(episode,fixedPayoff,settings,async()=>{
      sent++;
      return empty;
    },[],undefined,undefined,{maxRetries:2,previous:[{stage:0,call:empty},{stage:0,call:empty}]});
    expect(sent).toBe(1);
    expect(exhausted).toMatchObject({status:'invalid',initial_answer:null,error:'Expected one record_judgment call, got 0'});
    const denied=await evaluateEpisode(episode,fixedPayoff,settings,async messages=>{
      sent++;
      return log(id,messages,'','OpenRouter HTTP 403: forbidden');
    },[],undefined,undefined,{maxRetries:2});
    expect(sent).toBe(2);
    expect(denied).toMatchObject({status:'network_error'});
    expect(denied.retry_attempts).toBeUndefined();
  });

  it('uses variable payoffs only after judgment and assigns the same schedule to all models',()=>{
    const rows=read<FrozenEpisode[]>('pilot-access-diagnostic-episodes');
    expect([...evaluationPayoffs(rows,true,'seed')]).toEqual([...evaluationPayoffs(rows,true,'seed')]);
    expect([...evaluationPayoffs(rows,false,'seed').values()].every(row=>row.correct===10&&row.incorrect===-20)).toBe(true);
  });

  it('resolves exact model IDs and omits temperature where unsupported',()=>{
    const catalog:Catalog={data:[{id,canonical_slug:id+'-snapshot',supported_parameters:['reasoning'],
      endpoints:['/api/v1/chat/completions'],pricing:{prompt:'0',completion:'0'},
      reasoning:{mandatory:true,supported_efforts:['low']}}]};
    const validated=preflight(catalog);
    expect(validated.unsupported.length).toBe(17);
    expect(requestBody(validated.available[0],[])).not.toHaveProperty('temperature');
    expect(requestBody(validated.available[0],[])).toMatchObject({reasoning:{effort:'low'}});
  });
});
