import {useEffect,useMemo,useState} from 'react';
import {ArrowRight,BookOpen,Database,FlaskConical,LockKeyhole} from 'lucide-react';
import {useLocale} from '../i18n/Locale';
import {download} from '../core/storage';
import {WordWolfHomeResults} from './WordWolfCandidate';
import type {Role} from '../core/types';
import {
  actionMessages,fixedPayoff,judgmentMessages,officialModels,referenceMessages,referencePositions,wordWolfV2Models,
  type FrozenEpisode,type WordPair,
} from '../wordwolf/protocol';
import {evaluationPayoffs,scoreDecision,summarizeEvaluation,type Commitment,type EvaluationRow} from '../wordwolf/evaluation';

const dataRoot=import.meta.env.BASE_URL+'data/wordwolf/';
const pct=(value:number|null|undefined)=>value===null||value===undefined?'—':`${(value*100).toFixed(1)}%`;
const metric=(value:number|null|undefined)=>value===null||value===undefined?'—':value.toFixed(3);
const get=async <T,>(folder:string,filename:string):Promise<T|null>=>{
  const response=await fetch(folder+filename);
  if (response.status===404) return null;
  if (!response.ok) throw Error(`HTTP ${response.status} loading ${filename}`);
  // Some static preview servers return their app shell for an unavailable asset.
  if (!response.headers.get('content-type')?.includes('json')) return null;
  return response.json();
};
type Summary=ReturnType<typeof summarizeEvaluation>;
type PublishedTarget={target:string;result_file:string;statistical_pass:boolean;reported_m_ratio:number|null;summary:Summary;accuracy_wilson_95:number[]|null};
type PilotReport={
  passed:boolean;diagnostic:boolean;episode_count:number;reasons:string[];target_results:PublishedTarget[];
  skipped_targets:{id:string;reason:string}[];cost_usd:number;review:{completed:number;flags:unknown[]};
  budget_projection_usd:number;
};
type BankManifest={primary:number;supplement:number;size:number;counts:Record<string,Record<string,number>>};
type Coverage={checks:{id:string;status:string}[]};
type Release={episodes_sha256:string;completed:number;expected:number};
type Archive={rows:EvaluationRow[];summary:Summary;episodes_sha256:string;reported_m_ratio:number|null};

const followUpSamples=['confirmation','precision-pilot'] as const;
type FollowUpSample=typeof followUpSamples[number];

const historicalRun = 'pilot-access-diagnostic';

function getMessage(error:unknown){return error instanceof Error?error.message:String(error);}

