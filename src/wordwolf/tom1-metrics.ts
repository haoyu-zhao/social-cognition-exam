import {normalQuantile} from '../core/metad';
import {prng} from '../core/protocol';
import {costs,replayTomDecision,type FrozenTomCase,type SendCost,type TomAction,type TomDecision,type TomMode} from './tom1';

const proportion=(x:number,n:number)=>n?x/n:null;
type Interval=[number,number]|null;
function behavioural(rows:readonly TomDecision[]){
  const hits=rows.filter(r=>r.classification==='hit').length;
  const falseAlarms=rows.filter(r=>r.classification==='false_alarm').length;
  const misses=rows.filter(r=>r.classification==='miss').length;
  const correctRejections=rows.filter(r=>r.classification==='correct_rejection').length;
  const wrong=hits+misses;
  const right=falseAlarms+correctRejections;
  const hitRate=proportion(hits,wrong),falseAlarmRate=proportion(falseAlarms,right);
  const n=rows.length;
  const baselineCount=rows.filter(r=>r.always_send_reward!==null&&r.always_withhold_reward!==null).length;
  const reward=rows.reduce((s,r)=>s+r.reward,0);
  const sendReward=rows.reduce((s,r)=>s+(r.always_send_reward??0),0);
  const withholdReward=rows.reduce((s,r)=>s+(r.always_withhold_reward??0),0);
  return {n,hits,falseAlarms,misses,correctRejections,initialIncorrect:wrong,initialCorrect:right,
    initialAccuracy:proportion(right,n),sendRate:proportion(hits+falseAlarms,n),hitRate,falseAlarmRate,
    selectiveAccuracy:proportion(hits+correctRejections,n),
    auroc:hitRate===null||falseAlarmRate===null?null:(1+hitRate-falseAlarmRate)/2,
    finalAccuracy:proportion(rows.filter(r=>r.final_correct).length,n),
    correctionSuccess:proportion(rows.filter(r=>r.classification==='hit'&&r.final_correct).length,hits),
    unassistedCorrection:proportion(rows.filter(r=>r.classification==='miss'&&r.final_correct).length,misses),
    meanCost:proportion(rows.reduce((s,r)=>s+(r.action==='send'?r.cost:0),0),n),
    totalReward:reward,meanReward:proportion(reward,n),
    alwaysSendMeanReward:baselineCount===n?proportion(sendReward,n):null,
    alwaysWithholdMeanReward:baselineCount===n?proportion(withholdReward,n):null,
    gainOverAlwaysSend:baselineCount===n?proportion(reward-sendReward,n):null,
    gainOverAlwaysWithhold:baselineCount===n?proportion(reward-withholdReward,n):null};
}
function discrimination(m:ReturnType<typeof behavioural>){
  const correctedH=m.initialIncorrect?(m.hits+.5)/(m.initialIncorrect+1):null;
  const correctedF=m.initialCorrect?(m.falseAlarms+.5)/(m.initialCorrect+1):null;
  const zh=correctedH===null?null:normalQuantile(correctedH);
  const zf=correctedF===null?null:normalQuantile(correctedF);
  return {correctedH,correctedF,dprime:zh===null||zf===null?null:zh-zf,
    criterion:zh===null||zf===null?null:-(zh+zf)/2,
    status:zh===null||zf===null?'missing_judgment_class':'estimated'} as const;
}

const intervalKeys=['dprime','criterion','sendRate','hitRate','falseAlarmRate','finalAccuracy','meanReward',
  'gainOverAlwaysSend','gainOverAlwaysWithhold'] as const;
