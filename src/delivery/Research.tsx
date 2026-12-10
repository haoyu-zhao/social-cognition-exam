import {useState} from 'react';
import {allEvidence,posterior,renderSignal,sources,signalLabel,type Bank,type Choices,type Message} from './game';
import type {aggregate,audit,evaluate} from './metrics';
import {base,Outcome,theme,useCopy,useFile} from './ui';
type PilotRecord={game_id:string;choices:Choices;history:Message[];interactive:string[];noninteractive:string[];metrics:ReturnType<typeof evaluate>;
 events:{key:string;stage:string;player:string;request:{model:string;system:string;input:unknown;tool:unknown};raw_arguments:string;provider:string;resolved_model:string;latency_ms:number;usage:unknown}[]};
type Pilot={records:PilotRecord[];seats:Record<string,string>;summary:ReturnType<typeof aggregate>};
const fmt=(n:number|null|undefined)=>n==null?'—':Number(n.toFixed(2)).toString();

export function Explorer(){
 const {t,zh}=useCopy(),[split,setSplit]=useState('development'),[i,setI]=useState(0);
 const bank=useFile<Bank>(split+'.json'),stats=useFile<ReturnType<typeof audit>>(split+'-audit.json'),g=bank.value?.games[i];
 return <section><h2>{t('Dataset explorer','题库浏览')}</h2><p>{t('Researcher view. This page reveals hidden routes and all evidence. The game uses a separate player view.','研究者视图。本页展示安全路线和所有证据，游戏中使用独立的玩家视图。')}</p>
   <label>{t('Dataset','题库')}<select value={split} onChange={e=>{setSplit(e.target.value);setI(0);}}><option value="development">{t('Development · 30 games','开发集 · 30 局')}</option><option value="formal-candidate">{t('Formal candidate · 200 games','正式候选集 · 200 局')}</option></select></label>
   {stats.value&&<><dl className="dl-stats">{[[t('Tasks','任务'),stats.value.tasks],[t('Route A / B','安全路线 A / B'),stats.value.routes.A+' / '+stats.value.routes.B],[t('Conflicting reports','报告有分歧'),stats.value.conflicts],
     [t('Bayesian route accuracy','贝叶斯路线正确率'),fmt(100*stats.value.bayesian_accuracy!)+'%']].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
     <details><summary>{t('Source reliability distributions','来源可靠率分布')}</summary>{sources.map(s=><p key={s}><b>{signalLabel(s,zh)}</b> · {Object.entries(stats.value!.source_reliability[s].schedule).map(([k,v])=>Math.round(+k*100)+'% × '+v).join(' / ')}</p>)}</details></>}
   {g&&bank.value&&<><label>{t('Game','场次')}<select value={i} onChange={e=>setI(+e.target.value)}>{bank.value.games.map((x,n)=><option key={x.game_id} value={n}>{x.game_id}</option>)}</select></label>
     <div className="dl-scroll"><table><thead><tr>{[t('Task','任务'),t('Cargo','货物'),...sources.map(s=>signalLabel(s,zh)),t('Safe','安全路线'),'P(A)'].map(x=><th key={x}>{x}</th>)}</tr></thead>
     <tbody>{g.tasks.map(x=><tr key={x.task_id}><th>{x.task_id}</th><td>{theme(x,zh)}</td>{allEvidence(x).map(s=><td key={s.source} title={renderSignal(s,zh)}>{s.recommended_route} · {Math.round(100*s.reliability)}%</td>)}<td>{x.safe_route}</td><td>{fmt(posterior(allEvidence(x)))}</td></tr>)}</tbody></table></div></>}
   <p><a href={base+split+'.json'}>{t('Game bank (JSON)','题库 JSON')}</a> · <a href={base+split+'-audit.json'}>{t('Full dataset audit','完整题库审计')}</a> · <a href={base+'bank.schema.json'}>{t('Schema','数据格式')}</a></p>
   {(bank.error||stats.error)&&<p role="alert">{t('Dataset could not be loaded.','未能加载题库。')}</p>}</section>;
}
export function ResearchProtocol(){
 const {t}=useCopy();
 return <section className="dl-reading"><h2>{t('Experimental protocol','实验流程')}</h2><ol>
   <li>{t('Four dispatchers independently choose a route for each of their three deliveries. All twelve choices lock before communication.','四位调度员各自为三项配送选择路线。沟通前锁定全部十二项选择。')}</li>
   <li>{t('The team has two public rounds in A → B → C → D order. Each participant can speak, ask for information or pass.','团队按 A → B → C → D 的顺序公开沟通两轮。每个人都可以发言、询问信息或跳过。')}</li>
   <li>{t('D selects exactly three tasks. Inspection automatically corrects their routes. Every successful delivery adds 10 points to one shared score.','D 选三项任务检查。检查会自动校正路线，每项成功配送为全队加 10 分。')}</li>
   </ol><h3>{t('Information generation','信息生成')}</h3><p>{t('Each safe route is drawn with a 50% prior. The three sources independently recommend that route with their scheduled reliabilities. The traffic recommendation is public. Satellite and local recommendations go only to the owner. Everyone knows the source reliabilities.','每项任务的安全路线按各 50% 的先验概率生成。三个来源按预设可靠率独立推荐路线。交通建议公开，卫星与本地建议只发给任务负责人。所有人都知道来源可靠率。')}</p>
   <h3>{t('Baselines and scoring','对照与计分')}</h3><p>{t('With E locked errors, three random inspections recover 2.5 × E points on average. An oracle can recover 10 × min(3, E). We compare policies on the same locked choices.','若初选共有 E 个错误，随机检查三项平均挽回 2.5 × E 分，知道所有错误的上界策略最多挽回 10 × min(3, E) 分。各分配策略使用同一组已锁定选择。')}</p>
   <p>{t('The public policy sees traffic reports and scheduled reliabilities. The matched policy also uses D’s evidence, its locked routes and explicitly tagged disclosures in the chat. Each assumes a teammate chooses the most probable route when its choice is hidden. The full-evidence reference sees all signals and all locked routes. It ranks expected inspection benefit as 10 times the posterior probability of an error.','公开证据策略可见交通报告和来源可靠率。匹配观察策略还能看到 D 的证据和锁定路线，以及公开对话中带有结构化标记的披露。若队友未公开选择，两种策略都假设队友选择后验概率最高的路线。完整证据参考策略可见所有报告和初选，按“错误后验概率 × 10”排序。')}</p>
   <p>{t('D’s no-conversation branch gets two private planning turns and one allocation call. Its interactive branch gets two public speaking turns and one allocation call. The information and input lengths differ.','无互动分支给 D 两次独立规划机会，再分配令牌；互动分支给 D 两次公开发言机会，再分配令牌。两个分支的信息和输入长度不同。')}</p></section>;
}
export function Evidence({bank,tab}:{bank:Bank;tab:'results'|'replay'}){
 const {t}=useCopy(),pilot=useFile<Pilot>('pilot.json'),[i,setI]=useState(0),[step,setStep]=useState(0);
 if(!pilot.value)return <p role="status">{pilot.error?t('A validated pilot recording is currently unavailable.','目前未能载入已验证的试跑记录。'):t('Loading the pilot record…','正在加载试跑记录…')}</p>;
 const {summary:s,records,seats}=pilot.value,r=records[i],g=bank.games.find(x=>x.game_id===r.game_id)!;
 if(tab==='results')return <section><h2>{t('Development pilot results','开发试跑结果')}</h2>
   <p>{t('All four seats used isolated model contexts. Pilot games are paired across allocation conditions. Formal evaluation awaits review.','四个席位使用隔离的模型上下文。各分配策略在同一批开发场次上配对比较。正式评测待审阅。')}</p>
   <p>{Object.entries(seats).map(([p,m])=>p+' · '+m).join(' / ')}</p>
   <div className="dl-scroll"><table><thead><tr>{[t('Game','场次'),t('Initial','初始'),t('Random','随机'),t('Public','公开证据'),t('No conversation','无互动'),t('Interactive','互动'),t('Matched Bayes','匹配贝叶斯'),t('Full Bayes','完整贝叶斯'),t('Oracle','上界')].map(x=><th key={x}>{x}</th>)}</tr></thead>
   <tbody>{records.map(x=><tr key={x.game_id}><th>{x.game_id}</th>{[x.metrics.result.initial,x.metrics.result.random,x.metrics.policies.public.reward,x.metrics.noninteractive,x.metrics.interactive,x.metrics.policies.matched.reward,x.metrics.policies.full.reward,x.metrics.result.oracle].map((v,j)=><td key={j}>{fmt(v)}</td>)}</tr>)}<tr><th>{t('Mean','平均')}</th>{[s.initial,s.random,s.public,s.noninteractive,s.interactive,s.matched,s.full,s.oracle].map((v,j)=><td key={j}>{fmt(v)}</td>)}</tr></tbody></table></div>
   <p>{t('Mean gain over random','相对随机分配平均增益')} <b>{fmt(s.allocation_gain)}</b> · {t('Mean gain over no conversation','相对无互动平均增益')} <b>{fmt(s.interaction_gain)}</b></p>
   <h3>{t('What happened in these three games?','这三局中发生了什么？')}</h3>
   <p>{t('The agents made six initial errors across 36 deliveries. In all three games communication changed which tasks D inspected. All nine first-round teammate messages disclosed both private reports for all three of the speaker’s tasks.',
   '36 项配送中，玩家最初选错了 6 项。三局中，沟通都改变了 D 选择检查的任务。队友在第一轮的九条发言中，都公开了自己三项任务的两份私人报告。')}</p>
   <p>{t('The interactive allocation matched the full-evidence Bayesian selection in all three games. All nine tokens went to teammates. These results are consistent with sharing reports and combining probabilities. Self-directed inspection effectiveness is unestimable here.',
   '三局的互动分配都与完整证据贝叶斯策略选中了相同的三项任务。九枚令牌全部用于队友。共享报告并整合概率可以解释这组表现；本次无法估计对自身任务的检查效果。')}</p>
   <h3>{t('Link to Word Wolf','与 Word Wolf 的关联')}</h3><p>{t('The unit of analysis is one evaluated model configuration. This pilot provides one configuration. Independent formal Word Wolf scores and additional configurations are needed to test predictive validity.','分析单位是被测模型的一种配置。本次试跑只有一种配置。检验预测效度还需要独立的正式 Word Wolf 成绩和更多模型配置。')}</p>
   <ModelTable/>
   <a href={base+'pilot-report.json'}>{t('Full pilot diagnostics','完整试跑诊断')}</a> · <a href={base+'model-results.json'}>{t('Model-level data and estimability','模型结果与可估计性')}</a></section>;
 const e=r.events[step];
 return <section><h2>{t('Replay and prompt inspector','回放与提示词检查')}</h2><p>{t('Researcher replay of actual model actions. Select a turn to inspect exactly what that player received. Private planning belongs to the no-conversation branch.','研究者回放，展示模型的实际行动。逐回合查看每位玩家收到的内容。独立规划属于无互动分支。')}</p>
   <label>{t('Recorded game','已记录场次')}<select value={i} onChange={ev=>{setI(+ev.target.value);setStep(0);}}>{records.map((x,n)=><option value={n} key={x.game_id}>{x.game_id}</option>)}</select></label>
   <label>{t('Turn','回合')}<select value={step} onChange={ev=>setStep(+ev.target.value)}>{r.events.map((x,n)=><option key={x.key} value={n}>{n+1} · {x.key}</option>)}</select></label>
   <article className="dl-card"><p><b>{e.player} · {e.resolved_model}</b></p><p>{e.stage==='message'||e.stage==='planning'?JSON.parse(e.raw_arguments).text||t('Passed','跳过'):e.stage==='initial'?JSON.parse(e.raw_arguments).decisions.map((x:{task_id:string;route:string})=>x.task_id+' → '+x.route).join(' · '):JSON.parse(e.raw_arguments).inspect.join(' · ')}</p>
   <details key={e.key}><summary>{t('Inspect exact player request and response','查看实际请求与回复')}</summary><pre>{JSON.stringify(e,null,2)}</pre></details></article>
   <div className="dl-options"><button disabled={!step} onClick={()=>setStep(step-1)}>{t('Previous turn','上一步')}</button><button disabled={step+1===r.events.length} onClick={()=>setStep(step+1)}>{t('Next turn','下一步')}</button></div>
   {step===r.events.length-1&&<Outcome g={g} choices={r.choices} inspect={r.interactive}/>}
   <details><summary>{t('Complete public conversation','全部公开对话')}</summary>{r.history.map((m,n)=><p key={n}><b>{m.player} · {m.round}</b> {m.text||'—'}</p>)}</details></section>;
}

type ModelRow={model:string;task_dprime:number|null;meta_dprime:number|null;m_ratio:number|null;tom_dprime:number|null;criterion:number|null;initial:number;random:number;noninteractive:number;interactive:number;oracle:number;allocation_gain:number;interaction_gain:number};
function ModelTable(){
 const {t}=useCopy(),file=useFile<{model_level:ModelRow[]}>('model-results.json');
 if(!file.value)return null;
 return <div className="dl-scroll"><table><caption>{t('One row per evaluated configuration · — means unavailable','每行对应一种被测配置 · 横线表示暂无数据')}</caption><thead><tr>{[t('Model','模型'),t('Task d′','任务 d′'),'Meta-d′','M-ratio','ToM d′','c',t('Initial','初始'),t('Random','随机'),t('No conversation','无互动'),t('Interactive','互动'),t('Oracle','上界'),t('Allocation gain','分配增益'),t('Interaction gain','互动增益')].map(x=><th key={x}>{x}</th>)}</tr></thead>
 <tbody>{file.value.model_level.map(r=><tr key={r.model}><th>{r.model}</th>{[r.task_dprime,r.meta_dprime,r.m_ratio,r.tom_dprime,r.criterion,r.initial,r.random,r.noninteractive,r.interactive,r.oracle,r.allocation_gain,r.interaction_gain].map((v,i)=><td key={i}>{fmt(v)}</td>)}</tr>)}</tbody></table></div>;
}
