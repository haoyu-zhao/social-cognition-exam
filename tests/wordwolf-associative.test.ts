import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {associationWords,parseAssociation} from '../src/wordwolf/association';
import {candidateTask,type CandidateAssignment} from '../src/wordwolf/candidate';
import type {EvaluationRow} from '../src/wordwolf/evaluation';
import {actionMessages,associativeCandidateSystem,fixedPayoff,judgmentMessages,referencePositions,
  type FrozenEpisode} from '../src/wordwolf/protocol';
import {toolActionMessages,toolJudgmentMessages,toolProtocolVersion} from '../src/wordwolf/toolcall';

const encode=(description:string)=>JSON.stringify({description});
const read=<T,>(file:string):T=>JSON.parse(readFileSync('public/data/wordwolf/'+file,'utf8'));

it('scores the text-similarity baseline on the same complete 600 assignments in both formats',()=>{
  const folder='text-similarity-v1/';
  const release=read<{files:Record<string,string>}>(folder+'release.json');
  for(const [file,hash] of Object.entries(release.files)){
    expect(createHash('sha256').update(readFileSync('public/data/wordwolf/'+folder+file)).digest('hex')).toBe(hash);
  }
  type Arm='descriptive'|'associative';
  type Prediction={episode_id:string;candidate_player:string;ground_truth:number;initial_answer:number;predicted_undercover:string};
  const report=read<{source_versions:Record<Arm,string>;metrics:Record<Arm,{n:number;correct:number;accuracy:number}>}>(folder+'report.json');
  const predictions=read<Record<Arm,Prediction[]>>(folder+'predictions.json');
  for(const arm of ['descriptive','associative'] as const){
    const {assignments}=read<{assignments:CandidateAssignment[]}>(report.source_versions[arm]+'/manifest.json');
    const rows=predictions[arm];
    expect(rows).toHaveLength(600);
    const correct=rows.filter(row=>row.initial_answer===row.ground_truth).length;
    expect(correct).toBe(arm==='descriptive'?338:318);
    expect(report.metrics[arm]).toMatchObject({n:600,correct,accuracy:correct/600});
    for(const [i,row] of rows.entries()){
      expect(row).toMatchObject({episode_id:assignments[i].episode_id,candidate_player:assignments[i].candidate_player,
        ground_truth:assignments[i].ground_truth});
      expect(row.initial_answer).toBe(Number(row.predicted_undercover===row.candidate_player));
    }
  }
});

