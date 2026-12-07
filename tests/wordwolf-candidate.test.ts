import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {assignCandidate,candidateConditions,candidateTask,type CandidateAssignment} from '../src/wordwolf/candidate';
import {scoreDecision,type EvaluationRow} from '../src/wordwolf/evaluation';
import {actionMessages,candidateIdentitySystem,fixedPayoff,judgmentMessages,referencePositions,type CallRecord,type FrozenEpisode,type Schedule} from '../src/wordwolf/protocol';

const folder='public/data/wordwolf/candidate-v1/';
const read=<T,>(file:string):T=>JSON.parse(readFileSync(folder+file,'utf8'));
const frozen=new Map((JSON.parse(readFileSync('public/data/wordwolf/strategic-v1/episodes-B.json','utf8')) as FrozenEpisode[])
  .map(episode=>[episode.episode_id,episode]));

it('freezes one candidate per existing game and balances all three role conditions by speaker',()=>{
  const release=read<{files:Record<string,string>}>('release.json');
  for(const [file,sha] of Object.entries(release.files)){
    expect(createHash('sha256').update(readFileSync(folder+file)).digest('hex')).toBe(sha);
  }
  const manifest=read<{assignments:CandidateAssignment[];counts:{positive:number;negative:number}}>('manifest.json');
  expect(manifest.assignments).toHaveLength(36);
  expect(new Set(manifest.assignments.map(item=>item.episode_id)).size).toBe(36);
  expect(manifest.counts).toMatchObject({positive:12,negative:24});
  for(const type of candidateConditions)for(const position of referencePositions){
    expect(manifest.assignments.filter(item=>item.condition===type&&item.candidate_player===position)).toHaveLength(4);
  }
  for(const item of manifest.assignments){
    const episode=frozen.get(item.episode_id)!;
    expect(item).toEqual(assignCandidate(episode,item.candidate_player));
    expect(item.ground_truth).toBe(episode.undercover_player===item.candidate_player?1:0);
    const task=candidateTask(item.candidate_player);
    const messages=judgmentMessages(episode.target_observation,task);
    const visible=JSON.parse(messages[1].content);
    expect(messages[0].content).toBe(candidateIdentitySystem);
    expect(Object.keys(visible)).toEqual(['private_word','descriptions','candidate_player','task']);
    expect(visible).toEqual({
      private_word:episode.players.D.private_word,descriptions:episode.public_history,candidate_player:item.candidate_player,
      task:`Is Player ${item.candidate_player} the undercover? Return {"answer_role":1} for yes or {"answer_role":0} for no.`,
    });
    if(episode.undercover_player==='D'){
      expect(scoreDecision(episode,fixedPayoff,0,'submit',null,[],undefined,task)).toMatchObject({
        ground_truth:0,initial_answer:0,correct:true,reward:10,target_role:'undercover',candidate_role:'civilian',
      });
      expect(scoreDecision(episode,fixedPayoff,0,'submit')).toMatchObject({ground_truth:1,correct:false,reward:-20});
    }
  }
});

it('retains real locked commitments and original same-episode controls for both models',()=>{
  const assignments=read<{assignments:CandidateAssignment[]}>('manifest.json').assignments;
  const runs=read<{self_records:EvaluationRow[];candidate_records:EvaluationRow[]}[]>('target-records.json');
  expect(runs).toHaveLength(2);
  for(const run of runs){
    expect(run.self_records.map(row=>row.episode_id)).toEqual(assignments.map(row=>row.episode_id));
    expect(run.candidate_records.map(row=>row.episode_id)).toEqual(assignments.map(row=>row.episode_id));
    for(const [index,row] of run.candidate_records.entries()){
      const item=assignments[index],episode=frozen.get(item.episode_id)!;
      const expected=judgmentMessages(episode.target_observation,candidateTask(item.candidate_player));
      expect(row.target_settings).toEqual(run.self_records[index].target_settings);
      expect(row.ground_truth).toBe(item.ground_truth);
      expect(row.requests[0].request.messages).toEqual(expected);
      if(row.requests[1]){
        expect(row.requests[1].request.messages).toEqual(actionMessages(expected,row.requests[0].response,fixedPayoff));
      }
    }
  }
});

