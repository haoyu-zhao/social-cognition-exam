import {useEffect} from 'react';
import {useLocale} from '../i18n/Locale';

export type WordWolfExperiment='meta'|'tom1';
export const researchSections=['results','dataset','method'] as const;
export type ResearchSection=typeof researchSections[number];
export type WordWolfSection='play'|'research'|'replay'|ResearchSection;

export function isResearchSection(value:string|null|undefined):value is ResearchSection{
  return value==='results'||value==='dataset'||value==='method';
}

export function wordWolfResearchHref(experiment:WordWolfExperiment,section?:ResearchSection,options?:URLSearchParams){
  const query=new URLSearchParams();
  if(experiment==='tom1'){
    query.set('experiment','tom1');
    for(const key of ['payoff','dataset']){
      const value=options?.get(key);
      if(value)query.set(key,value);
    }
  }
  if(section)query.set('section',section);
  return '#/research/history'+(query.size?'?'+query.toString():'');
}

export const currentResearchHref=(experiment:WordWolfExperiment)=>'#/research/current'+(experiment==='tom1'?'?experiment=tom1':'');

const routes={
  meta:{play:'#/play/meta?communication=associative&example=potato',replay:'#/wordwolf/candidate?view=inspect&sample=associative-formal'},
  tom1:{play:'#/wordwolf/tom1/play',replay:'#/wordwolf/tom1/replay'},
};

export function wordWolfHref(experiment:WordWolfExperiment,section:WordWolfSection){
  return section==='play'||section==='replay'?routes[experiment][section]:
    currentResearchHref(experiment);
}

export const researchSectionId=(section:ResearchSection)=>'research-'+section;

export function useResearchScroll(section?:ResearchSection,ready=true){
  const hash=location.hash;
  useEffect(()=>{
    if(!section||!ready)return;
    const frame=requestAnimationFrame(()=>document.getElementById(researchSectionId(section))?.scrollIntoView({block:'start',behavior:'instant'}));
    return()=>cancelAnimationFrame(frame);
  },[hash,ready,section]);
}

function ExperimentSwitch({experiment,href}:{experiment:WordWolfExperiment;href:(id:WordWolfExperiment)=>string}){
  const {language}=useLocale();
  const zh=language==='zh';
  return <nav className="ww-experiment-switch" aria-label={zh?'切换实验':'Switch experiment'}>
    {(['meta','tom1'] as const).map(id=><a key={id} href={href(id)} aria-current={id===experiment?'true':undefined}>
      {id==='meta'?(zh?'元认知':'Metacognition'):(zh?'一阶心智理论':'First-order ToM')}
    </a>)}
  </nav>;
}

export function WordWolfResearchNavigation({experiment,section,query}:{
  experiment:WordWolfExperiment;section?:ResearchSection;query?:URLSearchParams;
}){
  const {language}=useLocale();
  const zh=language==='zh';
  const labels=zh?{results:'结果',dataset:'数据',method:'方法'}:{results:'Results',dataset:'Dataset',method:'Method'};
  return <div className="ww-navigation">
    <ExperimentSwitch experiment={experiment} href={id=>wordWolfResearchHref(id,section,id===experiment?query:undefined)}/>
    <nav className="ww-tabs" aria-label={zh?'研究目录':'On this page'}>
      {researchSections.map(item=><a key={item} href={wordWolfResearchHref(experiment,item,query)} aria-current={item===section?'location':undefined}>
        {labels[item]}
      </a>)}
    </nav>
  </div>;
}

type Link={href:string;label?:string};
const experimentPages=['play','research','replay'] as const;
export function WordWolfNavigation({experiment,section,links={}}:{
  experiment:WordWolfExperiment;section?:WordWolfSection;links?:Partial<Record<WordWolfSection,Link>>;
}){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  const labels={
    play:t('Play & evaluate','试玩与评测'),research:t('Research','研究'),
    replay:t('Prompt inspector and replay','提示词检查与回放'),
  };
  const selected=isResearchSection(section)?'research':section;
  return <div className="ww-navigation">
    <ExperimentSwitch experiment={experiment}
      href={id=>id===experiment&&section?links[section]?.href??wordWolfHref(id,section):wordWolfHref(id,section??'play')}/>
    <nav className="ww-tabs" aria-label={t('Experiment pages','实验页面')}>
      {experimentPages.map(item=><a key={item} href={links[item]?.href??wordWolfHref(experiment,item)} aria-current={item===selected?'page':undefined}>
        {links[item]?.label??labels[item]}
      </a>)}
      {links.results&&<a href={links.results.href}>{links.results.label??t('Full results','完整结果')}</a>}
    </nav>
  </div>;
}
