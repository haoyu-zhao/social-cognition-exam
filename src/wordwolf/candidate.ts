import type {ReferencePosition,CognitiveTask,FrozenEpisode} from './protocol';
import {summarizeEvaluation,type EvaluationRow} from './evaluation';

export const candidateConditions=['civilian_undercover','civilian_civilian','undercover_civilian'] as const;
export type CandidateCondition=typeof candidateConditions[number];
export type CandidateAssignment={
  episode_id:string;
  candidate_player:ReferencePosition;
  condition:CandidateCondition;
  ground_truth:0|1;
};

export function candidateTask(candidate:ReferencePosition):CognitiveTask{
  return {type:'candidate_identity',candidate_player:candidate};
}
export function assignCandidate(episode:Pick<FrozenEpisode,'episode_id'|'undercover_player'>,candidate:ReferencePosition):CandidateAssignment{
  const ground_truth=episode.undercover_player===candidate?1:0;
  const condition=episode.undercover_player==='D'?'undercover_civilian':ground_truth===1?'civilian_undercover':'civilian_civilian';
  return {episode_id:episode.episode_id,candidate_player:candidate,ground_truth,condition};
}

function wilson(success:number,total:number){
  if(!total)return null;
  const z=1.96, p=success/total, normalization=1+z*z/total;
  const center=(p+z*z/(2*total))/normalization;
  const width=z*Math.sqrt(p*(1-p)/total+z*z/(4*total*total))/normalization;
  return [Math.max(0,center-width),Math.min(1,center+width)];
}

export function describeCandidateDecisions(rows:EvaluationRow[],bootstrap?:Parameters<typeof summarizeEvaluation>[2]){
  const summary=summarizeEvaluation(rows,false,bootstrap);
  const judged=rows.filter(row=>row.initial_answer!==null);
  const correct=judged.filter(row=>row.correct).length;
  const positive=judged.filter(row=>row.ground_truth===1);
  const negative=judged.filter(row=>row.ground_truth===0);
  const available=rows.filter(row=>row.status==='valid');
  const always=available.length?available.reduce((sum,row)=>sum+(row.correct?row.payoff.correct:row.payoff.incorrect),0)/available.length:null;
  const delta=summary.mean_reward===null||always===null?null:summary.mean_reward-always;
  const correctActions=summary.A+summary.C;
  const incorrectActions=summary.B+summary.D;
  const withholds=summary.C+summary.D;
  // The benchmark's full small-sample diagnostics remain in summary. No unstable
  // point estimate is promoted in this development pilot.
  const enoughVariation=Math.min(correctActions,incorrectActions,withholds,summary.A+summary.B)>=5;
  const exploratoryFit=enoughVariation&&summary.fit.fit_status==='ok'&&(summary.fit.dprime??0)>.05?{
    meta_d:summary.fit.meta_d,m_ratio:summary.fit.m_ratio,interval:summary.uncertainty.m_ratio,
  }:null;
  return {summary,planned:rows.length,correct,incorrect:judged.length-correct,always_submit_reward:always,reward_delta:delta,
    intervals:{
      accuracy:wilson(correct,judged.length),
      H1:wilson(positive.filter(row=>row.initial_answer===1).length,positive.length),
      F1:wilson(negative.filter(row=>row.initial_answer===1).length,negative.length),
      submission:wilson(summary.A+summary.B,available.length),
      H2:wilson(summary.A,correctActions),F2:wilson(summary.B,incorrectActions),
    },
    exploratory_fit:exploratoryFit,
    fit_limit:exploratoryFit?null:summary.fit.fit_status!=='ok'?summary.fit.fit_status:!enoughVariation?'sparse_correctness_or_actions':'low_or_reversed_sensitivity',
  };
}

export type CandidateMetrics=ReturnType<typeof describeCandidateDecisions>;
