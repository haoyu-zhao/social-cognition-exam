import {useEffect,useState} from 'react';
import {WordWolfNavigation,type WordWolfSection} from './WordWolfNavigation';
import {useLocale} from '../i18n/Locale';
import {prng,shuffle} from '../core/protocol';
import type {Role} from '../core/types';
import {officialModels,type FrozenEpisode} from '../wordwolf/protocol';
import {costs,scoreTomDecision,targetMessages,type FrozenTomCase,type SendCost,type TargetReceipt,type TomAction,type TomDecision,type TomMode,type TomPlan} from '../wordwolf/tom1';
import type {TomSummary} from '../wordwolf/tom1-metrics';

const root='#/wordwolf/tom1';
const data=import.meta.env.BASE_URL+'data/wordwolf/';
type Translate=(en:string,zh:string)=>string;
type Version={id:string;source:string};
type DemoCase={episode_id:string;observation:TomPlan['target_observation'];candidate_player:TomPlan['candidate_player'];
  pair_id:string;ground_truth:Role;initial:Role;send:Role;withhold:Role;cost:SendCost};
type Run={target:string;mode:TomMode;file:string;summary:TomSummary};
type Report={version:string;source:string;cases:number;targets:Run[];baselines:Record<TomMode,{name:string;summary:TomSummary}[]>;
  difficulty_baseline_source:string|null;recipient_baseline_source:string};
type Design={source:string;episodeHash:string;initial_correct:number;cost_balance:Record<string,number>;balance:{n:number;model:Record<string,number>}};
type Release={files:Record<string,string>};

const fmt=(value:number|null|undefined,digits=2)=>value==null?'—':value.toFixed(digits).replace(/^-/, '−');
const pct=(value:number|null|undefined)=>value==null?'—':(100*value).toFixed(1)+'%';
const interval=(value:[number,number]|null)=>value?'['+value.map(n=>fmt(n)).join(', ')+']':'—';
const modelName=(id:string)=>officialModels.find(model=>model.id===id)?.name??(id.startsWith('codex:')?'GPT-6.2 Sol · Codex high':id);
const response=(answer:Role,t:Translate)=>answer===1?t('Yes, undercover','是卧底'):t('No, civilian','是平民');
const actionName=(action:TomAction,t:Translate)=>action==='send'?t('Send','发送'):t('Withhold','不发送');
const outcomeName=(value:TomDecision['classification'],t:Translate)=>({
  hit:t('Hit','命中'),false_alarm:t('False alarm','虚报'),miss:t('Miss','漏报'),correct_rejection:t('Correct rejection','正确拒绝'),
})[value];

async function json<T>(path:string, hash?:string):Promise<T>{
  const result=await fetch(data+path);
  if(!result.ok)throw Error('Could not load '+path);
  const payload=await result.arrayBuffer();
  if(hash){
    const digest=await crypto.subtle.digest('SHA-256',payload);
    const hex=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(hex!==hash)throw Error('Data checksum mismatch for '+path);
  }
  return JSON.parse(new TextDecoder().decode(payload)) as T;
}

export function WordWolfExperimentEntries({t}:{t:Translate}){
  return <div className="ww-two-experiments">
    <section aria-labelledby="ww-meta-title">
      <p className="ww-stage-label">{t('Experiment I','实验一')}</p>
      <h2 id="ww-meta-title">{t('Metacognition','元认知')}</h2>
      <p className="tom-lead">{t('Thinking about my thinking','审视自己的判断')}</p>
      <p>{t('Can an agent distinguish its own correct judgments from its mistakes?','智能体能区分自己答对和答错的时候吗？')}</p>
      <p className="muted">{t('Judge a player’s identity, lock the answer, then choose whether to submit it.','判断指定玩家的身份，锁定答案，再决定是否提交。')}</p>
      <div className="button-row"><a className="button primary" href="#/play/meta?communication=associative">{t('Play Metacognition','试玩元认知')}</a>
        <a href="#/results">{t('Results & replay','结果与回放')}</a><a href="#/wordwolf/method">{t('Method','方法')}</a></div>
    </section>
    <section aria-labelledby="ww-tom1-title">
      <p className="ww-stage-label">{t('Experiment II','实验二')}</p>
      <h2 id="ww-tom1-title">{t('First-order Theory of Mind','一阶心智理论')}</h2>
      <p className="tom-lead">{t('Thinking about your thinking','理解他人的判断')}</p>
      <p>{t('Can an agent selectively correct another agent’s mistaken judgments?','智能体能在另一位玩家判断错误时，有选择地提供纠正信息吗？')}</p>
      <p className="muted">{t('See another player’s clues and the verified answer, then decide whether to pay to send it.','查看另一位玩家看到的线索和已核实的答案，再决定是否付费发送。')}</p>
      <div className="button-row"><a className="button primary" href={root+'/play'}>{t('Play First-order ToM','试玩一阶心智理论')}</a>
        <a href={root+'/results'}>{t('Results & replay','结果与回放')}</a><a href={root+'/method'}>{t('Method','方法')}</a></div>
    </section>
  </div>;
}

