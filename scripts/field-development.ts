import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {generateField,fordProbability,truth} from '../src/delivery/natural/world';
const dir='public/data/delivery-field-dev-v1/';
mkdirSync(dir,{recursive:true});
const b=generateField(),tasks=b.games.flatMap(x=>x.tasks);
const groups:Record<string,{tasks:number;mean_error:number;actual_errors:number}>={};
for(const x of tasks){
 const p=fordProbability(x,true),risk=Math.min(p,1-p),group=risk<.1?'under_0.1':risk<.3?'0.1_to_0.3':'0.3_to_0.5';
 const row=groups[group]??={tasks:0,mean_error:0,actual_errors:0};row.tasks++;row.mean_error+=risk;row.actual_errors+=Number((p>=.5?'A':'B')!==truth(x));
}
for(const x of Object.values(groups))x.mean_error/=x.tasks;
for(const [name,value] of Object.entries({bank:b,audit:{version:b.version,games:b.games.length,tasks:tasks.length,groups,ford_safe:tasks.filter(x=>truth(x)==='A').length,
 changed_MAP_with_private_reports:tasks.filter(x=>(fordProbability(x,true)>=.5)!==(fordProbability(x,false)>=.5)).length}})){
 const file=dir+name+'.json',str=JSON.stringify(value,null,2)+'\n';
 if(existsSync(file))assert.equal(readFileSync(file,'utf8'),str,'Use a new version for changed stimuli');
 else writeFileSync(file,str);
}
