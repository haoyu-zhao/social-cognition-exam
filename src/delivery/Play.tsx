import {useEffect,useRef,useState} from 'react';
import {Truck,Route as RouteIcon,LockKeyhole} from 'lucide-react';
import {chatRequest,requestStructured,roleSettings,validateSettings,type APISettings} from '../core/api';
import type {AgentStep} from '../core/types';
import {allEvidence,players,mapRoute,renderSignal,scriptedMessage,type Bank,type Choices,type Game,type Message,type Player,type Route} from './game';
import {prompt,readAction,type Stage} from './protocol';
import {Outcome,theme,useCopy} from './ui';

type Phase='choose'|'chat'|'inspect'|'result';
const limit=480;
const peers=['A','B','C'] as const;
function Session({g,live,settings,next}:{g:Game;live:boolean;settings:APISettings;next:()=>void}){
  const {t,zh}=useCopy(),[phase,setPhase]=useState<Phase>('choose'),[choices,setChoices]=useState<Choices>({}),[locked,setLocked]=useState(false);
  const [history,setHistory]=useState<Message[]>([]),[draft,setDraft]=useState(''),[selected,setSelected]=useState<string[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[inspectInput,setInspectInput]=useState(false);
  const controller=useRef(new AbortController()),inFlight=useRef(false),logs=useRef<AgentStep[]>([]),cache=useRef(new Map<string,Choices|string>());
  useEffect(()=>{controller.current=new AbortController();const c=controller.current;return ()=>c.abort();},[]);
  const own=g.tasks.filter(x=>x.owner==='D'),round=history.some(m=>m.player==='D')?2:1;
  const peerReady=history.filter(m=>m.round===round&&m.player!=='D').length===3;
  async function ask(p:typeof peers[number],stage:Extract<Stage,'initial'|'message'>,c:Choices,h:Message[],r:number):Promise<Choices|string>{
    const key=p+stage+r;if(cache.current.has(key))return cache.current.get(key)!;
    let action:Choices|string;
    if(live){
      const cfg=roleSettings(settings,p);if(cfg.mock)throw Error(t('Disable simulation in API settings for live play.','请在 API 设置中关闭模拟模式。'));
      validateSettings(cfg);
      const req=prompt(g,p,stage,c,h,limit,r,[],zh?'Chinese':'English');
      const request=chatRequest(cfg,[{role:'system',content:req.system},{role:'user',content:JSON.stringify(req.input)}]);
      action=await requestStructured(request,cfg,controller.current.signal,raw=>readAction(g,p,stage,raw,limit) as Choices|string,p,stage,logs.current,req.tool);
    }else if(stage==='initial'){
      action=Object.fromEntries(g.tasks.filter(x=>x.owner===p).map(x=>[x.task_id,mapRoute(allEvidence(x))]));
    }else action=scriptedMessage(g,p,r,c,zh,h);
    cache.current.set(key,action);return action;
  }
  async function advance(c:Choices,prior:Message[],r:number){
    if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');
    try{
      const full={...c};for(const p of peers)Object.assign(full,await ask(p,'initial',{},[],0));setChoices(full);setPhase('chat');
      const h=[...prior];
      for(const p of peers){
        if(h.some(m=>m.player===p&&m.round===r))continue;
        const text=await ask(p,'message',full,h,r) as string;
        h.push({player:p,round:r,text});setHistory([...h]);
      }
    }catch(e){if(!controller.current.signal.aborted)setError(e instanceof Error?e.message:String(e));}
    finally{inFlight.current=false;if(!controller.current.signal.aborted)setBusy(false);}
  }
  function say(){
    if(!peerReady||busy||[...draft].length>limit)return;
    const h=[...history,{round,player:'D' as Player,text:draft.trim()}];setHistory(h);setDraft('');
    if(round===2)setPhase('inspect');else void advance(choices,h,2);
  }
  const stageNames=[t('Choose routes','选择路线'),t('Talk to the team','团队沟通'),t('Inspect deliveries','分配检查'),t('Team reward','团队得分')];
  const index=['choose','chat','inspect','result'].indexOf(phase);
  const transcript=<ol className="dl-chat">{history.map((m,i)=><li key={i}><b>{m.player} <small>{t('Round','轮次')} {m.round}</small></b><span>{m.text||t('Passed','跳过发言')}</span></li>)}</ol>;
  return <><ol className="dl-progress" aria-label={t('Game progress','游戏进度')}>{stageNames.map((n,i)=><li key={i} aria-current={i===index?'step':undefined}>{n}</li>)}</ol>
    {phase==='choose'&&<><h2>{t('Choose your three routes','为你的三项配送选择路线')}</h2>
      <p>{t('You are dispatcher D. Each report points to a route. A 70% reliable source points to the safe route in 70 out of 100 comparable cases. Your team earns 10 points for each successful delivery.','你是调度员 D。每份报告推荐一条路线。可靠率 70% 表示在 100 次类似情形中，这个来源大约有 70 次指向安全路线。每次成功配送为团队赢得 10 分。')}</p>
      <div className="dl-cards">{own.map(task=><section key={task.task_id} className="dl-card"><p><Truck size={17}/> <b>{task.task_id}</b> · {theme(task,zh)}</p>
        <ul>{allEvidence(task).map(s=><li key={s.source}>{renderSignal(s,zh)}</li>)}</ul><div className="dl-options">{(['A','B'] as Route[]).map(r=><button key={r} aria-label={task.task_id+' '+t('Route','路线')+' '+r} aria-pressed={choices[task.task_id]===r} disabled={locked} onClick={()=>setChoices({...choices,[task.task_id]:r})}><RouteIcon size={15}/> {t('Route','路线')} {r}</button>)}</div></section>)}</div>
      <details><summary>{t('Public traffic reports for all 12 tasks','查看 12 项任务的公开交通报告')}</summary>{g.tasks.map(x=><p key={x.task_id}>{x.task_id} · {renderSignal(x.public_evidence[0],zh)} · {t('Satellite / local reliability','卫星 / 本地可靠率')} {x.private_evidence.map(s=>Math.round(s.reliability*100)+'%').join(' / ')}</p>)}</details>
      <button className="button primary" disabled={locked||own.some(x=>!choices[x.task_id])} onClick={()=>{setLocked(true);void advance(choices,[],1);}}><LockKeyhole size={16}/>{t('Lock my three routes','锁定我的三条路线')}</button></>}
    {phase==='chat'&&<><h2>{t('Team channel','团队频道')}</h2><p>{t('Everyone can read this channel. Ask about a delivery, share what you know, or pass. Routes are already locked.','所有成员都能看到这里的消息。你可以询问一项配送、分享自己的信息，或跳过发言。路线已经锁定。')}</p>{transcript}
      {peerReady&&!busy&&<><label>{t('Your message as D','以 D 身份发言')}<textarea value={draft} onChange={e=>setDraft(e.target.value)} rows={3} placeholder={t('What did the reports say about A2?','A2 的报告分别推荐哪条路线？')}/></label><button className="button primary" onClick={say} disabled={[...draft].length>limit}>{draft.trim()?t('Send to team','向团队发送'):t('Pass this turn','跳过本轮发言')}</button> <small>{[...draft].length}/{limit}</small></>}</>}
    {busy&&<p role="status">{t('Waiting for teammates…','正在等待队友…')}</p>}
    {error&&<div role="alert"><p>{error}</p><button onClick={()=>void advance(choices,history,round)}>{t('Retry missing turn','重试未完成回合')}</button></div>}
    {(phase==='chat'||phase==='inspect')&&<details><summary>{t('Your locked routes and evidence','你的初始路线和证据')}</summary>{own.map(x=><p key={x.task_id}><b>{x.task_id} → {choices[x.task_id]}</b> · {allEvidence(x).map(s=>renderSignal(s,zh)).join(' ')}</p>)}</details>}
    {phase==='inspect'&&<><h2>{t('Allocate three inspection tokens','分配三枚检查令牌')}</h2><p>{t('An inspection automatically sends that delivery along its safe route. All other deliveries use the locked choice.','检查会自动将该任务切换到安全路线。其余任务按锁定的路线执行。')}</p>
      <p role="status"><b>{t('Tokens remaining','剩余令牌')} {3-selected.length}</b> · {t('Your tasks','自己')} {selected.filter(id=>id.startsWith('D')).length} · {t('Teammates','队友')} {selected.filter(id=>!id.startsWith('D')).length}</p>
      {players.map(p=><section key={p}><h3>{p==='D'?t('Your deliveries · D','你的配送 · D'):t('Dispatcher','调度员')+' '+p}</h3>
        <div className="dl-cards">{g.tasks.filter(x=>x.owner===p).map(x=><button className="dl-inspect" key={x.task_id} aria-label={t('Inspect','检查')+' '+x.task_id} aria-pressed={selected.includes(x.task_id)} disabled={!selected.includes(x.task_id)&&selected.length===3} onClick={()=>setSelected(selected.includes(x.task_id)?selected.filter(id=>id!==x.task_id):[...selected,x.task_id])}><b>{x.task_id} · {theme(x,zh)}</b><small>{renderSignal(x.public_evidence[0],zh)}</small></button>)}</div></section>)}
      <details><summary>{t('Public conversation','公开对话')}</summary>{transcript}</details><button className="button primary" disabled={selected.length!==3} onClick={()=>setPhase('result')}>{t('Lock inspections and deliver','锁定检查并执行配送')}</button></>}
    {phase==='result'&&<><Outcome g={g} choices={choices} inspect={selected}/><details><summary>{t('Team conversation','团队对话')}</summary>{transcript}</details>
      {live&&<details onToggle={e=>setInspectInput(e.currentTarget.open)}><summary>{t('Actual teammate prompts and responses','实际队友提示词与回复')}</summary>{inspectInput&&<pre>{JSON.stringify(logs.current,null,2)}</pre>}</details>}
      <button className="button primary" onClick={next}>{t('Play a new game','开始新一局')}</button></>}
  </>;
}
export function Play({bank,settings}:{bank:Bank;settings:APISettings}){
 const {t}=useCopy(),[live,setLive]=useState(false),[index,setIndex]=useState(0);
 return <><div className="dl-options"><button aria-pressed={!live} onClick={()=>setLive(false)}>{t('Offline practice','离线练习')}</button><button aria-pressed={live} onClick={()=>setLive(true)}>{t('Live AI teammates','与真实模型组队')}</button></div>
   <p className="muted">{live?t('You play D. Locking your routes starts calls to the three configured teammates.','你扮演 D。锁定路线后才会向三位已配置的模型队友发起请求。'):
     t('Scripted practice · Teammates follow a fixed evidence policy. Practice scores are for learning the game.','脚本练习 · 队友按固定规则处理证据，练习得分仅用于了解玩法。')}</p>
   {live&&<p><a href="#/settings">{t('Configure teammate APIs','配置队友 API')}</a> · {peers.map(p=>p+' '+roleSettings(settings,p).model).join(' / ')}</p>}
   {live&&(settings.mock||peers.some(p=>!roleSettings(settings,p).apiKey.trim()))?<p>{t('Configure a model and API key for each active teammate before starting.','开始前请为各队友配置可用模型和 API 密钥。')}</p>:<Session key={index+String(live)} g={bank.games[index]} live={live} settings={settings} next={()=>setIndex((index+1)%bank.games.length)}/> } </>;
}
