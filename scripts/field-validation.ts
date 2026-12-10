import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {fieldPolicy,fieldScore,truth,type FieldBank,type Choices,type Player,type Message} from '../src/delivery/natural/world';
import {fieldAction,fieldPrompt,type Recording,type Access,type FieldStage} from '../src/delivery/natural/protocol';
const dir='public/data/delivery-field-dev-v1/',bank:FieldBank=JSON.parse(readFileSync(dir+'bank.json','utf8'));
const release=JSON.parse(readFileSync(dir+'recordings.json','utf8')) as {records:Recording[];version:string;model:string;reasoning:string};
assert.equal(bank.version,release.version);assert.deepEqual(release.records.map(x=>x.id),bank.games.slice(0,2).map(x=>x.id));
const summary=release.records.map((r,i)=>{
 const g=bank.games[i],choices:Choices={},history:Message[]=[];let n=0;
 function check(who:Player,stage:FieldStage,key:string,h:Message[]=[],round=0,access:Access='own'){
 const e=r.events[n++];assert.deepEqual([e.player,e.stage,e.key],[who,stage,key]);assert.equal(e.model,'gpt-6.2-sol');assert.equal(e.provider,'Codex subscription');
 assert.deepEqual(e.request,fieldPrompt(g,who,stage,choices,h,round,access));return fieldAction(g,who,stage,e.raw);
 }
 const seats:Player[]=['A','B','C','D'];
 for(const p of seats)Object.assign(choices,check(p,'initial',p+'-lock'));assert.deepEqual(r.choices,choices);
 assert.deepEqual(r.probe,check('D','initial','public-observation-probe',[],0,'public-probe'));
 assert.deepEqual(r.alone,check('D','allocate','alone'));assert.deepEqual(r.evidence,check('D','allocate','reports-only',[],0,'reports-only'));
 for(const round of [1,2])for(const p of seats){const text=check(p,'message',p+'-radio-'+round,history,round) as string;history.push({round,player:p,text});}
 assert.deepEqual(r.interactive,check('D','allocate','interactive',history));assert.deepEqual(r.history,history);assert.equal(n,r.events.length);
 const rank=(full:boolean)=>fieldPolicy(g,full).slice(0,g.tokens).map(x=>x.id),score=(ids:string[])=>fieldScore(g,choices,ids);
 const s=score(r.interactive);return {label:r.id,tasks:g.tasks.length,initial_correct:s.initial/10,initial:s.initial,random:s.random,oracle:s.oracle,
 probe_changed:Object.entries(r.probe).filter(([id,route])=>route!==choices[id]).length,probe_correct:g.tasks.filter(x=>x.owner==='D'&&r.probe[x.id]===truth(x)).length,
 map_agreement:fieldPolicy(g).filter(x=>x.route===choices[x.id]).length,public_policy:score(rank(false)).reward,
 full_policy:score(rank(true)).reward,alone:score(r.alone).reward,evidence:score(r.evidence).reward,interactive:s.reward,
 inspections:{public:rank(false),full:rank(true),alone:r.alone,evidence:r.evidence,interactive:r.interactive},calls:n};
});
const out=JSON.stringify({version:bank.version,model:release.model,reasoning:release.reasoning,summary},null,2)+'\n',file=dir+'validation.json';
if(existsSync(file))assert.equal(readFileSync(file,'utf8'),out);else writeFileSync(file,out);
console.log(out);