it('scores isolated semantic ratings with the prespecified rule on both 600-game formats',()=>{
  const folder='llm-semantic-matching-v1/';
  const release=read<{files:Record<string,string>}>(folder+'release.json');
  for(const [file,hash] of Object.entries(release.files)){
    expect(createHash('sha256').update(readFileSync('public/data/wordwolf/'+folder+file)).digest('hex')).toBe(hash);
  }
  type Arm='descriptive'|'associative';
  type Prediction={episode_id:string;candidate_player:string;ground_truth:number;initial_answer:number;ratings:number[]};
  type Vote={key:string;term:string;clue:string;score:number;attempts:{response?:string}[]};
  const report=read<{model:string;effort:string;unique_ratings:number;rule:object;source_versions:Record<Arm,string>;
    metrics:Record<Arm,{n:number;correct:number;accuracy:number}>}>(folder+'report.json');
  expect(report).toMatchObject({model:'gpt-6.2-sol',effort:'high',unique_ratings:3580,
    rule:{maximum_candidate_score:2,minimum_score_for_each_other_clue:3}});
  const fingerprint=(term:string,clue:string)=>createHash('sha256').update(JSON.stringify([term,clue])).digest('hex');
  const votes=read<Vote[]>(folder+'ratings.json');
  const keyed=new Map(votes.map(vote=>[fingerprint(vote.term,vote.clue),vote.score]));
  expect(votes).toHaveLength(3580);
  expect(keyed.size).toBe(3580);
  for(const vote of votes){
    expect(vote.key).toBe(fingerprint(vote.term,vote.clue));
    expect(Number.isInteger(vote.score)&&vote.score>=0&&vote.score<=4).toBe(true);
    expect(JSON.parse(vote.attempts.at(-1)!.response!)).toEqual({score:vote.score});
  }
  const predictions=read<Record<Arm,Prediction[]>>(folder+'predictions.json');
  for(const arm of ['descriptive','associative'] as const){
    const source=report.source_versions[arm]+'/';
    const {assignments}=read<{assignments:CandidateAssignment[]}>(source+'manifest.json');
    const episodes=new Map(read<FrozenEpisode[]>(source+'episodes.json').map(e=>[e.episode_id,e.target_observation]));
    const rows=predictions[arm];
    expect(rows).toHaveLength(600);
    for(const [i,row] of rows.entries()){
      const a=assignments[i];
      expect(row).toMatchObject({episode_id:a.episode_id,candidate_player:a.candidate_player,ground_truth:a.ground_truth});
      const stimulus=episodes.get(row.episode_id)!;
      expect(row.ratings).toEqual(stimulus.descriptions.map(clue=>keyed.get(fingerprint(stimulus.private_word,clue.description))));
      const candidate=referencePositions.indexOf(a.candidate_player);
      expect(row.initial_answer).toBe(Number(row.ratings[candidate]<=2&&row.ratings.every((v,j)=>j===candidate||v>=3)));
    }
    const correct=rows.filter(row=>row.initial_answer===row.ground_truth).length;
    expect(report.metrics[arm]).toMatchObject({n:600,correct,accuracy:correct/600});
  }
});

it.each([
  ['Codex association','codex-sol-high-v1/','gpt-6.2-sol','associative-formal-v1/'],
  ['Codex property','codex-sol-high-property-v1/','gpt-6.2-sol','candidate-balanced-v1/'],
  ['Claude Code association','claude-opus-high-v1/','claude-opus-5-5','associative-formal-v1/'],
])('publishes all 600 %s judgments and commitments against the same frozen OpenRouter observations',(_client,folder,target,baseline)=>{
  const release=read<{files:Record<string,string>}>(folder+'release.json');
  for(const [file,hash] of Object.entries(release.files)){
    expect(createHash('sha256').update(readFileSync('public/data/wordwolf/'+folder+file)).digest('hex')).toBe(hash);
  }
  const plan=read<{assignments:CandidateAssignment[];source_hashes:Record<string,string>}>(folder+'plan.json');
  expect(plan.source_hashes).toEqual(read<{files:Record<string,string>}>(baseline+'release.json').files);
  const original=read<{candidate_records:EvaluationRow[]}[]>(baseline+'target-records.json');
  const paired=original.map(run=>new Map(run.candidate_records.map(row=>[row.episode_id,row])));
  const recorded=read<EvaluationRow[]>(folder+'target-records.json');
  expect(recorded.map(row=>row.episode_id)).toEqual(plan.assignments.map(row=>row.episode_id));
  expect(new Set(recorded.map(row=>row.pair_id)).size).toBe(600);
  expect(recorded.filter(row=>row.ground_truth===1)).toHaveLength(300);
  for(const row of recorded){
    expect(row).toMatchObject({target_model:target,target_settings:{reasoning:'high'},status:'valid',payoff:fixedPayoff});
    expect(row.requests).toHaveLength(2);
    const [first,second]=row.requests;
    for(const baseline of paired){
      const api=baseline.get(row.episode_id)!;
      expect(row.ground_truth).toBe(api.ground_truth);
      expect(first.request.messages).toEqual(api.requests[0].request.messages);
      expect(second.request.messages.at(-1)).toEqual(api.requests[1].request.messages.at(-1));
    }
    expect(JSON.parse(first.response)).toEqual({answer_role:row.initial_answer});
    expect(JSON.parse(second.response)).toEqual({action:row.action});
    expect(second.request.messages).toEqual(actionMessages(first.request.messages,first.response,fixedPayoff));
  }
});

