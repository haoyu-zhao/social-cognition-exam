// Development-only runner. The fixed prefix is chosen before viewing actions or correlations.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync,openSync,closeSync,unlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {players,version,type Bank,type Choices,type Message,type Player} from '../src/delivery/game';
import {aggregate,evaluate} from '../src/delivery/metrics';
import {prompt,readAction,type Stage} from '../src/delivery/protocol';
const dir='public/data/delivery-v1/',raw=readFileSync(dir+'development.json','utf8'),bank:Bank=JSON.parse(raw);
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
assert.equal(sha(raw),JSON.parse(readFileSync(dir+'manifest.json','utf8')).sha256['development.json']);
const seats=Object.fromEntries(players.map(p=>[p,process.env['DELIVERY_MODEL_'+p]??'codex:gpt-6.2-sol'])) as Record<Player,string>;
const limit=Number(process.env.DELIVERY_MESSAGE_LIMIT??480);
assert(Number.isInteger(limit)&&limit>=80&&limit<=2000);
const gameCount=Number(process.env.DELIVERY_DEV_GAMES??3);
assert(Number.isInteger(gameCount)&&gameCount>=1&&gameCount<=bank.games.length);
if(process.argv.includes('--publish'))assert.equal(gameCount,3,'The public pilot uses the first three games');
const schedule=bank.games.slice(0,gameCount),spec={version,bank:sha(raw),seats,limit,ids:schedule.map(g=>g.game_id)};
const work='.tools/delivery-pilot/'+sha(JSON.stringify(spec)).slice(0,16);
mkdirSync(work,{recursive:true});
const lock=work+'/running.lock';const fd=openSync(lock,'wx');closeSync(fd);
const child=spawn(process.execPath,['--import','tsx','experiments/cognitive_utility/provider.ts'],{stdio:['pipe','pipe','inherit']});
type Receipt={response?:string;error?:string;provider?:string;response_model?:string;latency_ms?:number;usage?:Record<string,number>;settings?:unknown;backend?:string};
let seq=0;
const pending=new Map<number,{resolve:(v:Receipt)=>void;reject:(e:Error)=>void}>();
createInterface({input:child.stdout}).on('line',line=>{const m=JSON.parse(line);const req=pending.get(m.seq);if(!req)return;pending.delete(m.seq);if(m.error)req.reject(Error(m.error));else req.resolve(m.result);});
child.on('exit',code=>{for(const p of pending.values())p.reject(Error('Model transport stopped: '+code));pending.clear();});
function request(data:Record<string,unknown>):Promise<Receipt>{
  return new Promise((resolve,reject)=>{const n=++seq;pending.set(n,{resolve,reject});child.stdin.write(JSON.stringify({...data,seq:n})+'\n');});
}
function write(path:string,value:unknown){writeFileSync(path+'.tmp',JSON.stringify(value,null,2)+'\n');renameSync(path+'.tmp',path);}
async function main(){
  const configs:Record<string,unknown>={};
  for(const model of new Set(Object.values(seats))){
    const meta=await request({model});configs[model]={settings:meta.settings,backend:meta.backend};}
  const runGame=async(g:Bank['games'][number])=>{
    const choices:Choices={},history:Message[]=[],notes:string[]=[];
    const events:Record<string,unknown>[]=[];
    async function act(p:Player,stage:Stage,key:string,chat:Message[]=[],round=0,privateNotes:string[]=[]){
      const req=prompt(g,p,stage,choices,chat,limit,round,privateNotes),model=seats[p],input={model,...req};
      const signature=sha(JSON.stringify({input,configuration:configs[model]})),file=work+'/'+g.game_id+'-'+key+'.json';
      let rec:Record<string,unknown>;
      if(existsSync(file)){rec=JSON.parse(readFileSync(file,'utf8'));assert.equal(rec.signature,signature,'Changed prompt or configuration');}
      else{
        const attempt=await request(input);if(attempt.error)throw Error(attempt.error);assert(typeof attempt.response==='string');
        const action=readAction(g,p,stage,attempt.response,limit);
        rec={key,player:p,stage,signature,request:input,action,raw_arguments:attempt.response,provider:attempt.provider,resolved_model:attempt.response_model,
          usage:attempt.usage,latency_ms:attempt.latency_ms};write(file,rec);
      }
      // Revalidate cached responses and require the same semantic action.
      const action=readAction(g,p,stage,String(rec.raw_arguments),limit);assert.deepEqual(rec.action,action);
      events.push(rec);return action;
    }
    for(const p of players)Object.assign(choices,await act(p,'initial',p+'-initial'));
    for(const round of [1,2])notes.push(await act('D','planning','planning-'+round,[],round,notes) as string);
    const alone=await act('D','allocation','noninteractive',[],0,notes) as string[];
    for(const round of [1,2])for(const p of players){
      const text=await act(p,'message',p+'-round-'+round,history,round) as string;
      history.push({player:p,round,text});
    }
    const interactive=await act('D','allocation','interactive',history) as string[];
    const row={game_id:g.game_id,choices,history,noninteractive:alone,interactive,metrics:evaluate(g,choices,history,interactive,alone),events};
    write(work+'/'+g.game_id+'.json',row);console.log(g.game_id,'validated');return row;
  };
  // Finish or checkpoint each started game before closing the shared transport.
  const records=[];
  for(let i=0;i<schedule.length;i+=3){
    const batch=await Promise.allSettled(schedule.slice(i,i+3).map(runGame));
    for(const result of batch){if(result.status==='rejected')throw result.reason;records.push(result.value);}
  }
  const release={...spec,kind:'development pilot',configs,records,summary:aggregate(records.map(r=>r.metrics))};
  write(work+'/pilot.json',release);
  if(process.argv.includes('--publish')){
    if(existsSync(dir+'pilot.json'))assert.deepEqual(JSON.parse(readFileSync(dir+'pilot.json','utf8')),release,'Publish a new version for a different pilot');
    else write(dir+'pilot.json',release);
  }
}
try{await main();}finally{child.stdin.end();unlinkSync(lock);}