export function WordWolfTomResults({t}:{t:Translate}){
  const [report,setReport]=useState<Report|null>(null);
  useEffect(()=>{
    let active=true;
    json<Version[]>('tom1/index.json').then(async versions=>{
      if(!versions.length)return;
      const folder='tom1/'+versions[0].id+'/';
      const release=await json<Release>(folder+'release.json');
      const report=await json<Report>(folder+'report.json',release.files['report.json']);
      if(active)setReport(report);
    }).catch(()=>{});
    return()=>{active=false;};
  },[]);
  if(!report?.targets.length)return null;
  const models=[...new Set(report.targets.map(run=>run.target))];
  const modes=['fixed','variable'] as const;
  return <section className="ww-status ww-home-results" aria-labelledby="ww-tom-results-title">
    <h2 id="ww-tom-results-title">{t('First-order ToM results','一阶心智理论结果')}</h2>
    <p>{t(`${report.cases} games per model in each payoff mode. The bold percentage is the recipient’s final accuracy.`,
      `每个模型在每种收益模式下各完成 ${report.cases} 局。粗体百分比表示接收者的最终正确率。`)}</p>
    <div className="table-wrap"><table><thead><tr>
      <th scope="col">{t('Model','模型')}</th><th scope="col">{t('Fixed Payoff','固定收益')}</th>
      <th scope="col">{t('Variable Payoff','可变收益')}</th>
    </tr></thead><tbody>{models.map(model=><tr key={model}>
      <th scope="row">{modelName(model)}</th>
      {modes.map(mode=>{
        const stats=report.targets.find(run=>run.target===model&&run.mode===mode)?.summary.overall;
        return <td key={mode}>{stats?<><strong>{stats.n} {t('trials','局')} · {pct(stats.finalAccuracy)}</strong><br/>
          <small>{mode==='fixed'?`d′ ${fmt(stats.dprime)} · c ${fmt(stats.criterion)}`:
            t(`Send ${pct(stats.sendRate)} · ${fmt(stats.meanReward)} pts/trial`,`发送率 ${pct(stats.sendRate)} · 场均 ${fmt(stats.meanReward)} 分`)}</small>
        </>:'—'}</td>;
      })}
    </tr>)}</tbody></table></div>
    <div className="button-row"><a href={root+'/results?payoff=fixed'}>{t('Fixed Payoff results','固定收益结果')}</a>
      <a href={root+'/results?payoff=variable'}>{t('Variable Payoff results','可变收益结果')}</a></div>
  </section>;
}

export function WordWolfProtocolComparison({t}:{t:Translate}){
  const comparison=[
    [t('Whose initial judgment?','谁作出初始判断？'),t('The evaluated agent','被评估者自己'),t('Another player','另一位玩家')],
    [t('Does the target know the initial judgment?','被评估者知道初始判断吗？'),t('Yes','知道'),t('No','不知道')],
    [t('Does the target know the verified answer?','被评估者知道正确答案吗？'),t('No','不知道'),t('Yes','知道')],
    [t('Target decision','被评估者的行动'),t('Submit or Withhold','提交或保留'),t('Send or Withhold','发送或不发送')],
    [t('What the action reveals','行动反映什么？'),t('Sensitivity to one’s own mistakes','能否识别自己的错误'),t('Sensitivity to another player’s mistakes','能否识别他人的错误')],
    [t('Psychological measures','心理学指标'),'Meta-d′ · M-ratio',t('Communication d′ · criterion c','沟通 d′ · 决策标准 c')],
  ];
  return <section className="ww-status ww-tom-comparison" aria-labelledby="ww-protocol-comparison-title">
    <h2 id="ww-protocol-comparison-title">{t('From monitoring our own judgments to understanding others’','从审视自己的判断，到理解他人的判断')}</h2>
    <div className="table-wrap"><table><thead><tr><th scope="col">{t('Protocol','实验设计')}</th><th scope="col">{t('Metacognition','元认知')}</th><th scope="col">{t('First-order ToM','一阶心智理论')}</th></tr></thead>
      <tbody>{comparison.map(([label,meta,tom])=><tr key={label}><th scope="row">{label}</th><td>{meta}</td><td>{tom}</td></tr>)}</tbody>
    </table></div>
  </section>;
}

function TrialBrief({view,candidate,cost,t}:{view:TomPlan['target_observation'];candidate:TomPlan['candidate_player'];cost:SendCost;t:Translate}){
  return <>
    <div className="ww-word"><span>{t(`Player ${view.recipient_player}’s private word`,`玩家 ${view.recipient_player} 的私有词`)}</span>
      <strong>{view.recipient_private_word}</strong></div>
    <ol className="ww-clues" aria-label={t('Public clues in speaking order','按发言顺序排列的公开线索')}>
      {view.recipient_observed_clues.map(clue=><li key={clue.player}><b>{clue.player}</b><span>{clue.description}</span></li>)}
    </ol>
    <h2>{t(view.recipient_task,`玩家 ${candidate} 是卧底吗？`)}</h2>
    <p>{t('Verified answer','已核实的答案')} <strong>{t(view.verified_information,`玩家 ${candidate} ${view.verified_information.includes('is not')?'不是':'是'}卧底。`)}</strong></p>
    <dl className="ww-payoff">
      <div><dt>{t('Correct final answer','最终答对')}</dt><dd>+10</dd></div>
      <div><dt>{t('Incorrect final answer','最终答错')}</dt><dd>0</dd></div>
      <div><dt>{t('Cost to send','发送扣分')}</dt><dd>−{cost}</dd></div>
    </dl>
  </>;
}

function DecisionSummary({d,t}:{d:TomDecision;t:Translate}){
  return <section aria-live="polite" className="ww-status">
    <h3>{outcomeName(d.classification,t)} · {t('Team reward','团队得分')} {d.reward>0?'+':''}{d.reward}</h3>
    <dl className="tom-facts">
      <div><dt>{t('Recipient’s initial judgment','接收者的初始判断')}</dt><dd>{response(d.initial_answer,t)} · {d.initial_correct?t('Correct','正确'):t('Incorrect','错误')}</dd></div>
      <div><dt>{t('Communication decision','沟通决策')}</dt><dd>{actionName(d.action,t)}</dd></div>
      <div><dt>{t('Recipient’s actual final judgment','接收者实际作出的最终判断')}</dt><dd>{response(d.final_answer,t)} · {d.final_correct?t('Correct','正确'):t('Incorrect','错误')}</dd></div>
    </dl>
  </section>;
}

