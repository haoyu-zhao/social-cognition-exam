import {useState} from 'react';
import {Eye,Heart,Lightbulb,Layers,Play,ScrollText} from 'lucide-react';
import {useCopy,useFile} from '../delivery/ui';
import {act,colors,legal,newPractice,over,teammate,total,type Card,type Frame,type Hint} from './practice';
import './hanabi.css';

const base=import.meta.env.BASE_URL+'data/final-paper-v1/';
const file=<T,>(name:string,on=true)=>useFile<T>('../final-paper-v1/'+name,on);
const colorWords=[['Red','红'],['Yellow','黄'],['Green','绿'],['White','白'],['Blue','蓝']];
const nameColor=(c:string,zh:boolean)=>colorWords[colors.findIndex(x=>x===c)]?.[+zh]??'?';
function moveName(move:string|null,seat:number,n:number,zh:boolean){
 if(!move)return zh?'动作未被环境接受':'Action not accepted';
 const direct=move.match(/^\((Play|Discard) (\d+)\)$/);
 if(direct)return (direct[1]==='Play'?(zh?'打出':'Play card '):(zh?'弃掉':'Discard card '))+(Number(direct[2])+1);
 const hint=move.match(/^\(Reveal player \+(\d+) (rank|color) (\w)\)$/);
 if(!hint)return move;
 return (zh?'提示':'Hint to ')+' P'+((seat+Number(hint[1]))%n)+' · '+(hint[2]==='rank'?hint[3]:nameColor(hint[3],zh));
}
function HanabiNav(){const {t}=useCopy();return <nav className="field-nav" aria-label={t('Hanabi navigation','Hanabi 导航')}>{[
 ['play',t('Play Hanabi','试玩 Hanabi'),Play],['replay',t('Watch Model Gameplay','观看模型对局'),Eye],['protocol',t('Evaluation Protocol','评测协议'),ScrollText],
 ].map(([k,v,Icon])=>{const I=Icon as typeof Play;return <a key={String(k)} href={'#/hanabi/'+k}><I size={16}/>{String(v)}</a>;})}</nav>;}
export function ResearchArchive(){const {t}=useCopy();return <article className="page"><h1>{t('Development archive','开发实验归档')}</h1><p>{t('Earlier environments explored during development of the cooperative assessment.','以下环境曾用于合作评测的开发。')}</p>
 <a className="button" href="#/delivery">{t('Play the Delivery Game','试玩协作配送')}</a> <a className="button" href="#/cognitive-utility">{t('Development alternative · Marketplace negotiation','备选开发环境 · 市场谈判')}</a></article>;}