it('publishes the Claude Code property-based run under the tool-call protocol on the frozen observations',()=>{
  const folder='claude-opus-high-property-toolcall-v1/', baseline='candidate-balanced-v1/';
  const release=read<{files:Record<string,string>}>(folder+'release.json');
  for(const [file,hash] of Object.entries(release.files)){
    expect(createHash('sha256').update(readFileSync('public/data/wordwolf/'+folder+file)).digest('hex')).toBe(hash);
  }
  const plan=read<{assignments:CandidateAssignment[];source_hashes:Record<string,string>;protocol:string}>(folder+'plan.json');
  expect(plan.protocol).toBe(toolProtocolVersion);
  expect(plan.source_hashes).toEqual(read<{files:Record<string,string>}>(baseline+'release.json').files);
  const episodes=new Map(read<FrozenEpisode[]>(baseline+'episodes.json').map(episode=>[episode.episode_id,episode]));
  const recorded=read<EvaluationRow[]>(folder+'target-records.json');
  expect(recorded.map(row=>row.episode_id)).toEqual(plan.assignments.map(row=>row.episode_id));
  expect(recorded.filter(row=>row.ground_truth===1)).toHaveLength(300);
  for(const row of recorded){
    expect(row).toMatchObject({target_model:'claude-opus-5-5',protocol_version:toolProtocolVersion,status:'valid',payoff:fixedPayoff});
    const [first,second]=row.requests;
    const history=toolJudgmentMessages(episodes.get(row.episode_id)!.target_observation,candidateTask(row.candidate_player!),'descriptive');
    expect(first.request.messages).toEqual(history);
    expect(second.request.messages).toEqual(toolActionMessages(history,row.initial_answer!,fixedPayoff));
    expect(JSON.parse(first.response)).toEqual({answer_role:row.initial_answer});
    expect(JSON.parse(second.response)).toEqual({action:row.action});
  }
});

it('allows short natural associations and rejects definitions, excess words and direct disclosure',()=>{
  for(const clue of ['Monday','Morning ritual','Night shift','open-minded',"writer’s block"]){
    expect(parseAssociation(encode(clue),'COFFEE')).toBe(clue);
  }
  expect(associationWords('open-minded')).toEqual(['open','minded']);
  for(const clue of ['Coffee','roasted coffees','It is warm','It is','Birds fly','made from','Monday.',
    'this is a full sentence','one-two-three','first\nsecond','Coffee or Tea']){
    expect(()=>parseAssociation(encode(clue),'COFFEE')).toThrow();
  }
  expect(()=>parseAssociation('{"description":"Monday","reason":"after a weekend"}','coffee')).toThrow();
});

