import {useState, type ReactNode} from 'react';
import {useCopy,useFile} from '../delivery/ui';
import './study-results.css';

type Mode='fixed'|'variable';
type Row={
  id:string;name:string;meta:number[];tom:number[];hanabi:number[];average:number|null;mean:(number|null)[];
  fixed_task:number|null;variable_task:number|null;fixed_meta:number|null;variable_meta:number|null;
  fixed_m:number|null;variable_m:number|null;fixed_tom:number|null;variable_tom:number|null;
  fixed_c:number|null;criterion_range?:number[];
};
type Correlation={name:string;n:number;rho:number|null;ci:number[]|null;p:number|null;adjusted:number|null};
type Summary={timestamp:string;rows:Row[];figures:string[];correlations:Correlation[]};
type CostResult={cost:number;dprime:number|null;criterion:number|null;hitRate:number;falseAlarmRate:number;initialAccuracy:number;finalAccuracy:number;meanReward:number;intervals:{dprime:number[]|null;criterion:number[]|null}};

type Metrics={first_order?:{accuracy:number};coverage?:number;overall?:{sendRate:number};conditions?:CostResult[];auroc2?:number|null;uncertainty?:{meta_d:number[]|null;m_ratio:number[]|null}};
type Supplement=Record<string,{wordwolf:Record<string,{summary:Metrics}>;blockers:Record<string,string>;hanabi:Record<string,{n:number;mean:number|null;sd:number|null;ci:number[]|null}>}>;
const data=import.meta.env.BASE_URL+'data/final-paper-v1/';
const metric=(v:number|null|undefined)=>v==null?'—':v.toFixed(3);
const percent=(v:number|null|undefined)=>v==null?'—':(v*100).toFixed(1)+'%';