function Cards({frame,seat,active,all=false}:{frame:Frame;seat:number;active:number;all?:boolean}){
 const {zh,t}=useCopy();return <><div className="hb-resources"><span><Heart/>{t('Lives','生命')} {frame.lives}</span><span><Lightbulb/>{t('Hints','提示')} {frame.info}/8</span><span><Layers/>{t('Deck','牌堆')} {frame.deck}</span><b>{t('Score','得分')} {total(frame.fireworks)} / 25</b></div>
 <div className="hb-stacks" aria-label={t('Fireworks stacks','烟花堆')}>{colors.map((c,i)=><span className={'hb-card c'+c} key={c}><small>{nameColor(c,zh)}</small><b>{frame.fireworks[i]}</b></span>)}</div>
 <div className="hb-hands">{frame.hands.map((hand,p)=><section key={p}><h3>P{p} {p===seat?t('· Your perspective','· 当前视角'):''} {p===active?t('· Acting','· 行动中'):''}</h3><div className="hb-hand">{hand.map((card,i)=>{
 const k:Hint=frame.known[p][i],shown=p===seat&&!all?k:card;
 return <div className={'hb-card c'+(shown.color??'X')} key={i}><small>{shown.color?nameColor(shown.color,zh):t('Hidden','未知')}</small><b>{shown.rank==null?'?':shown.rank+1}</b><small>#{i+1}</small></div>;})}</div><small>{t('Known hints','已知提示')} · {frame.known[p].map((k,i)=>'#'+(i+1)+' '+(k.color?nameColor(k.color,zh):'?')+(k.rank==null?'?':k.rank+1)).join(' / ')}</small></section>)}</div></>;
}
function Practice(){
 const {zh,t}=useCopy(),[s,set]=useState(()=>newPractice()),[type,setType]=useState('Play');
 const done=over(s),frame={...s,deck:s.pile.length,legal:legal(s)};
 const selected=frame.legal.some(m=>m.startsWith('('+type))?type:'Play';
 function choose(m:string){let n=act(s,m);while(!over(n)&&n.player!==0)n=act(n,teammate(n));set(n);}
 return <section><h2>{t('Four-player practice','四人练习桌')}</h2><p>{t('You are P0. The other three seats use a rule-based policy. You can see their cards. Use their hints to work out what is in your hand.','你是 P0，其余三席按规则行动。你能看到队友的牌，自己的牌要靠队友给的提示来判断。')}</p>
 <details open={s.history.length===0||undefined}><summary>{t('How to take a turn','怎样行动')}</summary><p>{t('Build each colour from 1 to 5. Play the next number, spend one hint to identify every matching card in a teammate’s hand, or discard to recover a hint. A failed play costs a life. After the last draw each player gets one more turn.','每种颜色从 1 叠到 5。你可以打出下一张、花一枚提示指出队友手里所有同色或同点数的牌，或弃牌换回提示。打错失去一条生命。最后一次摸牌后每人还能行动一次。')}</p></details>
 <Cards frame={frame} active={done?-1:s.player} seat={0}/>
 {done?<h3>{t('Game over · Team score','本局结束 · 团队得分')} {total(s.fireworks)}</h3>:<><h3>{t('Your turn','轮到你了')}</h3><div className="field-mode">{[['Play',t('Play a card','打出一张牌')],['Discard',t('Discard','弃牌')],['Reveal',t('Give a hint','给提示')]].map(([id,label])=><button key={id} aria-pressed={selected===id} disabled={!frame.legal.some(m=>m.startsWith('('+id))} onClick={()=>setType(id)}>{label}</button>)}</div><div className="hb-actions">{frame.legal.filter(m=>m.startsWith('('+selected)).map(m=><button key={m} onClick={()=>choose(m)}>{moveName(m,0,4,zh)}</button>)}</div></>}
 <details><summary>{t('Turn history','行动记录')} ({s.history.length})</summary><ol>{s.history.map((h,i)=><li key={i}>P{h.seat} · {moveName(h.move,h.seat,4,zh)} · {({success:t('Scored','得分'),misplay:t('Lost a life','损失生命'),hint:t('Hint given','给出提示'),discard:t('Discarded','已弃牌')} as Record<string,string>)[h.result]}</li>)}</ol></details><button onClick={()=>{set(newPractice());setType('Play');}}>{t('New practice game','重新发牌')}</button></section>;
}
type GameRef={model:string;players:number;seed:number;phase:string;file:string};
type Turn={seat:number;move:string|null;before:Frame;fireworks:number[];info:number;lives:number;lost:number;observation:string;answer:string};
type Game={system_prompt:string;turns:Turn[];score:number;termination:string};
function Viewer({game}:{game:Game}){
 const {zh,t}=useCopy(),[i,set]=useState(0),[perspective,view]=useState('acting'),r=game.turns[i],n=r.before.hands.length,seat=perspective==='acting'?r.seat:Number(perspective);
 return <><label>{t('Viewpoint','查看视角')} <select value={perspective} onChange={e=>view(e.target.value)}><option value="acting">{t('Acting player','行动玩家')}</option>{r.before.hands.map((_,p)=><option key={p} value={p}>P{p}</option>)}<option value="all">{t('Researcher · All hands','研究者 · 全部手牌')}</option></select></label>
 <Cards frame={r.before} seat={seat} active={r.seat} all={perspective==='all'}/>
 <p><b>{t('Turn','回合')} {i+1}/{game.turns.length} · P{r.seat}</b>　{moveName(r.move,r.seat,n,zh)} · {t('Score after move','行动后得分')} {total(r.fireworks)}{r.lost>0?t(' · Failed play',' · 出牌失败'):''}</p>
 <div className="field-replay-steps"><button disabled={!i} onClick={()=>set(i-1)}>{t('Previous action','上一步')}</button><button disabled={i===game.turns.length-1} onClick={()=>set(i+1)}>{t('Next action','下一步')}</button></div>
 {i===game.turns.length-1&&<p>{t('Final team score','团队终局得分')} {game.score}/25</p>}
 {(seat===r.seat||perspective==='all')&&<details><summary>{t('Watson observation, legal actions and recorded answer','Watson 观测、合法行动及真实回复')}</summary><pre>{game.system_prompt}</pre><pre>{r.observation}</pre><pre>{r.answer}</pre></details>}</>;
}
function Clip({name}:{name:string}){const f=file<Game>(name);return f.value?<Viewer game={f.value}/>:<p role="status">…</p>;}
function Replays(){
 const {t}=useCopy(),f=file<GameRef[]>('replays.json'),[m,model]=useState(''),[n,size]=useState(''),[k,select]=useState('');const all=f.value??[],models=[...new Set(all.map(g=>g.model))],active=models.includes(m)?m:models[0],games=all.filter(g=>g.model===active),sizes=[...new Set(games.map(g=>g.players))],count=sizes.includes(+n)?+n:sizes[0],pool=games.filter(g=>g.players===count),game=pool.find(g=>g.file===k)??pool[0];
 return <section><h2>{t('Recorded model gameplay','模型实战回放')}</h2>{game?<><div className="hb-select">{[[t('Model','模型'),active,model,models],[t('Players','人数'),String(count),size,sizes.map(String)]].map(([label,v,cb,options])=><label key={String(label)}>{String(label)} <select value={String(v)} onChange={e=>(cb as (s:string)=>void)(e.target.value)}>{(options as string[]).map(o=><option key={o}>{o}</option>)}</select></label>)}<label>{t('Game','对局')} <select value={game.file} onChange={e=>select(e.target.value)}>{pool.map(g=><option key={g.file} value={g.file}>{g.phase} · {g.seed}</option>)}</select></label></div><Clip key={game.file} name={game.file}/></>:<p>{t('Awaiting a validated game trajectory.','等待通过校验的对局记录。')}</p>}</section>;
}
export function Hanabi({tab}:{tab:string}){const {t}=useCopy();return <article className="page field-page hb-page"><header className="field-header"><h1>Hanabi</h1><p>{t('Do independently measured cognitive abilities predict cooperative performance?','独立测得的认知能力能否预测合作表现？')}</p></header><HanabiNav/>{tab==='play'?<Practice/>:tab==='replay'?<Replays/>:<WatsonProtocol/>}</article>;}

export function WatsonProtocol(){const {t}=useCopy();return <section><h2>{t('Watson homogeneous self-play','Watson 同模型自博弈')}</h2><p>{t('Each seat is an independent instance of the same model. Players see their teammates’ cards and the hints about their own hand. The only actions are to play, discard or give a legal hint. Teams keep their firework score when the last life is lost.','每个席位由同一模型的独立实例操作。玩家可见队友的牌及关于自己手牌的提示，只能出牌、弃牌或给合法提示。失去最后一条生命时保留当时烟花堆的得分。')}</p><p>{t('Two to five players, ten common seeds per table size, forty games per model. The current three-model evaluation comprises 120 formal games. The primary score weights all four table sizes equally.','每桌 2 至 5 人，每种人数使用相同的十个种子，每个模型 40 局。本轮评测三个模型，共 120 局。主要指标对四种人数等权平均。')}</p>
 <p>{t('We run the published Watson environment 0.1.0 and its original prompts and parser. Each provider returns the original Watson answer in a single transport field. The four-player browser practice uses a separate implementation checked against native engine traces.','科研评测直接运行已发布的 Watson 0.1.0 环境、提示词与解析器。提供商通过一个传输字段返回原格式回复。浏览器四人练习采用经过原引擎轨迹对照验证的独立实现。')}</p>
 <p>Hanabi · Antoine Bauza. Watson · Ramesh et al., ICML 2026. <a href="https://proceedings.mlr.press/v306/ramesh26a.html">Paper</a> · <a href="https://app.primeintellect.ai/dashboard/environments/mahesh-ramesh/hanabi">Environment</a> · <a href={base+'protocol.json'}>{t('Frozen configuration and seeds','冻结配置与种子')}</a></p></section>;}
