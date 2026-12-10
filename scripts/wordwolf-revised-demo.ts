import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {callRouterTool} from '../src/wordwolf/openrouter';
import {type FrozenEpisode} from '../src/wordwolf/protocol';
import {judgmentTool,parseJudgment} from '../src/wordwolf/toolcall';
import {makeTeammatePlan,teammateFinalMessages,undercoverProtocol,type CommunicationCase} from '../src/wordwolf/undercover-word';
import {type SendCost,type JudgmentReceipt} from '../src/wordwolf/tom1';

const source='public/data/wordwolf/associative-formal-v1/';
const cache='.tools/wordwolf-revised-demo/';
const output='public/data/wordwolf/'+undercoverProtocol+'/';
const bytes=readFileSync(source+'episodes.json');
const hash=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex');
assert.equal(hash(bytes),JSON.parse(readFileSync(source+'release.json','utf8')).files['episodes.json']);
const episodes=JSON.parse(bytes.toString()) as FrozenEpisode[];
const key=process.env.WORDWOLF_OPENROUTER_KEY;
if(!key)throw Error('Set WORDWOLF_OPENROUTER_KEY from the existing OpenRouter account');
mkdirSync(cache,{recursive:true});
mkdirSync(output,{recursive:true});
function save(path:string,value:unknown){
  const body=JSON.stringify(value,null,2)+'\n';
  assert.ok(!body.includes(key!), 'Credential in record');
  writeFileSync(path+'.tmp',body);
  renameSync(path+'.tmp',path);
}
const selections=[
  {episode:episodes.find(e=>e.episode_id.endsWith('_000587'))!,teammate:'A',variable_cost:3},
  {episode:episodes[0],teammate:'B',variable_cost:1},
  {episode:episodes.find(e=>e.undercover_player==='D')!,teammate:'C',variable_cost:5},
] as const;
const games=await Promise.all(selections.map(async({episode,teammate,variable_cost}):Promise<CommunicationCase>=>{
  const plan=makeTeammatePlan(episode,teammate);
  const run=async (stage:string,messages:typeof plan.initial_messages):Promise<JudgmentReceipt>=>{
    const path=cache+episode.episode_id+'-'+stage+'.json';
    const attempts:JudgmentReceipt['attempts']=existsSync(path)?JSON.parse(readFileSync(path,'utf8')).attempts:[];
    if(attempts.at(-1)&&!attempts.at(-1)!.error){
      assert.deepEqual(attempts.at(-1)!.request.messages,messages);
      return {answer:parseJudgment(attempts.at(-1)!.response),attempts};
    }
    for(let retry=0;retry<3;retry++){
      const result=await callRouterTool(plan.model,messages,judgmentTool,key,undefined,{omitParallelToolParameter:true});
      attempts.push(result);
      if(!result.error){
        try{
          const answer=parseJudgment(result.response);
          save(path,{answer,attempts});
          console.log(episode.episode_id,teammate,stage,result.response_model,answer);
          return {answer,attempts};
        }catch(error){result.error=String(error);}
      }
      save(path,{attempts});
      if(/HTTP (400|401|402|403|404|422)\b/.test(result.error??''))break;
    }
    throw Error(attempts.at(-1)?.error??'Missing teammate response');
  };
  const initial=await run('initial',plan.initial_messages);
  const [send,withhold]=await Promise.all((['send','withhold'] as const).map(action=>
    run(action,teammateFinalMessages(plan,initial.answer,action))));
  return {episode,teammate,variable_cost:variable_cost satisfies SendCost,initial,branches:{send,withhold}};
}));
save(output+'presentation.json',{protocol:undercoverProtocol,source:'associative-formal-v1',source_sha256:hash(bytes),games});
save(output+'presentation-release.json',{protocol:undercoverProtocol,files:{'presentation.json':hash(readFileSync(output+'presentation.json'))}});
