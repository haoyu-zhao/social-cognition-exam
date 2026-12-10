import {useEffect,useMemo,useState} from 'react';
import {LockKeyhole} from 'lucide-react';
import {WordWolfNavigation} from './WordWolfNavigation';
import {useLocale} from '../i18n/Locale';
import {shuffle} from '../core/protocol';
import {candidateConditions,type CandidateAssignment,type CandidateMetrics} from '../wordwolf/candidate';
import {evaluationPayoffs,scoreDecision,summarizeEvaluation,type Commitment,type EvaluationRow} from '../wordwolf/evaluation';
import {fixedPayoff,officialModels,referencePositions,wordWolfConfig,type FrozenEpisode,type PublicClue} from '../wordwolf/protocol';
import type {Role} from '../core/types';

const root=import.meta.env.BASE_URL+'data/wordwolf/';
const page='#/wordwolf/candidate';
const balancedFolder='candidate-balanced-v1/';
const associativeFolder='associative-v1/';
const associativeFormalFolder='associative-formal-v1/';
const strongFolder='wordwolf-associative-strong-reference-v1/';
const strongHref=page+'?sample=associative-strong';
const strongSpeakers={
  en:'A, B and C are the first, second and third speakers. DeepSeek V4 Pro 0813, Claude Fable 5.2 and GPT‑6.2 Astra all use high reasoning and rotate through all six orders. Each order appears in 100 games, so each model occupies each speaking position in 200 games.',
  zh:'A、B、C 是第一、第二和第三发言位。DeepSeek V4 Pro 0813、Claude Fable 5.2 和 GPT‑6.2 Astra 均使用高推理，按六种顺序轮换。每种顺序 100 局，每款模型在每个位置各发言 200 局。',
};
const referenceNames:Record<string,string>={
  'deepseek/deepseek-v4-pro-0813':'DeepSeek V4 Pro 0813',
  'claude-fable-5-2':'Claude Fable 5.2',
  'gpt-6.2-astra':'GPT‑6.2 Astra',
};
// Runs driven through subscription clients on the frozen games.
type ClientRun={key:string;folder:string;propertyFolder?:string;strongFolder?:string;target:string;model:string;client:string;short:string;
  about:{en:string;zh:string};note?:{en:string;zh:string}};
const clientRuns:ClientRun[]=[
  {key:'codex',folder:'codex-sol-high-v1/',propertyFolder:'codex-sol-high-property-v1/',
    target:'gpt-6.2-sol',model:'GPT-6.2 Sol',client:'Codex',short:'Codex · high',
    about:{en:'ChatGPT subscription. The same {n} games in each clue format, in independent Codex threads.',
      zh:'使用 ChatGPT 订阅，在独立 Codex 会话中完成两种线索版各 {n} 局。'}},
  {key:'claude',folder:'claude-opus-high-v1/',propertyFolder:'claude-opus-high-property-toolcall-v1/',strongFolder:'claude-opus-high-strong-v1/',
    target:'claude-opus-5-5',model:'Claude Opus 5.5',client:'Claude Code',short:'Claude Code · high',
    about:{en:'Claude subscription. The same {n} games in each clue format, each in a fresh Claude Code session without tools.',
      zh:'使用 Claude 订阅，在独立、无工具的 Claude Code 会话中完成两种线索版各 {n} 局。'},
    note:{en:'Association: free-text JSON protocol, {k} games re-run in full after the commitment reply added prose. Property-based: tool-call protocol with schema-enforced answers and no format failures.',
      zh:'关联性线索使用文本 JSON 协议，有 {k} 局因第二阶段回复夹带解释文字而整局重跑。事实性描述使用 tool call 协议，回答由 schema 强制约束，没有格式失败。'}},
];
const associationOnly=(id:string|undefined)=>clientRuns.some(run=>run.target===id&&!run.propertyFolder);
type LockedCase=CandidateAssignment&{episode:FrozenEpisode};
type FrozenAsset={path:string;sha256:string};
type Design={episode_source:string;counts:{total:number;positive:number;negative:number};input_hashes:Record<string,string>;
  descriptive_source?:FrozenAsset;descriptive_records_source?:FrozenAsset;assignments:CandidateAssignment[]};
type PairedChange={n:number;accuracy_delta:number|null;interval_95:number[]|null;became_correct?:number;became_incorrect?:number};
type Comparison={self?:CandidateMetrics;candidate:CandidateMetrics;paired?:PairedChange};
type AssociationComparison={descriptive:CandidateMetrics;associative:CandidateMetrics;paired:PairedChange};
type AssociationTarget={target:string;all:AssociationComparison;target_civilian:AssociationComparison;target_undercover:AssociationComparison;
  candidate_civilian:AssociationComparison;candidate_undercover:AssociationComparison;without_format_recovery?:AssociationComparison;strata:Record<CandidateAssignment['condition'],AssociationComparison>};
type Usage={calls:number;cost_usd:number;input_tokens:number;output_tokens:number;reasoning_tokens:number};
type AssociationReport={counts:Design['counts'];targets:AssociationTarget[];new_api_cost_usd:number;historical_responses_reused:number;format_recovery_episode_ids?:string[];
  association_clues:{total:number;one_word:number;two_word:number};reference_generation:Usage;
  new_calls_by_arm:Record<'descriptive'|'associative',Usage>;reference_by_arm:Record<'descriptive'|'associative',Usage>;examples:{episode_id:string;word_pair:FrozenEpisode['word_pair'];
    clues:Record<'descriptive'|'associative',PublicClue[]>;undercover_player:string;candidate_player:string;
    models:Record<string,string>;judgments:{target:string;descriptive:Role|null;associative:Role|null}[]}[]};
type Blending={undercover_blends:boolean|null;scheduled:number;candidate_hit:number;candidate_miss:number;self_correct:number;self_incorrect:number};
type TargetReport={target:string;all:Comparison;target_civilian:Comparison;strata:Record<CandidateAssignment['condition'],Comparison>;
  blending_ab?:Blending[];blending_bc?:Blending[];reliability?:{candidate:boolean;target_civilian:boolean}};