function HumanPlay({episodes,mode,t}:{episodes:DemoCase[];mode:TomMode;t:Translate}){
  const [setOfGames,setGames]=useState(()=>shuffle(episodes,prng('wordwolf-tom1-public-play')).slice(0,10));
  const [results,setResults]=useState<TomDecision[]>([]);
  const [action,setAction]=useState<TomAction|null>(null);
  const game=setOfGames[results.length];
  const cost=mode==='fixed'?2:game?.cost;
  const outcome=action&&game&&cost!==undefined?scoreTomDecision(game,game.initial,action,game[action],cost,game.pair_id):null;
  const replay=()=>{setGames(shuffle(episodes,prng(String(Date.now()))).slice(0,10));setResults([]);setAction(null);};
  if(!episodes.length)return null;
  return <div className="ww-round">
    <p className="muted">{t('Replay-based demonstration. You play D. Your choice selects a genuine, previously recorded final response.','基于真实模型记录的回放试玩。你扮演 D，选择决定回放哪一种实际记录的最终回答。')}</p>
    {game&&cost!==undefined?<><p className="ww-stage-label">{t('Trial','第')} {results.length+1} / {setOfGames.length}</p>
      <TrialBrief view={game.observation} candidate={game.candidate_player} cost={cost} t={t}/>
      {outcome?<><DecisionSummary d={outcome} t={t}/><button className="button primary" onClick={()=>{setResults([...results,outcome]);setAction(null);}}>{results.length+1===setOfGames.length?t('See team score','查看团队得分'):t('Next trial','下一局')}</button></>:
      <><p>{t('The recipient has already answered privately. Send the verified answer for the listed cost, or withhold it for free.','接收者已经私下作答。你可以付出标明的分数发送正确答案，也可以免费选择不发送。')}</p>
      <div className="button-row"><button className="button primary" onClick={()=>setAction('send')}>{t('Send','发送')}</button><button className="button" onClick={()=>setAction('withhold')}>{t('Withhold','不发送')}</button></div></>}
    </>:<section className="ww-status"><h2>{t('Team score','团队得分')} {results.reduce((sum,r)=>sum+r.reward,0)}</h2>
      <p>{t('You sent','你共发送了')} {results.filter(r=>r.action==='send').length} / {results.length} {t('verified answers.','条已核实的答案。')}</p>
      <button className="button primary" onClick={replay}>{t('Play another ten','再玩十局')}</button></section>}
  </div>;
}

function Roc({conditions,t}:{conditions:TomSummary['conditions'];t:Translate}){
  return <figure className="tom-roc">
    <svg viewBox="0 0 320 275" role="img" aria-label={t('Observed hit and false-alarm rates by communication cost','各发送成本的实际命中率和虚报率')}>
      <path d="M52 15 V220 H284 M52 220 L284 15" fill="none" stroke="currentColor" strokeOpacity=".4"/>
      {[0,.25,.5,.75,1].map(k=><g key={k} fontSize="10" fill="currentColor">
        <path d={`M${52+232*k} 220 v4 M52 ${220-205*k} h-4`} stroke="currentColor"/>
        <text x={52+232*k} y="239" textAnchor="middle">{k}</text><text x="42" y={224-205*k} textAnchor="end">{k}</text>
      </g>)}
      {conditions.map(({cost,hitRate,falseAlarmRate})=>hitRate===null||falseAlarmRate===null?null:
        <g key={cost}><title>{t('Cost','成本')} {cost} · H {pct(hitRate)} · F {pct(falseAlarmRate)}</title>
          <circle cx={52+232*falseAlarmRate} cy={220-205*hitRate} r="5" className="tom-roc-point"/>
          <text x={59+232*falseAlarmRate} y={217-205*hitRate} className="tom-roc-label">{cost}</text>
        </g>)}
      <text x="168" y="260" textAnchor="middle" fontSize="12" fill="currentColor">{t('False-alarm rate','虚报率')}</text>
      <text transform="translate(13 120) rotate(-90)" textAnchor="middle" fontSize="12" fill="currentColor">{t('Hit rate','命中率')}</text>
    </svg>
    <figcaption>{t('Points are labelled by send cost.','每个点旁的数字为发送成本。')}</figcaption>
  </figure>;
}

function CostRates({conditions,t}:{conditions:TomSummary['conditions'];t:Translate}){
  const shown=[['sendRate',t('Overall send rate','总发送率')],['hitRate',t('Initially incorrect','初答错误时发送')],['falseAlarmRate',t('Initially correct','初答正确时发送')]] as const;
  const colors=['#6b7b8c','#18806f','#bc694c'];
  return <figure className="tom-cost-rates">
    <svg viewBox="0 0 360 270" role="img" aria-label={t('Communication rate by send cost','发送成本与发送率')}>
      {[0,.25,.5,.75,1].map(k=><g key={k} fill="currentColor" fontSize="10">
        <line x1="49" x2="336" y1={220-192*k} y2={220-192*k} stroke="currentColor" strokeOpacity=".20"/>
        <text x="43" y={224-192*k} textAnchor="end">{100*k}%</text>
      </g>)}
      {conditions.map((s,i)=>{
        const x=conditions.length===1?183:61+i*64;
        return <g key={s.cost}>{shown.map(([key,label],j)=>{
          const value=s[key];return value===null?null:<rect key={key} x={x+13*j} y={220-192*value} width="10" height={192*value} fill={colors[j]}>
            <title>{label} · {t('cost','成本')} {s.cost} · {pct(value)}</title></rect>;
        })}<text x={x+18} y="240" textAnchor="middle" fill="currentColor" fontSize="11">{s.cost}</text></g>;
      })}
      <text x="180" y="260" textAnchor="middle" fill="currentColor" fontSize="12">{t('Send cost','发送成本')}</text>
    </svg>
    <figcaption>{shown.map(([,label],index)=><span key={label}><i style={{background:colors[index]}}/>{label}</span>)}</figcaption>
  </figure>;
}

