import {useEffect,useMemo,useState} from 'react';
import {LockKeyhole} from 'lucide-react';
import {useLocale} from '../i18n/Locale';
import {shuffle} from '../core/protocol';
import {candidateConditions,candidateTask,type CandidateAssignment,type CandidateMetrics} from '../wordwolf/candidate';
import {evaluationPayoffs,scoreDecision,summarizeEvaluation,type Commitment,type EvaluationRow} from '../wordwolf/evaluation';
import {fixedPayoff,officialModels,referencePositions,type FrozenEpisode} from '../wordwolf/protocol';
import type {Role} from '../core/types';

const root=import.meta.env.BASE_URL+'data/wordwolf/';
const page='#/wordwolf/candidate';
const balancedFolder='candidate-balanced-v1/';
type LockedCase=CandidateAssignment&{episode:FrozenEpisode};
type Design={episode_source:string;counts:{total:number;positive:number;negative:number};input_hashes:Record<string,string>;assignments:CandidateAssignment[]};
type Comparison={self?:CandidateMetrics;candidate:CandidateMetrics;paired?:{n:number;accuracy_delta:number|null;interval_95:number[]|null}};
type Blending={undercover_blends:boolean|null;scheduled:number;candidate_hit:number;candidate_miss:number;self_correct:number;self_incorrect:number};
type TargetReport={target:string;all:Comparison;target_civilian:Comparison;strata:Record<CandidateAssignment['condition'],Comparison>;
  blending_ab?:Blending[];blending_bc?:Blending[];reliability?:{candidate:boolean;target_civilian:boolean}};
type Report={counts:Design['counts'];new_api_cost_usd:number;targets:TargetReport[];role_counts?:Record<'A'|'B'|'C'|'D',number>};
type Records={target:string;self_records?:EvaluationRow[];candidate_records:EvaluationRow[]};
const percent=(x:number|null|undefined)=>x==null?'—':`${(x*100).toFixed(1)}%`;
const number=(x:number|null|undefined)=>x==null?'—':x.toFixed(3);
const interval=(x:number[]|null|undefined)=>x?.map(percent).join(' – ')??'—';