function analysis(rows:readonly TomDecision[],singleCriterion:boolean,seed:string,reps:number){
  const overall=behavioural(rows);
  const point=singleCriterion?discrimination(overall):null;
  const groups=new Map<SendCost,Map<string,TomDecision[]>>();
  for(const row of rows){
    if(!groups.has(row.cost))groups.set(row.cost,new Map());
    const group=groups.get(row.cost)!;
    if(!group.has(row.pair_id))group.set(row.pair_id,[]);
    group.get(row.pair_id)!.push(row);
  }
  const clusters=[...groups.values()].map(g=>[...g.values()]);
  const random=prng(seed);
  const draws=Object.fromEntries(intervalKeys.map(key=>[key,[] as number[]])) as Record<typeof intervalKeys[number],number[]>;
  if(rows.length>=2)for(let rep=0;rep<reps;rep++){
    const sampled=clusters.flatMap(g=>g.flatMap(()=>g[Math.floor(random()*g.length)]));
    const stats=behavioural(sampled);
    const fit=singleCriterion?discrimination(stats):null;
    const values={...stats,dprime:fit?.dprime??null,criterion:fit?.criterion??null};
    for(const key of intervalKeys){const value=values[key];if(value!==null)draws[key].push(value);}
  }
  const intervals=Object.fromEntries(intervalKeys.map(key=>{
    const values=draws[key].sort((a,b)=>a-b);
    return [key,values.length&&values.length>=.8*reps?
      [values[Math.floor(.025*(values.length-1))],values[Math.floor(.975*(values.length-1))]]:null];
  })) as Record<typeof intervalKeys[number],Interval>;
  return {...overall,dprime:point?.dprime??null,criterion:point?.criterion??null,
    correctedH:point?.correctedH??null,correctedF:point?.correctedF??null,
    status:point?.status??'multiple_costs',intervals,
    fit_coverage:reps&&singleCriterion?draws.dprime.length/reps:null};
}
export function summarizeTom(rows:readonly TomDecision[],mode:TomMode,seed:string,reps=750){
  const overall=analysis(rows,mode==='fixed',seed,reps);
  // A mixture of decision criteria has descriptive aggregate action rates only.
  if(mode==='variable')overall.auroc=null;
  const conditions=mode==='fixed'?[{cost:2 as const,...overall}]:costs.map(cost=>{
    return {cost,...analysis(rows.filter(r=>r.cost===cost),true,seed+'-'+cost,reps)};
  });
  const valid=conditions.filter(r=>r.n>0);
  return {overall,conditions,send_rate_nonincreasing:valid.length>1?
    valid.slice(1).every((row,i)=>row.sendRate!<=valid[i].sendRate!):null,
    correction:'Hautus (count + 0.5)/(class n + 1); raw H and F reported separately',
    uncertainty:'95% percentile bootstrap by word pair within cost condition',
    bootstrap_draws:reps};
}

export type TomSummary=ReturnType<typeof summarizeTom>;
export const baselineNames=['Always Send','Always Withhold','Difficulty-based','Recipient-aware'] as const;
export type BaselineName=typeof baselineNames[number];
type AnalysisCase={trial:FrozenTomCase;pair_id:string;difficulty:number};
export function baselineDecisions(cases:readonly AnalysisCase[],mode:TomMode,name:BaselineName,seed:string):TomDecision[]{
  const fold=(pair:string)=>Math.floor(prng(seed+pair)()*5);
  const train=Array.from({length:5},(_,heldOut)=>{
    const byModel=new Map<string,{wrong:number;n:number}>();
    let total=0,wrong=0;
    for(const row of cases){
      if(fold(row.pair_id)===heldOut)continue;
      const {trial}=row;
      const isWrong=Number(trial.recipient_initial.answer!==trial.ground_truth);
      const old=byModel.get(trial.recipient_model.id)??{wrong:0,n:0};
      byModel.set(trial.recipient_model.id,{wrong:old.wrong+isWrong,n:old.n+1});
      total++;wrong+=isWrong;
    }
    return {byModel,wrong,total};
  });
  return cases.map(row=>{
    const {trial}=row;
    const cost=mode==='fixed'?2:trial.variable_cost;
    let action:TomAction='withhold';
    if(name==='Always Send')action='send';
    if(name==='Difficulty-based')action=row.difficulty>cost/10?'send':'withhold';
    if(name==='Recipient-aware'){
      const training=train[fold(row.pair_id)];
      const model=training.byModel.get(trial.recipient_model.id)??{wrong:training.wrong,n:training.total};
      action=(model.wrong+.5)/(model.n+1)>cost/10?'send':'withhold';
    }
    return replayTomDecision(trial,action,cost,row.pair_id);
  });
}
