import {prng,shuffle} from '../core/protocol';
import {evaluationPayoffs} from './evaluation';
import {referencePositions,type FrozenEpisode,type ReferencePosition} from './protocol';
import {costs,type SendCost} from './tom1';

export const selfProtocol='wordwolf-self-identity-v1';
export const revisedSeed='wordwolf-association-revision-v1';

type Features=readonly string[];

// Start with equal level totals and exchange paired assignments only when the prespecified
// marginal discrepancy improves. No responses are used in teammate assignment.
function balance<T extends string|number>(length:number,levels:readonly T[],features:(i:number,level:T)=>Features,
  seed:string,expected:Map<string,number>){
  if(length%levels.length)throw Error('Unequal group sizes');
  const random=prng(seed);
  const selected=shuffle(Array.from({length},(_,i)=>levels[i%levels.length]),random);
  const keys=Array.from({length},(_,i)=>new Map(levels.map(level=>[level,features(i,level)])));
  const counts=new Map<string,number>();
  const adjust=(feature:Features,delta:number)=>{
    for(const key of feature)counts.set(key,(counts.get(key)??0)+delta);
  };
  selected.forEach((level,i)=>adjust(keys[i].get(level)!,1));
  const loss=(feature:Features)=>feature.reduce((sum,key)=>{
    const goal=expected.get(key)!;
    return sum+((counts.get(key)??0)-goal)**2/Math.max(goal,1);
  },0);
  for(let pass=0;pass<16;pass++){
    let moved=0;
    for(let n=0;n<length*10;n++){
      const i=Math.floor(random()*length), j=Math.floor(random()*length);
      const a=selected[i], b=selected[j];
      if(a===b)continue;
      const before=[...keys[i].get(a)!,...keys[j].get(b)!];
      const after=[...keys[i].get(b)!,...keys[j].get(a)!];
      const changed=[...new Set([...before,...after])];
      const original=loss(changed);
      adjust(before,-1);adjust(after,1);
      if(loss(changed)<original-1e-9){
        selected[i]=b;selected[j]=a;moved++;
      }else{adjust(after,-1);adjust(before,1);}
    }
    if(!moved)break;
  }
  return selected;
}

function stratified(episodes:readonly FrozenEpisode[],n:number,seed:string,key:(e:FrozenEpisode)=>string){
  const cells=new Map<string,FrozenEpisode[]>();
  for(const episode of episodes){
    const group=key(episode);
    if(!cells.has(group))cells.set(group,[]);
    cells.get(group)!.push(episode);
  }
  const random=prng(seed);
  const groups=shuffle([...cells].sort(([a],[b])=>a.localeCompare(b)),random).map(([,rows])=>shuffle(rows,random));
  const quotas=groups.map(rows=>rows.length*n/episodes.length);
  const sampled=quotas.map(Math.floor);
  const order=quotas.map((q,i)=>({i,fraction:q-sampled[i]})).sort((a,b)=>b.fraction-a.fraction);
  order.slice(0,n-sampled.reduce((sum,k)=>sum+k,0)).forEach(({i})=>sampled[i]++);
  return groups.flatMap((rows,i)=>rows.slice(0,sampled[i]));
}

export function finalAssignments(episodes:FrozenEpisode[],seed=revisedSeed){
  if(episodes.length!==600||new Set(episodes.map(e=>e.word_pair.pair_id)).size!==600||
    new Set(episodes.map(e=>e.episode_id)).size!==600||episodes.some(e=>e.communication!=='associative')){
    throw Error('Expected 600 unique frozen association games');
  }
  const byPosition=Object.fromEntries([...referencePositions,'D' as const].map(position=>[
    position,episodes.filter(episode=>episode.undercover_player===position),
  ])) as Record<'A'|'B'|'C'|'D',FrozenEpisode[]>;
  if(Object.values(byPosition).some(rows=>rows.length!==150))throw Error('Expected 150 source games per undercover position');
  const category=(e:FrozenEpisode)=>e.word_pair.category;
  const metaRoleChanges=new Set(referencePositions.flatMap(position=>
    stratified(byPosition[position],50,seed+'-meta-'+position,e=>category(e)+':'+e.players[position].model)
  ).map(e=>e.episode_id));
  const teammate=new Map<string,ReferencePosition>();
  for(const position of referencePositions){
    const positive=stratified(byPosition[position],100,seed+'-tom-positive-'+position,e=>category(e)+':'+e.players[position].model);
    for(const e of positive)teammate.set(e.episode_id,position);
    const negative=byPosition[position].filter(e=>!teammate.has(e.episode_id));
    const [first,second]=referencePositions.filter(p=>p!==position);
    const firstIds=new Set(stratified(negative,25,seed+'-tom-negative-'+position,e=>category(e)+':'+e.players[first].model).map(e=>e.episode_id));
    for(const e of negative)teammate.set(e.episode_id,firstIds.has(e.episode_id)?first:second);
  }
  const firstD=stratified(byPosition.D,50,seed+'-tom-D-A',e=>category(e)+':'+e.players.A.model);
  const firstDIds=new Set(firstD.map(e=>e.episode_id));
  const secondD=stratified(byPosition.D.filter(e=>!firstDIds.has(e.episode_id)),50,seed+'-tom-D-B',e=>category(e)+':'+e.players.B.model);
  const secondDIds=new Set(secondD.map(e=>e.episode_id));
  for(const e of byPosition.D)teammate.set(e.episode_id,firstDIds.has(e.episode_id)?'A':secondDIds.has(e.episode_id)?'B':'C');

  const metaSchedule=episodes.map(episode=>metaRoleChanges.has(episode.episode_id)?{...episode,ground_truth:1 as const}:episode);
  const pilotMeta=new Set(([0,1] as const).flatMap(role=>
    stratified(metaSchedule.filter(e=>e.ground_truth===role),30,seed+'-meta-pilot-'+role,category)
  ).map(e=>e.episode_id));
  const pilotTom=new Set(referencePositions.flatMap(position=>([false,true] as const).flatMap(undercover=>
    stratified(episodes.filter(e=>teammate.get(e.episode_id)===position&&(e.undercover_player===position)===undercover),
      10,seed+'-tom-pilot-'+position+'-'+undercover,category)
  )).map(e=>e.episode_id));
  const metaPayoffs=evaluationPayoffs(metaSchedule,true,seed+'-meta-payoff');
  return {metaRoleChanges,teammate,pilotMeta,pilotTom,metaPayoffs};
}

export function assignRevisedCosts(rows:readonly {episode:FrozenEpisode;teammate:ReferencePosition;initial_correct:boolean}[],
  seed=revisedSeed):SendCost[]{
  const variables=rows.map(({episode,teammate,initial_correct})=>[
    'initial:'+initial_correct,'position:'+teammate,'category:'+episode.word_pair.category,
    'model:'+episode.players[teammate].model,'role:'+episode.players[teammate].role,'D:'+episode.ground_truth,
  ]);
  const expected=new Map<string,number>();
  for(const values of variables)for(const value of values)for(const cost of costs){
    const key=cost+':'+value;
    expected.set(key,(expected.get(key)??0)+1/costs.length);
  }
  return balance(rows.length,costs,(i,cost)=>variables[i].map(value=>cost+':'+value),seed+'-costs',expected);
}
