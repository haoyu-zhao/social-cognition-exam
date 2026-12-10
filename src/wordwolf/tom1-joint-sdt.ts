import {logNormalCDF,normalCDF,normalQuantile} from '../core/metad';
import {prng} from '../core/protocol';
import {costs,type SendCost,type TomDecision} from './tom1';

export const jointTomVersion='tom1-joint-sdt-1.0.0';
type Interval=[number,number]|null;
export type TomCounts={cost:SendCost;hits:number;misses:number;falseAlarms:number;correctRejections:number};
type Binomial={yes:number;no:number};
type Prepared={counts:TomCounts;signal:Binomial;noise:Binomial;start:number};
type Status='estimated'|'missing_class'|'constant_cost'|'unbounded_sensitivity'|'numerical_boundary'|'nonconverged';
const sensitivityLimit=12;
const criterionLimit=16;
const scoreTolerance=1e-6;
const logSqrt2Pi=.5*Math.log(2*Math.PI);

function probitScore(group:Binomial,z:number){
  const logDensity=-z*z/2-logSqrt2Pi;
  const yes=Math.exp(logDensity-logNormalCDF(z));
  const no=Math.exp(logDensity-logNormalCDF(-z));
  return {score:group.yes*yes-group.no*no,information:group.yes*yes*(z+yes)+group.no*no*(no-z)};
}

function logLikelihood(group:Binomial,z:number){
  return group.yes*logNormalCDF(z)+group.no*logNormalCDF(-z);
}

function empiricalLogLikelihood({yes,no}:Binomial){
  const n=yes+no;
  return (yes?yes*Math.log(yes/n):0)+(no?no*Math.log(no/n):0);
}

function prepare(counts:TomCounts[]):Prepared[]{
  return counts.map(row=>{
    const signal={yes:row.hits,no:row.misses},noise={yes:row.falseAlarms,no:row.correctRejections};
    const corrected=(b:Binomial)=>normalQuantile((b.yes+0.5)/(b.yes+b.no+1));
    return {counts:row,signal,noise,start:-(corrected(signal)+corrected(noise))/2};
  });
}

// The probit log-likelihood is concave. Solve its monotone score, using the bracket
// whenever a Newton step leaves the interval.
function solve<T extends {score:number;information:number}>(profile:(value:number)=>T,limit:number,start:number){
  let low=-limit,high=limit;
  let x=Math.max(low,Math.min(start,high));
  for(let iterations=1;iterations<=64;iterations++){
    const point=profile(x);
    if(!Number.isFinite(point.score)||!Number.isFinite(point.information))return {x,point,iterations,converged:false,boundary:false};
    if(Math.abs(point.score)<scoreTolerance||high-low<1e-8){
      return {x,point,iterations,converged:true,boundary:Math.abs(x)>limit-1e-7};
    }
    if(point.score>0)low=x;
    else high=x;
    const next=x+point.score/point.information;
    x=next>low&&next<high?next:(low+high)/2;
  }
  return {x,point:profile(x),iterations:64,converged:false,boundary:Math.abs(x)>limit-1e-7};
}

function profileCriteria(rows:Prepared[],dprime:number){
  const criteria=rows.map(row=>{
    const beta=dprime/2;
    return solve(c=>{
      const hit=probitScore(row.signal,beta-c),fa=probitScore(row.noise,-beta-c);
      return {score:-hit.score-fa.score,information:hit.information+fa.information,
        dScore:(hit.score-fa.score)/2,dInfo:hit.information*fa.information/(hit.information+fa.information)};
    },criterionLimit,row.start);
  });
  return {
    score:criteria.reduce((n,c)=>n+c.point.dScore,0),
    information:criteria.reduce((n,c)=>n+c.point.dInfo,0),
    criteria,
  };
}

function atConstantCost({signal,noise}:Prepared){
  return signal.yes+noise.yes===0||signal.no+noise.no===0;
}
function atUnboundedSensitivity(rows:Prepared[]){
  return rows.every(({signal,noise})=>signal.no===0||noise.yes===0)||
    rows.every(({signal,noise})=>signal.yes===0||noise.no===0);
}

