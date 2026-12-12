import {WordWolfItemBank} from './components/WordWolfItemBank';
import {StudyResearch} from './components/StudyResearch';
import {StudyResults} from './components/StudyResults';
import {Hanabi,ResearchArchive} from './hanabi/Hanabi';
import {Delivery} from './delivery/Delivery';
import {CognitiveUtility} from './components/CognitiveUtility';
import {WordWolf} from './components/WordWolf';
import {WordWolfStrategic} from './components/WordWolfStrategic';
import {WordWolfCandidate,WordWolfHomeResults} from './components/WordWolfCandidate';
import {WordWolfCurrentResearch,WordWolfCurrentTom,WordWolfResultsNotice} from './components/WordWolfCurrent';
import './wordwolf.css';
import {WordWolfPlayLobby,wordWolfPlayLobby} from './components/WordWolfPlay';
import {WordWolfResources} from './components/WordWolfResources';
import {isResearchSection,type ResearchSection} from './components/WordWolfNavigation';
import {WordWolfTom1,WordWolfTomResults} from './components/WordWolfTom1';
import {DevelopmentExperiment} from './components/DevelopmentExperiment';
import {MethodPage} from './components/MethodPage';
import {LocalizedView} from './i18n/Locale';
import {useLocale} from './i18n/Locale';
import {useEffect,useState} from 'react';
import {BarChart3,BookOpen,Library,Check,Copy,FlaskConical,House,Moon,Play,Settings2,Sun,Users} from 'lucide-react';
import type {Bank,Mode,Run} from './core/types';
import {defaultSettings,type APISettings} from './core/api';
import {loadRuns,persistRun,hydrateRuns,parseRun} from './core/storage';
import {Home} from './components/Pages';
import {DatasetPage} from './components/DatasetPage';
import {Experiment} from './components/Experiment';
import {Results,RunLibrary} from './components/Results';
import {APISettingsPage} from './components/Settings';
const PROJECT_URL='https://haoyu-zhao.github.io/social-cognition-exam/';
function useRoute(){const [route,setRoute]=useState(location.hash.slice(1)||'/');useEffect(()=>{const change=()=>{setRoute(location.hash.slice(1)||'/');window.scrollTo(0,0);};window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change);},[]);return route;}
function PublishedResult({file}:{file:string}){
 const [run,setRun]=useState<Run|null>(null),[error,setError]=useState('');
 useEffect(()=>{let active=true;(async()=>{const index=await fetch(import.meta.env.BASE_URL+'results/index.json').then(r=>r.json());if(!index.some((p:{file:string})=>p.file===file))throw Error('Published run not found.');const response=await fetch(import.meta.env.BASE_URL+'results/'+file);if(!response.ok)throw Error('Could not load published run.');const result=parseRun(await response.text());result.source='published';if(active)setRun(result);})().catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[file]);
 return run?<Results run={run}/>:<div className="empty"><h1>{error||'Loading published results…'}</h1><a href="#/results?archive=1">Open results library</a></div>;
}
export default function App(){
 const {language,setLanguage}=useLocale();const route=useRoute();const [bank,setBank]=useState<Bank|null>(null),[error,setError]=useState(''),[settings,setSettings]=useState<APISettings>(defaultSettings),[runs,setRuns]=useState<Run[]>(loadRuns),[theme,setTheme]=useState(()=>{try{return localStorage.getItem('mindfold-theme')==='dark'?'dark':'light';}catch{return 'light';}}),[copied,setCopied]=useState(false);
 useEffect(()=>{document.documentElement.dataset.theme=theme;try{localStorage.setItem('mindfold-theme',theme);}catch{/* Appearance still works without storage. */}document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='light'?'#ffffff':'#17191c');},[theme]);
 useEffect(()=>{let mounted=true;Promise.all(['word_pairs','descriptions','manifest'].map(name=>fetch(`${import.meta.env.BASE_URL}data/${name}.json`).then(r=>{if(!r.ok)throw Error('Unable to load the local stimulus bank.');return r.json();}))).then(([pairs,descriptions,manifest])=>{if(mounted)setBank({pairs,descriptions,manifest});}).catch(e=>setError(String(e.message)));return()=>{mounted=false;};},[]);
 useEffect(()=>{let active=true;hydrateRuns().then(records=>{if(active)setRuns(records);});return()=>{active=false;};},[]);
 const refresh=()=>setRuns(loadRuns());const finish=async(run:Run)=>{if(!await persistRun(run))setError('Browser storage is full. Export this result before leaving.');setRuns(previous=>[run,...previous.filter(r=>r.id!==run.id)]);location.hash=`/results/${run.id}`;};
 const segments=route.split('?')[0].split('/').filter(Boolean);const mode=(['meta','tom1','tom2'].includes(segments[1])?segments[1]:'meta') as Mode;
 let page;
 const taskOptions=new URLSearchParams(route.split('?')[1]??'');
 const archive=taskOptions.has('archive')||taskOptions.has('run')||taskOptions.has('sample')||
   ['v1','v2'].includes(taskOptions.get('dataset')??'');
 const wordWolfPage=segments[0]==='wordwolf'?segments[1]:undefined;
 const researchRoute=segments[0]==='research';
 const activeExperiment=wordWolfPage==='tom1'||researchRoute&&taskOptions.get('experiment')==='tom1'?'tom1':'meta';
 const requestedSection=taskOptions.get('section');
 let researchFocus:ResearchSection|undefined;
 if(researchRoute&&isResearchSection(requestedSection))researchFocus=requestedSection;
 else if(wordWolfPage==='tom1'&&isResearchSection(segments[2]))researchFocus=segments[2];
 else if(!archive){
   if(isResearchSection(wordWolfPage))researchFocus=wordWolfPage;
   if(segments[0]==='llm'&&segments[1]==='meta')researchFocus='results';
 }
 const showResearch=researchRoute||researchFocus!==undefined;
 const dashboardLinks=[
   ['#/','Home',House],
   [wordWolfPlayLobby,'Play the game',Play],
   ['#/research','Research',BookOpen],
   ['#/results','Results',BarChart3],
   ['#/item-bank',language==='zh'?'题库':'Item bank',Library],
   ['#/team',language==='zh'?'团队':'Team',Users],
 ] as const;
 const selfPractice=segments[0]==='play'&&segments[1]==='meta'&&
  !taskOptions.has('dataset')&&taskOptions.get('task')!=='self_identity';
 if(segments[0]==='hanabi'&&segments[1]==='results')page=<StudyResults experiment="hanabi"/>;
 else if(segments[0]==='hanabi')page=<Hanabi key={route} tab={segments[1]??'protocol'}/>;
 else if(segments[0]==='results'&&!segments[1]&&!archive)page=<StudyResults experiment={taskOptions.get('experiment')??'meta'}/>;
 else if(segments[0]==='item-bank')page=<WordWolfItemBank analysis={taskOptions.get('view')==='analysis'}/>;
 else if(segments[0]==='team')page=<article className="page wordwolf ww-resources ww-compact-heading"><header className="ww-header"><h1>{language==='zh'?'团队':'Team'}</h1></header><p className="team-placeholder" translate="no">TBD</p></article>;
 else if(segments[0]==='research-archive')page=<ResearchArchive/>;
 else if(segments[0]==='delivery')page=<Delivery tab={segments[1]??'play'} settings={settings}/>;
 else if(segments[0]==='cognitive-utility')page=<CognitiveUtility/>;
 else if(segments[0]==='play'&&!segments[1])page=<WordWolfPlayLobby/>;
 else if(researchRoute&&segments[1]==='current')page=<WordWolfCurrentResearch query={taskOptions}/>;
 else if(researchRoute&&!segments[1]&&!archive&&!taskOptions.has('dataset'))page=<StudyResearch experiment={taskOptions.get('experiment')??'meta'}/>;
 else if(segments[0]==='method'&&!archive)page=<StudyResearch method experiment={taskOptions.get('experiment')??'meta'}/>;
 else if(wordWolfPage==='history')page=<article className="page wordwolf"><header className="ww-header"><h1>{language==='zh'?'历史实验':'Historical experiments'}</h1></header>
   <WordWolfResultsNotice/><WordWolfHomeResults showLoading/><WordWolfTomResults t={(en,zh)=>language==='zh'?zh:en}/></article>;
 else if(wordWolfPage==='tom1'&&segments[2]==='play'&&!archive&&!taskOptions.has('dataset')&&taskOptions.get('protocol')!=='candidate')
   page=<WordWolfCurrentTom key={route} query={taskOptions}/>;
 else if(showResearch)page=activeExperiment==='tom1'?
   <WordWolfTom1 key={'research-tom1-'+(taskOptions.get('dataset')??'')} section="research" query={taskOptions} focus={researchFocus}/>:
   <WordWolfResources focus={researchFocus}/>;
 else if(selfPractice)page=<WordWolfCandidate key={route} embeddedPlay/>;
 else if(segments[0]==='wordwolf'&&segments[1]==='tom1')page=<WordWolfTom1 key={route} section={segments[2]??'intro'} query={taskOptions}/>;
 else if(segments[0]==='wordwolf'&&segments[1]==='candidate')page=<WordWolfCandidate key={route}/>;
 else if(segments[0]==='wordwolf'&&segments[1]==='strategic')page=<WordWolfStrategic/>;
 else if(!segments.length||segments[0]==='wordwolf'||(['play','llm'].includes(segments[0])&&segments[1]==='meta')){
  page=<WordWolf key={route} dark={theme==='dark'} section={!segments.length?'home':segments[0]==='wordwolf'?segments[1]??'home':segments[0]==='llm'?'results':'play'}/>;
 }
 else if(!bank)page=<div className="empty"><FlaskConical size={32}/><h1>{error||'Loading Social Cognition Exam…'}</h1><p>All stimuli and scoring are served with this site.</p></div>;
 else if(segments[0]==='legacy-meta')page=<Experiment key={route} bank={bank} mode="meta" llm={segments[1]==='llm'} settings={settings} onComplete={finish}/>;
 else if(segments[0]==='play'||segments[0]==='llm')page=<Experiment key={route} bank={bank} mode={mode} llm={segments[0]==='llm'} settings={settings} onComplete={finish}/>;
 else if(segments[0]==='development')page=<DevelopmentExperiment key={route} llm={segments[1]==='llm'} settings={settings} onComplete={finish}/>;
 else if(segments[0]==='retry'&&segments[1]){const previous=runs.find(r=>r.id===segments[1]);page=previous?<Experiment key={route} bank={bank} mode={previous.mode} llm settings={settings} onComplete={finish} retryRun={previous}/>:<div className="empty"><h1>Run not found</h1><a href="#/results">Open results</a></div>;}
 else if(segments[0]==='published'&&segments[1])page=<PublishedResult key={segments[1]} file={segments[1]}/>;
 else if(segments[0]==='dataset')page=<DatasetPage bank={bank}/>;
 else if(segments[0]==='method')page=<MethodPage bank={bank}/>;
 else if(segments[0]==='settings')page=<APISettingsPage settings={settings} setSettings={setSettings} bank={bank}/>;
 else if(segments[0]==='results'&&segments[1]){const run=runs.find(r=>r.id===segments[1]);page=run?<Results run={run}/>:<div className="empty"><h1>Run not found on this device</h1><p>Result links identify local runs. Import the exported JSON to replay a run on another device.</p><a className="button" href="#/results?archive=1">Open results library</a></div>;}
 else if(segments[0]==='results')page=<RunLibrary runs={runs} refresh={refresh} onImport={finish}/>;
 else page=<Home bank={bank}/>;
 return <LocalizedView><><a className="skip-link" href="#main" onClick={e=>{e.preventDefault();document.getElementById('main')?.focus();document.getElementById('main')?.scrollIntoView();}}>Skip to content</a><header className="site-header"><a href="#/" className="brand" aria-label="Social Cognition Exam home"><img className="site-brand-mark" src={import.meta.env.BASE_URL+'social-cognition.svg'} alt="" width={28} height={28}/><span translate="no">Social Cognition Exam</span></a><nav className="main-nav" aria-label="Main navigation">{dashboardLinks.map(([href,label,Icon])=>{
  const path=href.slice(1);
  const playPage=path==='/play'&&(segments[0]==='play'||activeExperiment==='tom1'&&segments[2]==='play');
  const active=playPage||path.startsWith('/research')&&showResearch||route.split('?')[0]===path;
  return <a key={label} href={href} aria-current={active?'page':undefined} className={active?'nav-active':''}><Icon size={16}/><span>{label}</span></a>;
 })}</nav><div className="header-tools"><button className="language-toggle" onClick={()=>setLanguage(language==='en'?'zh':'en')} aria-label={language==='en'?'切换为中文':'Switch to English'}><span translate="no">{language==='en'?'中文':'EN'}</span></button>{['archive','settings','legacy-meta','development'].includes(segments[0])&&<a className="icon-button" href="#/settings" aria-label="API settings"><Settings2 size={19}/></a>}<button className="icon-button" onClick={()=>setTheme(theme==='dark'?'light':'dark')} aria-label={`Switch to ${theme==='dark'?'light':'dark'} appearance`}>{theme==='dark'?<Sun size={19}/>:<Moon size={19}/>}</button><button className="share-button" onClick={async()=>{try{await navigator.clipboard.writeText(PROJECT_URL);setCopied(true);setTimeout(()=>setCopied(false),2000);}catch{setError('Copy the address from your browser to share Social Cognition Exam.');}}}>{copied?<Check size={15}/>:<Copy size={15}/>}<span>{copied?'Copied':'Share'}</span></button></div></header><main id="main" tabIndex={-1}>{error&&bank&&<p role="alert" className="notice">{error}</p>}{page}</main><footer><a className="footer-brand" href="#/" translate="no">Social Cognition Exam</a></footer></></LocalizedView>;
}