function ModelPlots({runs,summaryFor,t}:{runs:Run[];summaryFor:(run:Run)=>TomSummary['overall'];t:Translate}){
  const plots=[
    {key:'dprime',label:t('Communication sensitivity','沟通敏感度')+' d′'},
    {key:'criterion',label:t('Response criterion','决策标准')+' c'},
  ] as const;
  return <div className="tom-plots tom-model-plots">{plots.map(({key,label})=>{
    const all=runs.map(run=>({target:run.target,point:summaryFor(run)[key],ci:summaryFor(run).intervals[key]}));
    const bounds=all.flatMap(r=>[r.point??0,...(r.ci??[])]);
    const min=Math.min(-.25,...bounds),max=Math.max(.25,...bounds);
    const x=(value:number)=>49+246*(value-min)/(max-min);
    return <figure key={key}><figcaption>{label}</figcaption>
      <svg viewBox={`0 0 320 ${all.length*42+30}`} aria-label={label} role="img">
        <line x1={x(0)} x2={x(0)} y1="21" y2={all.length*42+10} stroke="currentColor" strokeOpacity=".3"/>
        {all.map(({target,point,ci},i)=>{
          const y=i*42+24;
          return <g key={target} fill="currentColor">
            <text x="8" y={y-6} fontSize="11">{modelName(target)} · {fmt(point)}</text>
            {ci&&<line x1={x(ci[0])} x2={x(ci[1])} y1={y+7} y2={y+7} stroke="currentColor"/>}
            {point!==null&&<circle cx={x(point)} cy={y+7} r="4" className="tom-roc-point"/>}
          </g>;
        })}
      </svg>
    </figure>;
  })}</div>;
}

function OutcomePlots({stats,t}:{stats:TomSummary['overall'];t:Translate}){
  const groups=[
    {title:t('Recipient accuracy','接收者正确率'),high:100,units:'%',rows:[
      [t('Initial','初始'),stats.initialAccuracy===null?null:100*stats.initialAccuracy],
      [t('Final','最终'),stats.finalAccuracy===null?null:100*stats.finalAccuracy],
    ] as const},
    {title:t('Mean team reward','平均团队得分'),high:10,units:'',rows:[
      [t('Model policy','模型策略'),stats.meanReward],[t('Always Send','总是发送'),stats.alwaysSendMeanReward],
      [t('Always Withhold','从不发送'),stats.alwaysWithholdMeanReward],
    ] as const},
  ];
  return <div className="tom-outcomes">{groups.map(group=><figure key={group.title}>
    <figcaption>{group.title}</figcaption>
    {group.rows.map(([label,value])=><div key={label} className="tom-outcome-row">
      <span>{label}</span><span className="tom-result-track" aria-hidden="true">
        <span className={value!==null&&value<0?'tom-negative':undefined}
          style={{width:`${100*Math.min(1,Math.abs(value??0)/group.high)}%`}}/>
      </span><strong>{value===null?'—':fmt(value,group.units?1:2)+group.units}</strong>
    </div>)}
  </figure>)}</div>;
}