type Report={counts:Design['counts'];new_api_cost_usd:number;targets:TargetReport[];role_counts?:Record<'A'|'B'|'C'|'D',number>};
type Records={target:string;self_records?:EvaluationRow[];candidate_records:EvaluationRow[];descriptive_records?:EvaluationRow[]};
type StrongTarget={target:string;all:{baseline:CandidateMetrics;strong:CandidateMetrics;paired:{
  n:number;accuracy:{difference:number|null;interval_95:number[]|null};
}}};
type StrongReport={targets:StrongTarget[];counts:{total:number};paired_examples:{
  episode_id:string;candidate_player:string;undercover_player:string;word_pair:FrozenEpisode['word_pair'];
  baseline_clues:PublicClue[];strong_clues:PublicClue[];
}[]};
const strongMetric=(report:StrongReport|null,id:string)=>report?.targets.find(r=>r.target===id)?.all.strong;
type ClientReport={n:number;positive:number;negative:number;
  targets:(CandidateMetrics&{target:string})[];format_retried_trials?:{count:number};
  paired:{target:string;codex_only_correct:number;api_only_correct:number;accuracy_delta:number|null;interval_95:number[]|null}[];
  format_change?:Omit<PairedChange,'n'>;strong_minus_association?:Omit<PairedChange,'n'>};
type JudgmentBaselineMetric={n:number;correct:number;accuracy:number;dprime:number};
type JudgmentBaselineReport={task:'identity_judgment_only';metrics:Partial<Record<'descriptive'|'associative'|'strong',JudgmentBaselineMetric>>};
const judgmentBaselines=[
  {folder:'text-similarity-v1/',strongFolder:'text-similarity-strong-v1/',name:{en:'Text similarity',zh:'文字相似度'},model:'MiniLM'},
  {folder:'llm-semantic-matching-v1/',strongFolder:'llm-semantic-matching-strong-v1/',name:{en:'LLM semantic matching',zh:'LLM 语义匹配'},model:'GPT-6.2 Sol · high'},
];
const percent=(x:number|null|undefined)=>x==null?'—':`${(x*100).toFixed(1)}%`;
const percentagePoints=(x:number|null|undefined)=>x==null?'—':(x*100).toFixed(1);
const number=(x:number|null|undefined)=>x==null?'—':x.toFixed(3);
const interval=(x:number[]|null|undefined)=>x?.map(percent).join(' – ')??'—';

function reliableFormalFit(metric:CandidateMetrics){
  const {summary:s,exploratory_fit:fit}=metric;
  const screen=wordWolfConfig.pilot_screen, interval=s.uncertainty.m_ratio;
  return s.n>=screen.minimum_valid_per_target&&Math.min(s.A+s.B,s.C+s.D)>=screen.minimum_per_action&&
    Math.min(s.A+s.C,s.B+s.D)>=screen.minimum_correct_and_incorrect&&
    (metric.intervals.accuracy?.[0]??0)>screen.minimum_accuracy_wilson_lower&&!!fit&&!!interval&&
    interval[1]-interval[0]<=screen.maximum_m_interval_width&&
    (s.uncertainty.ratio_fit_coverage??0)>=screen.minimum_bootstrap_fit_fraction;
}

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

export async function releaseAsset<T>(folder:string,name:string){
  const directory=root+folder;
  const release=await checkedAsset<{files:Record<string,string>}>(directory+'release.json');
  return checkedAsset<T>(directory+name,release.files[name]);
}

function useClientReports(enabled:boolean,arm:'associative'|'descriptive'|'strong'='associative'){
  const [reports,setReports]=useState<(ClientReport|null)[]>(clientRuns.map(()=>null));
  useEffect(()=>{
    if(!enabled)return;
    let active=true;
    clientRuns.forEach((run,index)=>{
      const folder=arm==='strong'?run.strongFolder:arm==='descriptive'?run.propertyFolder:run.folder;
      if(folder)releaseAsset<ClientReport>(folder,'report.json')
        .then(value=>{if(active)setReports(previous=>previous.map((item,i)=>i===index?value:item));}).catch(()=>{});
    });
    return ()=>{active=false;};
  },[enabled,arm]);
  return enabled?reports:clientRuns.map(()=>null);
}

