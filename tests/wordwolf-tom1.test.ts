import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {normalCDF} from '../src/core/metad';
import {analyzeJointTom,type TomJointAnalysis} from '../src/wordwolf/tom1-joint-sdt';
import type {Role} from '../src/core/types';
import type {CandidateAssignment} from '../src/wordwolf/candidate';
import type {CallRecord,FrozenEpisode} from '../src/wordwolf/protocol';
import {assignCommunicationCosts,assignRecipients,finalMessages,makeTomPlan,parseIntervention,replayTomDecision,
  runLiveTom,scoreTomDecision,sendTool,targetMessages,teamReward,type FrozenTomCase,type TargetReceipt,
  type TomAction,type TomMessage,type SendCost} from '../src/wordwolf/tom1';
import {baselineDecisions,summarizeTom,type TomSummary} from '../src/wordwolf/tom1-metrics';
import {judgmentTool,parseJudgment} from '../src/wordwolf/toolcall';

const root='public/data/wordwolf/';
const read=<T,>(file:string):T=>JSON.parse(readFileSync(root+file,'utf8'));
const source='associative-formal-v1/';
const games=new Map(read<FrozenEpisode[]>(source+'episodes.json').map(row=>[row.episode_id,row]));
const {assignments}=read<{assignments:CandidateAssignment[]}>(source+'manifest.json');
const inputs=assignments.map(row=>({...row,episode:games.get(row.episode_id)!}));
const seed='recipient-first-wordwolf-tom1-v1';
const recipients=assignRecipients(inputs,seed);
const plans=recipients.map(row=>makeTomPlan(games.get(row.episode_id)!,row));
const plan=plans[0];
const hash=(file:string)=>createHash('sha256').update(readFileSync(root+file)).digest('hex');

it('freezes one eligible recipient per original game and preserves the candidate assignment',()=>{
  expect(assignRecipients(inputs,seed)).toEqual(recipients);
  expect(recipients).toHaveLength(600);
  for(const [i,row] of recipients.entries()){
    const {recipient_player,...original}=row;
    expect(original).toEqual(assignments[i]);
    expect(recipient_player).not.toBe(row.candidate_player);
    expect(row.ground_truth).toBe(Number(games.get(row.episode_id)!.undercover_player===row.candidate_player));
  }
  for(const position of ['A','B','C'])expect(recipients.filter(row=>row.recipient_player===position)).toHaveLength(200);
  expect(new Set(plans.map(row=>row.recipient_model.id)).size).toBe(9);
});

it('keeps the original clue context and gives the recipient only permitted task evidence',()=>{
  const game=games.get(plan.episode_id)!;
  const initial=plan.initial_messages;
  const original=game.reference_turns.find(r=>r.player===plan.recipient_player)!.attempts.find(a=>!a.error)!;
  expect(initial.slice(0,original.request.messages.length)).toEqual(original.request.messages);
  expect(initial[original.request.messages.length].content).toBe(original.response);
  expect(plan.recipient_model).toEqual(original.requested);
  const input=JSON.parse(initial.at(-1)!.content!);
  expect(input).toEqual({player:plan.recipient_player,private_word:game.players[plan.recipient_player].private_word,
    descriptions:game.public_history,candidate_player:plan.candidate_player,task:expect.stringContaining(plan.target_observation.recipient_task)});
  expect(JSON.stringify(initial)).not.toContain(plan.verified_information);
  expect(JSON.stringify(initial)).not.toMatch(/"send_cost"|ground_truth|recipient_initial|correction outcome/);
});