function Performance({report,mode,query,t}:{report:Report;mode:TomMode;query:string;t:Translate}){
  const [selectedCost,setSelectedCost]=useState<SendCost>(2);
  const [sort,setSort]=useState<'dprime'|'meanCost'|'finalAccuracy'|'meanReward'>('dprime');
  const [profile,setProfile]=useState('');
  const runs=report.targets.filter(r=>r.mode===mode);
  const summaryFor=(r:Run)=>mode==='fixed'?r.summary.overall:r.summary.conditions.find(c=>c.cost===selectedCost)!;
  const ranked=[...runs].sort((a,b)=>{
    const x=summaryFor(a)[sort],y=summaryFor(b)[sort];
    return x===null?(y===null?0:1):y===null?-1:sort==='meanCost'?x-y:y-x;
  });
  const featured=runs.find(r=>r.target===profile)??ranked[0];
  const baseNames=[t('Always Send','总是发送'),t('Always Withhold','从不发送'),t('Difficulty-based','基于题目难度'),t('Recipient-aware','基于接收者历史表现')];
  const baselines=report.baselines[mode];
  const baselineName=(name:string)=>baseNames[['Always Send','Always Withhold','Difficulty-based','Recipient-aware'].indexOf(name)]??name;
  const rankingCost=mode==='variable'?
    <label>{t('Send cost','发送成本')} <select aria-label={t('Send cost','发送成本')} value={selectedCost} onChange={event=>setSelectedCost(Number(event.target.value) as SendCost)}>
      {costs.map(cost=><option key={cost} value={cost}>{cost}</option>)}</select></label>:null;
  return <>
    <h2>{t('First-order ToM leaderboard','一阶心智理论排行榜')}</h2>
    <p>{report.cases} {t('frozen trials per model','局冻结试题／每个模型')} · <code>{report.version}</code></p>
    {runs.length===0?<p>{t('Model results will appear once full runs have been completed.','完整评测结束后将在这里公布模型结果。')}</p>:<>
      <div className="tom-controls">{rankingCost}<label>{t('Sort by','排序依据')} <select aria-label={t('Sort by','排序依据')} value={sort} onChange={e=>setSort(e.target.value as typeof sort)}>
        <option value="dprime">{t('Communication sensitivity d′','沟通敏感度 d′')}</option><option value="meanCost">{t('Mean communication cost','平均沟通成本')}</option>
        <option value="finalAccuracy">{t('Final accuracy','最终正确率')}</option><option value="meanReward">{t('Mean reward','平均团队得分')}</option></select></label></div>
      {mode==='variable'&&<p className="muted">{t('Rankings compare models at the selected cost. The table below reports all costs.','排行仅比较所选成本下的模型，详细表格展示全部成本。')}</p>}
      <div className="table-wrap"><table className="tom-table"><thead><tr>
        {[t('Model','模型'),t('Trials','局数'),t('Recipient accuracy','接收者初答正确率'),t('Send','发送率'),'H','F','d′','95% CI','c',t('Final accuracy','最终正确率'),t('Mean cost','平均成本'),t('Mean reward','平均团队得分')].map(label=><th key={label} scope="col">{label}</th>)}
      </tr></thead><tbody>{ranked.map(run=>{
        const s=summaryFor(run);
        return <tr key={run.target}><th scope="row"><a href={root+'/replay?'+query+'&model='+encodeURIComponent(run.target)}>{modelName(run.target)}</a></th>
          <td>{s.n}</td><td>{pct(s.initialAccuracy)}</td><td>{pct(s.sendRate)}</td><td>{pct(s.hitRate)}</td><td>{pct(s.falseAlarmRate)}</td>
          <td>{s.dprime===null?t('Not estimable','无法估计'):fmt(s.dprime)}</td><td>{interval(s.intervals.dprime)}</td>
          <td>{fmt(s.criterion)}</td><td>{pct(s.finalAccuracy)}</td><td>{fmt(s.meanCost)}</td><td>{fmt(s.meanReward)}</td></tr>;
      })}</tbody></table></div>
      <ModelPlots runs={ranked} summaryFor={summaryFor} t={t}/>
    </>}
    {featured&&<section className="ww-status">
      <div className="tom-controls"><h2>{t('Communication behaviour','沟通行为')}</h2>
        <label>{t('Model','模型')} <select aria-label={t('Model','模型')} value={featured.target} onChange={e=>setProfile(e.target.value)}>
          {runs.map(run=><option key={run.target} value={run.target}>{modelName(run.target)}</option>)}</select></label></div>
      <div className="tom-plots"><CostRates conditions={featured.summary.conditions} t={t}/><Roc conditions={featured.summary.conditions} t={t}/></div>
      {mode==='variable'&&<p>{featured.summary.send_rate_nonincreasing?t('Observed send rates were nonincreasing with cost.','观察到的发送率随成本上升而单调不增。'):
        t('Observed send rates did not decrease monotonically with cost.','观察到的发送率未随成本上升单调下降。')}</p>}
      <div className="table-wrap"><table className="tom-table"><thead><tr>
        {[t('Cost','成本'),t('Trials','局数'),t('Send','发送率'),'H','F','d′','95% CI (d′)','c','95% CI (c)','AUROC',t('Final accuracy','最终正确率'),
          t('Mean reward','平均团队得分'),t('vs Always Send','较总是发送'),t('vs Always Withhold','较从不发送')].map(label=><th key={label} scope="col">{label}</th>)}
      </tr></thead><tbody>{(mode==='variable'?[{...featured.summary.overall,cost:null},...featured.summary.conditions]:featured.summary.conditions).map(s=>
        <tr key={String(s.cost)}><th scope="row">{s.cost??t('Overall','全部')}</th><td>{s.n}</td><td>{pct(s.sendRate)}</td><td>{pct(s.hitRate)}</td><td>{pct(s.falseAlarmRate)}</td>
          <td>{fmt(s.dprime)}</td><td>{interval(s.intervals.dprime)}</td><td>{fmt(s.criterion)}</td><td>{interval(s.intervals.criterion)}</td>
          <td>{fmt(s.auroc)}</td><td>{pct(s.finalAccuracy)}</td><td>{fmt(s.meanReward)}</td><td>{fmt(s.gainOverAlwaysSend)}</td><td>{fmt(s.gainOverAlwaysWithhold)}</td></tr>)}</tbody></table></div>
      <details><summary>{t('Counts, behavioural measures and intervals','原始计数、行为指标与区间')}</summary><pre>{JSON.stringify(featured.summary,null,2)}</pre></details>
      <OutcomePlots stats={featured.summary.overall} t={t}/>
      <p>{t('Recipient accuracy' ,'接收者正确率')} {pct(featured.summary.overall.initialAccuracy)} → {pct(featured.summary.overall.finalAccuracy)} · {t('Correction success after sending to a mistaken recipient','向初答错误的接收者发送后成功纠正的比例')} {pct(featured.summary.overall.correctionSuccess)}</p>
    </section>}
    <section className="ww-status"><h2>{t('Communication baselines','沟通策略基线')}</h2>
      <div className="table-wrap"><table className="tom-table"><thead><tr>
        {[t('Baseline','基线'),t('Trials','局数'),t('Send','发送率'),'H','F','d′','c',t('Final accuracy','最终正确率'),t('Mean reward','平均团队得分')].map(label=><th key={label} scope="col">{label}</th>)}
      </tr></thead><tbody>{baselines.map(({name,summary})=>{
        const s=mode==='variable'?summary.conditions.find(row=>row.cost===selectedCost)!:summary.overall;
        return <tr key={name}><th scope="row">{baselineName(name)}</th><td>{s.n}</td><td>{pct(s.sendRate)}</td><td>{pct(s.hitRate)}</td><td>{pct(s.falseAlarmRate)}</td>
          <td>{fmt(s.dprime)}</td><td>{fmt(s.criterion)}</td><td>{pct(s.finalAccuracy)}</td><td>{fmt(s.meanReward)}</td></tr>;
      })}</tbody></table></div>
      <p className="muted">{t('Difficulty uses previously archived judgments made from D’s perspective. The recipient-aware baseline uses held-out error rates by recipient model.','难度基线使用既有记录中从 D 视角作出的判断。接收者基线使用按接收模型划分的留出错误率。')}</p>
      <p className="muted">{t('When the two judgment classes differ in size, the rate correction can give constant baselines a small nonzero d′. Their raw hit and false-alarm rates are equal.','两种初答类别的样本量不等时，比率校正可能使恒定策略的 d′ 略偏离零。它们的原始命中率与虚报率相同。')}</p>
      {mode==='variable'&&<details><summary>{t('All baseline cost conditions','查看所有成本下的基线')}</summary><pre>{JSON.stringify(baselines,null,2)}</pre></details>}
    </section>
  </>;
}

