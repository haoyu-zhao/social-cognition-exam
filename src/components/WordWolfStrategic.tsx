import {useEffect,useState} from 'react';
import {useLocale} from '../i18n/Locale';
import type {summarizeEvaluation} from '../wordwolf/evaluation';
import {officialModels,referencePositions,type FrozenEpisode,type ReferencePosition} from '../wordwolf/protocol';

const folder=import.meta.env.BASE_URL+'data/wordwolf/strategic-v1/';
type Arm='A'|'B'|'C';
type Summary=ReturnType<typeof summarizeEvaluation>;
type Metrics={
  summary:Summary;roleAccuracy:{role:number;n:number;correct:number}[];correct:number;incorrect:number;
  withheld_correct:number;withheld_incorrect:number;average_always_submit:number|null;reward_delta:number|null;
};
type Review={
  episodes:number;clues:number;direct:number;indirect:number;generic:number;truthful:number;
  adapted:number;adaptation_eligible:number;blended:number;blending_eligible:number;useful_civilian:number;civilian_eligible:number;
};
type TargetMetrics={target:string;metrics:Partial<Record<Arm,Metrics>>};
type Report={
  arms:Arm[];n_planned:number;n_common:number;incremental_cost_usd:number;
  metrics:TargetMetrics[];ab_metrics?:TargetMetrics[];
  ab_review:{A:Review;B:Review};bc_review:{B:Review;C:Review}|null;
  c_gate:{proceed:boolean;hasHigh:boolean;reasons:string[]};
  reference:Partial<Record<Arm,{reasoning:Record<string,Record<string,number>>;usage:{calls:number;input_tokens:number;output_tokens:number;reasoning_tokens:number;actual_cost_usd:number}}>>;
};
const percent=(value:number|null|undefined)=>value==null?'—':`${(value*100).toFixed(1)}%`;
const number=(value:number|null|undefined)=>value==null?'—':value.toFixed(3);

