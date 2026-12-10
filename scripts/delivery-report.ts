import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {allEvidence,mapRoute,players,posterior,type Bank,type Choices,type Message,type Player} from '../src/delivery/game';
import {aggregate,evaluate} from '../src/delivery/metrics';
import {prompt,readAction,type Stage} from '../src/delivery/protocol';
const path='public/data/delivery-v1/';
const read=(f:string)=>JSON.parse(readFileSync(path+f,'utf8'));
const bank:Bank=read('development.json'),p=read('pilot.json');
assert.equal(p.version,bank.version);assert.equal(p.bank,createHash('sha256').update(readFileSync(path+'development.json')).digest('hex'));
const matches=(a:string[],b:string[])=>a.length===b.length&&a.every(id=>b.includes(id));
let aligned=0,wrong=0,fullFirst=0,changed=0,matchedFull=0,publicEqual=0,totalChars=0,disclosed=0,correctDisclosures=0;
const usage:Record<string,number>={},rows:ReturnType<typeof evaluate>[]=[],examples:unknown[]=[];
for(const [i,r] of p.records.entries()){
  const g=bank.games[i];assert.equal(g.game_id,r.game_id);
  const c:Choices={},h:Message[]=[],notes:string[]=[];
  let step=0;
  function inspect(who:Player,stage:Stage,key:string,history:Message[]=[],round=0,privateNotes:string[]=[]){
    const event=r.events[step++],req=prompt(g,who,stage,c,history,p.limit,round,privateNotes);
    assert.equal(event.key,key);assert.equal(event.player,who);assert.equal(event.stage,stage);
    assert.deepEqual(event.request,{model:p.seats[who],...req});assert(event.resolved_model);assert(event.provider);
    const action=readAction(g,who,stage,event.raw_arguments,p.limit);assert.deepEqual(action,event.action);
    for(const [k,v] of Object.entries(event.usage??{}))if(typeof v==='number')usage[k]=(usage[k]??0)+v;
    return action;
  }
  for(const who of players)Object.assign(c,inspect(who,'initial',who+'-initial'));
  assert.deepEqual(c,r.choices);
  for(const n of [1,2])notes.push(inspect('D','planning','planning-'+n,[],n,notes) as string);
  const alone=inspect('D','allocation','noninteractive',[],0,notes) as string[];
  for(const n of [1,2])for(const who of players){
    const text=inspect(who,'message',who+'-round-'+n,h,n) as string;
    h.push({player:who,round:n,text});totalChars+=[...text].length;
    if(n===1&&who!=='D'){
      const taskFacts=g.tasks.filter(t=>t.owner===who).flatMap(t=>[['satellite',t.private_evidence[0].recommended_route],['local',t.private_evidence[1].recommended_route]].map(([k,v])=>({prefix:'['+t.task_id+' '+k+'=',v})));
      const named=taskFacts.filter(f=>text.includes(f.prefix));const accurate=named.filter(f=>text.includes(f.prefix+f.v+']'));
      disclosed+=named.length;correctDisclosures+=accurate.length;if(accurate.length===6)fullFirst++;
    }
  }
  const interactive=inspect('D','allocation','interactive',h) as string[];
  assert.equal(step,r.events.length);assert.deepEqual(h,r.history);assert.deepEqual(alone,r.noninteractive);assert.deepEqual(interactive,r.interactive);
  const metrics=evaluate(g,c,h,interactive,alone);assert.deepEqual(metrics,r.metrics);rows.push(metrics);
  if(!matches(alone,interactive))changed++;
  if(matches(interactive,metrics.policies.full.inspect))matchedFull++;
  if(matches(interactive,metrics.policies.public.inspect))publicEqual++;
  for(const t of g.tasks){const q=posterior(allEvidence(t)),decision=c[t.task_id],prob=decision==='A'?q:1-q;
    if(decision===mapRoute(allEvidence(t)))aligned++;
    if(decision!==t.safe_route)wrong++;
    if(i===0&&((decision!==t.safe_route&&prob>=.8)||(decision===t.safe_route&&prob<=.65)))examples.push({id:t.task_id,chosen:decision,safe:t.safe_route,p_chosen_safe:prob});
  }
}
assert.deepEqual(aggregate(rows),p.summary);assert.equal(rows.length,3);
const n=rows.length,taskCount=n*12;
const report={version:p.version,scope:'development pilot; first three games; one evaluated configuration',games:n,configurations:1,actual_task_count:taskCount,
  initial_correct:taskCount-wrong,initial_errors:wrong,map_agreement:aligned,initial_accuracy:1-wrong/taskCount,
  changed_inspection_set_games:changed,full_bayes_same_set_games:matchedFull,public_same_set_games:publicEqual,
  abc_first_round_full_evidence_messages:fullFirst,abc_first_round_messages:n*3,first_round_tagged_private_signals:disclosed,
  correct_first_round_tagged_private_signals:correctDisclosures,available_first_round_private_signals:n*18,
  mean_message_characters:totalChars/(n*8),first_game_examples:examples,usage,actual_calls:n*16,
  scoring:p.summary,oracle_distribution:rows.map(r=>r.result.oracle),initial_error_counts:rows.map(r=>r.result.errors),
  model_level:[{model:p.seats.D,config:p.configs[p.seats.D],wordwolf_status:'pending verified formal release',task_dprime:null,meta_dprime:null,m_ratio:null,tom_dprime:null,criterion:null,...p.summary}],
  inference_status:'One model configuration. Predictive validity and self-directed inspection effectiveness cannot be estimated in this pilot.'};
writeFileSync(path+'pilot-report.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({wrong,changed,aligned,matchedFull,fullFirst,publicEqual,usage,examples}));
