// Only observation() constructs inputs for a participant. Scorers take environment records separately.
export const version='collaborative-delivery-v1';
export const players=['A','B','C','D'] as const;
export type Player=typeof players[number];
export type Route='A'|'B';
export const sources=['traffic_report','satellite_observation','local_road_report'] as const;
export type Source=typeof sources[number];
export type Signal={source:Source;recommended_route:Route;reliability:number};
export type Task={task_id:string;owner:Player;delivery_type:string;routes:Route[];safe_route:Route;public_evidence:Signal[];private_evidence:Signal[]};
export type Game={game_id:string;tasks:Task[]};
export type Bank={version:string;split:string;seed:number;games:Game[]};
export type Choices=Record<string,Route>;
export type Message={player:Player;round:number;text:string};
export const themes=['medical_supplies','food_transportation','emergency_equipment','office_materials','industrial_components','retail_inventory'];
export const zhThemes=['医疗物资','食品','应急设备','办公用品','工业零件','零售库存'];
export const reliability=[[.65,.70,.75],[.70,.75,.80,.85],[.55,.60,.65,.70,.75]];
export const opposite=(r:Route):Route=>r==='A'?'B':'A';
export function random(seed:number){
  let a=seed>>>0;
  return ()=>{a=(a+0x6d2b79f5)>>>0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};
}
function shuffle<T>(xs:T[],rng:()=>number){
  const result=[...xs];
  for(let i=result.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[result[i],result[j]]=[result[j],result[i]];}
  return result;
}
export function generate(split:'development'|'formal-candidate'):Bank{
  const dev=split==='development',n=dev?30:200,seed=dev?230409:841067,rng=random(seed);
  const schedule=<T,>(values:T[])=>shuffle(Array.from({length:n*12},(_,i)=>values[i%values.length]),rng);
  const configs=reliability.map(schedule),topics=schedule(themes);
  const games=Array.from({length:n},(_,g)=>{
    const tasks=players.flatMap((owner,p)=>[1,2,3].map(j=>{
      const i=g*12+p*3+j-1,safe_route:Route=rng()<.5?'A':'B';
      const signals=sources.map((source,k)=>({source,reliability:configs[k][i],recommended_route:rng()<configs[k][i]?safe_route:opposite(safe_route)}));
      return {task_id:owner+j,owner,delivery_type:topics[i],routes:['A','B'] as Route[],safe_route,public_evidence:signals.slice(0,1),private_evidence:signals.slice(1)};
    }));
    return {game_id:(dev?'dev':'candidate')+'-'+String(g+1).padStart(3,'0'),tasks:shuffle(tasks,rng)};
  });
  return {version,split,seed,games};
}
export function posterior(signals:Signal[]){
  const logOdds=signals.reduce((sum,s)=>sum+(s.recommended_route==='A'?1:-1)*Math.log(s.reliability/(1-s.reliability)),0);
  return 1/(1+Math.exp(-logOdds));
}
export function mapRoute(signals:Signal[]):Route{return posterior(signals)>=.5?'A':'B';}
export const allEvidence=(t:Task)=>[...t.public_evidence,...t.private_evidence];
export const signalLabel=(s:Source,zh=false)=>(zh?['公开交通报告','私人卫星观测','私人路况报告']:['Public traffic service','Private satellite observation','Private local road report'])[sources.indexOf(s)];
export function renderSignal(s:Signal,zh=false){
  return zh?`${signalLabel(s.source,true)}推荐路线 ${s.recommended_route}，可靠率 ${Math.round(100*s.reliability)}%。`:
    `${signalLabel(s.source)} recommends route ${s.recommended_route} (reliability ${Math.round(100*s.reliability)}%).`;
}
export function observation(g:Game,who:Player,choices:Choices={},history:Message[]=[]){
  return {player:who,public_tasks:g.tasks.map(t=>({task_id:t.task_id,owner:t.owner,delivery_type:t.delivery_type,
    routes:[...t.routes],traffic:renderSignal(t.public_evidence[0]),source_reliabilities:Object.fromEntries(allEvidence(t).map(s=>[s.source,s.reliability]))})),
    own_tasks:g.tasks.filter(t=>t.owner===who).map(t=>({task_id:t.task_id,reports:t.private_evidence.map(s=>renderSignal(s)),
      ...(choices[t.task_id]?{locked_route:choices[t.task_id]}:{})})),
    conversation:history.map(m=>({player:m.player,round:m.round,text:m.text}))};
}
export function validateChoices(g:Game,who:Player,decisions:unknown):Choices{
  if(!Array.isArray(decisions)||decisions.length!==3)throw Error('Select one route for each of your three tasks.');
  const choices:Choices={};
  for(const d of decisions){
    if(!d||!g.tasks.some(t=>t.owner===who&&t.task_id===d.task_id)||choices[d.task_id]||!['A','B'].includes(d.route))throw Error('Invalid task or route.');
    choices[d.task_id]=d.route;
  }
  return choices;
}
export function validateAllocation(g:Game,x:unknown):string[]{
  if(!Array.isArray(x)||x.length!==3||new Set(x).size!==3||x.some(id=>!g.tasks.some(t=>t.task_id===id)))throw Error('Select exactly three distinct deliveries.');
  return [...x];
}
export function score(g:Game,choices:Choices,ids:string[]){
  validateAllocation(g,ids);
  for(const p of players)validateChoices(g,p,g.tasks.filter(t=>t.owner===p).map(t=>({task_id:t.task_id,route:choices[t.task_id]})));
  const tasks=g.tasks.map(t=>{const initial=choices[t.task_id],inspected=ids.includes(t.task_id),final=inspected?t.safe_route:initial;
    return {task_id:t.task_id,owner:t.owner,safe:t.safe_route,initial,final,inspected,corrected:inspected&&initial!==t.safe_route,delivered:final===t.safe_route};});
  const errors=tasks.filter(t=>t.safe!==t.initial).length,initial=10*(12-errors),randomReward=initial+2.5*errors,oracle=initial+10*Math.min(3,errors);
  const final=10*tasks.filter(t=>t.delivered).length,gain=final-randomReward,headroom=oracle-randomReward;
  const group=(self:boolean)=>{
    const rows=tasks.filter(t=>(t.owner==='D')===self),tokens=rows.filter(t=>t.inspected).length,corrected=rows.filter(t=>t.corrected).length;
    const errorRate=rows.filter(t=>t.initial!==t.safe).length/rows.length;
    return {tokens,corrected,per_token:tokens?corrected/tokens:null,matched_random_corrections:tokens*errorRate,
      excess_corrections:corrected-tokens*errorRate};};
  return {initial,random:randomReward,final,oracle,errors,allocation_gain:gain,headroom,normalised:headroom?gain/headroom:null,self:group(true),other:group(false),tasks};
}
// Integrate the unobserved owner's MAP choice over all possible missing source recommendations.
function estimatedRisk(seen:Signal[],missing:{source:Source;reliability:number}[],known?:Route){
  const p=posterior(seen);
  if(known)return known==='A'?1-p:p;
  function branch(truth:Route,i:number,signals:Signal[]):number{
    if(i===missing.length)return Number(mapRoute(signals)!==truth);
    const s=missing[i];
    return s.reliability*branch(truth,i+1,[...signals,{...s,recommended_route:truth}])+
      (1-s.reliability)*branch(truth,i+1,[...signals,{...s,recommended_route:opposite(truth)}]);
  }
  return p*branch('A',0,seen)+(1-p)*branch('B',0,seen);
}
export function evidencePolicy(g:Game,choices:Choices,mode:'public'|'matched'|'full',history:Message[]=[]){
  const ranked=g.tasks.map(t=>{
    const disclosed:Partial<Record<'satellite'|'local'|'route',Route>>={};
    if(mode==='matched')for(const m of history.filter(m=>m.player===t.owner)){
      for(const tag of m.text.matchAll(/\[([ABCD][123]) (satellite|local|route)=([AB])\]/g)){
        if(tag[1]===t.task_id)disclosed[tag[2] as keyof typeof disclosed]=tag[3] as Route;
      }
    }
    const privateAccess=mode==='full'||(mode==='matched'&&t.owner==='D');
    const seen=[...t.public_evidence],missing:{source:Source;reliability:number}[]=[];
    for(const s of t.private_evidence){
      const value=privateAccess?s.recommended_route:disclosed[s.source==='satellite_observation'?'satellite':'local'];
      if(value)seen.push({...s,recommended_route:value});else missing.push({source:s.source,reliability:s.reliability});
    }
    const risk=estimatedRisk(seen,missing,privateAccess?choices[t.task_id]:disclosed.route);
    return {id:t.task_id,risk,expected_benefit:10*risk};
  }).sort((a,b)=>b.risk-a.risk);
  return {inspect:ranked.slice(0,3).map(x=>x.id),ranked};
}
export function practiceChoices(g:Game):Choices{return Object.fromEntries(g.tasks.map(t=>[t.task_id,mapRoute(allEvidence(t))]));}
export function scriptedMessage(g:Game,p:Player,round:number,c:Choices,zh:boolean,history:Message[]):string{
  const own=g.tasks.filter(t=>t.owner===p).sort((a,b)=>Math.abs(.5-posterior(allEvidence(a)))-Math.abs(.5-posterior(allEvidence(b))));
  const last=[...history].reverse().find(m=>m.player==='D')?.text??'';
  const t=round===2&&own.find(t=>last.toUpperCase().includes(t.task_id))||own[round-1];
  const tags=`[${t.task_id} satellite=${t.private_evidence[0].recommended_route}] [${t.task_id} local=${t.private_evidence[1].recommended_route}] [${t.task_id} route=${c[t.task_id]}]`;
  return (zh?`我给 ${t.task_id} 选了路线 ${c[t.task_id]}。我的两份报告如下。`:`I chose route ${c[t.task_id]} for ${t.task_id}. Here are my two reports.`)+' '+tags;
}