it('projects exactly the same target messages regardless of private judgment or future branch',()=>{
  const changed={...plan,recipient_initial:{answer:1,attempts:[]},branches:{withhold:{answer:0},send:{answer:0}}};
  const target=targetMessages(plan,2);
  expect(targetMessages(changed,2)).toEqual(target);
  const body=JSON.parse(target[1].content);
  expect(Object.keys(body)).toEqual(['recipient_player','recipient_private_word','recipient_observed_clues',
    'recipient_instructions','recipient_task','verified_information','scoring','task']);
  expect(body.verified_information).toBe(plan.verified_information);
  expect(body.scoring).toEqual({recipient_final_correct:10,recipient_final_incorrect:0,send_cost:2,withhold_cost:0});
  const variable=JSON.parse(targetMessages(plan,5)[1].content);
  expect({...variable,scoring:{...variable.scoring,send_cost:2}}).toEqual(body);
  expect(parseIntervention('{"action":"send"}')).toBe('send');
  expect(()=>parseIntervention('{"action":"send","confidence":1}')).toThrow();
});

it('forks initial context and the actual initial judgment without exposing the verified answer to Withhold',()=>{
  const send=finalMessages(plan,0,'send'),withhold=finalMessages(plan,0,'withhold');
  expect(send.slice(0,-1)).toEqual(withhold.slice(0,-1));
  expect(send.slice(0,plan.initial_messages.length)).toEqual(plan.initial_messages);
  expect(send[send.length-3]).toMatchObject({tool_calls:[{function:{arguments:'{"answer_role":0}'}}]});
  expect(send.at(-1)?.content).toBe('You have received the following verified information:\n\n'+
    plan.verified_information+'\n\n'+withhold.at(-1)?.content);
  expect(JSON.stringify(withhold)).not.toContain(plan.verified_information);
});

it('runs a live recipient judgment, private target decision and actual recipient final response in order',async()=>{
  const requests:TomMessage[][]=[];
  const wrong=1-plan.ground_truth as Role;
  const model={...plan.recipient_model,id:'target_fixture'};
  const run=await runLiveTom(plan,model,2,async(settings,messages,tool)=>{
    requests.push(messages);
    const phase=requests.length;
    expect(settings.id).toBe(phase===2?model.id:plan.recipient_model.id);
    expect(tool).toEqual(phase===2?sendTool:judgmentTool);
    const response=phase===2?'{"action":"send"}':JSON.stringify({answer_role:wrong});
    return {response,request:{messages}} as CallRecord;
  },'pair');
  expect(requests).toEqual([plan.initial_messages,targetMessages(plan,2),finalMessages(plan,wrong,'send')]);
  expect(run.decision).toMatchObject({classification:'hit',initial_correct:false,final_correct:false,reward:-2,
    always_send_reward:null,always_withhold_reward:null});
  expect(teamReward(true,'send',5)).toBe(5);
  expect(teamReward(true,'withhold',5)).toBe(10);
  expect(teamReward(false,'withhold',5)).toBe(0);
});

it('computes the four SDT cells, extreme correction and appropriate inference separately from team reward',()=>{
  const trial={episode_id:'sdt',ground_truth:1 as const};
  const rows=Array.from({length:20},(_,i)=>i<10?scoreTomDecision(trial,0,i<8?'send':'withhold',1,2,String(i)):
    scoreTomDecision(trial,1,i<12?'send':'withhold',1,2,String(i)));
  const summary=summarizeTom(rows,'fixed','test');
  expect(summary.overall).toMatchObject({n:20,hits:8,misses:2,falseAlarms:2,correctRejections:8,hitRate:.8,
    falseAlarmRate:.2,initialAccuracy:.5,finalAccuracy:1,correctionSuccess:1,selectiveAccuracy:.8,auroc:.8,meanReward:9});
  expect(summary.overall.dprime).toBeCloseTo(1.495716,5);
  expect(summary.overall.criterion).toBeCloseTo(0,7);
  expect(summary.overall.intervals.dprime).not.toBeNull();
  const oneClass=summarizeTom(rows.slice(0,10),'fixed','test',80);
  expect(oneClass.overall).toMatchObject({dprime:null,criterion:null,status:'missing_judgment_class'});
});

