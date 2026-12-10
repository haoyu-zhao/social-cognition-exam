import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {generate} from '../src/delivery/game';
import {audit} from '../src/delivery/metrics';
const path='public/data/delivery-v1/';
mkdirSync(path,{recursive:true});
const hashes:Record<string,string>={};
for(const split of ['development','formal-candidate'] as const){
  const bank=generate(split);
  for(const [file,value] of [[split+'.json',bank],[split+'-audit.json',audit(bank)]] as const){
    const text=JSON.stringify(value)+'\n';
    if(existsSync(path+file)&&readFileSync(path+file,'utf8')!==text)throw Error('Versioned file differs: '+file);
    writeFileSync(path+file,text);hashes[file]=createHash('sha256').update(text).digest('hex');
  }
}
writeFileSync(path+'manifest.json',JSON.stringify({version:'collaborative-delivery-v1',candidate_status:'awaiting pilot review and formal approval',sha256:hashes},null,2)+'\n');
