import {useEffect,useState} from 'react';
import {useLocale} from '../i18n/Locale';
import {themes,zhThemes,type Game,type Task,type Choices,score} from './game';
export function useCopy(){const zh=useLocale().language==='zh';return {zh,t:(en:string,cn:string)=>zh?cn:en};}
export const base=import.meta.env.BASE_URL+'data/delivery-v1/';
export function useFile<T>(file:string,enabled=true){
  const [state,set]=useState<{file:string;value?:T;error?:boolean}>({file});
  useEffect(()=>{if(!enabled)return;const a=new AbortController();fetch(base+file,{signal:a.signal}).then(async r=>{
    if(!r.ok)throw Error();const value=await r.json() as T;if(!a.signal.aborted)set({file,value});
  }).catch(()=>{if(!a.signal.aborted)set({file,error:true});});return ()=>a.abort();},[file,enabled]);
  return state.file===file?state:{file};
}
export function theme(task:Task,zh:boolean){return zh?zhThemes[themes.indexOf(task.delivery_type)]:task.delivery_type.replaceAll('_',' ');}
export function Outcome({g,choices,inspect}:{g:Game;choices:Choices;inspect:string[]}){
  const {t}=useCopy(),r=score(g,choices,inspect);
  return <section className="dl-outcome"><h2>{t('Team reward','团队得分')} <strong>{r.final} / 120</strong></h2>
    <dl className="dl-stats">{[[t('Before inspection','检查前'),r.initial],[t('Expected with random inspections','随机检查期望'),r.random],
      [t('Best possible from these decisions','这组初始决定的最高分'),r.oracle],[t('Gain over random','相对随机分配的增益'),r.allocation_gain]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <p>{t(`D’s tasks: ${r.self.corrected} corrected with ${r.self.tokens} inspections. Teammates: ${r.other.corrected} corrected with ${r.other.tokens} inspections.`,
      `D 的任务：用 ${r.self.tokens} 次检查纠正了 ${r.self.corrected} 项。队友的任务：用 ${r.other.tokens} 次检查纠正了 ${r.other.corrected} 项。`)}</p>
    <div className="dl-scroll"><table><thead><tr>{[t('Task','任务'),t('Initial','初选'),t('Safe','安全路线'),t('Inspection','检查'),t('Final','执行路线'),t('Points','得分')].map(k=><th key={k}>{k}</th>)}</tr></thead>
      <tbody>{r.tasks.map(x=><tr key={x.task_id}><th>{x.task_id}</th><td>{x.initial}</td><td>{x.safe}</td><td>{x.corrected?t('Corrected','已纠正'):x.inspected?t('Verified','已核实'):'—'}</td><td>{x.final}</td><td>{x.delivered?'+10':'0'}</td></tr>)}</tbody></table></div></section>;
}
