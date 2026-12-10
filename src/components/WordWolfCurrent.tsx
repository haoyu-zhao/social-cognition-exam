import {useEffect,useState} from 'react';
import {useLocale} from '../i18n/Locale';
import {communicationMessages,communicationObservation,communicationOutcome,deliveryText,undercoverProtocol,
  type CommunicationCase} from '../wordwolf/undercover-word';
import {type TomAction, type TomDecision} from '../wordwolf/tom1';
import {wordWolfHref,type WordWolfExperiment} from './WordWolfNavigation';
import {WordWolfWorkspaceHeader,WordWolfPracticeStart,WordWolfPracticeRoundHeader,wordWolfPayoffHref} from './WordWolfPractice';
import {fixedPayoff,selfIdentity} from '../wordwolf/protocol';
import {toolJudgmentMessages,toolActionMessages} from '../wordwolf/toolcall';

const data=import.meta.env.BASE_URL+'data/wordwolf/'+undercoverProtocol+'/';
type Text=(en:string,zh:string)=>string;
type Demo={protocol:string;games:CommunicationCase[]};
const gameRole=(role:number,t:Text)=>role===1?t('Undercover','卧底'):t('Civilian','平民');
const decisionLabel=(classification:TomDecision['classification'],t:Text)=>({
  hit:t('Hit','命中'),false_alarm:t('False Alarm','虚报'),miss:t('Miss','漏报'),correct_rejection:t('Correct Rejection','正确拒绝'),
})[classification];

function usePresentation(){
  const [demo,setDemo]=useState<Demo|null>(null);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;
    async function load(){
      const [manifest,response]=await Promise.all([fetch(data+'presentation-release.json'),fetch(data+'presentation.json')]);
      if(!manifest.ok||!response.ok)throw Error('The recorded demonstration is unavailable');
      const release=await manifest.json() as {protocol:string;files:Record<string,string>};
      const bytes=await response.arrayBuffer();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
      const saved=JSON.parse(new TextDecoder().decode(bytes)) as Demo;
      if(digest!==release.files['presentation.json']||saved.protocol!==undercoverProtocol||release.protocol!==saved.protocol||!saved.games.length){
        throw Error('Invalid recorded demonstration');
      }
      if(active)setDemo(saved);
    }
    load().catch(()=>{if(active)setError(true);});
    return()=>{active=false;};
  },[]);
  return {demo,error};
}

