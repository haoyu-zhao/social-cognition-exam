import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFileSync,writeFileSync,existsSync,mkdirSync,renameSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {fieldPrompt,fieldAction,type FieldEvent,type FieldStage,type Access,type Recording} from '../src/delivery/natural/protocol';
import {type FieldBank,type FieldGame,type Choices,type Message,type Player} from '../src/delivery/natural/world';
const dir='public/data/delivery-field-dev-v1/',bank:FieldBank=JSON.parse(readFileSync(dir+'bank.json','utf8'));
const model='codex:gpt-6.2-sol',cache='.tools/field-development-v1';mkdirSync(cache,{recursive:true});
const child=spawn(process.execPath,['--import','tsx','experiments/cognitive_utility/provider.ts'],{stdio:['pipe','pipe','inherit']});
type Receipt={response:string;response_model:string;provider:string;usage:unknown;latency_ms:number;error?:string};
let serial=0;
const waiting=new Map<number,{resolve:(v:Receipt)=>void;reject:(e:Error)=>void}>();
createInterface({input:child.stdout}).on('line',line=>{const m=JSON.parse(line),p=waiting.get(m.seq);if(!p)return;waiting.delete(m.seq);
 if(m.error||m.result.error)p.reject(Error(m.error||m.result.error));else p.resolve(m.result);});
child.on('exit',()=>{for(const p of waiting.values())p.reject(Error('Provider closed'));waiting.clear();});
async function game(g:FieldGame):Promise<Recording>{
 const events:FieldEvent[]=[],choices:Choices={},history:Message[]=[],players:Player[]=['A','B','C','D'];
 async function act(player:Player,stage:FieldStage,key:string,chat:Message[]=[],round=0,access:Access='own'){
  const req=fieldPrompt(g,player,stage,choices,chat,round,access),hash=createHash('sha256').update(JSON.stringify({req,model})).digest('hex'),file=cache+'/'+hash+'.json';
  let e:FieldEvent;
  if(existsSync(file))e=JSON.parse(readFileSync(file,'utf8'));
  else{const r=await new Promise<Receipt>((resolve,reject)=>{const seq=++serial;waiting.set(seq,{resolve,reject});child.stdin.write(JSON.stringify({seq,model,...req})+'\n');});
   fieldAction(g,player,stage,r.response);e={player,stage,key,request:req,raw:r.response,model:r.response_model,provider:r.provider,usage:r.usage,latency_ms:r.latency_ms};
   writeFileSync(file+'.tmp',JSON.stringify(e));renameSync(file+'.tmp',file);
  }
  events.push(e);return fieldAction(g,player,stage,e.raw);
 }
 for(const p of players)Object.assign(choices,await act(p,'initial',p+'-lock'));
 const probe=await act('D','initial','public-observation-probe',[],0,'public-probe') as Choices;
 const alone=await act('D','allocate','alone') as string[];
 const evidence=await act('D','allocate','reports-only',[],0,'reports-only') as string[];
 for(const round of [1,2])for(const p of players){const text=await act(p,'message',p+'-radio-'+round,history,round) as string;history.push({player:p,round,text});}
 const interactive=await act('D','allocate','interactive',history) as string[];
 return {id:g.id,choices,probe,alone,evidence,history,interactive,events};
}
try{
 const completed=await Promise.allSettled(bank.games.slice(0,2).map(game));
 const records=completed.map(x=>{if(x.status==='rejected')throw x.reason;return x.value;});
 const out={version:bank.version,model,reasoning:'high',sample:'first two development games',records},file=dir+'recordings.json';
 if(existsSync(file))assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),out);else writeFileSync(file,JSON.stringify(out,null,2)+'\n');
 console.log('Recorded',records.map(x=>x.id));
}finally{child.stdin.end();}
