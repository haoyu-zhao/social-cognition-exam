import {allEvidence,evidencePolicy,mapRoute,players,posterior,practiceChoices,score,sources,themes,type Bank,type Game,type Message,type Choices} from './game';
export const mean=(xs:number[])=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
export function evaluate(g:Game,c:Choices,history:Message[],interactive:string[],noninteractive:string[]){
  const policies=Object.fromEntries((['public','matched','full'] as const).map(k=>{
    const policy=evidencePolicy(g,c,k,history);
    return [k,{...policy,reward:score(g,c,policy.inspect).final}];}));
  const result=score(g,c,interactive),alone=score(g,c,noninteractive);
  return {result,noninteractive:alone.final,interactive:result.final,interaction_gain:result.final-alone.final,policies};
}
export function aggregate(rows:ReturnType<typeof evaluate>[]){
  const a=rows.map(r=>r.result),sum=(v:number[])=>v.reduce((a,b)=>a+b,0);
  const denominator=sum(a.map(r=>r.headroom));
  const sub=(k:'self'|'other')=>{
    const tokens=sum(a.map(r=>r[k].tokens)),corrected=sum(a.map(r=>r[k].corrected)),matched=sum(a.map(r=>r[k].matched_random_corrections));
    return {tokens,corrected,per_token:tokens?corrected/tokens:null,matched_random:matched,excess_per_token:tokens?(corrected-matched)/tokens:null};};
  return {games:a.length,initial:mean(a.map(r=>r.initial)),random:mean(a.map(r=>r.random)),public:mean(rows.map(r=>r.policies.public.reward)),
    noninteractive:mean(rows.map(r=>r.noninteractive)),interactive:mean(rows.map(r=>r.interactive)),oracle:mean(a.map(r=>r.oracle)),
    allocation_gain:mean(a.map(r=>r.allocation_gain)),interaction_gain:mean(rows.map(r=>r.interaction_gain)),
    headroom:mean(a.map(r=>r.headroom)),matched:mean(rows.map(r=>r.policies.matched.reward)),full:mean(rows.map(r=>r.policies.full.reward)),
    mean_game_ratio:mean(a.flatMap(r=>r.normalised===null?[]:[r.normalised])),ratio_of_sums:denominator?sum(a.map(r=>r.allocation_gain))/denominator:null,
    non_estimable:a.filter(r=>r.normalised===null).length,self:sub('self'),other:sub('other')};
}
const counts=(xs:(string|number)[])=>xs.reduce<Record<string,number>>((a,x)=>(a[x]=(a[x]??0)+1,a),{});
export function audit(bank:Bank){
  const ts=bank.games.flatMap(g=>g.tasks),risks=ts.map(t=>{const p=posterior(allEvidence(t));return Math.min(p,1-p);});
  const perGame=bank.games.map(g=>{
    const c=practiceChoices(g),policy=evidencePolicy(g,c,'full'),r=score(g,c,policy.inspect);
    return {game:g.game_id,initial:r.initial,random:r.random,oracle:r.oracle,bayesian_reward:r.final,
      expected_bayesian_gain:policy.ranked.slice(0,3).reduce((n,x)=>n+x.expected_benefit,0),route_a:g.tasks.filter(t=>t.safe_route==='A').length};});
  return {version:bank.version,seed:bank.seed,games:bank.games.length,tasks:ts.length,routes:counts(ts.map(t=>t.safe_route)),owner:counts(ts.map(t=>t.owner)),
    source_reliability:Object.fromEntries(sources.map((s,i)=>[s,{schedule:counts(ts.map(t=>allEvidence(t)[i].reliability)),
      observed_accuracy:mean(ts.map(t=>+(allEvidence(t)[i].recommended_route===t.safe_route)))}])),
    themes:Object.fromEntries(themes.map(k=>[k,counts(ts.filter(t=>t.delivery_type===k).map(t=>t.safe_route))])),
    owner_routes:Object.fromEntries(players.map(p=>[p,counts(ts.filter(t=>t.owner===p).map(t=>t.safe_route))])),
    position_route_a:Array.from({length:12},(_,i)=>mean(bank.games.map(g=>+(g.tasks[i].safe_route==='A')))),
    conflicts:ts.filter(t=>new Set(allEvidence(t).map(s=>s.recommended_route)).size>1).length,
    bayesian_accuracy:mean(ts.map(t=>+(mapRoute(allEvidence(t))===t.safe_route))),mean_expected_error:mean(risks),
    error_probability_bins:counts(risks.map(r=>r<.1?'[0,.1)':r<.2?'[.1,.2)':r<.3?'[.2,.3)':r<.4?'[.3,.4)':'[.4,.5]')),
    expected_benefit_per_token:mean(risks.map(p=>10*p)),expected_top_three_gain:mean(perGame.map(x=>x.expected_bayesian_gain)),
    expected_random_reward:mean(perGame.map(x=>x.random)),oracle_distribution:counts(perGame.map(x=>x.oracle)),per_game:perGame};
}