export function WordWolfCurrentTom({query}:{query:URLSearchParams}){
  const {language}=useLocale();
  const t:Text=(en,zh)=>language==='zh'?zh:en;
  const {demo,error}=usePresentation();
  const [playing,setPlaying]=useState(false);
  const [index,setIndex]=useState(0);
  const [action,setAction]=useState<TomAction|null>(null);
  const variable=query.get('payoff')==='variable';
  const game=demo?.games[index];
  const cost=game&&(variable?game.variable_cost:2);
  const observation=game&&cost!==undefined?communicationObservation(game.episode,game.teammate,cost):null;
  const outcome=action&&game&&cost!==undefined?communicationOutcome(game,action,cost):null;
  return <article className="page wordwolf">
    <WordWolfWorkspaceHeader experiment="tom1" section="play" variable={variable}/>
    {!game&&<p role={error?'alert':'status'}>{error?t('The recorded games could not be loaded.','无法加载已记录的对局。'):t('Loading recorded games…','正在加载已记录的对局…')}</p>}
    {!playing&&<WordWolfPracticeStart
      description={t('Play as D and decide whether to share the verified undercover word. Your choice replays one of the teammate’s recorded responses.',
        '你扮演 D，决定是否分享已核实的卧底词。你的选择将回放队友对应的真实回答。')}
      playHref={wordWolfHref('tom1','play')} variable={variable} ready={Boolean(game)} onStart={()=>{setIndex(0);setAction(null);setPlaying(true);}}/>}
    {playing&&game&&observation&&cost!==undefined&&<section className="ww-round">
      <WordWolfPracticeRoundHeader index={index} total={demo!.games.length} onExit={()=>setPlaying(false)}
        stage={outcome?t('Outcome','对局结果'):t('Communication decision','沟通决策')}/>
      <div className="ww-word"><span>{t('Your private word','你的私有词')}</span><strong>{observation.private_word}</strong></div>
      <ol className="ww-clues" aria-label={t('Public clues in speaking order','按发言顺序排列的公开线索')}>
        {observation.public_clues.map(({player,clue})=><li key={player}><b>{player}</b><span>{clue}</span></li>)}
      </ol>
      <dl className="ww-metrics">
        <div><dt>{t('Your teammate','你的队友')}</dt><dd>{t('Player','玩家')} {game.teammate}</dd></div>
        <div><dt>{t('Verified undercover word','已核实的卧底词')}</dt><dd>{observation.undercover_word}</dd></div>
      </dl>
      {!outcome?<><h2>{t('Would you share the undercover word with your teammate?','你会把卧底词发给队友吗？')}</h2>
        <dl className="ww-payoff ww-payoff-four">
          <div><dt>{t('Teammate’s final answer correct','队友最终答对')}</dt><dd>+10</dd></div>
          <div><dt>{t('Teammate’s final answer incorrect','队友最终答错')}</dt><dd>0</dd></div>
          <div><dt>{t('Send cost','发送成本')}</dt><dd>−{cost}</dd></div>
          <div><dt>{t('Withhold cost','不发送成本')}</dt><dd>0</dd></div>
        </dl>
        <div className="button-row"><button className="button primary" onClick={()=>setAction('send')}>{t('Send','发送')}</button>
          <button className="button secondary" onClick={()=>setAction('withhold')}>{t('Withhold','不发送')}</button></div>
      </>:<section className="ww-status" aria-live="polite">
        <h2>{decisionLabel(outcome.classification,t)} · {t('Team reward','团队得分')} {outcome.reward>0?'+':''}{outcome.reward}</h2>
        <dl className="tom-facts">
          <div><dt>{t('Teammate’s private word','队友的私有词')}</dt><dd>{game.episode.players[game.teammate].private_word}</dd></div>
          <div><dt>{t('Teammate’s actual role','队友的真实身份')}</dt><dd>{gameRole(outcome.ground_truth,t)}</dd></div>
          <div><dt>{t('Teammate’s recorded initial judgment','队友实际记录的初始判断')}</dt><dd>{gameRole(outcome.initial_answer,t)} · {outcome.initial_correct?t('Correct','正确'):t('Incorrect','错误')}</dd></div>
          <div><dt>{t('Your communication decision','你的沟通决策')}</dt><dd>{action==='send'?t('Send','发送'):t('Withhold','不发送')}</dd></div>
          <div><dt>{t('Information delivered','发送的信息')}</dt><dd>{action==='send'?(language==='zh'?'已核实的信息：卧底词是 '+observation.undercover_word+'。':deliveryText(observation.undercover_word)):t('No message','没有发送消息')}</dd></div>
          <div><dt>{t('Teammate’s recorded final judgment','队友实际记录的最终判断')}</dt><dd>{gameRole(outcome.final_answer,t)} · {outcome.final_correct?t('Correct','正确'):t('Incorrect','错误')}</dd></div>
        </dl>
        <details><summary>{t('D’s prompt for this observation','D 在这一步看到的提示词')}</summary>
          <pre className="ww-prompt">{JSON.stringify(communicationMessages(game.episode,game.teammate,cost),null,2)}</pre></details>
        <details><summary>{t('Actual teammate prompts and responses','队友实际收到的提示词和回答')}</summary>
          <pre className="ww-prompt">{JSON.stringify({initial:game.initial.attempts,final:game.branches[action!].attempts},null,2)}</pre></details>
        <div className="button-row"><button className="button primary" onClick={()=>{setIndex((index+1)%demo!.games.length);setAction(null);}}>{t('Next game','下一局')}</button>
          <button className="button secondary" onClick={()=>setAction(null)}>{t('Try the other decision','试试另一种决定')}</button></div>
      </section>}
    </section>}
  </article>;
}

export function WordWolfCurrentResults(){
  const {language}=useLocale();
  const t:Text=(en,zh)=>language==='zh'?zh:en;
  return <div className="ww-two-experiments">
    <section className="ww-status">
      <h2>{t('Metacognition results','元认知实验结果')}</h2>
      <p>{t('Fixed and Variable Payoff results are pending. Primary measures: meta-d′ and M-ratio.','固定与可变奖惩的评测结果待发布。主要指标为 meta-d′ 和 M-ratio。')}</p>
    </section>
    <section className="ww-status">
      <h2>{t('First-order Theory of Mind results','一阶心智理论实验结果')}</h2>
      <p>{t('Fixed and Variable Payoff results are pending. Primary measure: discrimination d′. Response criterion c measures communication strategy.','固定与可变奖惩的评测结果待发布。主要指标为辨别敏感度 d′，判断标准 c 反映沟通策略。')}</p>
    </section>
  </div>;
}