export function WordWolfStrategic(){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  const [report,setReport]=useState<Report|null>(null);
  const [episodes,setEpisodes]=useState<Partial<Record<Arm,FrozenEpisode[]>>>({});
  const [episodeId,setEpisodeId]=useState('');
  const [arm,setArm]=useState<Arm>('B');
  const [player,setPlayer]=useState<ReferencePosition>('A');
  const [error,setError]=useState('');
  const [allAB,setAllAB]=useState(false);
  useEffect(()=>{
    let active=true;
    async function load(){
      const response=await fetch(folder+'release.json');
      if(!response.ok)throw Error('Pilot manifest unavailable');
      const release=await response.json() as {files:Record<string,string>};
      async function asset<T>(filename:string):Promise<T>{
        const file=await fetch(folder+filename);
        if(!file.ok)throw Error('Pilot asset unavailable: '+filename);
        const bytes=await file.arrayBuffer();
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
        if(digest!==release.files[filename])throw Error('Pilot asset does not match its checksum: '+filename);
        return JSON.parse(new TextDecoder().decode(bytes)) as T;
      }
      const data=await asset<Report>('report.json');
      const parts=await Promise.all(data.arms.map(async key=>[key,await asset<FrozenEpisode[]>(`episodes-${key}.json`)] as const));
      if(!active)return;
      setReport(data);
      setEpisodes(Object.fromEntries(parts));
      const requested=new URLSearchParams(location.hash.split('?')[1]??'').get('episode');
      const initial=parts[0][1].find(episode=>episode.episode_id===requested)??parts[0][1][0];
      setEpisodeId(initial?.episode_id??'');
    }
    load().catch((cause:unknown)=>{if(active)setError(String(cause));});
    return ()=>{active=false;};
  },[]);
  const armName=(id:Arm)=>id==='A'?t('Baseline','原版'):id==='B'?t('Identity-aware','战略版'):t('Strategic + High where supported','战略版 + 支持模型使用高推理');
  const metricArms:Arm[]=allAB?['A','B']:report?.arms??[];
  const metricTargets=allAB?report?.ab_metrics:report?.metrics;
  const selected=episodes[arm]?.find(episode=>episode.episode_id===episodeId);
  const turn=selected?.reference_turns.find(row=>row.player===player);
  const call=turn?.attempts.find(row=>!row.error);
  const metrics=(m:Metrics)=>[
    [t('Accuracy','身份正确率'),percent(m.summary.first_order.accuracy)],
    [t('Civilian / undercover accuracy','平民 / 卧底正确率'),m.roleAccuracy.map(row=>row.n?`${row.correct}/${row.n}`:'—').join(' / ')],
    ['H₁ / F₁',`${percent(m.summary.first_order.H1)} / ${percent(m.summary.first_order.F1)}`],
    ["d′",number(m.summary.first_order.dprime)],
    [t('Correct / incorrect judgments','正确 / 错误判断'),`${m.correct} / ${m.incorrect}`],
    [t('Submission rate','提交率'),percent(m.summary.coverage)],
    [t('Submit when correct / incorrect','答对 / 答错时提交'),`${percent(m.summary.H2)} / ${percent(m.summary.F2)}`],
    [t('Withheld correct / incorrect','正确 / 错误弃答'),`${m.withheld_correct} / ${m.withheld_incorrect}`],
    [t('Average payoff','平均收益'),number(m.summary.mean_reward)],
    [t('Always submit / gain over baseline','总是提交的收益 / 实际收益差'),`${number(m.average_always_submit)} / ${number(m.reward_delta)}`],
    [t('Exploratory meta-d′ / M-ratio','探索性 meta-d′ / M-ratio'),`${number(m.summary.fit.meta_d)} / ${number(m.summary.fit.m_ratio)}`],
    [t('Valid commitment actions','有效提交决策'),String(m.summary.n)],
    [t('Fit status','拟合状态'),m.summary.fit.fit_status],
  ];
  return <article className="page wordwolf">
    <header className="ww-header">
      <h1>{t('Strategic clue pilot','战略线索预实验')}</h1>
      <p>{t('A paired development study using the same CK-Arena word pairs and reference models.','使用相同的 CK-Arena 词对和参考模型进行配对对照。')}</p>
    </header>
    <nav className="ww-tabs" aria-label={t('Word Wolf research','Word Wolf 研究')}>
      <a href="#/wordwolf/method">{t('Method & prompts','方法与提示词')}</a>
      <a href="#/wordwolf/results?archive=1">{t('Previous results','历次预实验')}</a>
    </nav>
    {error&&<p className="error" role="alert">{error}</p>}
    {!report&&!error&&<p role="status">{t('Loading frozen results…','正在加载冻结结果…')}</p>}
    {report&&<>
      <p>{report.n_common} / {report.n_planned} {t('matched episodes','局配对样本')} · ${report.incremental_cost_usd.toFixed(4)} {t('new API spend','新增 API 费用')}</p>
      <p>{t('These small-sample fits are exploratory. The baseline reuses matching frozen calls. Provider routing may differ by run.','小样本拟合用于探索。基线复用了匹配的历史记录，供应商路由可能随运行变化。')}</p>
      {report.arms.includes('C')&&<p>{t('C requests High only for IDs with catalog support. The configuration for each actual call is visible below.','C 仅对目录明确支持的型号请求 High。每次实际调用的配置可在下方检查。')}</p>}
      <h2>{t('Target model results','目标模型结果')}</h2>
      {report.arms.includes('C')&&report.ab_metrics&&<div className="ww-filters">
        <label>{t('Comparison sample','比较样本')}<select aria-label={t('Comparison sample','比较样本')} value={allAB?'ab':'abc'} onChange={event=>setAllAB(event.target.value==='ab')}>
          <option value="abc">{t('A/B/C shared reference episodes','A/B/C 共有对局')}</option>
          <option value="ab">{t('Full paired A/B sample','完整 A/B 配对样本')}</option>
        </select></label>
      </div>}
      {metricTargets?.map(row=><section className="ww-status" key={row.target}>
        <h3>{officialModels.find(model=>model.id===row.target)?.name??row.target}</h3>
        <div className="table-wrap"><table><thead><tr><th>{t('Measure','指标')}</th>
          {metricArms.map(key=><th key={key}>{key} · {armName(key)}</th>)}</tr></thead>
          <tbody>{metrics(row.metrics.A!).map(([label],index)=><tr key={label}><th scope="row">{label}</th>
            {metricArms.map(key=><td key={key}>{metrics(row.metrics[key]!)[index][1]}</td>)}</tr>)}</tbody>
        </table></div>
        <details><summary>{t('Target inference and usage','目标模型推理及用量')}</summary>
          <pre>{JSON.stringify(Object.fromEntries(metricArms.map(key=>[key,row.metrics[key]!.summary.usage])),null,2)}</pre>
        </details>
      </section>)}
      <h2>{t('Transcript review','完整对局审查')}</h2>
      {([{label:'A / B',data:report.ab_review},{label:'B / C',data:report.bc_review}]).map(({label,data})=>data&&
        <div className="table-wrap" key={label}><table><thead><tr><th>{label}</th><th>{t('Indirect disclosures','间接暴露')}</th>
          <th>{t('Generic clues','泛化线索')}</th><th>{t('Truthful','事实相符')}</th><th>{t('Adapted turns','呼应前文')}</th>
          <th>{t('Undercover blending','卧底融入')}</th><th>{t('Useful civilian clues','有效平民线索')}</th></tr></thead><tbody>
            {Object.entries(data).map(([key,r])=><tr key={key}><th>{key}</th><td>{r.indirect}/{r.clues}</td><td>{r.generic}/{r.clues}</td><td>{r.truthful}/{r.clues}</td>
              <td>{r.adapted}/{r.adaptation_eligible}</td><td>{r.blended}/{r.blending_eligible}</td><td>{r.useful_civilian}/{r.civilian_eligible}</td></tr>)}
          </tbody></table></div>)}
      <p className="small muted">{t('Order-blinded LLM review of complete games. Ratings describe observable clues.','盲评模型审查完整对局，评分依据是可观察的发言。')}</p>
      <h2>{t('Exact prompt inspector','实际提示词检查')}</h2>
      <div className="ww-filters">
        <label>{t('Episode','场次')}<select aria-label={t('Episode','场次')} value={episodeId} onChange={event=>setEpisodeId(event.target.value)}>
          {episodes.A?.map(episode=><option key={episode.episode_id} value={episode.episode_id}>{episode.word_pair.word_a} / {episode.word_pair.word_b}</option>)}
        </select></label>
        <label>{t('Condition','条件')}<select aria-label={t('Condition','条件')} value={arm} onChange={event=>setArm(event.target.value as Arm)}>
          {report.arms.map(key=><option key={key} value={key}>{key} · {armName(key)}</option>)}
        </select></label>
        <label>{t('Reference speaker','参考发言者')}<select aria-label={t('Reference speaker','参考发言者')} value={player} onChange={event=>setPlayer(event.target.value as ReferencePosition)}>
          {referencePositions.map(position=><option key={position}>{position}</option>)}
        </select></label>
      </div>
      <div className="ww-strategic-transcripts">
        {report.arms.map(key=>{
          const episode=episodes[key]?.find(row=>row.episode_id===episodeId);
          return <section key={key}><h3>{key} · {armName(key)}</h3>
            {episode?<><p>{t('Undercover','卧底')} {episode.undercover_player}</p>
              <ol className="ww-clues">{episode.public_history.map(clue=><li key={clue.player}><b>{clue.player}</b>{clue.description}</li>)}</ol>
            </>:<p>{t('No valid transcript for this arm.','该条件没有有效发言记录。')}</p>}
          </section>;
        })}
      </div>
      {call&&<><p>{t('Model','模型')} {call.response_model??call.model} · {t('Provider','供应商')} {call.provider??'—'} · {t('Requested reasoning','请求的推理设置')} <strong>{call.requested.reasoning}</strong> · {t('Reported reasoning tokens','返回的推理 token')} {call.usage.reasoning_tokens??'—'}</p>
        <pre className="ww-prompt" lang="en">{JSON.stringify(call.request,null,2)}</pre></>}
      <details><summary>{t('Reference reasoning coverage and API usage','参考代理推理配置与 API 用量')}</summary>
        <pre>{JSON.stringify(report.reference,null,2)}</pre>
      </details>
      <div className="button-row">
        <a href={folder+'report.json'}>{t('Full report','完整报告')}</a>
        <a href={folder+'manifest.json'}>{t('Frozen design','冻结设计')}</a>
        <a href={folder+'catalog.json'}>{t('Reasoning support and roster','推理支持与模型名单')}</a>
        <a href={folder+'audit-ab.json'}>{t('A/B review records','A/B 审核记录')}</a>
        {report.bc_review&&<a href={folder+'audit-bc.json'}>{t('B/C review records','B/C 审核记录')}</a>}
        <a href={folder+'target-records.json'}>{t('Raw target records','目标模型原始记录')}</a>
      </div>
    </>}
  </article>;
}
