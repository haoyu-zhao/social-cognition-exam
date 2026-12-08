import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {prng,shuffle} from '../../src/core/protocol';
import {assignCandidate,type CandidateAssignment} from '../../src/wordwolf/candidate';
import {fixedPayoff,hiddenPlayers,referencePositions,type FrozenEpisode,type PlannedEpisode} from '../../src/wordwolf/protocol';

export const version='wordwolf-associative-strong-reference-v1';
export const dataRoot='public/data/wordwolf';
export const output=dataRoot+'/'+version;
export const baselineFolder='associative-formal-v1';
export const models=['deepseek/deepseek-v4-pro-0813','claude-fable-5-2','gpt-6.2-astra'] as const;
export const targetIds=['deepseek/deepseek-v4.1-flash-1017','tencent/hy4-flash','gpt-6.2-sol'] as const;
export const permutations=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]] as const;
export const read=<T,>(path:string):T=>JSON.parse(readFileSync(path,'utf8'));
export const hash=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');

export function archive<T>(folder:string,name:string) {
  const dir=dataRoot+'/'+folder;
  const checksum=read<{files:Record<string,string>}>(dir+'/release.json').files[name];
  assert.equal(hash(dir+'/'+name),checksum,folder+'/'+name);
  return {value:read<T>(dir+'/'+name),sha256:checksum};
}

export function makePlan(){
  const plans=archive<{assignments:CandidateAssignment[];reference_prompt:string;fixed_payoff:typeof fixedPayoff}>(baselineFolder,'plan.json');
  const baseline=archive<FrozenEpisode[]>(baselineFolder,'episodes.json');
  const episodes=new Map(baseline.value.map(e=>[e.episode_id,e]));
  assert.equal(episodes.size,600);
  assert.equal(new Set(baseline.value.map(e=>e.word_pair.pair_id)).size,600);
  assert.equal(new Set(plans.value.assignments.map(a=>a.episode_id)).size,600);
  assert.equal(plans.value.assignments.length,600);
  assert.deepEqual(plans.value.fixed_payoff,fixedPayoff);
  const prompt=readFileSync('configs/wordwolf-reference-associative-v1.txt','utf8').trimEnd();
  assert.equal(prompt,plans.value.reference_prompt);
  const random=prng(version);
  const rows=plans.value.assignments.map(assignment=>{
    const episode=episodes.get(assignment.episode_id)!;
    assert.deepEqual(assignment,assignCandidate(episode,assignment.candidate_player));
    for(const turn of episode.reference_turns)for(const call of turn.attempts)assert.equal(call.request.messages[0].content,prompt);
    return {assignment,episode};
  });
  const strata=[...referencePositions,'D'].map(position=>rows.filter(r=>r.episode.undercover_player===position));
  const permutationById=new Map<string,number>();
  const counts=new Map<string,number[]>();
  const balanceKeys=({assignment:a,episode:e}:typeof rows[number])=>[
    'candidate/'+a.candidate_player,'category/'+e.word_pair.category,
    'position-candidate/'+e.undercover_player+'/'+a.candidate_player,
    'position-category/'+e.undercover_player+'/'+e.word_pair.category,
  ];
  function add(keys:string[],p:number,delta:number){
    for(const k of keys){
      if(!counts.has(k))counts.set(k,Array<number>(6).fill(0));
      counts.get(k)![p]+=delta;
    }
  }
  // Swaps within an undercover position preserve the exact 25-per-permutation quota.
  // Squared counts minimize imbalance in candidate, category and their position strata.
  const indexed=strata.map(stratum=>{
    assert.equal(stratum.length,150);
    return shuffle(stratum,random).map((row,i)=>{
      const keys=balanceKeys(row), permutation=i%6;
      add(keys,permutation,1);
      return {id:row.episode.episode_id,keys,permutation};
    });
  });
  const swapDelta=(keys:string[],from:number,to:number)=>keys.reduce((sum,key)=>{
    const bucket=counts.get(key)!;
    return sum+2*(bucket[to]-bucket[from]+1);
  },0);
  for(let i=0;i<100_000;i++){
    const group=indexed[i%indexed.length];
    const a=group[Math.floor(random()*group.length)],b=group[Math.floor(random()*group.length)];
    const pa=a.permutation,pb=b.permutation;
    if(pa===pb)continue;
    const ka=a.keys.filter(k=>!b.keys.includes(k)),kb=b.keys.filter(k=>!a.keys.includes(k));
    if(swapDelta(ka,pa,pb)+swapDelta(kb,pb,pa)>0)continue;
    add(ka,pa,-1); add(ka,pb,1);
    add(kb,pb,-1); add(kb,pa,1);
    a.permutation=pb; b.permutation=pa;
  }
  for(const group of indexed)for(const row of group)permutationById.set(row.id,row.permutation);
  const assignments=rows.map(({assignment,episode:e})=>{
    const permutation=permutationById.get(e.episode_id)!;
    const plan:PlannedEpisode={episode_id:e.episode_id,dataset_version:version,split:e.split,word_pair:e.word_pair,
      undercover_player:e.undercover_player,majority_index:e.civilian_word===e.word_pair.word_a?0:1,
      models:Object.fromEntries(referencePositions.map((p,i)=>[p,models[permutations[permutation][i]]])) as PlannedEpisode['models']};
    for(const [position,player] of Object.entries(hiddenPlayers(plan)) as [keyof FrozenEpisode['players'],FrozenEpisode['players']['A']][]){
      assert.equal(player.role,e.players[position].role);
      assert.equal(player.private_word,e.players[position].private_word);
    }
    assert.deepEqual(e.speaking_order,referencePositions);
    return {...assignment,permutation,plan};
  });
  const byPermutation=permutations.map((_,i)=>assignments.filter(a=>a.permutation===i));
  for(const group of byPermutation){
    assert.equal(group.length,100);
    for(const p of ['A','B','C','D'])assert.equal(group.filter(a=>a.plan.undercover_player===p).length,25);
  }
  for(const model of models){
    for(const p of referencePositions)assert.equal(assignments.filter(a=>a.plan.models[p]===model).length,200);
    assert.equal(assignments.filter(({plan:p})=>p.undercover_player!=='D'&&p.models[p.undercover_player]===model).length,150);
  }
  return {version,source:baselineFolder,source_hashes:{'plan.json':plans.sha256,'episodes.json':baseline.sha256},
    reference_prompt:prompt,fixed_payoff:fixedPayoff,models,permutations,
    balance:{episodes_per_permutation:byPermutation.map(group=>group.length),
      counts_by_permutation:Object.fromEntries([...counts].sort(([a],[b])=>a.localeCompare(b)))},assignments};
}