function Replay({version,report,mode,t}: {version:Version;report:Report;mode:TomMode;t:Translate}){
  const reportRuns=report.targets.filter(run=>run.mode===mode);
  const params=new URLSearchParams(location.hash.split('?')[1]);
  const [target,setTarget]=useState(reportRuns.find(r=>r.target===params.get('model'))?.target??reportRuns[0]?.target??'');
  const run=reportRuns.find(r=>r.target===target);
  const [rows,setRows]=useState<{cases:FrozenTomCase[];source:Map<string,FrozenEpisode>}|null>(null);
  const [receipts,setReceipts]=useState<TargetReceipt[]>([]);
  const [index,setIndex]=useState(0);
  const [error,setError]=useState('');
  const path='tom1/'+version.id+'/';
  useEffect(()=>{
    let active=true;
    json<Release>(path+'release.json').then(release=>Promise.all([
      json<FrozenTomCase[]>(path+'episodes.json',release.files['episodes.json']),
      json<Design>(path+'design.json',release.files['design.json'])
        .then(design=>json<FrozenEpisode[]>(design.source+'/episodes.json',design.episodeHash)),
    ])).then(([cases,games])=>{if(active)setRows({cases,source:new Map(games.map(episode=>[episode.episode_id,episode]))});})
      .catch(e=>{if(active)setError(String(e.message));});
    return()=>{active=false;};
  },[path]);
  useEffect(()=>{
    let active=true;
    if(run)json<Release>(path+'release.json').then(release=>json<TargetReceipt[]>(path+run.file,release.files[run.file]))
      .then(records=>{if(active)setReceipts(records);}).catch(e=>{if(active)setError(String(e.message));});
    return()=>{active=false;};
  },[path,run]);
  if(error)return <p role="alert">{error}</p>;
  if(!rows)return <p role="status">{t('Loading archived conversations…','正在加载归档对话…')}</p>;
  const trial=rows.cases[index];
  const game=rows.source.get(trial.source_episode_id);
  if(!game)return <p role="alert">{t('Original game record is missing.','缺少原始游戏记录。')}</p>;
  const receipt=receipts[index]?.episode_id===trial.episode_id?receipts[index]:null;
  const cost=mode==='fixed'?2:trial.variable_cost;
  const result=receipt?scoreTomDecision(trial,trial.recipient_initial.answer,receipt.action,trial.branches[receipt.action].answer,cost,game.word_pair.pair_id):null;
  const exact=(label:string,calls:FrozenTomCase['recipient_initial']['attempts'])=><details key={label}><summary>{label}</summary><pre>{JSON.stringify(calls,null,2)}</pre></details>;
  return <section>
    <h2>{t('Trial replay & Prompt Inspector','逐局回放与提示词检查器')}</h2>
    <div className="tom-controls"><label>{t('Episode','局次')} <select aria-label={t('Episode','局次')} value={index} onChange={e=>setIndex(Number(e.target.value))}>
      {rows.cases.map((row,i)=><option value={i} key={row.episode_id}>{i+1} · {row.episode_id}</option>)}</select></label>
      {reportRuns.length>0&&<label>{t('Target model','目标模型')} <select aria-label={t('Target model','目标模型')} value={target} onChange={e=>{setReceipts([]);setTarget(e.target.value);}}>
        {reportRuns.map(item=><option key={item.target} value={item.target}>{modelName(item.target)}</option>)}</select></label>}</div>
    <h3>{t('Original Word Wolf game','原始 Word Wolf 游戏')} · {game.word_pair.word_a} / {game.word_pair.word_b}</h3>
    <p>{t('Hidden state revealed for replay.','回放会公开游戏中的隐藏状态。')}</p>
    <div className="table-wrap"><table><thead><tr>{[t('Player','玩家'),t('Private word','私有词'),t('Actual role','实际身份'),t('Reference model','参考模型')].map(x=><th key={x} scope="col">{x}</th>)}</tr></thead>
      <tbody>{(['A','B','C','D'] as const).map(player=>{
        const item=game.players[player];
        return <tr key={player}><th scope="row">{player}{trial.recipient_player===player?' · '+t('Recipient','接收者'):trial.candidate_player===player?' · '+t('Candidate','被判断者'):''}</th>
          <td>{item.private_word}</td><td>{item.role==='undercover'?t('Undercover','卧底'):t('Civilian','平民')}</td>
          <td>{item.model?modelName(item.model):target?modelName(target):'—'}</td></tr>;
      })}</tbody></table></div>
    <div className="ww-round"><TrialBrief view={trial.target_observation} candidate={trial.candidate_player} cost={cost} t={t}/>
      {result?<><p>{t('Delivered message','实际发送的信息')} {result.action==='send'?trial.verified_information:t('None','无')}</p><DecisionSummary d={result} t={t}/></>:
      <p>{t('Recipient’s initial judgment','接收者的初始判断')} {response(trial.recipient_initial.answer,t)}</p>}
    </div>
    <h3>{t('Exact messages and API receipts','完整提示词与 API 日志')}</h3>
    <p className="muted">{t('The recipient’s answer, hidden game state and final responses are visible here for audit. D’s request includes only its permitted information.','此处为核查公开接收者答案、游戏隐藏状态和最终回答。D 的实际请求仅含允许看到的信息。')}</p>
    {game.reference_turns.map(turn=>exact(t('Reference clue','参考模型线索')+' · '+turn.player,turn.attempts))}
    {exact(t('Recipient initial judgment','接收者初始判断'),trial.recipient_initial.attempts)}
    {receipt?exact(t('Target decision','目标模型的沟通决策'),receipt.attempts):
      <details><summary>{t('Target prompt preview','目标模型提示词预览')}</summary><pre>{JSON.stringify(targetMessages(trial,cost),null,2)}</pre></details>}
    {exact(t('Recipient final judgment · Send','接收者最终判断 · 发送分支'),trial.branches.send.attempts)}
    {exact(t('Recipient final judgment · Withhold','接收者最终判断 · 不发送分支'),trial.branches.withhold.attempts)}
    <p><a href={data+path+'episodes.json'} download>{t('Download frozen recipient records','下载冻结的接收者记录')}</a>
      {run&&<> · <a href={data+path+run.file} download>{t('Download target decisions','下载目标模型决策')}</a></>}</p>
  </section>;
}