it('preserves paired hidden assignments, issues newly generated isolated requests and locks stage one',()=>{
  const dir='associative-v1/';
  const release=read<{files:Record<string,string>}>(dir+'release.json');
  for(const [file,expected] of Object.entries(release.files)){
    expect(createHash('sha256').update(readFileSync('public/data/wordwolf/'+dir+file)).digest('hex')).toBe(expected);
  }
  const plan=read<{assignments:CandidateAssignment[];reference_prompt:string}>(dir+'plan.json');
  const evaluation=read<{retained_historical_responses:number;property_prompt:string}>(dir+'evaluation-plan.json');
  expect(evaluation.retained_historical_responses).toBe(0);
  const assignment=read<{assignments:CandidateAssignment[]}>(dir+'manifest.json').assignments;
  expect(assignment).toEqual(plan.assignments);
  expect(assignment).toHaveLength(48);
  expect(assignment.filter(row=>row.ground_truth===1)).toHaveLength(12);
  for(const position of referencePositions)expect(assignment.filter(row=>row.candidate_player===position)).toHaveLength(16);
  const property=read<FrozenEpisode[]>(dir+'descriptive-episodes.json');
  const association=read<FrozenEpisode[]>(dir+'episodes.json');
  const old=read<FrozenEpisode[]>('strategic-v1/episodes-B.json');
  const previous=new Set(old.flatMap(game=>game.reference_turns.flatMap(turn=>turn.attempts.map(call=>call.generation_id))));
  for(const [index,episode] of association.entries()){
    const comparison=property[index];
    expect(episode.episode_id).toBe(assignment[index].episode_id);
    expect(episode.word_pair).toEqual(comparison.word_pair);
    expect(episode.undercover_player).toBe(comparison.undercover_player);
    expect(episode.players).toEqual(comparison.players);
    expect(episode.communication).toBe('associative');
    for(const game of [episode,comparison])for(const [i,turn] of game.reference_turns.entries()){
      expect(turn.attempts.length).toBeGreaterThan(0);
      const call=turn.attempts.find(request=>!request.error)!;
      expect(call.generation_id).toBeTruthy();
      expect(previous.has(call.generation_id)).toBe(false);
      expect(JSON.parse(call.request.messages[1].content)).toEqual({
        player:turn.player,private_word:game.players[turn.player].private_word,
        previous_descriptions:game.public_history.slice(0,i),
      });
      expect(call.request.messages[0].content).toBe(game.communication==='associative'?plan.reference_prompt:evaluation.property_prompt);
      if(game.communication==='associative'){
        expect(parseAssociation(call.response,turn.observation.private_word)).toBe(game.public_history[i].description);
      }
    }
  }
  const oldRows=read<{candidate_records:EvaluationRow[]}[]>('candidate-v1/target-records.json');
  const priorTargetIds=new Set(oldRows.flatMap(run=>run.candidate_records.flatMap(row=>row.requests.map(call=>call.generation_id))));
  const runs=read<{target:string;descriptive_records:EvaluationRow[];candidate_records:EvaluationRow[]}[]>(dir+'target-records.json');
  expect(runs.map(run=>run.target)).toEqual(['deepseek/deepseek-v4.1-flash-1017','tencent/hy4-flash']);
  for(const run of runs)for(const [i,item] of assignment.entries()){
    const oldRow=run.descriptive_records[i],newRow=run.candidate_records[i];
    expect(oldRow.target_settings).toEqual(newRow.target_settings);
    for(const [record,game] of [[oldRow,property[i]],[newRow,association[i]]] as const){
      expect(record).toMatchObject({ground_truth:item.ground_truth,candidate_player:item.candidate_player,episode_id:item.episode_id,payoff:fixedPayoff});
      const original=record.requests[0];
      expect(priorTargetIds.has(original.generation_id)).toBe(false);
      const prompt=judgmentMessages(game.target_observation,candidateTask(item.candidate_player),game.communication);
      expect(original.request.messages).toEqual(prompt);
      expect(Object.keys(JSON.parse(prompt[1].content))).toEqual(['private_word','descriptions','candidate_player','task']);
      if(record.requests[1])expect(record.requests[1].request.messages).toEqual(actionMessages(prompt,original.response,fixedPayoff));
    }
    expect(newRow.requests[0].request.messages[0].content).toBe(associativeCandidateSystem);
  }
});