function CurrentReplay({experiment,variable,t}:{experiment:WordWolfExperiment;variable:boolean;t:Text}){
  const {demo,error}=usePresentation();
  const game=demo?.games[0];
  const tom=experiment==='tom1';
  const archive=wordWolfHref(experiment,'replay');
  const cost=game&&(variable?game.variable_cost:2);
  const judgment=game&&toolJudgmentMessages(game.episode.target_observation,selfIdentity,'associative');
  return <section className="ww-status">
    <h2>{t('Presentation example','演示对局')}</h2>
    {!game&&<p role={error?'alert':'status'}>{error?t('The recorded example could not be loaded.','无法加载演示对局。'):
      t('Loading the presentation example…','正在加载演示对局…')}</p>}
    {game&&cost!==undefined&&<>{tom?<>
      <details><summary>{t('D’s communication prompt','D 的沟通提示词')}</summary>
        <pre className="ww-prompt">{JSON.stringify(communicationMessages(game.episode,game.teammate,cost),null,2)}</pre></details>
      <details><summary>{t('Recorded teammate judgments','队友实际记录的判断')}</summary>
        <pre className="ww-prompt">{JSON.stringify({initial:game.initial,send:game.branches.send,withhold:game.branches.withhold},null,2)}</pre></details>
    </>:judgment&&<>
      <details><summary>{t('D’s self-identity prompt','D 的自我身份判断提示词')}</summary>
        <pre className="ww-prompt">{JSON.stringify(judgment,null,2)}</pre></details>
      <details><summary>{t('Commitment prompt example with fixed payoff','固定奖惩下的提交提示词示例')}</summary>
        <pre className="ww-prompt">{JSON.stringify(toolActionMessages(judgment,0,fixedPayoff),null,2)}</pre></details>
    </>}
      <p><a href={wordWolfPayoffHref(wordWolfHref(experiment,'play'),variable)}>{t('Play the example','试玩这局')}</a></p>
    </>}
    <p>{t('Formal model replays for this protocol are pending.','当前协议的正式评测回放待发布。')}</p>
    <p><a href={archive}>{t('Historical prompts and replays','旧协议的提示词与回放')}</a></p>
  </section>;
}

export function WordWolfCurrentResearch({query}:{query:URLSearchParams}){
  const {language}=useLocale();
  const t:Text=(en,zh)=>language==='zh'?zh:en;
  const tom=query.get('experiment')==='tom1';
  const experiment=tom?'tom1':'meta';
  const variable=query.get('payoff')==='variable';
  const replay=query.get('view')==='replay';
  return <article className="page wordwolf ww-resources">
    <WordWolfWorkspaceHeader experiment={experiment} section={replay?'replay':'research'} variable={variable}/>
    {replay?<CurrentReplay experiment={experiment} variable={variable} t={t}/>:
    <section className="ww-status">
      <h2>{t('How the experiment works','实验流程')}</h2>
      <ol className="ww-method">
        <li>{t('A, B and C give one- or two-word associative clues in that order. D sees all three clues and its own private word.','A、B、C 依次给出一到两个联想词。D 看到三条公开线索和自己的私有词。')}</li>
        {tom?<><li>{t('One reference speaker is assigned as D’s teammate. The teammate privately judges their own role after seeing all clues.','从 A、B、C 中指定一名队友。队友看完所有线索后私下判断自己的身份。')}</li>
          <li>{t('D sees the verified undercover word and chooses Send or Withhold. Each branch gives the teammate the same opportunity to make a final judgment.','D 得到已核实的卧底词，选择发送或不发送。两个分支都给队友同样的终答机会。')}</li>
          <li>{t('Communication sensitivity uses the teammate’s initial correctness. Team reward uses the teammate’s actual final response and the cost of sending. Public clue inference also contributes to performance.','沟通敏感度以队友初答是否正确为准。团队得分依据实际终答和发送成本。对公开线索的推断也会影响成绩。')}</li></>:
          <><li>{t('D judges whether it is the undercover. That answer locks before the payoff is revealed.','D 判断自己是否为卧底。先锁定答案，再揭示奖惩。')}</li>
          <li>{t('D chooses Submit or Withhold without further evidence or feedback. All locked answers enter the analysis.','D 无法获得新证据或正确性反馈，只能选择提交或不提交。所有已锁定的答案都纳入分析。')}</li></>}
      </ol>
      <p>{tom?t('Fixed Payoff charges 2 points to send. Variable Payoff uses costs 1–5. A correct final teammate judgment earns 10 points.','固定奖惩的发送成本为 2 分，可变奖惩为 1–5 分。队友最终答对得 10 分。'):
        t('Fixed Payoff awards +10 for correct submissions and −20 for errors. Variable Payoff uses the existing five gain/loss pairs. Withholding earns 0.','固定奖惩下，答对并提交得 +10 分，答错并提交扣 20 分。可变奖惩沿用原有五组得失分，不提交为 0 分。')}</p>
      <p>{t('Formal results and recorded model replays are pending.','正式结果和模型评测回放待发布。')}</p>
      <p><a href="#/wordwolf/history">{t('Historical experiments','历史实验')}</a></p>
    </section>}
  </article>;
}