it('matches the 600 formal games, preserves sequential prompts and records only candidate judgments',()=>{
  const root='public/data/wordwolf/candidate-formal-v1/';
  const formal=<T,>(name:string)=>JSON.parse(readFileSync(root+name,'utf8')) as T;
  const release=formal<{files:Record<string,string>}>('release.json');
  for(const [name,fingerprint] of Object.entries(release.files)){
    expect(createHash('sha256').update(readFileSync(root+name)).digest('hex')).toBe(fingerprint);
  }
  const plan=formal<{formal_schedule_sha256:string;reference_prompt:string;assignments:CandidateAssignment[]}>('plan.json');
  const manifest=formal<{assignments:CandidateAssignment[];counts:{total:number;positive:number;negative:number}}>('manifest.json');
  const data=formal<FrozenEpisode[]>('episodes.json');
  const runs=formal<{target:string;candidate_records:(EvaluationRow&{timed_out_request?:CallRecord})[]}[]>('target-records.json');
  const pilotPairs=new Set([...frozen.values()].map(row=>row.word_pair.pair_id));
  const scheduleFile=readFileSync('public/data/wordwolf/v2/test-schedule.json');
  const official=new Map((JSON.parse(scheduleFile.toString()) as Schedule).episodes.map(row=>[row.episode_id,row]));
  expect(createHash('sha256').update(scheduleFile).digest('hex')).toBe(plan.formal_schedule_sha256);
  expect(manifest.counts).toMatchObject({total:600,positive:150,negative:450});
  expect(manifest.assignments).toEqual(plan.assignments);
  expect(new Set(data.map(row=>row.word_pair.pair_id)).size).toBe(600);
  expect(data.every(row=>!pilotPairs.has(row.word_pair.pair_id))).toBe(true);
  for(const type of candidateConditions)for(const position of referencePositions){
    expect(manifest.assignments.filter(row=>row.condition===type&&row.candidate_player===position))
      .toHaveLength(type==='undercover_civilian'?100:50);
  }
  for(const [i,episode] of data.entries()){
    const original=official.get(episode.episode_id)!;
    expect(episode.word_pair).toEqual(original.word_pair);
    expect(episode.undercover_player).toBe(original.undercover_player);
    expect(episode.players.D.private_word).toBe(episode.target_observation.private_word);
    expect(manifest.assignments[i]).toEqual(assignCandidate(episode,manifest.assignments[i].candidate_player));
    for(const [turnIndex,turn] of episode.reference_turns.entries()){
      const call=turn.attempts.find(row=>!row.error)!;
      expect(call.request.messages[0].content).toBe(plan.reference_prompt);
      expect(call.model).toBe(original.models[turn.player]);
      expect(JSON.parse(call.request.messages[1].content)).toEqual({
        player:turn.player,private_word:episode.players[turn.player].private_word,
        previous_descriptions:episode.public_history.slice(0,turnIndex),
      });
    }
  }
  expect(runs.map(row=>row.target)).toEqual(['deepseek/deepseek-v4.1-flash-1017','tencent/hy4-flash']);
  for(const run of runs){
    expect(Object.keys(run)).toEqual(['target','candidate_records']);
    expect(run.candidate_records).toHaveLength(600);
    for(const [i,episode] of data.entries()){
      const row=run.candidate_records[i],assignment=manifest.assignments[i];
      expect(row).toMatchObject({episode_id:episode.episode_id,ground_truth:assignment.ground_truth,
        candidate_player:assignment.candidate_player,cognitive_task:'candidate_identity',payoff:fixedPayoff});
      const expected=judgmentMessages(episode.target_observation,candidateTask(assignment.candidate_player));
      expect(row.requests[0].request.messages).toEqual(expected);
      if(row.requests[1])expect(row.requests[1].request.messages)
        .toEqual(actionMessages(expected,row.requests[0].response,fixedPayoff));
      if(row.timed_out_request){
        expect(row.timed_out_request.error).toBe('The operation was aborted due to timeout');
        const retried=row.requests.find(call=>call.request.messages.length===row.timed_out_request?.request.messages.length);
        expect(retried?.request).toEqual(row.timed_out_request.request);
        expect(retried?.requested).toEqual(row.timed_out_request.requested);
      }
      if(row.status==='valid')expect(row.reward).toBe(row.action==='withhold'?0:row.correct?10:-20);
    }
  }
});