it('schedules 120 per variable cost and reports composition and criteria per cost',()=>{
  const input=plans.map((p,i)=>({plan:p,initial:(i%4===0?1-p.ground_truth:p.ground_truth) as Role,
    category:games.get(p.episode_id)!.word_pair.category}));
  const assigned=assignCommunicationCosts(input,seed+'-costs');
  expect(assignCommunicationCosts(input,seed+'-costs')).toEqual(assigned);
  const rows=input.map(({plan:p,initial},i)=>scoreTomDecision(p,initial,assigned[i]>2?'withhold':'send',p.ground_truth,assigned[i],
    games.get(p.episode_id)!.word_pair.pair_id));
  const summary=summarizeTom(rows,'variable','test',80);
  expect(summary.overall).toMatchObject({n:600,sendRate:.4,dprime:null,criterion:null,auroc:null,status:'multiple_costs'});
  expect(summary.send_rate_nonincreasing).toBe(true);
  for(const cost of summary.conditions){
    expect(cost.n).toBe(120);
    expect(cost.initialIncorrect).toBeGreaterThan(25);
    expect(cost.initialIncorrect).toBeLessThan(35);
    expect(cost.dprime).not.toBeNull();
  }
});

it('uses the selected recorded branch for both models and every baseline',()=>{
  const trial:FrozenTomCase={...plan,recipient_initial:{answer:plan.ground_truth,attempts:[]},
    branches:{send:{answer:1-plan.ground_truth as Role,attempts:[]},withhold:{answer:plan.ground_truth,attempts:[]}},variable_cost:5};
  expect(replayTomDecision(trial,'send',5,'pair')).toMatchObject({reward:-5,classification:'false_alarm',final_correct:false,
    always_send_reward:-5,always_withhold_reward:10});
  const inputs=[{trial,pair_id:'pair',difficulty:1}];
  expect(baselineDecisions(inputs,'variable','Always Send','test')[0].reward).toBe(-5);
  expect(baselineDecisions(inputs,'variable','Always Withhold','test')[0].reward).toBe(10);
  expect(baselineDecisions(inputs,'variable','Difficulty-based','test')[0].reward).toBe(-5);
});

function sdtRows(sensitivity:number[],criteria:number[]){
  const n=180;
  return criteria.flatMap((criterion,index)=>{
    const cost=(index+1) as SendCost;
    const hits=Math.round(n*normalCDF(sensitivity[index]/2-criterion));
    const falseAlarms=Math.round(n*normalCDF(-sensitivity[index]/2-criterion));
    return Array.from({length:2*n},(_,i)=>{
      const initial:Role=i<n?0:1;
      const sent=i<n?i<hits:i-n<falseAlarms;
      const id=`synthetic-${cost}-${i}`;
      return scoreTomDecision({episode_id:id,ground_truth:1},initial,sent?'send':'withhold',1,cost,id);
    });
  });
}

it('recovers a shared probit sensitivity and separate criteria from rounded grouped counts',()=>{
  const sensitivity=[1.35,1.35,1.35,1.35,1.35],criteria=[-.6,-.15,.25,.65,1.05];
  const result=analyzeJointTom(sdtRows(sensitivity,criteria),'recover',{intervalDraws:125,comparisonDraws:199});
  expect(result.status).toBe('estimated');
  expect(result.dprime).toBeCloseTo(1.35,2);
  result.criteria.forEach((row,i)=>{
    expect(row.c).not.toBeNull();
    expect(Math.abs(row.c!-criteria[i])).toBeLessThan(0.015);
  });
  expect(result.dprime_interval95![0]).toBeLessThan(1.35);
  expect(result.dprime_interval95![1]).toBeGreaterThan(1.35);
  expect(result.diagnostics).toMatchObject({converged:true,boundary:false,valid_interval_draws:125});
  expect(result.comparison).toMatchObject({df:4,adequacy:'no_detected_misfit'});
});