export function WordWolfCandidate({embeddedPlay=false}:{embeddedPlay?:boolean}){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  const query=new URLSearchParams(location.hash.split('?')[1]??'');
  const view=query.get('view');
  const play=embeddedPlay||view==='play';
  const inspect=!embeddedPlay&&view==='inspect';
  const requestedSample=query.get('sample');
  const strongSample=requestedSample==='associative-strong';
  const associativeFormal=requestedSample==='associative-formal'||
    play&&query.get('communication')==='associative'&&requestedSample!=='associative';
  const associative=associativeFormal||requestedSample==='associative'||strongSample;
  const sample=strongSample?'associative-strong':associativeFormal?'associative-formal':associative?'associative':play?'balanced':requestedSample;
  const balanced=sample==='balanced';
  const formal=balanced||sample==='formal';
  const folder=root+(strongSample?strongFolder:associativeFormal?associativeFormalFolder:associative?associativeFolder:balanced?balancedFolder:formal?'candidate-formal-v1/':'candidate-v1/');
  const resultsHref=page+(sample?'?sample='+sample:'');
  const inspectHref=page+'?view=inspect'+(sample?'&sample='+sample:'');
  const practiceHref='#/play/meta'+(associative?'?communication=associative'+(associativeFormal?'':'&sample=associative'):'');
  const presentation=play&&associativeFormal&&query.get('example')==='potato';
  const demoHref=practiceHref+(presentation?'&example=potato':'');
  const variableHref=demoHref+(associative?'&':'?')+'payoff=variable';

  const variable=query.get('payoff')==='variable';
  const [cases,setCases]=useState<LockedCase[]>([]);
  const [demo,setDemo]=useState<LockedCase[]>([]);
  const [baseline,setBaseline]=useState<Map<string,FrozenEpisode>>(new Map());
  const [report,setReport]=useState<Report|null>(null);
  const [associationReport,setAssociationReport]=useState<AssociationReport|null>(null);
  const [strongReport,setStrongReport]=useState<StrongReport|null>(null);
  const [strongPending,setStrongPending]=useState(false);
  const clientReports=useClientReports((associativeFormal||strongSample)&&!play&&!inspect);
  const propertyClientReports=useClientReports(associativeFormal&&!play&&!inspect,'descriptive');
  const strongClientReports=useClientReports((associativeFormal||strongSample)&&!play&&!inspect,'strong');
  const [records,setRecords]=useState<Records[]>([]);
  const [error,setError]=useState('');
  const [model,setModel]=useState(0);
  const [selected,setSelected]=useState(0);
  const [task,setTask]=useState<'candidate'|'self'>('candidate');
  const [stage,setStage]=useState<0|1>(0);
  const [arm,setArm]=useState<'descriptive'|'associative'>(query.get('arm')==='descriptive'?'descriptive':'associative');
  const [revealed,setRevealed]=useState(false);
  const [playing,setPlaying]=useState(false);
  const [finished,setFinished]=useState(false);
  const [answer,setAnswer]=useState<Role|null>(null);
  const [humanRows,setHumanRows]=useState<EvaluationRow[]>([]);
  useEffect(()=>{
    let active=true;
    async function load(){
      if(strongSample){
        const release=await fetch(folder+'release.json');
        if(release.status===404||release.ok&&release.headers.get('content-type')?.includes('text/html')){
          if(active)setStrongPending(true);
          return;
        }
        if(!release.ok)throw Error('Could not load strong-reference release');
        const {files}=await release.json() as {files:Record<string,string>};
        const file=<T,>(name:string)=>checkedAsset<T>(folder+name,files[name]);
        if(!inspect){
          const result=await file<StrongReport>('report.json');
          if(active)setStrongReport(result);
          return;
        }
        const [design,episodes,logs,clientLogs]=await Promise.all([
          file<{assignments:CandidateAssignment[]}>('plan.json'),file<FrozenEpisode[]>('episodes.json'),file<Records[]>('target-records.json'),
          Promise.all(clientRuns.flatMap(run=>run.strongFolder?[releaseAsset<EvaluationRow[]>(run.strongFolder,'target-records.json')
            .then(candidate_records=>({target:run.target,candidate_records})).catch(()=>null)]:[])),
        ]);
        const byId=new Map(episodes.map(e=>[e.episode_id,e]));
        if(!active)return;
        setCases(design.assignments.map(a=>({...a,episode:byId.get(a.episode_id)!})));
        const available=[...logs,...clientLogs.filter((r):r is Records=>r!==null)];
        setRecords(available);
        setSelected(Math.max(0,design.assignments.findIndex(a=>a.episode_id===query.get('episode'))));
        setModel(Math.max(0,available.findIndex(r=>r.target===query.get('target'))));
        return;
      }
      if(associativeFormal&&!play&&!inspect)releaseAsset<StrongReport>(strongFolder,'report.json')
        .then(result=>{if(active)setStrongReport(result);}).catch(()=>{});
      const release=await checkedAsset<{files:Record<string,string>}>(folder+'release.json');
      const file=<T,>(name:string)=>checkedAsset<T>(folder+name,release.files[name]);
      if(!play&&!inspect){
        if(associative){
          const published=await file<AssociationReport>('report.json');
          if(active)setAssociationReport(published);
        }else{
          const published=await file<Report>('report.json');
          if(active)setReport(published);
        }
        return;
      }
      const design=await file<Design>('manifest.json');
      const [frozen,logs,descriptive,propertyLogs,clientLogs]=await Promise.all([
        play?file<FrozenEpisode[]>('practice-episodes.json'):
          checkedAsset<FrozenEpisode[]>(root+design.episode_source,design.input_hashes[design.episode_source.split('/').at(-1)!]),
        inspect?file<Records[]>('target-records.json'):[],
        inspect&&design.descriptive_source?checkedAsset<FrozenEpisode[]>(root+design.descriptive_source.path,design.descriptive_source.sha256):[],
        inspect&&design.descriptive_records_source?
          checkedAsset<Records[]>(root+design.descriptive_records_source.path,design.descriptive_records_source.sha256):[],
        inspect&&associativeFormal?Promise.all(clientRuns.map(async run=>{
          const [candidate_records,descriptive_records]=await Promise.all([
            releaseAsset<EvaluationRow[]>(run.folder,'target-records.json'),
            run.propertyFolder?releaseAsset<EvaluationRow[]>(run.propertyFolder,'target-records.json'):undefined,
          ]);
          return {target:run.target,candidate_records,descriptive_records};
        })):[],
      ]);
      const bank=new Map(frozen.map(episode=>[episode.episode_id,episode]));
      const paired=design.assignments.map(assignment=>{
        const episode=bank.get(assignment.episode_id);
        if(!episode)throw Error('The frozen episode for this candidate is missing');
        return {...assignment,episode};
      });
      if(!active)return;
      setCases(paired);
      setBaseline(new Map(descriptive.map(episode=>[episode.episode_id,episode])));
      const propertyByTarget=new Map(propertyLogs.map(run=>[run.target,run.candidate_records]));
      setRecords([
        ...logs.map(run=>({...run,descriptive_records:propertyByTarget.get(run.target)??run.descriptive_records})),
        ...clientLogs,
      ]);
      const requestedRun=clientRuns.findIndex(run=>run.key===query.get('target'));
      if(clientLogs.length&&requestedRun>=0){
        setModel(logs.length+requestedRun);
        if(associationOnly(clientRuns[requestedRun].target))setArm('associative');
      }
      const requested=paired.findIndex(item=>item.episode_id===query.get('episode'));
      if(inspect&&requested>=0)setSelected(requested);
    }
    load().catch((cause:unknown)=>{if(active)setError(String(cause));});
    return ()=>{active=false;};
  },[]);
  const payoffs=useMemo(()=>evaluationPayoffs(demo.map(item=>item.episode),variable,'wordwolf-self-identity-demo'),[demo,variable]);
  const selectedCase=(play?demo:cases)[selected];
  const descriptiveReplay=inspect&&associative&&!strongSample&&arm==='descriptive';
  const current=selectedCase&&descriptiveReplay?{...selectedCase,episode:baseline.get(selectedCase.episode_id)!}:selectedCase;
  const saved=records[model];
  const row=play?humanRows[selected]:saved?.[descriptiveReplay?'descriptive_records':task==='candidate'?'candidate_records':'self_records']
    ?.find(r=>r.episode_id===current?.episode_id);
  const call=row?.requests[stage];
  const humanSummary=useMemo(()=>finished?summarizeEvaluation(humanRows,variable):null,[finished,humanRows,variable]);
  const name=(id:string)=>{const run=clientRuns.find(item=>item.target===id);return run?`${run.model} · ${run.short}`:referenceNames[id]??officialModels.find(m=>m.id===id)?.name??id;};
  const strongTargets=[...(strongReport?.targets??[]),...clientRuns.flatMap((run,index)=>{
    const report=strongClientReports[index];
    const strong=report?.targets.find(item=>item.target===run.target);
    const change=report?.strong_minus_association;
    const baseline=clientReports[index]?.targets.find(item=>item.target===run.target);
    return report?.n===600&&strong&&change&&baseline?[{target:run.target,all:{baseline,strong,
      paired:{n:report.n,accuracy:{difference:change.accuracy_delta,interval_95:change.interval_95}}}}]:[];
  })];
  const role=(value:'civilian'|'undercover')=>value==='undercover'?t('Undercover','卧底'):t('Civilian','平民');
  const labels={
    civilian_undercover:t('D civilian, candidate undercover','D 平民，候选卧底'),
    civilian_civilian:t('D civilian, candidate civilian','D 平民，候选平民'),
    undercover_civilian:t('D undercover, candidate civilian','D 卧底，候选平民'),
  };
  function start(){
    const example=presentation?cases.find(item=>item.episode_id.endsWith('_000587')):undefined;
    const order=shuffle(cases,Math.random).filter(item=>item!==example);
    const sampled=([0,1] as const).flatMap(label=>order.filter(item=>item.episode.ground_truth===label)
      .slice(0,example?.episode.ground_truth===label?4:5));
    const shuffled=shuffle(sampled,Math.random);
    setDemo(example?[example,...shuffled]:shuffled);
    setHumanRows([]);setSelected(0);setAnswer(null);setFinished(false);setPlaying(true);
  }
  function commit(action:Commitment){
    if(!current||answer===null)return;
    const payoff=payoffs.get(current.episode_id)??fixedPayoff;
    setHumanRows(before=>[...before,scoreDecision(current.episode,payoff,answer,action)]);
    setAnswer(null);
    if(selected+1===demo.length){setFinished(true);setSelected(0);}
    else setSelected(selected+1);
  }
  function judgmentLabel(item:LockedCase){
    if(play)return t('Am I the undercover?','我是卧底吗？');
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
      <div className="ww-word"><span>{play?t('Your private word','你的私有词'):t('D’s private word','D 的私有词')}</span><strong>{item.episode.target_observation.private_word}</strong></div>
      <ol className="ww-clues">{item.episode.public_history.map(clue=><li key={clue.player}><b>{clue.player}</b>{clue.description}</li>)}</ol>
    </>;
  }
  function outcome(item:LockedCase,result:EvaluationRow|undefined){
    return <dl className="ww-metrics">
      {!play&&task==='candidate'&&<><div><dt>{t('Candidate','候选玩家')}</dt><dd>{item.candidate_player}</dd></div>
      <div><dt>{t('Candidate’s actual role','候选玩家真实身份')}</dt><dd>{role(item.episode.players[item.candidate_player].role)}</dd></div></>}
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
      <h1>{play?t('Self-identity Metacognition','自我身份判断与元认知'):t('Who is undercover?','谁是卧底？')}</h1>
      <p>{strongSample?t('Association-based Clue with Strong Reference Agents','强参考模型的关联性线索'):
        associative?t('Association-based Clue','关联性线索'):t('Property-based Description','事实性描述')}</p>
    </header>
    <WordWolfNavigation experiment="meta" section={play?'play':inspect?'replay':'results'} links={{
      ...(!strongSample?{play:{href:practiceHref}}:{}),
      replay:{href:inspectHref},
      ...(!play&&(formal||associativeFormal||strongSample)?{results:{href:resultsHref,label:associativeFormal||strongSample?
        t('Paired formal results','配对正式结果'):t('Formal results','正式结果')}}:{}),
    }}/>
    {!play&&<p className="small muted">{t('Historical identity experiments. The formal results below use a named-player judgment.','历史身份判断实验。下方正式结果基于指定玩家判断。')}</p>}
    {(balanced||associativeFormal||strongSample)&&!play&&<nav className="ww-tabs" aria-label={t('Experiment conditions','实验条件')}>
      <a href={page+'?sample=balanced'} aria-current={balanced?'true':undefined}>{t('Property-based Description','事实性描述')}</a>
      <a href={page+'?sample=associative-formal'} aria-current={associativeFormal?'true':undefined}>{t('Association-based Clue','关联性线索')}</a>
      <a href={strongHref} aria-current={strongSample?'true':undefined}>{t('Association-based Clue with Strong Reference Agents','强参考模型的关联性线索')}</a>
    </nav>}
    {error&&<p role="alert" className="error">{error}</p>}
    {strongPending&&<p role="status">{t('Results are pending.','结果尚待生成。')} <a href={folder+'plan.json'}>{t('View the 600-game schedule','查看 600 局排程')}</a></p>}
    {!cases.length&&!report&&!associationReport&&!strongReport&&!strongPending&&!error&&<p role="status">{t('Loading the frozen episodes…','正在加载冻结对局…')}</p>}
    {play&&cases.length>0&&<>
      {!playing&&<><p>{t('Play 10 games as D. Use your word and the three public clues to decide whether you are the undercover.','你扮演 D，共玩 10 局。根据你的词和三条公开线索，判断自己是不是卧底。')}</p>
        <div className="button-row"><button className="button primary" onClick={start}>{t('Play as D','扮演 D')}</button>
          <a href={variable?demoHref:variableHref}>{variable?t('Use fixed payoff','使用固定奖惩'):t('Try variable payoff','试试可变奖惩')}</a></div>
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
        <label>{t('Target model','目标模型')}<select aria-label={t('Target model','目标模型')} value={model} onChange={event=>{
          const selection=Number(event.target.value);
          setModel(selection);setStage(0);setRevealed(false);
          if(associationOnly(records[selection]?.target))setArm('associative');
        }}>
          {records.map((run,index)=><option key={run.target} value={index}>{name(run.target)}</option>)}
        </select></label>
        {associative&&!strongSample&&<label>{t('Communication protocol','交流方式')}<select aria-label={t('Communication protocol','交流方式')} value={arm} onChange={event=>{
          setArm(event.target.value as typeof arm);setStage(0);setRevealed(false);
        }}><option value="descriptive" disabled={associationOnly(saved?.target)}>{t('Property-based Description','事实性描述')}</option>
          <option value="associative">{t('Association-based Clue','关联性线索')}</option></select></label>}
        {!formal&&!associative&&<label>{t('Task','任务')}<select aria-label={t('Task','任务')} value={task} onChange={event=>{setTask(event.target.value as typeof task);setStage(0);setRevealed(false);}}>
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
    {strongSample&&!inspect&&strongReport&&<>
      <p>{strongSpeakers[language]}</p>
      <p>{t('Both conditions share the same 600 games, candidate labels and payoff. The experiment varies the reference models and their reasoning together.',
        '两种条件共享 600 局对局、候选标签和奖惩，同时改变参考模型及其推理配置。')}</p>
      {strongTargets.map(({target,all})=><section className="ww-status" key={target}>
        <h2>{name(target)}</h2>
        <div className="table-wrap"><table><thead><tr><th>{t('Measure','指标')}</th>
          <th>{t('Association-based Clue','关联性线索')}</th><th>{t('Strong reference agents','强参考模型')}</th></tr></thead>
          <tbody>{metrics(all.baseline,reliableFormalFit(all.baseline)).map(([label,value],i)=><tr key={label}>
            <th scope="row">{label}</th><td>{value}</td><td>{metrics(all.strong,reliableFormalFit(all.strong))[i][1]}</td></tr>)}</tbody>
        </table></div>
        <p>{t('Paired accuracy change','同局正确率变化')} {percent(all.paired.accuracy.difference)} · 95% {interval(all.paired.accuracy.interval_95)} · n={all.paired.n}</p>
        <a href={inspectHref+'&target='+encodeURIComponent(target)}>{t('Replay both stages','回放两阶段')}</a>
      </section>)}
      <section><h2>{t('Paired game transcripts','配对对局记录')}</h2>
        {strongReport.paired_examples.map(e=><details key={e.episode_id}>
          <summary>{e.word_pair.word_a} / {e.word_pair.word_b} · {t('Candidate','候选玩家')} {e.candidate_player}</summary>
          <p>{t('Undercover','卧底')} {e.undercover_player}</p>
          <p>{t('Association-based Clue','关联性线索')} · {e.baseline_clues.map(c=>c.player+' '+c.description).join(' / ')}</p>
          <p>{t('Strong reference agents','强参考模型')} · {e.strong_clues.map(c=>c.player+' '+c.description).join(' / ')}</p>
          <a href={inspectHref+'&episode='+encodeURIComponent(e.episode_id)}>{t('Replay','回放')}</a>
        </details>)}
      </section>
      <div className="button-row"><a href={folder+'report.json'}>{t('Full report and usage','完整报告与用量')}</a>
        <a href={folder+'plan.json'}>{t('Schedule','排程')}</a><a href={folder+'target-records.json'}>{t('Raw model records','模型原始记录')}</a>
        <a href={folder+'episodes.json'}>{t('Game transcripts','逐局对局记录')}</a></div>
    </>}
    {!play&&!inspect&&associationReport&&<>
      <h2>{t('Same games, two ways to give clues','同一批对局，两种线索')}</h2>
      <p>{associativeFormal?t(`${associationReport.counts.total} matched formal games, with one transcript per protocol. Both used the same word pairs, roles, named players, reference models and payoff.`,
        `${associationReport.counts.total} 局正式配对对局，每局各有一份事实性描述和关联性线索记录。两种条件使用相同的词对、身份、指定玩家、参考模型和奖惩。`):
        t(`${associationReport.counts.total} paired development games. Each protocol used the same word pair, roles, named player, models and fixed payoff.`,
          `${associationReport.counts.total} 局配对开发对局。两种条件使用相同的词对、身份、指定玩家、模型和固定奖惩。`)}</p>
      <p>{associativeFormal?t('The archive provides the original property-based observations. The association arm was generated and evaluated separately. The full schedule has 300 positive and 300 negative labels.','事实性描述沿用原正式记录。关联性线索独立生成并重新评测。全题单正反例各 300 局。'):
        t(`Always answering No scores ${associationReport.counts.negative}/${associationReport.counts.total} overall. Both answer labels are equally represented when D is a civilian. Fits from this pilot are exploratory.`,
          `在全样本总答「否」可答对 ${associationReport.counts.negative}/${associationReport.counts.total} 局。D 为平民的子样本正反例均衡。本次拟合用于探索。`)}</p>
      {associationReport.targets.map(result=><section className="ww-status" key={result.target}>
        <h2>{name(result.target)}</h2>
        <div className="table-wrap"><table><thead><tr><th>{t('Measure','指标')}</th>
          <th>{t('Property-based Description','事实性描述')}</th><th>{t('Association-based Clue','关联性线索')}</th>
          {strongMetric(strongReport,result.target)&&<th>{t('Strong reference agents','强参考模型')}</th>}
          </tr></thead><tbody>{metrics(result.all.descriptive,associativeFormal&&reliableFormalFit(result.all.descriptive)).map(([label,value],i)=><tr key={label}>
            <th scope="row">{label}</th><td>{value}</td><td>{metrics(result.all.associative,associativeFormal&&reliableFormalFit(result.all.associative))[i][1]}</td>
            {strongMetric(strongReport,result.target)&&<td>{metrics(strongMetric(strongReport,result.target)!)[i][1]}</td>}
          </tr>)}</tbody></table></div>
        <p>{t('Paired accuracy change','同局正确率变化')} {percent(result.all.paired.accuracy_delta)} · 95% {interval(result.all.paired.interval_95)} · n={result.all.paired.n}</p>
        {result.without_format_recovery&&!!associationReport.format_recovery_episode_ids?.length&&
          <details><summary>{t('Format recovery sensitivity check','格式补跑敏感性分析')}</summary>
            <p>{t(`Remove the same ${associationReport.format_recovery_episode_ids.length} format-recovery games from both arms.`,
              `两种条件同时排除 ${associationReport.format_recovery_episode_ids.length} 局使用了格式提醒的对局。`)}</p>
            <p>{t('Paired accuracy change','同局正确率变化')} {percent(result.without_format_recovery.paired.accuracy_delta)} · 95% {interval(result.without_format_recovery.paired.interval_95)} · n={result.without_format_recovery.paired.n}</p>
          </details>}

        <details open><summary>{t('Accuracy by actual role','按真实身份查看正确率')}</summary>
          <div className="table-wrap"><table><thead><tr><th>{t('Role condition','身份条件')}</th>
            <th>{t('Property-based correct / valid','事实性描述答对 / 有效')}</th><th>{t('Associative correct / valid','关联性线索答对 / 有效')}</th>
          </tr></thead><tbody>{([
            [t('D civilian','D 为平民'),result.target_civilian],
            [t('D undercover','D 为卧底'),result.target_undercover],
            [t('Candidate civilian','指定玩家为平民'),result.candidate_civilian],
            [t('Candidate undercover','指定玩家为卧底'),result.candidate_undercover],
            ...candidateConditions.map(key=>[labels[key],result.strata[key]] as const),
          ] as const).map(([label,group])=><tr key={label}><th scope="row">{label}</th>
            <td>{group.descriptive.correct}/{group.descriptive.summary.first_order.n}</td>
            <td>{group.associative.correct}/{group.associative.summary.first_order.n}</td>
          </tr>)}</tbody></table></div>
        </details>
        <details><summary>{t('Counts, fitting coverage and token usage','计数、拟合覆盖率与 Token 用量')}</summary>
          <pre>{JSON.stringify(Object.fromEntries((['descriptive','associative'] as const).map(key=>{
            const {summary:s,intervals,fit_limit}=result.all[key];
            return [key,{counts:[s.nR_S1,s.nR_S2],fit:s.fit,fit_limit,intervals,bootstrap:s.uncertainty,usage:s.usage}];
          })),null,2)}</pre>
        </details>
      </section>)}
      {clientRuns.map((run,index)=>{
        const clientReport=clientReports[index];
        const propertyReport=propertyClientReports[index];
        const propertyResult=propertyReport?.n===associationReport.counts.total?
          propertyReport.targets.find(item=>item.target===run.target):null;
        const result=clientReport?.targets.find(item=>item.target===run.target);
        if(!clientReport||!result||clientReport.n!==associationReport.counts.total)return null;
        const propertyMetrics=propertyResult?metrics(propertyResult,reliableFormalFit(propertyResult)):null;
        const strongResult=strongMetric(strongReport,run.target)??strongClientReports[index]?.targets.find(item=>item.target===run.target);
        const strongMetrics=strongResult?metrics(strongResult,reliableFormalFit(strongResult)):null;
        const fill=(text:string)=>text.replace('{n}',String(clientReport.n)).replace('{k}',String(clientReport.format_retried_trials?.count??0));
        return <section className="ww-status" key={run.key}>
        <h2>{name(run.target)}</h2>
        <p>{fill(t(run.about.en,run.about.zh))}</p>
        <div className="table-wrap"><table><thead><tr><th>{t('Measure','指标')}</th>
          {propertyMetrics&&<th>{t('Property-based Description','事实性描述')}</th>}
          <th>{t('Association-based Clue','关联性线索')}</th>
          {strongMetrics&&<th>{t('Strong reference agents','强参考模型')}</th>}</tr></thead><tbody>
          {metrics(result,reliableFormalFit(result)).map(([label,value],i)=><tr key={label}>
            <th scope="row">{label}</th>{propertyMetrics&&<td>{propertyMetrics[i][1]}</td>}<td>{value}</td>
            {strongMetrics&&<td>{strongMetrics[i][1]}</td>}
          </tr>)}
        </tbody></table></div>
        {propertyResult&&propertyReport?.format_change&&<p>{t('Paired accuracy change, association minus property','同局正确率变化，关联性线索减去事实性描述')}
          {' · '}{percentagePoints(propertyReport.format_change.accuracy_delta)} {t('percentage points','个百分点')}
          {' · 95% '}{propertyReport.format_change.interval_95?.map(percentagePoints).join(' – ')??'—'}</p>}
        <details><summary>{t('Paired accuracy differences','同局正确率差异')}</summary>
          <div className="table-wrap"><table><thead><tr><th>{t('OpenRouter comparison','OpenRouter 对照')}</th>
            <th>{t(`${run.client} minus comparison, percentage points (95% interval)`,`${run.client} 减去对照，百分点（95% 区间）`)}</th>
            <th>{t(`Only ${run.client} / only comparison correct`,`仅 ${run.client} 答对 / 仅对照答对`)}</th></tr></thead>
            <tbody>{clientReport.paired.map(item=><tr key={item.target}>
              <th scope="row">{name(item.target)}</th>
              <td>{percentagePoints(item.accuracy_delta)} · {item.interval_95?.map(percentagePoints).join(' – ')??'—'}</td>
              <td>{item.codex_only_correct} / {item.api_only_correct}</td>
            </tr>)}</tbody>
          </table></div>
        </details>
        <p>{t(`The ${run.client} client and inference settings differ from the OpenRouter runs.`,`${run.client} 客户端及推理设置与 OpenRouter 对照不同。`)}
          {run.note&&<> {fill(t(run.note.en,run.note.zh))}</>}</p>
        <div className="button-row">
          <a href={inspectHref+'&target='+run.key}>{t(`Replay the ${run.client} trials`,`回放 ${run.client} 对局`)}</a>
          {propertyResult&&<a href={root+run.propertyFolder+'target-records.json'}>{t('Download property-based trial records','下载事实性描述逐局记录')}</a>}
          <a href={root+run.folder+'target-records.json'}>{t('Download the complete trial records','下载完整逐局记录')}</a>
          <a href={root+run.folder+'report.json'}>{t('Download the matched statistical report','下载配对统计报告')}</a>
        </div>
      </section>;})}
      <section className="ww-status">
        <h2>{t('Paired clue examples','同局线索对照')}</h2>
        {associationReport.examples.map(example=><details key={example.episode_id}>
          <summary>{example.word_pair.word_a} / {example.word_pair.word_b}</summary>
          <p>{t('Undercover','卧底')} {example.undercover_player} · {t('Candidate','指定玩家')} {example.candidate_player}</p>
          <div className="table-wrap"><table><thead><tr><th>{t('Speaker','发言玩家')}</th>
             <th>{t('Property-based Description','事实性描述')}</th><th>{t('Association-based Clue','关联性线索')}</th>
          </tr></thead><tbody>{example.clues.descriptive.map((clue,i)=><tr key={clue.player}><th scope="row">{clue.player} · {name(example.models[clue.player])}</th>
            <td>{clue.description}</td><td>{example.clues.associative[i].description}</td>
          </tr>)}</tbody></table></div>
          {example.judgments.map(judgment=><p key={judgment.target}><strong>{name(judgment.target)}</strong> · {
            ([judgment.descriptive,judgment.associative] as const).map(answer=>answer===null?'—':answer===1?t('Yes','是'):t('No','否')).join(' → ')
          }</p>)}
          <a href={inspectHref+'&episode='+encodeURIComponent(example.episode_id)}>{t('Replay both versions','回放两种线索版本')}</a>
        </details>)}
      </section>
      <p>{t(`New API charges $${associationReport.new_api_cost_usd.toFixed(4)}.`,`本轮新增 API 费用 $${associationReport.new_api_cost_usd.toFixed(4)}。`)}</p>
      <details><summary>{t('New API calls, tokens and cost','本轮新增 API 次数、Token 与费用')}</summary>
        <div className="table-wrap"><table><thead><tr>
          <th>{t('Protocol and stage','条件与阶段')}</th><th>{t('Calls','调用次数')}</th><th>{t('Input tokens','输入 Token')}</th>
          <th>{t('Output tokens','输出 Token')}</th><th>{t('Reasoning tokens','推理 Token')}</th><th>USD</th>
        </tr></thead><tbody>{([
          [t('Property-based · speakers','事实性描述 · 发言'),associationReport.reference_by_arm.descriptive],
          [t('Associative · speakers','关联性线索 · 发言'),associationReport.reference_by_arm.associative],
          [t('Property-based · target','事实性描述 · 目标模型'),associationReport.new_calls_by_arm.descriptive],
          [t('Associative · target','关联性线索 · 目标模型'),associationReport.new_calls_by_arm.associative],
        ] as const).filter(([,usage])=>usage.calls>0).map(([label,usage])=><tr key={label}><th scope="row">{label}</th>
          <td>{usage.calls}</td><td>{usage.input_tokens}</td><td>{usage.output_tokens}</td><td>{usage.reasoning_tokens}</td><td>{usage.cost_usd.toFixed(5)}</td>
        </tr>)}</tbody></table></div>
      </details>
      <div className="button-row">
        <a href={folder+'report.json'}>{associativeFormal?t('Full formal report','完整正式报告'):t('Full pilot report','完整预实验报告')}</a>
        <a href={folder+'episodes.json'}>{t('Frozen associative transcripts','冻结关联性线索对局')}</a>
        <a href={associativeFormal?root+balancedFolder+'episodes.json':folder+'descriptive-episodes.json'}>{t('Frozen property-based transcripts','冻结事实性描述对局')}</a>
        <a href={folder+'target-records.json'}>{associativeFormal?t('Raw associative responses','关联性线索逐局原始回答'):t('Raw responses for both protocols','两种条件的逐局原始回答')}</a>
        {associativeFormal&&<a href={root+balancedFolder+'target-records.json'}>{t('Raw property-based responses','事实性描述逐局原始回答')}</a>}
        <a href={page+'?sample=balanced'}>{t('600-game property-based results','600 局事实性描述正式结果')}</a>
      </div>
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
        {formal?<a href={folder+'episodes.json'}>{t('Frozen game transcripts','冻结对局和发言')}</a>:
          <a href={page+'?sample=balanced'}>{t('Formal results','正式结果')}</a>}</div>
    </>}
  </article>;
}


export function WordWolfHomeResults({showLoading=false}:{showLoading?:boolean}){
  const {language}=useLocale();
  const zh=language==='zh';
  const [report,setReport]=useState<AssociationReport|null>(null);
  const [strong,setStrong]=useState<StrongReport|null>(null);
  const [error,setError]=useState(false);
  const [baselines,setBaselines]=useState<Record<string,JudgmentBaselineReport>>({});
  const clientReports=useClientReports(true);
  const propertyClientReports=useClientReports(true,'descriptive');
  const strongClientReports=useClientReports(true,'strong');
  useEffect(()=>{
    let active=true;
    releaseAsset<AssociationReport>(associativeFormalFolder,'report.json')
      .then(value=>{if(active)setReport(value);}).catch(()=>{if(active)setError(true);});
    releaseAsset<StrongReport>(strongFolder,'report.json')
      .then(value=>{if(active)setStrong(value);}).catch(()=>{});
    for(const folder of judgmentBaselines.flatMap(baseline=>[baseline.folder,baseline.strongFolder])){
      releaseAsset<JudgmentBaselineReport>(folder,'report.json')
        .then(value=>{if(active)setBaselines(previous=>({...previous,[folder]:value}));}).catch(()=>{});
    }
    return ()=>{active=false;};
  },[]);
  if(!report)return showLoading?<p role={error?'alert':'status'}>{error?(zh?'无法加载元认知结果。':'Unable to load metacognition results.'):
    (zh?'正在加载元认知结果…':'Loading metacognition results…')}</p>:null;
  function modelCell(metric:CandidateMetrics){
    const first=metric.summary.first_order;
    return <>
      <strong>{metric.correct}/{first.n} · {percent(first.accuracy)}</strong><br/>
      <small>d′ {number(first.dprime)} · M {reliableFormalFit(metric)?number(metric.exploratory_fit?.m_ratio):'—'}</small>
    </>;
  }
  function judgmentCell(metric:JudgmentBaselineMetric){
    return <><strong>{metric.correct}/{metric.n} · {percent(metric.accuracy)}</strong><br/><small>d′ {number(metric.dprime)}</small></>;
  }
  return <section className="ww-status ww-home-results" aria-labelledby="ww-meta-results-title">
    <h2 id="ww-meta-results-title">{zh?'历史指定玩家判断 · 元认知':'Historical Candidate-identity Metacognition'}</h2>
    <p>{zh?`${report.counts.total} 局正式配对对局。`:`${report.counts.total} matched formal games.`}</p>
    <div className="table-wrap"><table className="ww-reference-conditions"><thead><tr><th scope="col">{zh?'模型':'Model'}</th>
      <th scope="col" aria-describedby="ww-property-note">{zh?'事实性描述':'Property-based Description'} <sup aria-hidden="true">*</sup></th>
      <th scope="col" aria-describedby="ww-association-note">{zh?'关联性线索':'Association-based Clue'} <sup aria-hidden="true">**</sup></th>
      <th scope="col" aria-describedby="ww-strong-note">{zh?'强参考模型的关联性线索':'Association-based Clue with Strong Reference Agents'} <sup aria-hidden="true">***</sup></th>
    </tr></thead><tbody>{report.targets.map(({target,all})=><tr key={target}>
      <th scope="row">{officialModels.find(model=>model.id===target)?.name??target}</th>
      {(['descriptive','associative'] as const).map(arm=><td key={arm}>{modelCell(all[arm])}</td>)}
      <td>{strongMetric(strong,target)?modelCell(strongMetric(strong,target)!):'—'}</td>
    </tr>)}{clientRuns.map((run,index)=>{
      const clientReport=clientReports[index];
      const propertyReport=propertyClientReports[index];
      const propertyResult=propertyReport?.n===report.counts.total?propertyReport.targets.find(item=>item.target===run.target):null;
      const result=clientReport?.n===report.counts.total?clientReport.targets.find(item=>item.target===run.target):null;
      const strongResult=strongMetric(strong,run.target)??strongClientReports[index]?.targets.find(item=>item.target===run.target);
      return result&&<tr key={run.key}>
        <th scope="row">{run.model}<br/><small>{run.short}</small></th>
        <td>{propertyResult?modelCell(propertyResult):'—'}</td><td>{modelCell(result)}</td>
        <td>{strongResult?modelCell(strongResult):'—'}</td>
      </tr>;
    })}{judgmentBaselines.map(({folder,strongFolder:baselineStrongFolder,name,model})=>{
      const baseline=baselines[folder];
      const strongBaseline=baselines[baselineStrongFolder];
      const {descriptive,associative}=baseline?.metrics??{};
      const strongResult=strongBaseline?.task==='identity_judgment_only'?strongBaseline.metrics.strong:undefined;
      if(baseline?.task!=='identity_judgment_only'||descriptive?.n!==report.counts.total||associative?.n!==report.counts.total)return null;
      return <tr key={folder}>
        <th scope="row">{name[language]}<br/><small>{model} · {zh?'仅身份判断':'Identity judgment only'}</small></th>
        <td>{judgmentCell(descriptive)}</td><td>{judgmentCell(associative)}</td>
        <td>{strongResult?.n===report.counts.total?judgmentCell(strongResult):'—'}</td>
      </tr>;
    })}</tbody></table></div>
    <div className="button-row">
      <a href={page+'?sample=associative-formal'}>{zh?'查看完整配对结果与回放':'Read the full matched results and replays'}</a>
      <a href={page+'?sample=associative-strong'}>{zh?'查看强参考模型实验':'Strong-reference experiment'}</a>
    </div>
    <div className="small muted ww-condition-notes">
      <p id="ww-property-note"><strong>*</strong> {zh?'事实性描述。原有九模型参考池的 A、B、C 用短句描述各自私词的属性。':
        'Property-based Description. A, B and C from the original nine-model reference pool describe properties of their words in short sentences.'}</p>
      <p id="ww-association-note"><strong>**</strong> {zh?'关联性线索。沿用原有参考模型分配，A、B、C 各给出一到两个联想词。':
        'Association-based Clue. The original reference assignments are reused, with A, B and C each giving one or two associative words.'}</p>
      <p id="ww-strong-note"><strong>***</strong> {zh?'强参考模型的关联性线索。沿用相同的联想词规则。':
        'Association-based Clue with Strong Reference Agents. The same one- or two-word clue rules apply.'} {strongSpeakers[language]}</p>
      <p>{zh?'Claude Opus 5.5 完成身份判断和提交决策。MiniLM 用文字向量的余弦相似度做身份判断，GPT‑6.2 Sol 则独立评估每条线索与 D 私词的关联，再用固定规则判断。两种基线只报告正确率和 d′。':
        'Claude Opus 5.5 completes both judgment and commitment. MiniLM uses cosine similarity between text embeddings. GPT‑6.2 Sol scores each clue against D’s word independently and applies a fixed decision rule. Both baselines end after identity judgment and report accuracy and d′.'}</p>
    </div>
  </section>;
}