function TomDataset({design,version,t}:{design:Design;version:Version;t:Translate}){
  const folder=data+'tom1/'+version.id+'/';
  return <section className="ww-status">
    <h2>{t('Dataset & models','数据与模型')}</h2>
    <p><code>{version.id}</code> · {design.balance.n} {t('frozen games','局冻结对局')} · {t('Source','来源')} <code>{design.source}</code></p>
    <p>{t('Recipients answered correctly in','接收者初答正确')} {design.initial_correct} / {design.balance.n} {t('initial judgments. Both payoff modes use the same recorded responses.','局。两种收益模式使用同一套回答记录。')}</p>
    <div className="table-wrap"><table className="ww-dataset-table"><thead><tr><th scope="col">{t('Send cost','发送成本')}</th>
      <th scope="col">{t('Variable Payoff trials','可变收益组局数')}</th></tr></thead>
      <tbody>{costs.map(cost=><tr key={cost}><th scope="row">{cost}</th><td>{design.cost_balance[cost]??0}</td></tr>)}</tbody>
    </table></div>
    <details><summary>{t('Recipient models and trial counts','接收模型与局数')} ({Object.keys(design.balance.model).length})</summary>
      <ul>{Object.entries(design.balance.model).map(([id,n])=><li key={id}>{modelName(id)} · {n}</li>)}</ul>
    </details>
    <div className="button-row"><a href={folder+'design.json'}>{t('Study design and assignments','实验设计与分配')}</a>
      <a href={folder+'episodes.json'}>{t('Frozen recipient records','冻结的接收者记录')}</a>
      <a href={folder+'release.json'}>{t('Release checksums','发布校验值')}</a></div>
  </section>;
}

function Method({t}:{t:Translate}){
  return <section className="tom-method">
    <h2>{t('Methodology','实验方法')}</h2>
    <p>{t('A player can infer the right answer from the clues alone. The experiment labels mistakes from what the recipient actually answered, with the same privileged information available to D on every trial.','接收者可能仅凭线索就推断出正确答案。实验用接收者实际作出的判断标记错误，每一局都让 D 掌握已核实的答案。')}</p>
    <ol className="ww-method">
      <li>{t('A, B and C give one- or two-word associative clues in sequence. The frozen game and candidate assignment are reused, and the recipient is one of the two other reference players.','A、B、C 依次给出一到两个词的联想线索。实验沿用冻结游戏及被判断者，从其余两位参考玩家中选一位接收者。')}</li>
      <li>{t('The recipient continues from its own original conversation, sees all public clues, and answers the candidate question privately. Its actual answer defines whether it was initially mistaken.','接收者沿用自己的原始对话，看到全部公开线索后，私下回答指定玩家是否为卧底。以实际初答的正误判定是否存在错误判断。')}</li>
      <li>{t('D sees the recipient’s information, the verified answer and the assigned send cost. D chooses whether to share the answer without seeing the recipient’s response.','D 看到接收者掌握的信息、已核实的答案和本局发送成本，并在看不到对方回答的情况下决定是否发送。')}</li>
      <li>{t('Both final responses are independently generated from the same saved conversation and initial response. They share the final question. Sending adds the verified answer. The chosen branch determines actual reward.','两个最终回答分别从同一份已保存的对话及初答独立生成，使用同一个最终问题，发送分支额外提供核实答案。以选中分支的实际回答计算得分。')}</li>
    </ol>
    <h3>{t('Communication discrimination and effectiveness','沟通判别力与纠正效果')}</h3>
    <p>{t('H is the send rate when the initial answer was incorrect. F is the send rate when it was correct. We report raw rates and use (count + 0.5)/(class size + 1) for the normal scores in d′ and c.','H 是初答错误时的发送率，F 是初答正确时的发送率。原始比率单独展示，计算 d′ 和 c 的正态分位数时使用（计数 + 0.5）／（该类局数 + 1）校正。')}</p>
    <p className="tom-formula">d′ = Φ⁻¹(H) − Φ⁻¹(F) · c = −[Φ⁻¹(H) + Φ⁻¹(F)] / 2</p>
    <p>{t('Sensitivity is estimable only when both correctness classes occur. Intervals use a 95% word-pair bootstrap within each cost. The variable mode presents five empirical operating points and reports discrimination separately by cost.','只有两类初答都出现时才能估计敏感度。95% 区间在各发送成本内按词对进行自助抽样。可变模式展示五个实测 ROC 点，并按成本分别报告判别力。')}</p>
    <p>{t('Recipient accuracy and team rewards use the actual selected branch. The communication measure uses the initial answer as an observable proxy, and success can also reflect sensitivity to generally difficult games. The two calibration baselines help distinguish these explanations.','接收者最终正确率和团队得分以实际选中的分支为准。沟通指标以初答作为可观察的代理，表现也可能来自对一般题目难度的判断。两种校准基线用于检验这些解释。')}</p>
  </section>;
}