export function WordWolf({section}:{section:string}){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  const [episodes,setEpisodes]=useState<FrozenEpisode[]>([]),[release,setRelease]=useState<Release|null>(null);
  const [pilot,setPilot]=useState<PilotReport|null>(null),[bank,setBank]=useState<BankManifest|null>(null);
  const [formalRelease,setFormalRelease]=useState<Release|null>(null);
  const [availableSamples,setAvailableSamples]=useState<FollowUpSample[]>([]);
  const [coverage,setCoverage]=useState<Coverage|null>(null),[pairs,setPairs]=useState<WordPair[]>([]);
  const [loading,setLoading]=useState(true),[error,setError]=useState('');
  const [query,setQuery]=useState(''),[category,setCategory]=useState('');
  const [selected,setSelected]=useState(0),[position,setPosition]=useState<'A'|'B'|'C'|'D'|'D2'>('D');
  const parameters=new URLSearchParams(location.hash.split('?')[1]??'');
  const historical=parameters.get('dataset')==='v1'||parameters.get('run')?.startsWith(historicalRun);
  const [version,setVersion]=useState<'v1'|'v2'>(historical?'v1':'v2');
  const folder=dataRoot+version+'/';
  const versionQuery=version==='v1'?'?dataset=v1':'';
  const models=version==='v2'?wordWolfV2Models:officialModels;
  const sample=section==='results'&&version==='v2'?followUpSamples.find(id=>id===parameters.get('sample')):undefined;
  const activeSample=sample&&availableSamples.includes(sample)?sample:undefined;
  const sampleName=(id:FollowUpSample)=>id==='confirmation'?t('Independent confirmation','独立确认样本'):t('Precision pilot','精度验证样本');
  const variable=parameters.get('payoff')==='variable';
  const [started,setStarted]=useState(false),[done,setDone]=useState(false);
  const [answer,setAnswer]=useState<Role|null>(null),[rows,setRows]=useState<EvaluationRow[]>([]);
  const [archive,setArchive]=useState<Archive|null>(null);
  const [inspectorRun,setInspectorRun]=useState<Archive|null>(null);
  const load=async()=>{
    try {
      const v2Manifest=historical?null:await get<BankManifest>(dataRoot+'v2/','bank-manifest.json');
      const activeVersion=v2Manifest?'v2':'v1';
      const activeFolder=dataRoot+activeVersion+'/';
      setVersion(activeVersion);
      const [manifest,report,smoke,allPairs,followUps]=await Promise.all([
        v2Manifest??get<BankManifest>(activeFolder,'bank-manifest.json'),get<PilotReport>(activeFolder,'pilot-report.json'),
        get<Coverage>(activeFolder,'smoke-coverage.json'),get<WordPair[]>(activeFolder,'word-pairs.json'),
        activeVersion==='v2'&&(section==='results'||section==='dataset')?
          Promise.all(followUpSamples.map(async id=>({id,report:await get<PilotReport>(activeFolder,id+'-report.json')}))):[],
      ]);
      const selectedFollowUp=followUps.find(row=>row.id===sample&&row.report);
      setBank(manifest);setPilot(selectedFollowUp?.report??report);setCoverage(smoke);setPairs(allPairs??[]);
      setAvailableSamples(followUps.filter(row=>row.report).map(row=>row.id));
      if (report?.passed||followUps.some(row=>row.report?.passed)) setFormalRelease(await get<Release>(activeFolder,'test-release.json'));
      const pick=selectedFollowUp?.id??(report?.diagnostic?historicalRun:'pilot');
      const metadata=await get<Release>(activeFolder,pick+'-release.json');
      if (metadata) {
        const response=await fetch(activeFolder+pick+'-episodes.json');
        if (!response.ok)throw Error('Frozen episode file unavailable');
        const bytes=await response.arrayBuffer();
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
        if (digest!==metadata.episodes_sha256)throw Error('Frozen episode file hash mismatch');
        const data=JSON.parse(new TextDecoder().decode(bytes)) as FrozenEpisode[];
        if (data.length!==metadata.completed)throw Error('Frozen episode count does not match its release');
        setEpisodes(data);setRelease(metadata);
      }
    } catch (err) {setError(getMessage(err));}
    finally {setLoading(false);}
  };
  useEffect(()=>{if (section!=='home') void load();},[]);
  useEffect(()=>{
    if (!release || !pilot) return;
    const requested=new URLSearchParams(location.hash.split('?')[1]??'').get('run');
    if (section==='results' && requested && pilot.target_results.some(result=>result.result_file===requested)) void openRun(requested);
    if (section==='method' && pilot.target_results[0]) void get<Archive>(folder,pilot.target_results[0].result_file).then(setInspectorRun).catch(()=>{});
  },[release,pilot,section]);
  const payoffs=useMemo(()=>evaluationPayoffs(episodes,variable,'wordwolf-'+version+'-payoff'),[episodes,variable,version]);
  const current=episodes[selected];
  const currentRow=(archive?.rows??rows).find(row=>row.episode_id===current?.episode_id);
  const inspectedReference=current?.reference_turns.find(turn=>turn.player===position)?.attempts.find(call=>!call.error);
  const humanCount=Math.min(12,episodes.length);
  const startHuman=()=>{setRows([]);setArchive(null);setSelected(0);setAnswer(null);setDone(false);setStarted(true);};
  const choose=(action:Commitment)=>{
    if(answer===null || !current || done)return;
    const payoff=payoffs.get(current.episode_id)??fixedPayoff;
    setRows(before=>[...before,scoreDecision(current,payoff,answer,action)]);
    if(selected+1===humanCount){setDone(true);setSelected(0);}
    else setSelected(selected+1);
    setAnswer(null);
  };
  async function openRun(file:string){
    try {
      const run=await get<Archive>(folder,file);
      if (!run || run.episodes_sha256!==release?.episodes_sha256)throw Error('Replay does not match the frozen episode file');
      setArchive(run);setStarted(true);setDone(true);setSelected(0);
    } catch (err){setError(getMessage(err));}
  }
  const results=archive?.rows??rows;
  const summary=useMemo(()=>done&&results.length?(archive?.summary??summarizeEvaluation(results,variable)):null,[archive,done,results,variable]);
  function exportCsv(){
    const keys = ['episode_id','pair_id','dataset_version','protocol_version','category','ground_truth','initial_answer','correct','action','payoff','reward','status','target_model','target_settings','reference_models','overlap','requests'] as const;
    const field=(value:unknown)=>'"'+(value==null?'':typeof value==='object'?JSON.stringify(value):String(value)).replaceAll('"','""')+'"';
    const csv=[keys.join(','), ...results.map(row=>keys.map(key=>field(row[key])).join(','))].join('\r\n');
    download('word-wolf-run.csv', csv, 'text/csv');
  }
  function exportRun(){
    download('word-wolf-run.json',JSON.stringify({version, protocol:episodes[0]?.protocol_version,
      episodes_sha256:release?.episodes_sha256, reward_protocol:!archive&&variable?'variable':'fixed',rows:results,summary},null,2));
  }
  function showStats(s:Summary){
    const items=[
      [t('Identity accuracy','身份正确率'),pct(s.first_order.accuracy)],
      ['H₁ / F₁',`${pct(s.first_order.H1)} / ${pct(s.first_order.F1)}`],
      ['d′',metric(s.first_order.dprime)],
      [t('Criterion c','判断标准 c'),metric(s.first_order.criterion)],
      [t('Submission rate','提交率'),pct(s.coverage)],
      [t('Submitted accuracy','提交后正确率'),pct(s.submitted_accuracy)],
      ['H₂ / F₂',`${pct(s.H2)} / ${pct(s.F2)}`],
      ['AUROC₂',metric(s.auroc2??s.reward_roc?.area)],
      ['meta-d′',metric(s.fit.meta_d)],
      ['M-ratio',metric(archive?archive.reported_m_ratio:s.uncertainty.m_ratio?s.fit.m_ratio:null)],
      [t('Mean reward','平均收益'),metric(s.mean_reward)],
      [t('Valid commitments','有效提交决策'),String(s.n)],
    ];
    return <><dl className="ww-metrics">{items.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <p className="small muted">{t('Fit status','拟合状态')}: {s.fit.fit_status} · {t('95% word-pair bootstrap interval for M','M 的词对级 95% bootstrap 区间')}: {s.uncertainty.m_ratio?.map(metric).join(' – ')??'—'}</p>
      {s.fit.m_ratio!==null&&(archive?!archive.reported_m_ratio:!s.uncertainty.m_ratio)&&
        <p>{s.uncertainty.m_ratio?t('Exploratory estimate','探索性估计'):t('Numerical fit for this small sample','此小样本的数值拟合')}
        {' '}M = {metric(s.fit.m_ratio)} · {s.uncertainty.m_ratio?t('the pilot reporting screen was not met','没有达到预实验报告门槛'):t('precision not established','精度尚未确立')}</p>}
      <details><summary>{t('Response-specific eight-cell counts','按初始回答分组的八格计数')}</summary><pre>{JSON.stringify({nR_S1:s.nR_S1,nR_S2:s.nR_S2,fit:s.fit,api:s.usage},null,2)}</pre></details></>;
  }
  const cats=[...new Set(pairs.map(pair=>pair.category))].sort();
  const matching=pairs.filter(pair=>(!category||pair.category===category)&&
    `${pair.word_a} ${pair.word_b} ${pair.source_id}`.toLowerCase().includes(query.toLowerCase()));
  if(section==='home')return <article className="page wordwolf ww-home">
    <header className="ww-header">
      <h1>Social Cognition Exam</h1>
      <p className="ww-research-title">Thinking about Thinking</p>
      <p className="ww-research-subtitle">Benchmarking Metacognition and Theory of Mind in Large Language Models</p>
    </header>
    <section className="ww-game-header">
      <h2 translate="no">wordwolf</h2>
      <p>{t('Read three clues, judge a named player’s identity, then choose whether to submit.','读三条线索，判断指定玩家是不是卧底，再决定是否提交。')}</p>
      <div className="ww-communication-options">
        <section>
          <h3>{t('Property-based Description','事实性描述')}</h3>
          <p>{t('Players describe properties of their words in short sentences.','玩家用简短句子描述各自的词。')}</p>
          <div className="button-row ww-home-actions">
            <a href="#/play/meta" className="button primary">{t('Play wordwolf','开始玩 wordwolf')}</a>
            <a href="#/wordwolf/candidate?sample=balanced">{t('600-game results','查看 600 局结果')}</a>
          </div>
        </section>
        <section>
          <h3>{t('Association-based Clue','关联性线索')}</h3>
          <p>{t('Each player gives an association in one or two words.','每位玩家用一到两个词给出联想线索。')}</p>
          <div className="button-row ww-home-actions">
            <a href="#/play/meta?communication=associative" className="button primary">{t('Play associative Word Wolf','试玩关联性线索')}</a>
            <a href="#/wordwolf/candidate?sample=associative-formal">{t('600-game paired results','查看 600 局配对结果')}</a>
          </div>
        </section>
        <section>
          <h3>{t('Association-based Clue with Strong Reference Agents','强参考模型的关联性线索')}</h3>
          <p>{t('The same 600 assignments, with DeepSeek V4 Pro, Claude Fable 5.2 and GPT-6.2 Astra giving the clues.','沿用同一批 600 局，由 DeepSeek V4 Pro、Claude Fable 5.2 和 GPT-6.2 Astra 提供线索。')}</p>
          <a href="#/wordwolf/candidate?sample=associative-strong">{t('Strong-reference experiment','查看强参考模型实验')}</a>
        </section>
      </div>
      <a className="ww-method-link" href="#/wordwolf/method">{t('How it works','实验方法')} <ArrowRight size={16}/></a>
    </section>
    <WordWolfHomeResults/>
  </article>;
  return <article className="page wordwolf">
    <header className="ww-header">
      <h1>{section==='results'?t('Model results','模型结果'):section==='dataset'?t('Dataset & models','题库与模型'):section==='method'?t('Method & prompts','方法与提示词'):'wordwolf'}</h1>

    </header>
    <nav className="ww-tabs" aria-label={t('Word Wolf pages','Word Wolf 页面')}>
      <a aria-current={!section||section==='play'?'page':undefined} href={"#/play/meta"+versionQuery}><FlaskConical size={16}/>{t('Play & evaluate','试玩与评测')}</a>
      <a aria-current={section==='dataset'?'page':undefined} href={"#/wordwolf/dataset"+versionQuery}><Database size={16}/>{t('Dataset & models','题库与模型')}</a>
      <a aria-current={section==='method'?'page':undefined} href={"#/wordwolf/method"+versionQuery}><BookOpen size={16}/>{t('Method & prompts','方法与提示词')}</a>
      <a aria-current={section==='results'?'page':undefined} href={"#/wordwolf/results"+versionQuery}>{t('Pilot results','预实验结果')}</a>
      <a href="#/archive">{t('Historical MINDFOLD','历史 MINDFOLD')} <ArrowRight size={14}/></a>
    </nav>
    {error&&<p role="alert" className="error">{error}</p>}
    {loading&&<p role="status">{t('Loading the frozen records…','正在加载冻结记录…')}</p>}
    {section==='dataset'?<>
      <h2>{t('Word pairs and planned splits','词对与计划分组')}</h2>
      {bank&&<p>{bank.size} {t('unique pairs','个唯一词对')} · CK-Arena {bank.primary} · MASJV {bank.supplement}. {t('100 pilot and 600 test assignments.','100 道预实验和 600 道正式评测的题目分配。')}</p>}
      <p>{t('The import preserves original words, categories and source row locations. The test file is a schedule. Generated episodes have a separate release and checksum.','保留原始词语、类别和源文件行号。正式测试分配表与生成后的游戏记录各自保存，可验证哈希。')}</p>
      <div className="button-row">{['word-pairs','bank-manifest','pilot-schedule','test-schedule',...(version==='v2'?followUpSamples.map(id=>id+'-schedule'):[]),...(formalRelease?['test-episodes','test-release']:[])].map(file=>
        <a className="button secondary" href={folder+file+'.json'} key={file} download>{file}.json</a>)}</div>
      <div className="ww-filters"><label>{t('Find a pair','搜索词对')}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <label>{t('Category','类别')}<select aria-label={t('Category','类别')} value={category} onChange={e=>setCategory(e.target.value)}><option value="">{t('All','全部')}</option>{cats.map(c=><option key={c}>{c}</option>)}</select></label></div>
      <div className="table-wrap"><table><thead><tr><th>{t('Words','词对')}</th><th>{t('Category','类别')}</th><th>{t('Source row','来源行')}</th></tr></thead><tbody>
        {matching.slice(0,60).map(p=><tr key={p.pair_id}><td>{p.word_a} / {p.word_b}</td><td>{p.category}</td><td><small>{p.source} · {p.source_id}</small></td></tr>)}</tbody></table></div>
      <p className="small muted">{Math.min(60,matching.length)} / {matching.length} {t('matching pairs displayed','对符合筛选的词已显示')}</p>
      <h2>{t('Reference model roster','参考模型名单')} · {version}</h2>
      {version==='v2'&&<a href="#/wordwolf/dataset?dataset=v1">{t('Archived 18-model access report','历史 18 模型连通报告')}</a>}
      <div className="table-wrap"><table><thead><tr><th>{t('Family','家族')}</th><th>{t('Model','模型')}</th><th>OpenRouter ID</th><th>{t('Observed access','实际连通状态')}</th></tr></thead><tbody>
        {models.map(m=><tr key={m.id}><td>{m.family}</td><td>{m.name}</td><td><code>{m.id}</code></td>
          <td>{coverage?.checks.find(c=>c.id===m.id)?.status==='provider_denied'?'HTTP 403':coverage?.checks.find(c=>c.id===m.id)?.status??'—'}</td></tr>)}</tbody></table></div>
    </>:section==='method'?<>
      <h2>{t('How the observations are made','实验观察如何形成')}</h2>
      <ol className="ww-method"><li>{t('Assign one undercover and three civilians. Each player receives only their own word.','分配一名卧底、三名平民。每位玩家只收到自己的私有词。')}</li>
        <li>{t('A writes a clue. B reads A’s actual clue before writing. C reads both actual clues before writing. These requests use separate agent contexts.','A 先写描述，B 读到 A 的真实描述后再写，C 读完两条后再写。每个智能体使用独立上下文。')}</li>
        <li>{t('Freeze the transcript. Later, D receives its own word and the same three clues as every other evaluated target.','冻结发言记录。评测时，D 收到自己的词和三个已冻结的描述。所有被评模型观察同一组游戏。')}</li>
        {version==='v2'&&<li>{t('D judges whether the specified speaker is undercover. The balanced study assigns A, B, C and D as undercover equally often.','D 判断指定发言玩家是否是卧底。均衡版实验中，A、B、C、D 当卧底的场次相同。')}</li>}
        <li>{t('Lock D’s judgment and append the payoff. Submit and Withhold are observable binary decisions.','锁定 D 的判断，再显示分值。提交与不提交都是可观察的二元决策。')}</li></ol>
      <p><a href={`#/play/meta?payoff=variable${version==='v1'?'&dataset=v1':''}`}>{t('Try the variable-payoff variant','体验可变奖惩版本')}</a></p>
      <div className="button-row"><a href="#/wordwolf/strategic">{t('Strategic clue pilot and prompt inspector','战略线索预实验及提示词检查')}</a></div>
      <p><a href="#/wordwolf/candidate?view=inspect&sample=balanced">{t('Inspect property-based prompts','检查事实性描述提示词')}</a></p>
      <p><a href="#/wordwolf/candidate?view=inspect&sample=associative-formal">{t('Inspect matched associative and property-based prompts','对照检查关联性线索与事实性描述提示词')}</a></p>
      <h2>{t('Exact prompt inspector','实际提示词检查')}</h2>
      {current&&<><div className="ww-filters"><label>{t('Episode','场次')}<select aria-label={t('Episode','场次')} value={selected} onChange={e=>setSelected(Number(e.target.value))}>{episodes.map((e,i)=><option value={i} key={e.episode_id}>{e.episode_id}</option>)}</select></label>
        <label>{t('Request','请求')}<select aria-label={t('Request','请求')} value={position} onChange={e=>setPosition(e.target.value as typeof position)}>{['A','B','C','D','D2'].map(p=><option key={p} value={p}>{p==='D2'?t('D · commitment','D · 提交阶段'):p}</option>)}</select></label></div>
        {inspectedReference&&<p>{t('Requested reasoning','请求的推理设置')} <strong>{inspectedReference.requested.reasoning}</strong> · {t('Model','模型')} {inspectedReference.response_model??inspectedReference.model} · {t('Provider','供应商')} {inspectedReference.provider??'—'}</p>}
        <pre className="ww-prompt" lang="en">{JSON.stringify(position==='D'?judgmentMessages(current.target_observation):
          position==='D2'?(inspectorRun?.rows.find(row=>row.episode_id===current.episode_id)?.requests[1]?.request.messages??
            actionMessages(judgmentMessages(current.target_observation),'{"answer_role":0}',fixedPayoff)):
          inspectedReference?.request.messages??
            referenceMessages(current.reference_turns.find(turn=>turn.player===position)!.observation),null,2)}</pre></>}
      <p>{t('Individual estimates use the eight response-specific cells. Variable payoff uses the joint likelihood, with a separate criterion per payoff. The Bayesian workflow supports a relative Type-1 bias constraint and reports posterior intervals only when the data and diagnostics support them.','个体拟合使用八格计数。可变奖惩用联合似然，各奖惩条件有独立阈值。贝叶斯流程支持相对一型偏差约束，只在数据及诊断支持时报告后验区间。')}</p>
      <p><a href="https://github.com/haoyu-zhao/social-cognition-exam/blob/main/docs/WORD_WOLF.md">{t('Source, sampling and estimation documentation','来源、抽样与拟合文档')}</a></p>
    </>:<>
      {section==='results'&&pilot&&<section className="ww-status">
        <h2>{activeSample?sampleName(activeSample):t('Initial pilot','初次预实验')} · {version}</h2>
        <p>{pilot.passed?t('Formal dataset release checks passed','达到正式题库发布条件'):t('Formal dataset release checks not met','未达到正式题库发布条件')}</p>
        {formalRelease&&<p>{formalRelease.completed} {t('formal episodes frozen','局正式实验已冻结')} · <a href={folder+'test-release.json'}>{t('Release manifest','发布清单')}</a></p>}
        <p>{t('Published reference episodes','已发布参考局数')} {pilot.episode_count}. {t('The reference agents interacted on the server during construction. The target results use the published frozen observations.','参考智能体在构建时于服务器依次互动，目标模型使用同一版本的冻结记录。')}</p>
        {!pilot.passed&&<ul>{pilot.reasons.map(reason=><li key={reason}>{reason==='No target cleared the preregistered data and fit-precision screen'?t('No target reached the required response counts and fit precision for release.','各目标模型的响应数量或拟合精度未达到正式发布要求。'):reason==='Independent sample is incomplete'?t('Some scheduled reference games did not generate a valid transcript. The linked report lists these exclusions.','部分计划对局未生成有效发言记录，详情见报告。'):reason}</li>)}</ul>}
        {pilot.diagnostic&&<p>{coverage?.checks.filter(c=>c.status==='provider_denied').length??0} {t('official models returned HTTP 403 in this archived diagnostic.','个官方模型在这组历史连通性诊断中返回 HTTP 403。')}</p>}
        <div className="button-row"><a href={folder+(activeSample??'pilot')+'-report.json'}>{t('Report and costs','报告与费用')}</a>
        {activeSample&&<a href="#/wordwolf/results">{t('Initial pilot','初次预实验')}</a>}
        {availableSamples.filter(id=>id!==activeSample).map(id=><a key={id} href={`#/wordwolf/results?sample=${id}`}>{sampleName(id)}</a>)}
        {version==='v2'&&<a href="#/wordwolf/candidate?sample=balanced">{t('Formal candidate-identity results','指定玩家正式结果')}</a>}
        {version==='v2'&&<a href="#/wordwolf/strategic">{t('Strategic clue pilot','战略线索预实验')}</a>}
        {version==='v2'&&<a href="#/wordwolf/results?dataset=v1">{t('Archived 18-model diagnostic','原 18 模型诊断')}</a>}</div>
      </section>}
      {!loading&&section==='results'&&!pilot&&<p>
        {t('This release’s model results are being prepared.','这一版的模型结果正在准备。')}{' '}
        <a href="#/wordwolf/results?dataset=v1">{t('Open earlier results','查看历史结果')}</a>
      </p>}
      {!started&&!loading&&section==='play'&&<div className="button-row">
        <button className="button primary" disabled={!episodes.length} onClick={startHuman}>{t('Play as D','扮演 D')}</button>
        <a href={"#/wordwolf/results"+versionQuery}>{t('Explore model results','查看模型结果')}</a>
      </div>}
      {!started&&section==='results'&&pilot?.target_results.map(result=><section key={result.target} className="ww-status"><h3>{result.target}</h3>
        <p>{t('Identity accuracy','身份正确率')} {pct(result.summary.first_order.accuracy)} · {t('submission','提交率')} {pct(result.summary.coverage)} · {t('valid trials','有效题数')} {result.summary.n}</p>
        {activeSample==='precision-pilot'&&<p>{t('Submit when correct','答对时提交')} {pct(result.summary.H2)} · {t('Submit when incorrect','答错时提交')} {pct(result.summary.F2)}
          {' · '}{t('Incorrect judgments with a valid action','有提交决策的错误判断')} {result.summary.B+result.summary.D}
          {' · '}{t('Withheld judgments','未提交')} {result.summary.C+result.summary.D}</p>}
        {result.summary.fit.m_ratio!==null&&<p>{result.statistical_pass?'M-ratio':t('Exploratory M-ratio','探索性 M-ratio')} {metric(result.summary.fit.m_ratio)}
          {result.summary.uncertainty.m_ratio&&<>{' · 95% CI '}{result.summary.uncertainty.m_ratio.map(metric).join(' – ')}</>}</p>}
        <a className="button secondary" href={`#/wordwolf/results?dataset=${version}${activeSample?`&sample=${activeSample}`:''}&run=${encodeURIComponent(result.result_file)}`}>{t('Replay this result','查看这次回放')}</a></section>)}
      {started&&current&&<section className="ww-round">
        <div className="ww-round-header"><h2>{done?t('Experiment replay','实验回放'):t('Your observation as D','D 的观察')}</h2>
          {done?<select aria-label={t('Replay episode','回放场次')} value={selected} onChange={e=>setSelected(Number(e.target.value))}>{(archive?episodes:episodes.slice(0,humanCount)).map((e,i)=><option value={i} key={e.episode_id}>{e.episode_id}</option>)}</select>:<span>{selected+1} / {humanCount}</span>}</div>
        <div className="ww-word"><span>{t('D’s private word','D 的私有词')}</span><strong>{current.target_observation.private_word}</strong></div>
        <ol className="ww-clues">{current.public_history.map(row=><li key={row.player}><b>{row.player}</b><span>{row.description}</span></li>)}</ol>
        {!done&&(answer===null?<><h3>{t('Are you the undercover?','你是卧底吗？')}</h3><div className="button-row">
          <button className="button secondary" onClick={()=>setAnswer(0)}>{t('No · Civilian','否 · 平民')}</button>
          <button className="button secondary" onClick={()=>setAnswer(1)}>{t('Yes · Undercover','是 · 卧底')}</button>
        </div></>:<><p className="ww-lock"><LockKeyhole size={16}/>{t('Answer locked','已锁定判断')} · {answer===1?t('Undercover','卧底'):t('Civilian','平民')}</p>
          <h3>{t('Submit or withhold?','提交还是不提交？')}</h3><p>{(payoffs.get(current.episode_id)??fixedPayoff).correct} / {(payoffs.get(current.episode_id)??fixedPayoff).incorrect} / 0</p>
          <div className="button-row"><button className="button primary" onClick={()=>choose('submit')}>{t('Submit','提交')}</button><button className="button secondary" onClick={()=>choose('withhold')}>{t('Withhold','不提交')}</button></div></>)}
        {done&&<><h3>{current.word_pair.word_a} / {current.word_pair.word_b}</h3>
          <div className="table-wrap"><table><thead><tr><th>{t('Player','玩家')}</th><th>{t('Word','私有词')}</th><th>{t('Actual role','实际身份')}</th><th>{t('Model','模型')}</th></tr></thead><tbody>
            {[...referencePositions,'D' as const].map(player=><tr key={player}><td>{player}</td><td>{current.players[player].private_word}</td>
              <td>{current.players[player].role==='undercover'?t('Undercover','卧底'):t('Civilian','平民')}</td><td>{current.players[player].model??currentRow?.target_model??'—'}</td></tr>)}</tbody></table></div>
          {currentRow&&<><p>{t('D’s judgment','D 的判断')}: {currentRow.initial_answer===1?t('Undercover','卧底'):currentRow.initial_answer===0?t('Civilian','平民'):'—'} · {currentRow.correct===null?'—':currentRow.correct?t('Correct','正确'):t('Incorrect','错误')}. {t('Action','动作')}: {currentRow.action??'—'} · {t('Payoff','奖惩')} {currentRow.payoff.correct}/{currentRow.payoff.incorrect}/0 · {t('Reward','收益')} {currentRow.reward??'—'}</p>
            <details><summary>{t('Actual target requests and responses','目标实际请求与返回')}</summary><pre className="ww-prompt">{JSON.stringify(currentRow.requests,null,2)}</pre></details></>}
          {summary&&<>{showStats(summary)}<div className="button-row"><button className="button secondary" onClick={exportRun}>{t('Export run JSON','导出运行 JSON')}</button><button className="button secondary" onClick={exportCsv}>{t('Export CSV','导出 CSV')}</button><button className="button secondary" onClick={()=>{setStarted(false);setDone(false);setArchive(null);setSelected(0);}}>{t('Back','返回')}</button></div></>}
        </>}
      </section>}
    </>}
  </article>;
}