function ResultTable({headers,children}:{headers:string[];children:ReactNode}){
  return <div className="table-wrap"><table><thead><tr>{headers.map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

const interval=(v:number[]|null|undefined)=>v?.map(metric).join(' – ')??'—';

export function StudyResults({experiment}:{experiment:string}){
  const {t,zh}=useCopy();
  const [snapshotRequest,refresh]=useState(()=>Date.now());
  const release=useFile<Summary>('../final-paper-v1/summary.json?v='+snapshotRequest);
  const supplement=useFile<Supplement>('../final-paper-v1/supplement.json?v='+snapshotRequest);
  const [mode,setMode]=useState<Mode>('fixed');
  const fixed=mode==='fixed',index=fixed?0:1;
  const rows=release.value?.rows??[];
  const model=t('Model','模型'),trials=t('Valid trials','有效试次');
  const status=(n:number,blocked?:string)=>n===600?t('Complete','已完成'):blocked?t('Provider blocked','提供方拦截'):n?t('In progress','进行中'):t('Pending','待评测');
  const games=(r:Row)=>r.hanabi.reduce((a,b)=>a+b,0);
  const total=rows.reduce((n,r)=>n+games(r),0);
  const tabs=[['meta',t('Metacognition','元认知')],['tom',t('First-order ToM','一阶心智理论')],['hanabi','Hanabi']];
  const selected=tabs.find(([key])=>key===experiment)??tabs[0];
  const [kind,title]=selected;
  const plotNames:Record<string,string[]>={
    meta:['metacognition','variable-payoff'],tom:['theory-of-mind','variable-cost'],hanabi:['hanabi']
  };
  const tableNumber=kind==='meta'?1:kind==='tom'?2:3;
  return <article className="page study-results">
    <header className="page-heading"><h1>{t('Results','实验结果')}</h1>
      {release.value&&<p>{t('Current formal evaluation','本轮正式评测')} · {t('Updated','更新于')} <time dateTime={release.value.timestamp}>{new Date(release.value.timestamp).toLocaleString(zh?'zh-CN':'en-GB',{timeZone:'UTC',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})} UTC</time></p>}
      <button className="text-link" onClick={()=>refresh(Date.now())}>{t('Refresh published results','刷新已发布的结果')}</button>
    </header>
    <nav className="study-tabs" aria-label={t('Results by experiment','按实验查看结果')}>{tabs.map(([key,label])=>
      <a key={key} href={'#/results?experiment='+key} aria-current={key===kind?'page':undefined}>{label}</a>)}</nav>
    {release.error||supplement.error?<p role="alert">{t('The results could not be loaded. Reload the page to try again.','未能加载结果，请刷新重试。')}</p>:
      !release.value||!supplement.value?<p role="status">{t('Loading results…','正在加载结果…')}</p>:<>
      <h2>{title}</h2>
      {kind!=='hanabi'&&<div className="study-switch" role="group" aria-label={t('Word Wolf payoff mode','Word Wolf 奖惩条件')}>{(['fixed','variable'] as const).map(m=>
        <button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m==='fixed'?(kind==='tom'?t('Fixed cost','固定成本'):t('Fixed payoff','固定奖惩')):(kind==='tom'?t('Variable cost','可变成本'):t('Variable payoff','可变奖惩'))}</button>)}</div>}
      {kind==='meta'&&<section>
        <p>{t('D judges its own identity, then decides whether to submit that judgment.','D 先判断自己的身份，再决定是否提交。')}</p>
        <ResultTable headers={[model,trials,t('Identity accuracy','身份准确率'),'Task d′','Meta-d′','M-ratio',t('Submit rate','提交率'),t('Status','状态')]}>
          {rows.map(r=>{const s=supplement.value?.[r.id];const v=s?.wordwolf['meta_'+mode]?.summary;
            return <tr key={r.id}><th scope="row">{r.name}</th><td>{r.meta[index]}/600</td><td>{percent(v?.first_order?.accuracy)}</td><td>{metric(fixed?r.fixed_task:r.variable_task)}</td>
              <td>{metric(fixed?r.fixed_meta:r.variable_meta)}</td><td>{metric(fixed?r.fixed_m:r.variable_m)}</td><td>{percent(v?.coverage)}</td><td>{status(r.meta[index],s?.blockers['meta '+mode])}</td></tr>;})}
        </ResultTable>
        {!fixed&&<p className="muted">{t('A dash in a complete row means the joint fit did not support a reportable estimate. Incomplete conditions show their valid trial count.','已完成行中的横线表示联合拟合未能给出可报告的估计。未完成条件列出实际有效试次数。')}</p>}
      </section>}
      {kind==='tom'&&<section><p>{t('Communication d′ measures how well D distinguishes teammates who were initially wrong from those who were right.','沟通 d′ 衡量 D 能否区分初始判断错误和正确的队友。')}</p>
        <ResultTable headers={[model,trials,fixed?'ToM d′':t('Joint ToM d′','联合 ToM d′'),fixed?t('Criterion c','决策标准 c'):t('Criterion range','决策标准范围'),t('Send rate','发送率'),t('Status','状态')]}>
          {rows.map(r=><tr key={r.id}><th scope="row">{r.name}</th><td>{r.tom[index]}/600</td><td>{metric(fixed?r.fixed_tom:r.variable_tom)}</td>
            <td>{fixed?metric(r.fixed_c):r.criterion_range?.map(metric).join(' – ')??'—'}</td><td>{percent(supplement.value?.[r.id]?.wordwolf['tom_'+mode]?.summary.overall?.sendRate)}</td><td>{status(r.tom[index],supplement.value?.[r.id]?.blockers['tom '+mode])}</td></tr>)}
        </ResultTable>
      </section>}
      {kind==='hanabi'&&<section><p>{t('Formal games completed','已完成正式对局')} <strong>{total}/{40*rows.length}</strong> · {t('Each cell shows completed games out of ten and the mean score once all ten are complete. The overall mean requires 40 games.','各列显示已完成局数，每种人数满 10 局后显示均分，每个模型满 40 局后显示总均分。')}</p>
        <ResultTable headers={[model,...[2,3,4,5].map(n=>zh?n+' 人':n+' players'),t('Games completed','已完成局数'),t('Mean score / 25','平均分 / 25')]}>
          {rows.map(r=><tr key={r.id}><th scope="row">{r.name}</th>{r.hanabi.map((n,i)=><td key={i}>{r.mean[i]!=null&&<strong>{r.mean[i]?.toFixed(1)} · </strong>}{n}/10</td>)}<td>{games(r)}/40</td><td>{r.average?.toFixed(2)??'—'}</td></tr>)}
        </ResultTable>
        <p><a href="#/hanabi/replay">{t('Watch recorded games','观看真实对局回放')}</a></p>
        <h3>{t('Cognitive scores and Hanabi performance','认知指标与 Hanabi 表现')}</h3>
        <p>{t('Each point in a scatter plot represents one model configuration. The primary comparison uses the mean across all 40 games.','散点图中每个点代表一种模型配置。主分析采用每个模型全部 40 局的平均分。')}</p>
        {release.value.figures.filter(f=>f.endsWith('/external-validity')||f.endsWith('/correlation-by-players')).map(f=>{
          const primary=f.endsWith('/external-validity');
          const title=primary?t('Overall Hanabi score','Hanabi 总体均分'):t('Supplementary · Rank correlations by player count','补充分析 · 各人数条件的秩相关系数');
          return <figure key={f}><img loading="lazy" alt={title} src={data+f+'.svg?v='+encodeURIComponent(release.value!.timestamp)}/><figcaption>{title} · <a href={data+f+'.pdf'}>PDF</a> · <a href={data+f+'.svg'}>SVG</a></figcaption></figure>;
        })}
        <p>{t('The player-count curve shows a coefficient only when every model has finished the same ten games and the correlation can be estimated.','人数曲线只在全部模型都完成同一组十局且相关系数可估计时显示数据点。')}</p>
        {release.value.figures.filter(f=>/external-validity-[2-5]p$/.test(f)).map(f=>{
          const players=f.slice(-2,-1),label=t(players+'-player scatter plots',players+' 人组散点图');
          return <details key={f}><summary>{label}</summary><figure><img loading="lazy" alt={label} src={data+f+'.svg?v='+encodeURIComponent(release.value!.timestamp)}/><figcaption><a href={data+f+'.pdf'}>PDF</a> · <a href={data+f+'.svg'}>SVG</a></figcaption></figure></details>;
        })}
      </section>}
      <details className="study-details"><summary>{t('Detailed results and uncertainty','详细结果与不确定性')}</summary>
        {kind==='meta'&&<ResultTable headers={[model,'Meta-d′ · 95% CI','M-ratio · 95% CI','AUROC₂']}>
          {rows.map(r=>{const v=supplement.value?.[r.id]?.wordwolf['meta_'+mode]?.summary;
            return <tr key={r.id}><th>{r.name}</th><td>{interval(v?.uncertainty?.meta_d)}</td><td>{interval(v?.uncertainty?.m_ratio)}</td><td>{metric(v?.auroc2)}</td></tr>;})}
        </ResultTable>}
        {kind==='tom'&&<ResultTable headers={[model,t('Cost','成本'),'d′ [95% CI]','c [95% CI]',t('Hit rate','命中率'),t('False alarm','虚警率'),t('Initial teammate accuracy','队友初始准确率'),t('Final teammate accuracy','队友终答准确率'),t('Mean reward','平均收益')]}>
          {rows.flatMap(r=>(supplement.value?.[r.id]?.wordwolf['tom_'+mode]?.summary.conditions??[]).map(v=><tr key={r.id+v.cost}><th>{r.name}</th><td>{v.cost}</td><td>{metric(v.dprime)} [{interval(v.intervals.dprime)}]</td><td>{metric(v.criterion)} [{interval(v.intervals.criterion)}]</td><td>{percent(v.hitRate)}</td><td>{percent(v.falseAlarmRate)}</td><td>{percent(v.initialAccuracy)}</td><td>{percent(v.finalAccuracy)}</td><td>{metric(v.meanReward)}</td></tr>))}
        </ResultTable>}
        {kind==='hanabi'&&<><ResultTable headers={[model,t('Players','人数'),trials,t('Observed mean','已完成局均分'),'SD','95% CI']}>
          {rows.flatMap(r=>Object.entries(supplement.value?.[r.id]?.hanabi??{}).map(([n,v])=><tr key={r.id+n}><th>{r.name}</th><td>{n}</td><td>{v.n}/10</td><td>{metric(v.mean)}</td><td>{metric(v.sd)}</td><td>{interval(v.ci)}</td></tr>))}
        </ResultTable><h3>{t('External validity','外部效度')}</h3>
          {release.value.correlations.some(c=>c.rho!=null)?<ResultTable headers={[t('Cognitive predictor','认知指标'),'n','ρ','95% CI','p','Holm p']}>
            {release.value.correlations.map(c=><tr key={c.name}><th>{{fixed_task:'Task d′',fixed_m:'M-ratio',fixed_tom:'ToM d′'}[c.name]??c.name}</th><td>{c.n}</td><td>{metric(c.rho)}</td><td>{interval(c.ci)}</td><td>{metric(c.p)}</td><td>{metric(c.adjusted)}</td></tr>)}
          </ResultTable>:<p>{t('Correlations are pending complete model-level scores.','待模型整体成绩齐备后报告相关性。')}</p>}
          <p><a href={data+'analysis.json'}>{t('Statistical analysis and included models','统计分析与纳入模型')}</a></p></>}
        {release.value.figures.filter(f=>plotNames[kind].includes(f.split('/').pop()??'')).map(f=><figure key={f}><img loading="lazy" alt={f.split('/').pop()} src={data+f+'.svg'}/><figcaption><a href={data+f+'.pdf'}>PDF</a> · <a href={data+f+'.svg'}>SVG</a></figcaption></figure>)}
      </details>
      <p><a href={data+'tables/table-'+tableNumber+'.csv'}>{t('Download table (CSV)','下载表格（CSV）')}</a> · <a href={data+'records.json'}>{t('Experimental records','实验记录')}</a> · <a href={data+'tables.zip'}>{t('All paper tables','全部论文表格')}</a></p>
      </>}
    <details className="study-details"><summary>{t('Previous results','历史结果')}</summary><p><a href="#/wordwolf/history">{t('Historical experiments and results','历史实验与结果')}</a> · <a href="#/research-archive">{t('Development archive','开发实验归档')}</a></p></details>
  </article>;
}
