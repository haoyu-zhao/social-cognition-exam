import {useState} from 'react';
import {BookOpen,Radio,Truck} from 'lucide-react';
import type {APISettings} from '../../core/api';
import {useCopy,useFile} from '../ui';
import {Board} from './Board';
import {type FieldBank} from './world';
import {VisualReplay,type RecordFile} from './Replay';
export const folder='../delivery-field-dev-v1/';
export function Field({tab,settings}:{tab:string;settings:APISettings}){
 const {t}=useCopy(),bank=useFile<FieldBank>(folder+'bank.json'),recordings=useFile<RecordFile>(folder+'recordings.json',tab==='field-replay');
 const [index,setIndex]=useState(0),[live,setLive]=useState(false);
 const replay=['replay','field-replay'].includes(tab),real=tab==='field-replay',full=tab==='field';
 return <article className="page field-page"><header className="field-header"><p className="eyebrow">{t('Cognitive Utility','认知能力的实际效用')}</p>
 <h1>{t('Collaborative Delivery Game','协作配送')}</h1><p>{t('Thinking together, acting better.','共同思考，协同行动。')}</p></header>
 <nav className="field-nav" aria-label={t('Delivery navigation','配送导航')}><a aria-current={!replay?'page':undefined} href="#/delivery"><Truck size={16}/>{t('Play','试玩')}</a><a aria-current={replay?'page':undefined} href="#/delivery/replay"><Radio size={16}/>{t('Watch a game','观看回放')}</a><a href="#/delivery/field-research"><BookOpen size={16}/>{t('Research notes','研究笔记')}</a></nav>
 {replay?<><div className="field-mode"><a aria-current={!real?'page':undefined} href="#/delivery/replay">{t('Guided tutorial replay','教程回放')}</a><a aria-current={real?'page':undefined} href="#/delivery/field-replay">{t('Recorded model games','真实模型对局')}</a></div>
 <p>{real?t('Genuine model decisions and radio messages from the development games. Messages are shown in their recorded language.','以下来自开发题库的真实模型对局，通话保留录制时的语言。'):t('Scripted walkthrough · Follow two drivers from the depot to delivery.','脚本导览 · 跟随两位司机从货站出发，直到配送结束。')}</p>
 {real&&recordings.value&&<label>{t('Recording','选择录像')} <select value={index} onChange={e=>setIndex(+e.target.value)}>{recordings.value.records.map((r,i)=><option key={r.id} value={i}>{r.id} · {recordings.value!.model}</option>)}</select></label>}
 {bank.value&&(!real||recordings.value)?<VisualReplay key={tab+index} bank={bank.value} record={real?recordings.value!.records[index]:undefined}/>:<p role="status">{bank.error||recordings.error?t('Recording unavailable.','暂时无法加载录像。'):t('Loading the dispatch…','正在加载配送…')}</p>}</>:
 <><div className="field-intro"><span>{full?t('Four-driver dispatch','四人配送'):t('Two-driver tutorial','双人入门教程')}</span><small>{full&&live?t('Live model teammates','真实模型队友'):t('Scripted practice','脚本练习')}</small></div>
 {full&&<div className="field-mode"><button aria-pressed={!live} onClick={()=>setLive(false)}>{t('Offline team','离线队友')}</button><button aria-pressed={live} onClick={()=>setLive(true)}>{t('Live model teammates','真实模型队友')}</button>{live&&<a href="#/settings">{t('API settings','API 设置')}</a>}</div>}
 {bank.value?<Board key={tab+index+live} g={full?bank.value.games[index]:bank.value.tutorial} settings={settings} live={full&&live} onNext={()=>{if(full)setIndex((index+1)%bank.value!.games.length);else location.hash='/delivery/field';}}/>:<p role="status">{bank.error?t('Unable to load road reports.','未能加载公路报告。'):t('Loading the dispatch…','正在加载配送…')}</p>}</>}
 </article>;
}
type Validation={summary:{label:string;alone:number;evidence:number;interactive:number;public_policy:number;full_policy:number;probe_changed:number;initial_correct:number;tasks:number}[]};
export function FieldResearch(){
 const {t}=useCopy(),report=useFile<Validation>(folder+'validation.json');
 const path=import.meta.env.BASE_URL+'data/delivery-field-dev-v1/';
 return <article className="page field-page"><p className="eyebrow">{t('Cognitive Utility','认知能力的实际效用')}</p><h1>{t('Delivery research notes','协作配送研究笔记')}</h1>
 <nav className="field-nav"><a href="#/delivery">{t('Play the tutorial','试玩教程')}</a><a href="#/delivery/field">{t('Four-driver game','四人配送')}</a><a href="#/delivery/field-replay">{t('Recorded model games','真实模型对局')}</a></nav>
 <h2>{t('Natural-language development protocol','自然语言开发方案')}</h2><p>{t('Each trip has a ford and an underpass. Rain changes water depth, and maintenance changes overhead clearance. A tall truck can ford deeper water but needs more headroom. Tomorrow’s games can use the same generator and scoring rules.','每趟配送都有浅渡和下穿道。降雨改变水深，施工改变净空。高货车可以涉过更深的水，但需要更高的净空。生成器和评分规则均可复现。')}</p>
 <p>{t('Drivers receive a dawn bulletin, a camera observation and a courier’s account. They interpret the timing and the type of vehicle observed. At dispatch exactly one road accommodates the assigned vehicle. A shared inspection changes only the selected trip.','司机拿到清晨路况简报、摄像头观测和快递员见闻，需要结合时间和车型判断。发车时恰有一条路适合配送车辆，检查只改变所选任务。')}</p>
 <details><summary>{t('World model and difficulty audit','世界模型与难度审计')}</summary><p>{t('The independent bank contains 12 development games and 144 trips. An exact observer model integrates over the dawn and dispatch states. For 119 trips its estimated error is below 10%, for 19 it is 10–30%, and for six it is at least 30%. Private reports change its preferred road on 16 trips. The development bank is skewed towards easy trips.','独立开发集有 12 局、144 趟配送。精确的观察者模型对清晨和发车时的状态求和。119 趟的预计出错率低于 10%，19 趟在 10–30% 之间，6 趟至少为 30%。加入私人报告后，模型在 16 趟中改变首选路线。题库整体偏易。')}</p>
 <a href={path+'bank.json'}>{t('Research dataset with hidden states','含隐藏状态的研究题库')}</a> · <a href={path+'audit.json'}>{t('Difficulty audit','难度审计')}</a></details>
 <h2>{t('What did the radio add?','团队通话提供了什么？')}</h2><p>{t('Two prespecified games share the same locked decisions across three allocation conditions. D either works alone, reads all peer reports without hearing their choices, or joins the team conversation. The reports-only condition gives complete evidence; conversation can disclose less and adds driver interpretations.','预先指定的两局使用同一组锁定决定。D 分别独立分配检查、只阅读队友的全部原始报告、或参加团队通话。只读条件给出完整报告，通话中则可能只披露部分证据，同时提供司机自己的解释。')}</p>
 {report.value&&<div className="dl-scroll"><table><thead><tr>{[t('Game','场次'),t('Initial correct','初选正确'),t('D choices changed with private reports','私人报告改变 D 初选'),t('Public difficulty','公开难度'),t('D alone','D 独立'),t('D with reports','D 只读报告'),t('D on radio','D 通话'),t('Full evidence policy','完整证据策略')].map(k=><th key={k}>{k}</th>)}</tr></thead>
 <tbody>{report.value.summary.map(r=><tr key={r.label}>{[r.label,r.initial_correct+'/'+r.tasks,r.probe_changed+'/3',r.public_policy,r.alone,r.evidence,r.interactive,r.full_policy].map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody></table></div>}
 <p>{t('Each correct delivery earns ten points. Scores compare allocation on identical initial routes. Two games from one model configuration cannot establish a social-cognition effect. The observer policies rank expected risk assuming drivers choose the more likely road.','每项成功配送得 10 分。上表在相同初选下比较检查分配。单一模型配置的两局数据不足以确立社会认知效应。观察者策略假设司机选择更可能通行的路线，并按预计出错风险排序。')}</p>
 <p>{t('In field-02 a driver explained that a low van clearing the underpass did not establish clearance for a tall truck. D used an inspection on D2, whose two late reports conflicted. Reading the peer reports alone earned 110 points and radio play earned 120. In field-01 both conditions earned 120 and selected the same three trips. The full-evidence policy also earned 120 in both games.','第二局中，队友指出，低矮厢式车能过下穿道并不意味着高货车也能过。D 把一次检查用在两份临发车报告相互矛盾的 D2 上。只读队友报告得 110 分，通话后得 120 分。第一局两种条件都得 120 分，选中的三趟也相同。完整证据策略在两局中同样都得 120 分。')}</p>
 <a href={path+'validation.json'}>{t('Paired diagnostics and allocation sets','配对诊断及分配明细')}</a>
 <h2>{t('Numerical reference condition','数字证据对照条件')}</h2><p>{t('In the earlier three-game pilot all 36 initial choices matched MAP, all 54 private recommendations were shared in the first round, and all three interactive allocations matched full-evidence Bayes. The recordings and both original banks remain available.','既有三局数字版试跑中，36 次初选全部符合 MAP，54 条私人建议在首轮全部公开，三局互动分配都与完整证据贝叶斯策略一致。原始录像和两套题库可供查阅。')}</p>
 <nav className="field-nav">{[['numeric',t('Numerical game','数字版游戏')],['numeric-replay',t('Numerical recordings','数字版模型录像')],['dataset',t('Original datasets','原始题库')],['results',t('Numerical pilot results','数字版试跑结果')]].map(([url,name])=><a key={url} href={'#/delivery/'+url}>{name}</a>)}</nav></article>;
}
