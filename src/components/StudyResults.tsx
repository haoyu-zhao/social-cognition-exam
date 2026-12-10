import {useState, type ReactNode} from 'react';
import {useCopy,useFile} from '../delivery/ui';
import './study-results.css';

type Mode='fixed'|'variable';
type Row={
  id:string;name:string;meta:number[];tom:number[];hanabi:number[];average:number|null;
  fixed_task:number|null;variable_task:number|null;fixed_meta:number|null;variable_meta:number|null;
  fixed_m:number|null;variable_m:number|null;fixed_tom:number|null;variable_tom:number|null;
  fixed_c:number|null;criterion_range?:number[];
};
type Summary={timestamp:string;rows:Row[]};
type Metrics={first_order?:{accuracy:number};coverage?:number;overall?:{sendRate:number}};
type Supplement=Record<string,{wordwolf:Record<string,{summary:Metrics}>;blockers:Record<string,string>}>;
const data=import.meta.env.BASE_URL+'data/final-paper-v1/';
const metric=(v:number|null|undefined)=>v==null?'—':v.toFixed(3);
const percent=(v:number|null|undefined)=>v==null?'—':(v*100).toFixed(1)+'%';

function ResultTable({headers,children}:{headers:string[];children:ReactNode}){
  return <div className="table-wrap"><table><thead><tr>{headers.map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

export function StudyResults(){
  const {t,zh}=useCopy();
  const release=useFile<Summary>('../final-paper-v1/summary.json');
  const supplement=useFile<Supplement>('../final-paper-v1/supplement.json');
  const [mode,setMode]=useState<Mode>('fixed');
  const fixed=mode==='fixed',index=fixed?0:1;
  const rows=release.value?.rows??[];
  const model=t('Model','模型'),trials=t('Valid trials','有效试次');
  const status=(n:number,blocked?:string)=>n===600?t('Complete','已完成'):blocked?t('Provider blocked','提供方拦截'):n?t('In progress','进行中'):t('Pending','待评测');
  const games=(r:Row)=>r.hanabi.reduce((a,b)=>a+b,0);
  const total=rows.reduce((n,r)=>n+games(r),0);
  return <article className="page study-results">
    <header className="page-heading"><h1>{t('Results','实验结果')}</h1>
      {release.value&&<p>{t('Current formal evaluation','本轮正式评测')} · {t('Updated','更新于')} <time dateTime={release.value.timestamp}>{new Date(release.value.timestamp).toLocaleString(zh?'zh-CN':'en-GB',{timeZone:'UTC',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})} UTC</time></p>}
    </header>
    {release.error||supplement.error?<p role="alert">{t('The results could not be loaded. Reload the page to try again.','未能加载结果，请刷新重试。')}</p>:
      !release.value||!supplement.value?<p role="status">{t('Loading results…','正在加载结果…')}</p>:<>
      <h2>{t('Word Wolf results','Word Wolf 评测结果')}</h2>
      <div className="study-switch" role="group" aria-label={t('Word Wolf payoff mode','Word Wolf 奖惩条件')}>{(['fixed','variable'] as const).map(m=>
        <button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m==='fixed'?t('Fixed payoff','固定奖惩'):t('Variable payoff','可变奖惩')}</button>)}</div>
      <section><h3>{t('Metacognition','元认知')}</h3>
        <p>{t('D judges its own identity, then decides whether to submit that judgment.','D 先判断自己的身份，再决定是否提交。')}</p>
        <ResultTable headers={[model,trials,t('Identity accuracy','身份准确率'),'Task d′','Meta-d′','M-ratio',t('Submit rate','提交率'),t('Status','状态')]}>
          {rows.map(r=>{const s=supplement.value?.[r.id];const v=s?.wordwolf['meta_'+mode]?.summary;
            return <tr key={r.id}><th scope="row">{r.name}</th><td>{r.meta[index]}/600</td><td>{percent(v?.first_order?.accuracy)}</td><td>{metric(fixed?r.fixed_task:r.variable_task)}</td>
              <td>{metric(fixed?r.fixed_meta:r.variable_meta)}</td><td>{metric(fixed?r.fixed_m:r.variable_m)}</td><td>{percent(v?.coverage)}</td><td>{status(r.meta[index],s?.blockers['meta '+mode])}</td></tr>;})}
        </ResultTable>
        {!fixed&&<p className="muted">{t('A dash in a complete row means the joint fit did not support a reportable estimate. Incomplete conditions show their valid trial count.','已完成行中的横线表示联合拟合未能给出可报告的估计。未完成条件列出实际有效试次数。')}</p>}
      </section>
      <section><h3>{t('First-order Theory of Mind','一阶心智理论')}</h3><p>{t('Communication d′ measures how well D distinguishes teammates who were initially wrong from those who were right.','沟通 d′ 衡量 D 能否区分初始判断错误和正确的队友。')}</p>
        <ResultTable headers={[model,trials,fixed?'ToM d′':t('Joint ToM d′','联合 ToM d′'),fixed?t('Criterion c','决策标准 c'):t('Criterion range','决策标准范围'),t('Send rate','发送率'),t('Status','状态')]}>
          {rows.map(r=><tr key={r.id}><th scope="row">{r.name}</th><td>{r.tom[index]}/600</td><td>{metric(fixed?r.fixed_tom:r.variable_tom)}</td>
            <td>{fixed?metric(r.fixed_c):r.criterion_range?.map(metric).join(' – ')??'—'}</td><td>{percent(supplement.value?.[r.id]?.wordwolf['tom_'+mode]?.summary.overall?.sendRate)}</td><td>{status(r.tom[index],supplement.value?.[r.id]?.blockers['tom '+mode])}</td></tr>)}
        </ResultTable>
      </section>
      <section><h2>Hanabi</h2><p>{t('Formal games completed','已完成正式对局')} <strong>{total}/{40*rows.length}</strong> · {t('10 games at each player count. The overall score is published after all 40 games for a model.','每种人数各 10 局，每个模型完成 40 局后公布总均分。')}</p>
        <ResultTable headers={[model,...[2,3,4,5].map(n=>zh?n+' 人':n+' players'),t('Games completed','已完成局数'),t('Mean score / 25','平均分 / 25')]}>
          {rows.map(r=><tr key={r.id}><th scope="row">{r.name}</th>{r.hanabi.map((n,i)=><td key={i}>{n}/10</td>)}<td>{games(r)}/40</td><td>{r.average?.toFixed(2)??'—'}</td></tr>)}
        </ResultTable>
        <p><a href="#/hanabi/replay">{t('Watch recorded games','观看真实对局回放')}</a></p>
      </section>
      <section><h2>{t('Analysis and data','分析与数据')}</h2>
        <p><a href="#/hanabi/results">{t('Confidence intervals, cost-specific results and correlations','置信区间、分成本结果与相关分析')}</a> · <a href={data+'tables.zip'}>{t('Download paper tables','下载论文表格')}</a> · <a href={data+'records.json'}>{t('Trial and game records','逐题与逐局记录')}</a></p>
      </section></>}
    <section><h2>{t('Previous results','历史结果')}</h2><p>{t('Earlier Word Wolf evaluations used different identity questions. Their tables and replays are preserved together.','早期 Word Wolf 评测采用了不同的身份判断问题，原始表格和回放保存在历史页。')}</p>
      <a href="#/wordwolf/history">{t('Historical experiments and results','历史实验与结果')}</a></section>
  </article>;
}