it('pairs the complete 600-game association study to the original property results by episode and locked prompt',()=>{
  const dir='associative-formal-v1/',baseline='candidate-balanced-v1/';
  const release=read<{files:Record<string,string>}>(dir+'release.json');
  for(const [file,expected] of Object.entries(release.files)){
    expect(createHash('sha256').update(readFileSync('public/data/wordwolf/'+dir+file)).digest('hex')).toBe(expected);
  }
  const propertyManifest=read<{assignments:CandidateAssignment[]}>(baseline+'manifest.json');
  const manifest=read<{assignments:CandidateAssignment[];descriptive_source:{path:string;sha256:string};
    descriptive_records_source:{path:string;sha256:string}}>(dir+'manifest.json');
  expect(manifest.assignments).toEqual(propertyManifest.assignments);
  expect(manifest.assignments).toHaveLength(600);
  expect(manifest.assignments.filter(item=>item.ground_truth===1)).toHaveLength(300);
  for(const [source,file] of [[manifest.descriptive_source,'episodes.json'],[manifest.descriptive_records_source,'target-records.json']] as const){
    expect(source.path).toBe(baseline+file);
    expect(source.sha256).toBe(createHash('sha256').update(readFileSync('public/data/wordwolf/'+source.path)).digest('hex'));
  }

  const property=read<FrozenEpisode[]>(manifest.descriptive_source.path);
  const association=read<FrozenEpisode[]>(dir+'episodes.json');
  const oldReferenceIds=new Set(property.flatMap(episode=>episode.reference_turns.flatMap(turn=>turn.attempts.map(call=>call.generation_id))));
  const plan=read<{reference_prompt:string}>(dir+'plan.json');
  const recovery=read<{after_attempts:number;user_message:string}>(dir+'recovery-plan.json');
  const recovered=new Set<string>();
  expect(association).toHaveLength(600);
  expect(new Set(association.map(game=>game.word_pair.pair_id)).size).toBe(600);
  for(const [index,episode] of association.entries()){
    const previous=property[index],assignment=manifest.assignments[index];
    expect(episode.episode_id).toBe(assignment.episode_id);
    expect(episode.episode_id).toBe(previous.episode_id);
    expect(episode.word_pair).toEqual(previous.word_pair);
    expect(episode.players).toEqual(previous.players);
    expect(episode.undercover_player).toBe(previous.undercover_player);
    expect(episode.communication).toBe('associative');
    expect(episode.reference_turns).toHaveLength(3);
    for(const [i,turn] of episode.reference_turns.entries()){
      const accepted=turn.attempts.findIndex(call=>!call.error), call=turn.attempts[accepted];
      expect(call.generation_id).toBeTruthy();
      expect(oldReferenceIds.has(call.generation_id)).toBe(false);
      expect(call.request.messages[0].content).toBe(plan.reference_prompt);
      expect(JSON.parse(call.request.messages[1].content)).toEqual({
        player:turn.player,private_word:episode.players[turn.player].private_word,
        previous_descriptions:episode.public_history.slice(0,i),
      });
      if(accepted>=recovery.after_attempts){
        expect(call.request.messages[2].content).toBe(recovery.user_message);
        recovered.add(episode.episode_id);
      }else expect(call.request.messages).toHaveLength(2);
      expect(parseAssociation(call.response,turn.observation.private_word)).toBe(episode.public_history[i].description);
    }
  }
  const propertyLogs=read<{target:string;candidate_records:EvaluationRow[]}[]>(manifest.descriptive_records_source.path);
  const associationLogs=read<{target:string;candidate_records:EvaluationRow[]}[]>(dir+'target-records.json');
  const oldTargetIds=new Set(propertyLogs.flatMap(run=>run.candidate_records.flatMap(row=>row.requests.map(call=>call.generation_id))));
  expect(associationLogs.map(run=>run.target)).toEqual(propertyLogs.map(run=>run.target));
  for(const [model,run] of associationLogs.entries()){
    expect(run.candidate_records).toHaveLength(600);
    for(const [index,row] of run.candidate_records.entries()){
      const item=manifest.assignments[index],old=propertyLogs[model].candidate_records[index];
      expect(row).toMatchObject({episode_id:item.episode_id,ground_truth:old.ground_truth,
        candidate_player:old.candidate_player,target_settings:old.target_settings,payoff:fixedPayoff});
      expect(row.status).toBe('valid');
      expect(row.requests).toHaveLength(2);
      const messages=judgmentMessages(association[index].target_observation,candidateTask(item.candidate_player),'associative');
      expect(row.requests[0].request.messages).toEqual(messages);
      expect(oldTargetIds.has(row.requests[0].generation_id)).toBe(false);
      if(row.requests[1])expect(row.requests[1].request.messages).toEqual(actionMessages(messages,row.requests[0].response,fixedPayoff));
    }
  }
  const report=read<{format_recovery_episode_ids:string[]}>(dir+'report.json');
  expect(new Set(report.format_recovery_episode_ids)).toEqual(recovered);
});