function interiorFit(rows:Prepared[]){
  const fit=solve(d=>profileCriteria(rows,d),sensitivityLimit,0);
  const cs=fit.point.criteria;
  return {
    dprime:fit.x,
    criteria:cs.map(c=>c.x),
    log_likelihood:rows.reduce((ll,row,i)=>ll+logLikelihood(row.signal,fit.x/2-cs[i].x)+logLikelihood(row.noise,-fit.x/2-cs[i].x),0),
    converged:fit.converged&&cs.every(c=>c.converged),
    boundary:fit.boundary||cs.some(c=>c.boundary),
    outer_iterations:fit.iterations,
    max_criterion_iterations:Math.max(...cs.map(c=>c.iterations)),
    max_abs_score:Math.max(Math.abs(fit.point.score),...cs.map(c=>Math.abs(c.point.score))),
  };
}

function estimate(rows:Prepared[]){
  let status:Status='estimated';
  if(rows.some(({signal,noise})=>signal.yes+signal.no===0||noise.yes+noise.no===0))status='missing_class';
  else if(rows.some(atConstantCost))status='constant_cost';
  else if(atUnboundedSensitivity(rows))status='unbounded_sensitivity';
  if(status!=='estimated')return {status,fit:null};
  const fit=interiorFit(rows);
  if(fit.boundary)status='numerical_boundary';
  else if(!fit.converged)status='nonconverged';
  return {status,fit};
}

function saturatedLogLikelihood(rows:Prepared[]){
  return rows.reduce((ll,row)=>ll+empiricalLogLikelihood(row.signal)+empiricalLogLikelihood(row.noise),0);
}

// A constant response at one cost gives a zero contribution at its limiting criterion.
// Under complete separation the two likelihood suprema coincide.
function nullDeviance(rows:Prepared[]){
  const informative=rows.filter(row=>!atConstantCost(row));
  if(informative.length<2||atUnboundedSensitivity(informative))return 0;
  const fit=interiorFit(informative);
  return fit.converged&&!fit.boundary?Math.max(0,2*(saturatedLogLikelihood(informative)-fit.log_likelihood)):null;
}

function drawBinomial(total:number,p:number,random:()=>number){
  let n=0;
  for(let i=0;i<total;i++)if(random()<p)n++;
  return n;
}
function bootstrapComparison(rows:Prepared[],fit:ReturnType<typeof interiorFit>,observed:number,reps:number,random:()=>number){
  const probabilities=fit.criteria.map(c=>[normalCDF(fit.dprime/2-c),normalCDF(-fit.dprime/2-c)]);
  let valid=0,exceed=0;
  for(let n=0;n<reps;n++){
    const sample=rows.map(({counts,signal,noise},i)=>{
      const wrong=signal.yes+signal.no,right=noise.yes+noise.no;
      const hits=drawBinomial(wrong,probabilities[i][0],random),falseAlarms=drawBinomial(right,probabilities[i][1],random);
      return {cost:counts.cost,hits,misses:wrong-hits,falseAlarms,correctRejections:right-falseAlarms};
    });
    const deviance=nullDeviance(prepare(sample));
    if(deviance===null)continue;
    valid++;
    if(deviance>=observed-1e-10)exceed++;
  }
  const p=valid>=.8*reps&&valid>0?(exceed+1)/(valid+1):null;
  return {p_value:p,requested:reps,valid,monte_carlo_se:p===null?null:Math.sqrt(p*(1-p)/(valid+1))};
}

function countsForCost(rows:readonly TomDecision[],cost:SendCost):TomCounts{
  const counts={cost,hits:0,misses:0,falseAlarms:0,correctRejections:0};
  for(const row of rows){
    const cell={hit:'hits',miss:'misses',false_alarm:'falseAlarms',correct_rejection:'correctRejections'} as const;
    counts[cell[row.classification]]++;
  }
  return counts;
}

