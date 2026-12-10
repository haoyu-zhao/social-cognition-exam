import {useLocale} from '../i18n/Locale';
import {wordWolfHref,currentResearchHref,type WordWolfExperiment} from './WordWolfNavigation';

type WorkspaceSection='play'|'research'|'replay';
const sections=['play','research','replay'] as const;
const experiments=['meta','tom1'] as const;

export function wordWolfPayoffHref(href:string,variable:boolean){
  if(!variable)return href;
  return href+(href.includes('?')?'&':'?')+'payoff=variable';
}

function workspaceHref(experiment:WordWolfExperiment,section:WorkspaceSection){
  if(section==='play')return wordWolfHref(experiment,'play');
  const research=currentResearchHref(experiment);
  return section==='research'?research:research+(research.includes('?')?'&':'?')+'view=replay';
}

export function WordWolfWorkspaceHeader({experiment,section,variable=false,playHref}:{
  experiment:WordWolfExperiment;section:WorkspaceSection;variable?:boolean;playHref?:string;
}){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  const names={meta:t('Metacognition','元认知'),tom1:t('First-order ToM','一阶心智理论')};
  const titles={meta:t('Metacognition in Word Wolf','Word Wolf 元认知实验'),
    tom1:t('First-order Theory of Mind in Word Wolf','Word Wolf 一阶心智理论实验')};
  const subtitles={meta:t('Thinking about my thinking','审视自己的判断'),
    tom1:t('Thinking about your thinking','理解他人的判断')};
  const labels={play:t('Play','试玩'),research:t('Research','研究'),
    replay:t('Prompt inspector and replay','提示词检查与回放')};
  const link=(id:WordWolfExperiment,view:WorkspaceSection)=>wordWolfPayoffHref(
    id===experiment&&view==='play'&&playHref?playHref:workspaceHref(id,view),variable,
  );
  return <>
    <header className="ww-header ww-workspace-heading">
      <h1>{titles[experiment]}</h1>
      <p>{subtitles[experiment]}</p>
    </header>
    <div className="ww-navigation">
      <nav className="ww-experiment-switch" aria-label={t('Switch experiment','切换实验')}>
        {experiments.map(id=><a href={link(id,section)} key={id}
          aria-current={id===experiment?'true':undefined}>{names[id]}</a>)}
      </nav>
      <nav className="ww-tabs" aria-label={t('Experiment pages','实验页面')}>
        {sections.map(view=><a href={link(experiment,view)} key={view}
          aria-current={view===section?'page':undefined}>{labels[view]}</a>)}
      </nav>
    </div>
  </>;
}

export function WordWolfPracticeStart({description,playHref,variable,ready,onStart}:{
  description:string;playHref:string;variable:boolean;ready:boolean;onStart:()=>void;
}){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  return <section className="ww-practice-start" aria-label={t('Game setup','对局设置')}>
    <p>{description}</p>
    <div className="ww-practice-controls">
      <nav className="tom-mode" aria-label={t('Payoff mode','奖惩模式')}>
        <a href={playHref} aria-current={!variable?'page':undefined}>{t('Fixed payoff','固定奖惩')}</a>
        <a href={wordWolfPayoffHref(playHref,true)} aria-current={variable?'page':undefined}>{t('Variable payoff','可变奖惩')}</a>
      </nav>
      <button className="button primary" disabled={!ready} onClick={onStart}>{t('Play as D','扮演 D')}</button>
    </div>
  </section>;
}

export function WordWolfPracticeRoundHeader({index,total,stage,onExit}:{index:number;total:number;stage:string;onExit:()=>void}){
  const {language}=useLocale();
  return <div className="ww-round-header ww-practice-round-header">
    <p>{index+1} / {total}</p><p className="ww-stage-label">{stage}</p>
    <button className="text-link" onClick={onExit}>{language==='zh'?'返回设置':'Back to setup'}</button>
  </div>;
}
