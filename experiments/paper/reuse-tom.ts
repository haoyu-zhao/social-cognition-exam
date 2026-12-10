import {readFileSync,existsSync,writeFileSync,mkdirSync,renameSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {makeTeammatePlan,teammateFinalMessages,type CommunicationCase} from '../../src/wordwolf/undercover-word';
import {parseJudgment} from '../../src/wordwolf/toolcall';
const work='.tools/wordwolf-revised-v1/',dir='public/data/wordwolf/wordwolf-undercover-word-v1/';
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const bytes=readFileSync(dir+'presentation.json'),archive=JSON.parse(bytes.toString());
assert.equal(createHash('sha256').update(bytes).digest('hex'),read(dir+'presentation-release.json').files['presentation.json']);
const design=read(work+'plan.json');assert.equal(archive.source_sha256,design.source_sha256);
for(const g of archive.games as CommunicationCase[]){
 const id=g.episode.episode_id,slot=design.schedule.find((s:{episode_id:string})=>s.episode_id===id);
 if(slot.teammate!==g.teammate)continue;
 const p=makeTeammatePlan(g.episode,g.teammate);
 for(const k of ['initial','send','withhold'] as const){
 const r=k==='initial'?g.initial:g.branches[k],accepted=r.attempts.at(-1)!;
 assert.deepEqual(accepted.request.messages,k==='initial'?p.initial_messages:teammateFinalMessages(p,g.initial.answer,k));
 assert.deepEqual(accepted.requested,p.model);assert.equal(parseJudgment(accepted.response),r.answer);
 const path=work+'teammate/'+id+'/'+k+'.json',saved={value:r.answer,attempts:r.attempts};
 if(existsSync(path)&&JSON.stringify(read(path))!==JSON.stringify(saved)){
 if(existsSync(work+'formal/wordwolf-undercover-word-v1/games.json'))throw Error('Dataset already frozen');
 const backup='.tools/paper-final/before-archival-reuse/';mkdirSync(backup,{recursive:true});renameSync(path,backup+id+'-'+k+'.json');
 }
 mkdirSync(work+'teammate/'+id,{recursive:true});writeFileSync(path,JSON.stringify(saved,null,2)+'\n');
 }console.log('Verified and reused three original recipient stages for',id);
}