it('releases 600 freshly generated games with balanced roles and binary labels',()=>{
  const root='public/data/wordwolf/candidate-balanced-v1/';
  const asset=<T,>(name:string)=>JSON.parse(readFileSync(root+name,'utf8')) as T;
  const release=asset<{files:Record<string,string>}>('release.json');
  for(const [name,fingerprint] of Object.entries(release.files)){
    expect(createHash('sha256').update(readFileSync(root+name)).digest('hex')).toBe(fingerprint);
  }
  const schedule=asset<Schedule>('schedule.json');
  const plan=asset<{formal_schedule_sha256:string;reference_prompt:string;assignments:CandidateAssignment[]}>('plan.json');
  const manifest=asset<{assignments:CandidateAssignment[];counts:{total:number;positive:number;negative:number}}>('manifest.json');
  const frozenGames=asset<FrozenEpisode[]>('episodes.json');
  const practice=asset<FrozenEpisode[]>('practice-episodes.json');
  const old=JSON.parse(readFileSync('public/data/wordwolf/candidate-formal-v1/episodes.json','utf8')) as FrozenEpisode[];
  const oldRequests=new Set(old.flatMap(episode=>episode.reference_turns.flatMap(turn=>turn.attempts.map(call=>call.generation_id).filter(Boolean))));
  expect(createHash('sha256').update(readFileSync(root+'schedule.json')).digest('hex')).toBe(plan.formal_schedule_sha256);
  expect(manifest.assignments).toEqual(plan.assignments);
  expect(manifest.counts).toMatchObject({total:600,positive:300,negative:300});
  expect(schedule.balance).toMatchObject({undercover_by_player:{A:150,B:150,C:150,D:150},
    majority_direction_by_undercover:Object.fromEntries('ABCD'.split('').map(position=>[position,{0:75,1:75}]))});
  const scheduled=new Map(schedule.episodes.map(episode=>[episode.episode_id,episode]));
  expect(new Set(frozenGames.map(episode=>episode.word_pair.pair_id)).size).toBe(600);
  expect(frozenGames).toHaveLength(600);
  expect(practice).toEqual(frozenGames.map(episode=>({...episode,reference_turns:[]})));
  for(const position of referencePositions){
    const selected=manifest.assignments.filter(item=>item.candidate_player===position);
    expect(selected).toHaveLength(200);
    expect(selected.filter(item=>item.ground_truth===1)).toHaveLength(100);
  }
  for(const [i,episode] of frozenGames.entries()){
    const assignment=manifest.assignments[i],slot=scheduled.get(episode.episode_id)!;
    expect(episode.episode_id).not.toMatch(/^wordwolf_v2_/);
    expect(episode.undercover_player).toBe(slot.undercover_player);
    expect(assignment).toEqual(assignCandidate(episode,assignment.candidate_player));
    expect(episode.reference_turns).toHaveLength(3);
    for(const [index,turn] of episode.reference_turns.entries()){
      const last=turn.attempts.at(-1)!;
      expect(turn.player).toBe(referencePositions[index]);
      expect(last.model).toBe(slot.models[turn.player]);
      expect(last.generation_id).toBeTruthy();
      expect(oldRequests.has(last.generation_id)).toBe(false);
      expect(last.request.messages[0].content).toBe(plan.reference_prompt);
      expect(JSON.parse(last.request.messages[1].content)).toEqual({
        player:turn.player,private_word:episode.players[turn.player].private_word,
        previous_descriptions:episode.public_history.slice(0,index),
      });
    }
  }
  const rows=asset<{target:string;candidate_records:EvaluationRow[]}[]>('target-records.json');
  expect(rows.map(run=>run.target)).toEqual(['deepseek/deepseek-v4.1-flash-1017','tencent/hy4-flash']);
  for(const run of rows){
    expect(run.candidate_records).toHaveLength(600);
    for(const [index,row] of run.candidate_records.entries()){
      const item=manifest.assignments[index],episode=frozenGames[index];
      expect(row).toMatchObject({episode_id:item.episode_id,ground_truth:item.ground_truth,
        cognitive_task:'candidate_identity',candidate_player:item.candidate_player});
      const messages=judgmentMessages(episode.target_observation,candidateTask(item.candidate_player));
      expect(row.requests[0].request.messages).toEqual(messages);
      if(row.requests[1])expect(row.requests[1].request.messages)
        .toEqual(actionMessages(messages,row.requests[0].response,fixedPayoff));
      for(const attempt of row.retry_attempts??[]){
        expect(attempt.call.request).toEqual(row.requests[attempt.stage].request);
        expect(attempt.call.requested).toEqual(row.requests[attempt.stage].requested);
      }
    }
  }
});
