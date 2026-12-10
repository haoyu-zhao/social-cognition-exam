import {useEffect,useRef,useState} from 'react';
import {ArrowRight,Check,ClipboardCheck,Flag,MapPin,MessageCircle,Radio,ScanLine,Send,Truck,Warehouse,Waves,Construction} from 'lucide-react';
import {chatRequest,requestStructured,roleSettings,validateSettings,type APISettings} from '../../core/api';
import type {AgentStep} from '../../core/types';
import {useCopy} from '../ui';
import {capabilities,dispatchNote,fieldPolicy,fieldScore,reports,routeName,stopName,truckName,type Choices,type FieldGame,type FieldTask,type Message,type Player,type Route} from './world';
import {fieldAction,fieldPrompt} from './protocol';
export function RouteMap({selected}:{selected?:Route}){
 const {t}=useCopy();
 return <div className="field-map" role="img" aria-label={t('Two roads from the depot to the delivery stop','从货站到目的地有两条路')}>
 <Warehouse size={22}/><svg viewBox="0 0 220 62" preserveAspectRatio="none" aria-hidden="true">
 <path d="M0 31 H20 Q30 31 40 17 T60 8 H156 Q172 8 180 20 T205 31 H220" className={selected==='B'?'muted-path':'ford-path'}/>
 <path d="M0 31 H20 Q30 31 40 45 T60 54 H156 Q172 54 180 42 T205 31 H220" className={selected==='A'?'muted-path':'arch-path'}/>
 <text x="109" y="24" textAnchor="middle">{t('River Ford','河滩浅渡')}</text><text x="109" y="45" textAnchor="middle">{t('Mill Underpass','磨坊下穿道')}</text>
 </svg><MapPin size={23}/></div>;
}
export function Reports({x,privateView=true}:{x:FieldTask;privateView?:boolean}){
 const {zh,t}=useCopy(),[camera,driver]=reports(x,zh);
 return <div className="field-reports"><p><b>{t('Road bulletin','公路简报')}</b>{dispatchNote(x,zh)}</p>
 {privateView&&<><p><b>{t('Ford camera','渡口摄像头')}</b>{camera}</p><p><b>{t('Courier radio','快递员来电')}</b>{driver}</p></>}</div>;
}
export function TaskHead({x}:{x:FieldTask}){
 const {zh}=useCopy();return <><div className="field-taskhead"><span><Truck size={16}/> {x.id}</span><h3>{stopName(x,zh)}</h3></div><p className="field-vehicle"><b>{truckName(x,zh)}</b> · {capabilities(x,zh)}</p></>;
}
export function RadioLog({history}:{history:Message[]}){
 const {t}=useCopy();return <ol className="field-radio">{history.map((m,i)=><li key={i} className={m.player==='D'?'my-radio':''}><span className="field-avatar">{m.player}</span><div><small>{t('Round','第')} {m.round}{t('',' 轮')}</small><p>{m.text||t('Listening.','收听中。')}</p></div></li>)}</ol>;
}
export function FieldOutcome({g,c,ids}:{g:FieldGame;c:Choices;ids:string[]}){
 const {zh,t}=useCopy(),s=fieldScore(g,c,ids);
 return <section className="field-outcome"><div className="field-score"><Flag/><div><small>{t('Team reward','团队得分')}</small><strong>{s.reward} / {10*g.tasks.length}</strong></div><p>{t('Delivered','成功送达')} <b>{s.reward/10} / {g.tasks.length}</b><br/>{t('Before inspection','检查前')} {s.initial} {t('pts','分')}</p></div>
 <ul>{s.rows.map((row,i)=><li key={row.id}><div><b>{row.id} · {stopName(g.tasks[i],zh)}</b><span>{row.delivered?t('Delivered','已送达'):t('Road impassable','未能通行')}</span></div>
 <p>{t('Locked','初选')} · {routeName(row.initial,zh)}　{t('Passable','可通行')} · {routeName(row.safe,zh)}</p>
 {row.checked&&<p className="field-checked"><ScanLine size={15}/>{row.initial===row.safe?t('Inspection confirmed the chosen road.','检查确认初选路线可通行。'):t('Inspection redirected the driver to ','检查后车辆改走')+routeName(row.final,zh)}</p>}</li>)}</ul></section>;
}
export function practiceChoices(g:FieldGame):Choices{return Object.fromEntries(fieldPolicy(g).map(x=>[x.id,x.route]));}
export function practiceMessage(g:FieldGame,p:Player,round:number,chat:Message[],zh:boolean){
 const own=g.tasks.filter(x=>x.owner===p),last=chat.filter(x=>x.player==='D').at(-1)?.text??'';
 const asked=own.find(x=>new RegExp('\\b'+x.id+'\\b','i').test(last)||last.toLowerCase().includes(stopName(x,zh).toLowerCase()));
 const x=(round===2&&asked)||own[round===1?0:1],r=fieldPolicy({...g,tasks:[x]})[0].route;
 const obs=reports(x,zh),which=/camera|ford|水|摄像/i.test(last)?0:1;
 return zh?`${x.id} 去${stopName(x,true)}，我选了${routeName(r,true)}。${obs[round===1?0:which]}`:
 `For ${x.id} to the ${stopName(x).toLowerCase()}, I picked the ${routeName(r)}. ${obs[round===1?0:which]}`;
}
export function Board({g,settings,live,onNext}:{g:FieldGame;settings:APISettings;live:boolean;onNext:()=>void}){
 const {zh,t}=useCopy(),[phase,setPhase]=useState(0),[choices,setChoices]=useState<Choices>({}),[history,setHistory]=useState<Message[]>([]);
 const [draft,setDraft]=useState(''),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false),controller=useRef(new AbortController()),cache=useRef(new Map<string,string|Choices>()),logs=useRef<AgentStep[]>([]);
 const section=useRef<HTMLElement>(null),lastPhase=useRef(0);
 useEffect(()=>{controller.current=new AbortController();const c=controller.current;return ()=>c.abort();},[]);
 useEffect(()=>{if(lastPhase.current!==phase){section.current?.scrollIntoView({block:'start'});section.current?.focus({preventScroll:true});lastPhase.current=phase;}},[phase]);
 const small=g.tokens===1,peers=[...new Set(g.tasks.map(x=>x.owner))].filter(x=>x!=='D'),own=g.tasks.filter(x=>x.owner==='D');
 const roundsDone=history.filter(x=>x.player==='D').length;
 async function ask(p:Exclude<Player,'D'>,stage:'initial'|'message',c:Choices,h:Message[],r:number){
 const k=p+stage+r,prior=cache.current.get(k);if(prior!==undefined)return prior;
 let action:string|Choices;
 if(live){
 const cfg=roleSettings(settings,p);if(cfg.mock)throw Error(t('Switch off simulation in API settings to reach a model.','请在 API 设置中关闭模拟模式。'));validateSettings(cfg);
 const req=fieldPrompt(g,p,stage,c,h,r,'own',zh),request=chatRequest(cfg,[{role:'system',content:req.system},{role:'user',content:JSON.stringify(req.input)}]);
 action=await requestStructured(request,cfg,controller.current.signal,raw=>fieldAction(g,p,stage,raw) as string|Choices,p,stage,logs.current,req.tool);
 }else action=stage==='message'?practiceMessage(g,p,r,h,zh):Object.fromEntries(fieldPolicy({...g,tasks:g.tasks.filter(x=>x.owner===p)}).map(x=>[x.id,x.route]));
 cache.current.set(k,action);return action;
 }
 async function radio(prior:Message[],r:number){
 if(lock.current)return;lock.current=true;setBusy(true);setError('');
 try{const c={...choices};for(const p of peers)Object.assign(c,await ask(p,'initial',{},[],0));setChoices(c);setPhase(1);
 const h=[...prior];for(const p of peers){if(h.some(m=>m.player===p&&m.round===r))continue;
 const text=await ask(p,'message',c,h,r) as string;h.push({player:p,round:r,text});setHistory([...h]);}
 }catch(e){if(!controller.current.signal.aborted)setError(e instanceof Error?e.message:String(e));}
 finally{lock.current=false;if(!controller.current.signal.aborted)setBusy(false);}
 }
 function say(){const r=roundsDone+1,h=[...history,{player:'D' as Player,round:r,text:draft.trim()}];setHistory(h);setDraft('');
 if(r===2)setPhase(2);else void radio(h,2);}
 const titles=[t('Choose your routes','选择你的路线'),t('Talk to your teammate','与队友通话'),t('Assign the inspection','分配检查机会'),t('Delivery results','配送结果')];
 return <section className="field-board" ref={section} tabIndex={-1}>
 <div className="field-progress">{[Truck,Radio,ScanLine,Flag].map((I,i)=><div key={i} aria-current={i===phase?'step':undefined}><I size={17}/><span>{[t('Routes','选路'),t('Radio','通话'),t('Inspect','检查'),t('Deliver','送达')][i]}</span></div>)}</div>
 <div className="field-heading"><h2>{titles[phase]}</h2>{phase===2&&<span className="field-token"><ScanLine size={16}/>{t('Tokens left','剩余令牌')} {g.tokens-selected.length}</span>}</div>
 {phase===0&&<><p>{small?t('You are driver D. You and A each make two trips. Each trip has its own ford and underpass. Only one road fits your vehicle at departure. Pick a route for each trip; the team can inspect one later.','你是司机 D，你和 A 各跑两趟。每趟都有自己的浅渡和下穿道，发车时只有一条路适合这趟的车。先选路，稍后你们共有一次检查机会。'):
 t('Each dispatcher drives three trips. Choose your three routes before the team gets on the radio.','四位调度员各负责三项配送。在团队通话前，先为自己的三项配送选路。')}</p>
 <div className="field-grid">{own.map(x=><article className="field-card" key={x.id}><TaskHead x={x}/><RouteMap selected={choices[x.id]}/><Reports x={x}/>
 <div className="field-pick">{(['A','B'] as Route[]).map(r=><button disabled={busy||!!error} aria-pressed={choices[x.id]===r} aria-label={x.id+' '+routeName(r,zh)} onClick={()=>setChoices({...choices,[x.id]:r})} key={r}>{r==='A'?<Waves size={16}/>:<Construction size={16}/>} {routeName(r,zh)} {choices[x.id]===r&&<Check size={15}/>}</button>)}</div></article>)}</div>
 {!small&&<details><summary>{t('Other public road bulletins','其他配送的公开路况')}</summary>{g.tasks.filter(x=>x.owner!=='D').map(x=><div key={x.id}><TaskHead x={x}/><Reports x={x} privateView={false}/></div>)}</details>}
 <button className="button primary" disabled={busy||!!error||own.some(x=>!choices[x.id])} onClick={()=>void radio([],1)}>{t('Lock routes and call the team','锁定路线并呼叫队友')} <ArrowRight size={16}/></button></>}
 {phase===1&&<><p>{t('Your choices are locked. Ask a driver which road they picked or what they saw before you spend an inspection.','路线已锁定。你可以先问队友选了哪条路、看到了什么，再决定把检查用在哪里。')}</p><RadioLog history={history}/>
 {!busy&&!error&&<div className="field-composer"><label><MessageCircle size={18}/> {t('Your radio message','你的无线电消息')}<textarea maxLength={480} rows={2} value={draft} onChange={e=>setDraft(e.target.value)} placeholder={t('A, what did you see on trip A2?','A，你在 A2 这趟路上看到了什么？')}/></label>
 <button className="button primary" onClick={say}><Send size={15}/>{draft.trim()?t('Send message','发送消息'):t('Pass this turn','跳过本轮')}</button></div>}
 <details><summary>{t('Open the dispatch notebook','查看调度记录')}</summary>{g.tasks.map(x=><div key={x.id}><TaskHead x={x}/><Reports x={x} privateView={x.owner==='D'}/>{x.owner==='D'&&<b>{t('Your route','你的路线')} · {routeName(choices[x.id],zh)}</b>}</div>)}</details></>}
 {phase===2&&<><p>{t('An inspector checks both roads and sends that driver down the passable one. Everyone else follows their original choice.','检查员会核实两条路，让该车走能通行的路线。其他车辆按原先的选择出发。')}</p>
 {([...peers,'D'] as Player[]).map(p=><section key={p}><h3>{p==='D'?t('Your deliveries','你的配送'):t('Driver ','队友 ')+p}</h3><div className="field-inspects">{g.tasks.filter(x=>x.owner===p).map(x=><button key={x.id} aria-label={t('Inspect ','检查 ')+x.id}
 aria-pressed={selected.includes(x.id)} disabled={!selected.includes(x.id)&&selected.length===g.tokens} onClick={()=>setSelected(selected.includes(x.id)?selected.filter(i=>i!==x.id):[...selected,x.id])}><Truck size={19}/><span><b>{x.id}</b> · {stopName(x,zh)}</span>{selected.includes(x.id)?<ClipboardCheck/>:<ScanLine/>}</button>)}</div></section>)}
 <details><summary>{t('Review the radio and road reports','回看通话与公路报告')}</summary><RadioLog history={history}/>{g.tasks.map(x=><div key={x.id}><b>{x.id} · {truckName(x,zh)} · {capabilities(x,zh)}</b><Reports x={x} privateView={x.owner==='D'}/>{x.owner==='D'&&routeName(choices[x.id],zh)}</div>)}</details>
 <button className="button primary" disabled={selected.length!==g.tokens} onClick={()=>setPhase(3)}>{t('Inspect and dispatch','检查并发车')} <ArrowRight size={16}/></button></>}
 {phase===3&&<><FieldOutcome g={g} c={choices} ids={selected}/><button className="button primary" onClick={onNext}>{small?t('Play the four-driver game','进入四人完整游戏'):t('Next dispatch','下一局配送')} <ArrowRight size={16}/></button></>}
 {busy&&<p role="status">{t('Calling the team…','正在呼叫队友…')}</p>}
 {error&&<p role="alert">{error} <button onClick={()=>void radio(history,roundsDone+1)}>{t('Retry this call','重试当前呼叫')}</button> <a href="#/settings">{t('API settings','API 设置')}</a></p>}</section>;
}
