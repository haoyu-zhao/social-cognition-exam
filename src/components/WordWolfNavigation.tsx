import {useLocale} from '../i18n/Locale';

export type WordWolfExperiment='meta'|'tom1';
export type WordWolfSection='play'|'dataset'|'method'|'results'|'replay';
const sections=['play','dataset','method','results','replay'] as const;
const routes:Record<WordWolfExperiment,Record<WordWolfSection,string>>={
  meta:{
    play:'#/play/meta?communication=associative',
    dataset:'#/wordwolf/dataset',
    method:'#/wordwolf/method',
    results:'#/results',
    replay:'#/wordwolf/candidate?view=inspect&sample=associative-formal',
  },
  tom1:{
    play:'#/wordwolf/tom1/play',
    dataset:'#/wordwolf/tom1/dataset',
    method:'#/wordwolf/tom1/method',
    results:'#/wordwolf/tom1/results',
    replay:'#/wordwolf/tom1/replay',
  },
};

export function wordWolfHref(experiment:WordWolfExperiment,section:WordWolfSection){
  return routes[experiment][section];
}

type Link={href:string;label?:string};
export function WordWolfNavigation({experiment,section,links={}}:{
  experiment:WordWolfExperiment;section?:WordWolfSection;links?:Partial<Record<WordWolfSection,Link>>;
}){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  const labels={
    play:t('Play & evaluate','试玩与评测'),dataset:t('Dataset & models','数据与模型'),
    method:t('Method & prompts','方法与提示词'),results:t('Results','结果'),
    replay:t('Prompt inspector and replay','提示词检查与回放'),
  };
  return <div className="ww-navigation">
    <nav className="ww-experiment-switch" aria-label={t('Switch experiment','切换实验')}>
      {(['meta','tom1'] as const).map(id=>{
        const href=id===experiment&&section?links[section]?.href??wordWolfHref(id,section):wordWolfHref(id,section??'play');
        return <a key={id} href={href} aria-current={id===experiment?'true':undefined}>
          {id==='meta'?t('Metacognition','元认知'):t('First-order ToM','一阶心智理论')}
        </a>;
      })}
    </nav>
    <nav className="ww-tabs" aria-label={t('Experiment pages','实验页面')}>
      {sections.map(item=><a key={item} href={links[item]?.href??wordWolfHref(experiment,item)} aria-current={item===section?'page':undefined}>
        {links[item]?.label??labels[item]}
      </a>)}
    </nav>
  </div>;
}