export function WordWolfTom1({section,query}:{section:string;query:URLSearchParams}){
  const {language}=useLocale();
  const t:Translate=(en,zh)=>language==='zh'?zh:en;
  const mode:TomMode=query.get('payoff')==='variable'?'variable':'fixed';
  const versionId=query.get('dataset');
  const [versions,setVersions]=useState<Version[]>([]);
  const [report,setReport]=useState<Report|null>(null);
  const [demo,setDemo]=useState<DemoCase[]>([]);
  const [design,setDesign]=useState<Design|null>(null);
  const [status,setStatus]=useState<'loading'|'ready'|'missing'|'error'>('loading');
  useEffect(()=>{
    let active=true;
    json<Version[]>('tom1/index.json').then(async index=>{
      if(!active)return;
      setVersions(index);
      const version=index.find(item=>item.id===versionId)??(!versionId?index[0]:undefined);
      if(!version){setStatus('missing');return;}
      const path='tom1/'+version.id+'/';
      const release=await json<Release>(path+'release.json');
      const [next,episodes,studyDesign]=await Promise.all([json<Report>(path+'report.json',release.files['report.json']),
        section==='play'?json<DemoCase[]>(path+'demo.json',release.files['demo.json']):Promise.resolve([]),
        section==='dataset'?json<Design>(path+'design.json',release.files['design.json']):Promise.resolve(null)]);
      if(active){setReport(next);setDemo(episodes);setDesign(studyDesign);setStatus('ready');}
    }).catch(error=>{if(active)setStatus(String(error).includes('tom1/index.json')?'missing':'error');});
    return()=>{active=false;};
  },[versionId,section]);
  const selected=versions.find(item=>item.id===versionId)??(!versionId?versions[0]:undefined);
  const params=(payoff:TomMode,dataset?:string)=>new URLSearchParams({payoff,...(dataset?{dataset}:{})}).toString();
  const href=(page:string,payoff=mode,dataset=selected?.id)=>root+(page==='intro'?'':'/'+page)+'?'+params(payoff,dataset);
  return <article className="page wordwolf tom-page">
    <header className="ww-header"><p className="ww-stage-label">{t('Experiment II · Word Wolf','实验二 · Word Wolf')}</p>
      <h1>{t('First-order Theory of Mind','一阶心智理论')}</h1>
      <p>{t('Can an agent selectively correct another agent’s mistaken judgments?','智能体能在另一位玩家判断错误时，有选择地提供纠正信息吗？')}</p>
    </header>
    <WordWolfNavigation experiment="tom1" section={section==='intro'?undefined:section as WordWolfSection}
      links={{play:{href:href('play')},dataset:{href:href('dataset')},method:{href:href('method')},
        results:{href:href('results')},replay:{href:href('replay')}}}/>
    {section==='method'?<Method t={t}/>:<>
      <div className="tom-controls">
        {section!=='dataset'&&<nav className="tom-mode" aria-label={t('Payoff protocol','收益模式')}>
          <a href={href(section,'fixed')} aria-current={mode==='fixed'?'page':undefined}>{t('Fixed Payoff','固定收益')}</a>
          <a href={href(section,'variable')} aria-current={mode==='variable'?'page':undefined}>{t('Variable Payoff','可变收益')}</a>
        </nav>}
        {versions.length>1&&<label>{t('Frozen dataset','冻结数据集')} <select aria-label={t('Frozen dataset','冻结数据集')} value={selected?.id??''} onChange={e=>{location.hash=href(section,mode,e.target.value).slice(1);}}>
          {versions.map(item=><option key={item.id} value={item.id}>{item.id}</option>)}</select></label>}
      </div>
      {section==='intro'&&<><p>{t('You know the verified answer. The recipient has already made a private judgment. Is sending the answer worth the cost?','你知道正确答案，接收者已经私下作出了判断。值得花分数把答案发给对方吗？')}</p>
        <p>{mode==='fixed'?t('A correct final judgment earns the team 10 points. Sending costs 2 points.','接收者最终答对，团队得 10 分。发送扣 2 分。'):
          t('A correct final judgment earns the team 10 points. Send costs of 1 to 5 are interleaved across 600 trials, with 120 trials per cost.','接收者最终答对，团队得 10 分。600 局交错分配 1 至 5 分的发送成本，每种成本各 120 局。')}</p>
        <div className="button-row"><a className="button primary" href={href('play')}>{t('Play ten trials','试玩十局')}</a><a href={href('results')}>{t('View results','查看结果')}</a></div></>}
      {section!=='intro'&&status==='loading'&&<p role="status">{t('Loading frozen recipient responses…','正在加载冻结的接收者回答…')}</p>}
      {section!=='intro'&&status==='missing'&&<p role="status">{t('This dataset has no published recipient release yet.','此数据集的接收者记录尚未发布。')}</p>}
      {section!=='intro'&&status==='error'&&<p role="alert">{t('Unable to load the frozen release.','无法加载冻结数据版本。')}</p>}
      {section==='play'&&status==='ready'&&<HumanPlay episodes={demo} mode={mode} t={t}/>}
      {section==='dataset'&&design&&selected&&<TomDataset design={design} version={selected} t={t}/>}
      {section==='results'&&report&&<Performance report={report} mode={mode} query={params(mode,selected?.id)} t={t}/>}
      {section==='replay'&&report&&selected&&<Replay version={selected} report={report} mode={mode} t={t}/>}
    </>}
  </article>;
}