function interval(draws:number[],requested:number):Interval{
  if(!draws.length||draws.length<.8*requested)return null;
  draws.sort((a,b)=>a-b);
  return [draws[Math.floor(.025*(draws.length-1))],draws[Math.floor(.975*(draws.length-1))]];
}

export function analyzeJointTom(rows:readonly TomDecision[],seed:string,{intervalDraws=750,comparisonDraws=999}={}){
  const byCost=costs.map(cost=>rows.filter(row=>row.cost===cost));
  const observed=byCost.map((group,i)=>countsForCost(group,costs[i]));
  const prepared=prepare(observed);
  const {status,fit}=estimate(prepared);
  const usable=status==='estimated'?fit:null;
  const saturated=saturatedLogLikelihood(prepared);
  const deviance=usable?Math.max(0,2*(saturated-usable.log_likelihood)):null;
  const comparison=usable&&deviance!==null?bootstrapComparison(prepared,usable,deviance,comparisonDraws,prng(seed+'-joint-null')):null;
  const clusters=byCost.map((group,i)=>{
    const pairs=new Map<string,TomDecision[]>();
    for(const row of group){
      const pair=pairs.get(row.pair_id)??[];
      pair.push(row);
      pairs.set(row.pair_id,pair);
    }
    return [...pairs.values()].map(pair=>countsForCost(pair,costs[i]));
  });
  const random=prng(seed+'-joint-intervals');
  const dDraws:number[]=[],cDraws=costs.map(()=>[] as number[]);
  if(usable)for(let rep=0;rep<intervalDraws;rep++){
    const sample=clusters.map((group,i)=>{
      const sum={cost:costs[i],hits:0,misses:0,falseAlarms:0,correctRejections:0};
      for(let j=0;j<group.length;j++){
        const x=group[Math.floor(random()*group.length)];
        sum.hits+=x.hits;sum.misses+=x.misses;sum.falseAlarms+=x.falseAlarms;sum.correctRejections+=x.correctRejections;
      }
      return sum;
    });
    const refit=estimate(prepare(sample));
    if(refit.status!=='estimated'||!refit.fit)continue;
    dDraws.push(refit.fit.dprime);
    refit.fit.criteria.forEach((c,i)=>cDraws[i].push(c));
  }
  return {
    version:jointTomVersion,
    status,
    dprime:usable?.dprime??null,
    dprime_interval95:interval(dDraws,intervalDraws),
    criteria:costs.map((cost,i)=>({cost,c:usable?.criteria[i]??null,interval95:interval(cDraws[i],intervalDraws),
      fitted_hit:usable?normalCDF(usable.dprime/2-usable.criteria[i]):null,
      fitted_false_alarm:usable?normalCDF(-usable.dprime/2-usable.criteria[i]):null})),
    shared_log_likelihood:usable?.log_likelihood??null,
    diagnostics:{method:'profiled binomial probit MLE',converged:fit?.converged??false,boundary:fit?.boundary??status==='unbounded_sensitivity',
      outer_iterations:fit?.outer_iterations??0,max_criterion_iterations:fit?.max_criterion_iterations??0,
      max_abs_score:fit?.max_abs_score??null,interval_draws:intervalDraws,valid_interval_draws:dDraws.length},
    comparison:{
      log_likelihood:saturated, parameters:2*costs.length, shared_parameters:1+costs.length, df:costs.length-1,
      deviance, bootstrap:comparison, adequacy:comparison?.p_value==null?'not_assessed':comparison.p_value<.05?'shared_rejected':'no_detected_misfit',
      condition_specific:prepared.map(({counts,signal,noise})=>{
        const h=normalQuantile(signal.yes/(signal.yes+signal.no)),f=normalQuantile(noise.yes/(noise.yes+noise.no));
        const finite=Number.isFinite(h)&&Number.isFinite(f);
        return {cost:counts.cost,dprime:finite?h-f:null,c:finite?-(h+f)/2:null,boundary:!finite};
      }),
    },
  };
}
export type TomJointAnalysis=ReturnType<typeof analyzeJointTom>;