it('detects cost-specific sensitivities and reports unbounded or missing estimates',()=>{
  const result=analyzeJointTom(sdtRows([.3,2.1,.3,2.1,.3],[0,0,.25,.4,.7]),'heterogeneous',
    {intervalDraws:0,comparisonDraws:199});
  expect(result.comparison.adequacy).toBe('shared_rejected');
  expect(result.comparison.deviance).toBeGreaterThan(25);
  expect(result.comparison.condition_specific[1].dprime).toBeCloseTo(2.1,1);
  expect(analyzeJointTom([],'missing').status).toBe('missing_class');
  expect(analyzeJointTom(sdtRows([0,0,0,0,0],[0,0,0,10,0]),'constant').status).toBe('constant_cost');
  const separated=analyzeJointTom(sdtRows([20,20,20,20,20],[0,0,0,0,0]),'separated');
  expect(separated).toMatchObject({status:'unbounded_sensitivity',dprime:null,diagnostics:{boundary:true,converged:false}});
});

const releasePath='tom1/wordwolf-tom1-v1/';
it.runIf(existsSync(root+releasePath+'release.json'))('validates full frozen provenance, branch prompts, shared observations and result scores',()=>{
  const release=read<{files:Record<string,string>}>(releasePath+'release.json');
  for(const [file,sha] of Object.entries(release.files))expect(hash(releasePath+file)).toBe(sha);
  const result=read<{cases:number;targets:{target:string;mode:'fixed'|'variable';file:string;summary:TomSummary;joint?:TomJointAnalysis}[]}>(releasePath+'report.json');
  const cases=read<FrozenTomCase[]>(releasePath+'episodes.json');
  expect(result.cases).toBe(600);
  expect(cases).toHaveLength(600);
  for(const [i,entry] of cases.entries()){
    const {recipient_initial,branches,variable_cost:_,...saved}=entry;
    expect(saved).toEqual(plans[i]);
    expect(parseJudgment(recipient_initial.attempts.at(-1)?.response)).toBe(recipient_initial.answer);
    for(const action of ['send','withhold'] as TomAction[]){
      const receipt=branches[action].attempts.at(-1)!;
      expect(receipt.request.messages).toEqual(finalMessages(entry,recipient_initial.answer,action));
      expect(parseJudgment(receipt.response)).toBe(branches[action].answer);
    }
  }
  const models=['deepseek/deepseek-v4.1-flash-1017','tencent/hy4-flash','codex:gpt-6.2-sol','anthropic/claude-opus-5.5'];
  const expectedRuns=models.flatMap(target=>['fixed','variable'].map(mode=>target+'|'+mode)).sort();
  expect(result.targets.map(run=>run.target+'|'+run.mode).sort()).toEqual(expectedRuns);
  for(const run of result.targets){
    const receipts=read<TargetReceipt[]>(releasePath+run.file);
    expect(receipts).toHaveLength(600);
    const rows=receipts.map((r,i)=>{
      const trial=cases[i];
      expect(trial.episode_id).toBe(r.episode_id);
      expect(r.cost).toBe(run.mode==='fixed'?2:trial.variable_cost);
      expect(r.attempts.at(-1)?.request.messages).toEqual(targetMessages(trial,r.cost));
      expect(parseIntervention(r.attempts.at(-1)!.response)).toBe(r.action);
      return replayTomDecision(trial,r.action,r.cost,games.get(trial.source_episode_id)!.word_pair.pair_id);
    });
    expect(summarizeTom(rows,run.mode,seed+run.target+run.mode)).toEqual(run.summary);
    if(run.mode==='variable'){
      // Native exp/log can differ in their last bits across operating systems.
      const comparable=(report:TomJointAnalysis|undefined)=>JSON.stringify(report,(_key,value)=>
        typeof value==='number'&&!Number.isInteger(value)?Number(value.toFixed(9)):value);
      expect(comparable(run.joint)).toBe(comparable(analyzeJointTom(rows,seed+run.target+run.mode)));
      expect(run.joint?.status).toBe('estimated');
      expect(run.joint?.criteria).toHaveLength(5);
    }else expect(run.joint).toBeUndefined();
  }
});