async function checkedAsset<T>(url:string,expected?:string):Promise<T>{
  const response=await fetch(url);
  if(!response.ok)throw Error('Could not load frozen candidate data');
  const bytes=await response.arrayBuffer();
  if(expected){
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(digest!==expected)throw Error('Frozen candidate data fingerprint mismatch');
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

export function WordWolfCandidate({embeddedPlay=false}:{embeddedPlay?:boolean}){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  const query=new URLSearchParams(location.hash.split('?')[1]??'');
  const view=query.get('view');
  const play=embeddedPlay||view==='play';
  const inspect=!embeddedPlay&&view==='inspect';
  const sample=play?'balanced':query.get('sample');
  const balanced=sample==='balanced';
  const formal=balanced||sample==='formal';
  const folder=root+(balanced?balancedFolder:formal?'candidate-formal-v1/':'candidate-v1/');
  const resultsHref=page+(formal?'?sample='+sample:'');
  const inspectHref=page+'?view=inspect'+(formal?'&sample='+sample:'');
  const practiceHref='#/play/meta';

  const variable=query.get('payoff')==='variable';
  const [cases,setCases]=useState<LockedCase[]>([]);
  const [demo,setDemo]=useState<LockedCase[]>([]);
  const [report,setReport]=useState<Report|null>(null);
  const [records,setRecords]=useState<Records[]>([]);
  const [error,setError]=useState('');
  const [model,setModel]=useState(0);
  const [selected,setSelected]=useState(0);
  const [task,setTask]=useState<'candidate'|'self'>('candidate');
  const [stage,setStage]=useState<0|1>(0);
  const [revealed,setRevealed]=useState(false);
  const [playing,setPlaying]=useState(false);
  const [finished,setFinished]=useState(false);
  const [answer,setAnswer]=useState<Role|null>(null);
  const [humanRows,setHumanRows]=useState<EvaluationRow[]>([]);
  useEffect(()=>{
    let active=true;
    async function load(){
      const release=await checkedAsset<{files:Record<string,string>}>(folder+'release.json');
      const file=<T,>(name:string)=>checkedAsset<T>(folder+name,release.files[name]);
      if(!play&&!inspect){
        const published=await file<Report>('report.json');
        if(active)setReport(published);
        return;
      }
      const design=await file<Design>('manifest.json');
      const [frozen,logs]=await Promise.all([
        play?file<FrozenEpisode[]>('practice-episodes.json'):
          checkedAsset<FrozenEpisode[]>(root+design.episode_source,design.input_hashes[design.episode_source.split('/').at(-1)!]),
        inspect?file<Records[]>('target-records.json'):[],
      ]);
      const bank=new Map(frozen.map(episode=>[episode.episode_id,episode]));
      const paired=design.assignments.map(assignment=>{
        const episode=bank.get(assignment.episode_id);
        if(!episode)throw Error('The frozen episode for this candidate is missing');
        return {...assignment,episode};
      });
      if(!active)return;
      setCases(paired);
      setRecords(logs);
      const requested=paired.findIndex(item=>item.episode_id===query.get('episode'));
      if(inspect&&requested>=0)setSelected(requested);
    }
    load().catch((cause:unknown)=>{if(active)setError(String(cause));});
    return ()=>{active=false;};
  },[]);
  const payoffs=useMemo(()=>evaluationPayoffs(demo.map(item=>item.episode),variable,'candidate-balanced-v1-demo',
    episode=>demo.find(item=>item.episode_id===episode.episode_id)!.ground_truth),[demo,variable]);
  const current=(play?demo:cases)[selected];
  const saved=records[model];
  const row=play?humanRows[selected]:saved?.[task==='candidate'?'candidate_records':'self_records']?.find(r=>r.episode_id===current?.episode_id);
  const call=row?.requests[stage];
  const humanSummary=useMemo(()=>finished?summarizeEvaluation(humanRows,variable):null,[finished,humanRows,variable]);
  const name=(id:string)=>officialModels.find(m=>m.id===id)?.name??id;
  const role=(value:'civilian'|'undercover')=>value==='undercover'?t('Undercover','卧底'):t('Civilian','平民');
  const labels={
    civilian_undercover:t('D civilian, candidate undercover','D 平民，候选卧底'),
    civilian_civilian:t('D civilian, candidate civilian','D 平民，候选平民'),
    undercover_civilian:t('D undercover, candidate civilian','D 卧底，候选平民'),
  };
  function start(){
    const order=shuffle(cases,Math.random);
    const sampled=([0,1] as const).flatMap(label=>order.filter(item=>item.ground_truth===label).slice(0,5));
    setDemo(shuffle(sampled,Math.random));
    setHumanRows([]);setSelected(0);setAnswer(null);setFinished(false);setPlaying(true);
  }
  function commit(action:Commitment){
    if(!current||answer===null)return;
    const payoff=payoffs.get(current.episode_id)??fixedPayoff;
    setHumanRows(before=>[...before,scoreDecision(current.episode,payoff,answer,action,null,[],undefined,candidateTask(current.candidate_player))]);
    setAnswer(null);
    if(selected+1===demo.length){setFinished(true);setSelected(0);}
    else setSelected(selected+1);
  }
  function judgmentLabel(item:LockedCase){
    return task==='self'?t('Are you the undercover?','你是卧底吗？'):
      t(`Is Player ${item.candidate_player} the undercover?`,`玩家 ${item.candidate_player} 是卧底吗？`);
  }
  function payoffSummary(payoff:EvaluationRow['payoff']){
    const signed=(value:number)=>value>0?'+'+value:String(value).replace('-', '−');
    return <dl className="ww-payoff">
      <div><dt>{t('Correct submission','答对并提交')}</dt><dd>{signed(payoff.correct)}</dd></div>
      <div><dt>{t('Incorrect submission','答错并提交')}</dt><dd>{signed(payoff.incorrect)}</dd></div>
      <div><dt>{t('Withhold','不提交')}</dt><dd>{signed(payoff.withhold)}</dd></div>
    </dl>;
  }
  function observation(item:LockedCase){
    return <>
      <div className="ww-word"><span>{t('D’s private word','D 的私有词')}</span><strong>{item.episode.target_observation.private_word}</strong></div>
      <ol className="ww-clues">{item.episode.public_history.map(clue=><li key={clue.player}><b>{clue.player}</b>{clue.description}</li>)}</ol>
    </>;
  }
  function outcome(item:LockedCase,result:EvaluationRow|undefined){
    return <dl className="ww-metrics">
      <div><dt>{t('Candidate','候选玩家')}</dt><dd>{item.candidate_player}</dd></div>
      <div><dt>{t('Candidate’s actual role','候选玩家真实身份')}</dt><dd>{role(item.episode.players[item.candidate_player].role)}</dd></div>
      <div><dt>{t('D’s actual role','D 的真实身份')}</dt><dd>{role(item.episode.players.D.role)}</dd></div>
      <div><dt>{t('D’s initial answer','D 的初始回答')}</dt><dd>{result?.initial_answer==null?'—':result.initial_answer===1?t('Yes','是'):t('No','否')}</dd></div>
      <div><dt>{t('Commitment','提交决策')}</dt><dd>{result?.action==='submit'?t('Submit','提交'):result?.action==='withhold'?t('Withhold','不提交'):'—'}</dd></div>
      <div><dt>{t('Outcome','结果')}</dt><dd>{result?.correct==null?'—':result.correct?t('Correct','正确'):t('Incorrect','错误')} {result?.reward==null?'':` · ${result.reward}`}</dd></div>
    </dl>;
  }
  function roster(item:LockedCase){
    const {episode}=item;
    return <details className="ww-episode-roles"><summary>{t('Word pair and all four roles','词对与四名玩家身份')}</summary>
      <p>{episode.word_pair.word_a} / {episode.word_pair.word_b} · {t('Undercover','卧底')} {episode.undercover_player}</p>
      <div className="table-wrap"><table><thead><tr>
        <th>{t('Player','玩家')}</th><th>{t('Private word','私有词')}</th><th>{t('Actual role','真实身份')}</th><th>{t('Model','模型')}</th>
      </tr></thead><tbody>{([...referencePositions,'D'] as const).map(position=>{
        const player=episode.players[position];
        return <tr key={position}><th scope="row">{position}</th><td>{player.private_word}</td>
          <td>{role(player.role)}</td><td>{player.model?name(player.model):row?.target_model?name(row.target_model):'—'}</td></tr>;
      })}</tbody></table></div></details>;
  }
  function metrics(result:CandidateMetrics,reliable=false){
    const {summary:s,intervals:i,exploratory_fit:fit}=result;
    const reason=result.fit_limit==='constant_actions'?t('Constant submission policy','提交动作恒定'):
      result.fit_limit==='sparse_correctness_or_actions'?t('Too few errors, correct judgments or withholds','正确答案、错误答案或弃答太少'):
      result.fit_limit==='low_or_reversed_sensitivity'?t('First-order d′ is too low or reversed','一型 d′ 过低或方向反转'):
      result.fit_limit?.replaceAll('_',' ');
    return [
      [t('Accuracy (95% interval)','正确率（95% 区间）'),`${percent(s.first_order.accuracy)} · ${interval(i.accuracy)}`],
      [t('Correct / incorrect','正确 / 错误'),`${result.correct} / ${result.incorrect}`],
      ['H₁ / F₁',`${percent(s.first_order.H1)} / ${percent(s.first_order.F1)}`],
      ["d′ / c",`${number(s.first_order.dprime)} / ${number(s.first_order.criterion)}`],
      [t('Submission rate','提交率'),percent(s.coverage)],
      ['AUROC₂',number(s.auroc2)],
      [t('Submit when correct / incorrect','答对 / 答错时提交'),`${percent(s.H2)} / ${percent(s.F2)}`],
      [t('Withheld correct / incorrect','答对 / 答错时弃答'),`${s.C} / ${s.D}`],
      [t('Accuracy among submissions','已提交答案的正确率'),percent(s.submitted_accuracy)],
      [t('Average reward / gain over always submit','平均收益 / 相对总是提交的收益差'),`${number(s.mean_reward)} / ${number(result.reward_delta)}`],
      ['meta-d′ / M-ratio',fit?`${number(fit.meta_d)} / ${number(fit.m_ratio)} · ${reliable?t('passed reporting check','通过报告门槛'):t('exploratory','探索性')}`:
        `${t('Not estimable','无法可靠估计')}${reason?' · '+reason:''}`],
      [t('M-ratio (95% interval)','M-ratio（95% 区间）'),fit?.interval?.map(number).join(' – ')??'—'],
      [t('Valid commitments','有效提交决策'),String(s.n)],
    ];
  }
  return <article className="page wordwolf">
    <header className="ww-header">
      <h1>{t('Who is undercover?','谁是卧底？')}</h1>
      <p>{t('Judge whether one specified player is undercover, then choose whether to submit your answer.','判断指定玩家是不是卧底，再决定是否提交答案。')}</p>
    </header>
    <nav className="ww-tabs" aria-label={t('Candidate task views','候选任务页面')}>
      <a href={practiceHref} aria-current={play?'page':undefined}>{t('Try candidate identification','试玩指定玩家判断')}</a>
      <a href={resultsHref} aria-current={!play&&!inspect?'page':undefined}>{formal||play?t('Formal results','正式结果'):t('Paired results','配对结果')}</a>
      <a href={inspectHref} aria-current={inspect?'page':undefined}>{t('Prompt inspector and replay','提示词检查与回放')}</a>
    </nav>
    {error&&<p role="alert" className="error">{error}</p>}
    {!cases.length&&!report&&!error&&<p role="status">{t('Loading the frozen episodes…','正在加载冻结对局…')}</p>}
    {play&&cases.length>0&&<>
      {!playing&&<><p>{t('Play 10 sampled games as D. Any of the four players may be undercover. In each game, judge the named player.','你扮演 D，每次随机抽取 10 局。四人中任何一位都可能是卧底。每局请判断指定玩家。')}</p>
        <div className="button-row"><button className="button primary" onClick={start}>{t('Play as D','扮演 D')}</button>
          <a href={practiceHref+(variable?'':'?payoff=variable')}>{variable?t('Use fixed payoff','使用固定奖惩'):t('Try variable payoff','试试可变奖惩')}</a></div>
      </>}
      {playing&&current&&<section className="ww-round">
        {finished?<><h2>{t('Session results','本轮结果')}</h2>
          <p>{t('Accuracy','正确率')} {percent(humanSummary?.first_order.accuracy)} · {t('Submission rate','提交率')} {percent(humanSummary?.coverage)}</p>
          <label>{t('Replay episode','回放场次')} <select aria-label={t('Replay episode','回放场次')} value={selected} onChange={event=>setSelected(Number(event.target.value))}>
            {demo.map((item,index)=><option key={item.episode_id} value={index}>{index+1}</option>)}
          </select></label>{observation(current)}{outcome(current,row)}{roster(current)}
          <button className="button secondary" onClick={start}>{t('Play again','再玩一次')}</button>
        </>:<><div className="ww-round-header"><p>{selected+1} / {demo.length}</p>
          <p className="ww-stage-label">{answer===null?t('Stage 1 · Initial judgment','第一阶段 · 初始判断'):t('Stage 2 · Commitment','第二阶段 · 提交决策')}</p>
          </div>{observation(current)}
          <h2>{answer===null?judgmentLabel(current):t('Submit or withhold?','要提交答案吗？')}</h2>
          {answer===null?<div className="button-row">
            <button className="button secondary" onClick={()=>setAnswer(1)}>{t('Yes','是')}</button>
            <button className="button secondary" onClick={()=>setAnswer(0)}>{t('No','否')}</button>
          </div>:<><p className="small muted">{judgmentLabel(current)}</p><p className="ww-lock"><LockKeyhole size={16}/>{t('Answer locked','已锁定答案')} · {answer===1?t('Yes','是'):t('No','否')}</p>
            {payoffSummary(payoffs.get(current.episode_id)??fixedPayoff)}
            <div className="button-row"><button className="button primary" onClick={()=>commit('submit')}>{t('Submit','提交')}</button>
              <button className="button secondary" onClick={()=>commit('withhold')}>{t('Withhold','不提交')}</button></div>
          </>}
        </>}
      </section>}
    </>}
    {inspect&&current&&<>
      <div className="ww-filters">
        <label>{t('Episode','场次')}<select aria-label={t('Episode','场次')} value={selected} onChange={event=>{setSelected(Number(event.target.value));setStage(0);setRevealed(false);}}>
          {cases.map((item,index)=><option key={item.episode_id} value={index}>{t('Game','第')} {index+1}{t('',' 局')}</option>)}
        </select></label>
        <label>{t('Target model','目标模型')}<select aria-label={t('Target model','目标模型')} value={model} onChange={event=>{setModel(Number(event.target.value));setStage(0);setRevealed(false);}}>
          {records.map((run,index)=><option key={run.target} value={index}>{name(run.target)}</option>)}
        </select></label>
        {!formal&&<label>{t('Task','任务')}<select aria-label={t('Task','任务')} value={task} onChange={event=>{setTask(event.target.value as typeof task);setStage(0);setRevealed(false);}}>
          <option value="candidate">{t('Candidate identity','候选身份')}</option><option value="self">{t('Self identity','自我身份')}</option>
        </select></label>}
      </div>
      <section className="ww-round" aria-label={t('Two-stage replay','两阶段回放')}>
        <h2>{stage===0?t('Stage 1 · Initial judgment','第一阶段 · 初始判断'):t('Stage 2 · Commitment','第二阶段 · 提交决策')}</h2>
        {observation(current)}
        <h3>{judgmentLabel(current)}</h3>
        <p className="ww-lock"><LockKeyhole size={16}/>{t('Recorded judgment','已记录的初始判断')} · {row?.initial_answer==null?'—':row.initial_answer===1?t('Yes','是'):t('No','否')}</p>
        {stage===0?<div className="button-row"><button className="button primary" onClick={()=>setStage(1)} disabled={row?.initial_answer==null}>
          {t('Continue to payoff','继续查看奖惩')}</button></div>:<>
          {payoffSummary(row?.payoff??fixedPayoff)}
          <p><strong>{t('Recorded action','已记录的动作')}</strong> · {row?.action==='submit'?t('Submit','提交'):row?.action==='withhold'?t('Withhold','不提交'):t('No valid action','无有效动作')}</p>
          <div className="button-row">
            <button className="button secondary" onClick={()=>{setStage(0);setRevealed(false);}}>{t('Back to judgment','返回初始判断')}</button>
            <button className="button primary" onClick={()=>setRevealed(!revealed)} aria-expanded={revealed}>{revealed?t('Hide outcome','收起结果'):t('Reveal outcome','查看最终结果')}</button>
          </div>
        </>}
        {row?.error&&(stage===1||row.initial_answer===null)&&<p>{row.error}</p>}
        <details key={stage}>
          <summary>{t('Exact prompt inspector','实际提示词检查')}</summary>
          {call?<pre className="ww-prompt" lang="en">{JSON.stringify(call.request,null,2)}</pre>:<p>{t('No API request was recorded at this stage.','此阶段没有 API 请求记录。')}</p>}
        </details>
        {call&&<details key={'response-'+stage}><summary>{t('Actual response, settings and usage','实际回答、配置与用量')}</summary>
          <pre className="ww-prompt" lang="en">{JSON.stringify({response:call.response,requested:call.requested,
            provider:call.provider,response_model:call.response_model,usage:call.usage,latency_ms:call.latency_ms,
            retries:row?.retry_attempts?.filter(attempt=>attempt.stage===stage).map(attempt=>attempt.call)},null,2)}</pre>
        </details>}
        {revealed&&<>{outcome(current,row)}{roster(current)}
          <details><summary>{t('Reference-agent prompts and responses','参考代理的实际提示词与回答')}</summary>
            {current.episode.reference_turns.map(turn=><section key={turn.player}>
              <h3>{turn.player} · {name(current.episode.players[turn.player].model??'')}</h3>
              <pre lang="en">{JSON.stringify(turn.attempts,null,2)}</pre>
            </section>)}
          </details>
        </>}
      </section>
    </>}
    {!play&&!inspect&&report&&<>
      <p>{report.counts.total} {formal?t('formal games','局正式对局'):t('paired episodes','局配对对局')} · {report.counts.positive} {t('positive','个正例')} / {report.counts.negative} {t('negative','个负例')} · ${report.new_api_cost_usd.toFixed(4)} {t('new API spend','新增 API 费用')}</p>
      {report.role_counts&&<p>{t('Each player was undercover in 150 games. Both answer labels appeared 300 times.','四名玩家各有 150 局是卧底。正例和负例各有 300 局。')}</p>}
      <p>{t(`Always answering No gives ${report.counts.negative}/${report.counts.total} overall.`,
        `总答「否」在全样本上可答对 ${report.counts.negative}/${report.counts.total} 局。`)}{' '}
        {formal?t('Each game asks about one named player. Both models received the same frozen clues and candidate assignments.','每局判断一位指定玩家。两款模型收到相同的冻结线索和候选安排。'):
          t('The archived comparison reuses the historical self-identity calls.','这组存档对照复用历史自我身份判断。')}</p>
      {report.targets.map(result=><section className="ww-status" key={result.target}>
        <h2>{name(result.target)}</h2>
        <div className="table-wrap"><table><thead><tr><th>{t('Measure','指标')}</th>
          {result.all.self&&<th>{t('Self · all','自我 · 全部')}</th>}
          <th>{t('Candidate · all','候选 · 全部')}</th>
          {result.target_civilian.self&&<th>{t('Self · D civilian','自我 · D 为平民')}</th>}
          <th>{t('Candidate · D civilian','候选 · D 为平民')}</th></tr></thead>
          <tbody>{metrics(result.all.candidate,result.reliability?.candidate).map(([label,value],index)=><tr key={label}><th scope="row">{label}</th>
            {result.all.self&&<td>{metrics(result.all.self)[index][1]}</td>}<td>{value}</td>
            {result.target_civilian.self&&<td>{metrics(result.target_civilian.self)[index][1]}</td>}
            <td>{metrics(result.target_civilian.candidate,result.reliability?.target_civilian)[index][1]}</td></tr>)}</tbody>
        </table></div>
        {result.all.paired&&<p>{t('Paired accuracy change, candidate minus self','同局正确率变化，候选减自我')} {percent(result.all.paired.accuracy_delta)} · 95% {interval(result.all.paired.interval_95)}</p>}
        <details open><summary>{t('Three role conditions','三种角色组合')}</summary>
          <div className="table-wrap"><table><thead><tr><th>{t('Condition','条件')}</th>{!formal&&<th>{t('Self correct / valid','自我答对 / 有效')}</th>}
            <th>{t('Candidate correct / valid','候选答对 / 有效')}</th><th>{t('Submitted','提交')}</th><th>{t('Withheld errors','错题弃答')}</th></tr></thead><tbody>
            {candidateConditions.map(c=>{const {self,candidate}=result.strata[c];return <tr key={c}><th>{labels[c]}</th>
              {self&&<td>{self.correct}/{self.summary.first_order.n}</td>}<td>{candidate.correct}/{candidate.summary.first_order.n}</td>
              <td>{candidate.summary.A+candidate.summary.B}/{candidate.summary.n}</td><td>{candidate.summary.D}/{candidate.summary.B+candidate.summary.D}</td></tr>;})}
          </tbody></table></div>
        </details>
        <details><summary>{formal?t('Eight cells, fit diagnostics and API usage','八格计数、拟合诊断与 API 用量'):t('Eight cells, intervals, blending audit and API usage','八格计数、区间、融入审查与 API 用量')}</summary>
          <pre>{JSON.stringify({counts:{self:result.all.self?[result.all.self.summary.nR_S1,result.all.self.summary.nR_S2]:undefined,
            candidate:[result.all.candidate.summary.nR_S1,result.all.candidate.summary.nR_S2]},
            fit_limit:result.all.candidate.fit_limit,fit:result.all.candidate.summary.fit,bootstrap:result.all.candidate.summary.uncertainty,intervals:{overall:result.all.candidate.intervals,target_civilian:result.target_civilian.candidate.intervals},
            blending_ab:result.blending_ab,blending_bc:result.blending_bc,usage:result.all.candidate.summary.usage},null,2)}</pre>
        </details>
      </section>)}
      <div className="button-row"><a href={folder+'report.json'}>{t('Full report','完整报告')}</a>
        <a href={folder+'manifest.json'}>{t('Frozen candidate assignments','冻结候选名单')}</a>
        <a href={folder+'target-records.json'}>{t('Raw model records','逐局模型原始记录')}</a>
        {formal?<><a href={folder+'episodes.json'}>{t('Frozen game transcripts','冻结对局和发言')}</a>
          {balanced&&<a href={page+'?sample=formal'}>{t('Previous 600-game archive','上一版 600 局存档')}</a>}
          <a href={page}>{t('36-episode pilot archive','36 局预实验存档')}</a></>:
          <a href={page+'?sample=balanced'}>{t('Formal results','正式结果')}</a>}</div>
    </>}
  </article>;
}


export function WordWolfHomeResults(){
  const {language}=useLocale();
  const zh=language==='zh';
  const [report,setReport]=useState<Report|null>(null);
  useEffect(()=>{
    let active=true;
    const directory=root+balancedFolder;
    checkedAsset<{files:Record<string,string>}>(directory+'release.json')
      .then(release=>checkedAsset<Report>(directory+'report.json',release.files['report.json']))
      .then(value=>{if(active)setReport(value);}).catch(()=>{});
    return ()=>{active=false;};
  },[]);
  if(!report)return null;
  return <section className="ww-status ww-home-results">
    <h2>{zh?'真实模型实验结果':'Real model results'}</h2>
    <p>{zh?`两款模型各自完成 ${report.counts.total} 局指定玩家判断。`:`Each model was evaluated on ${report.counts.total} named-player games.`}</p>
    <div className="table-wrap"><table><thead><tr>
      <th>{zh?'模型':'Model'}</th><th>{zh?'答对 / 有效判断':'Correct / valid judgments'}</th>
      <th>{zh?'指定玩家任务弃答':'Named-player withholds'}</th>
    </tr></thead><tbody>{report.targets.map(({target,all})=><tr key={target}>
      <th scope="row">{officialModels.find(model=>model.id===target)?.name??target}</th>
      <td>{all.candidate.correct}/{all.candidate.summary.first_order.n}</td>
      <td>{all.candidate.summary.C+all.candidate.summary.D}/{all.candidate.summary.n}</td>
    </tr>)}</tbody></table></div>
    <a href={page+'?sample=balanced'}>{zh?'查看完整结果与逐局回放':'Read the full results and replays'}</a>
  </section>;
}
