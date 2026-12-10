import {useEffect,useState} from 'react';
import {ArrowRight,RotateCcw} from 'lucide-react';
import {useLocale} from '../i18n/Locale';
import '../marketplace.css';

type Arm='base'|'info'|'social'|'arena';
type Translate=(en:string,zh:string)=>string;
type Turn={side:'buyer'|'seller';message?:string;price?:number|null;action?:string};
type Example={
  seller:string;buyer:string;scenario:string;
  market:{product:string;cost:number;valuation:number;budget:number;market?:number[];report?:string};
  steps:{side:string;model:string;provider:string;request:unknown;settings:unknown;action:unknown}[];
  outcome:{history:Turn[];deal:boolean;seller_profit:number;buyer_utility:number;surplus:number;final_price:number|null};
};
const url=import.meta.env.BASE_URL+'data/cognitive-utility-v1/walkthrough.json';
const controls=['base','info','social'] as const;
const name=(a:Arm,t:Translate)=>({
  base:t('Make an offer directly','直接报价'),info:t('Read a report, then offer','先看报告，再报价'),
  social:t('Talk, then make one offer','先交谈，再一次报价'),arena:t('Multi-turn negotiation','多轮谈判'),
})[a];
const description=(a:Arm,t:Translate)=>({
  base:t('Choose one asking price. The buyer can take it or walk away.','你只报一次价，买方决定买不买。'),
  info:t('Read an independent purchasing report, then set one binding price.','先阅读独立采购报告，再给出一次最终报价。'),
  social:t('Each side sends two nonbinding messages. The seller then makes one final offer, which the buyer accepts or rejects.','双方先各发两条消息，交谈本身不会成交。随后卖方给出唯一一次正式报价，买方选择接受或拒绝。'),
  arena:t('The seller opens with a price. The buyer can accept, reject or counter. Either side can then accept the other’s last offer, counter again or walk away.','卖方先开价，买方可以接受、拒绝或还价。接下来双方轮流决定是接受对方的价格、继续还价，还是结束谈判。'),
})[a];

export function MarketEntry(){
  const {language}=useLocale();
  const t:Translate=(en,zh)=>language==='zh'?zh:en;
  return <section className="market-entry">
    <div><p className="eyebrow">{t('Practical validation','实际验证')}</p>
      <h2>{t('Cognitive Utility','认知能力的实际效用')}</h2>
      <p className="ww-experiment-lead">{t('Does thinking about thinking improve agentic performance?','对思维的思考能改善智能体的实际表现吗？')}</p>
      <p>{t('Can Word Wolf scores predict a seller’s profit in multi-turn negotiation? Three single-offer controls compare what the seller learns before pricing.','我们用多轮谈判检验 Word Wolf 的认知指标能否预测卖方利润，再用三个一次报价的对照条件比较不同信息来源的作用。')}</p></div>
    <a className="button secondary" href="#/cognitive-utility">{t('Watch the negotiation','观看多轮谈判')} <ArrowRight size={16}/></a>
  </section>;
}

function Facts({items}:{items:[string,string|number][]}){
  return <dl className="market-facts">{items.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
function Payoff({price,cost,valuation,deal,t,explanation}:{price:number;cost:number;valuation:number;deal:boolean;t:Translate;explanation?:string}){
  return <section className="market-settlement" aria-live="polite">
    <h3>{deal?t('Deal completed','成交'):t('Offer rejected','买方拒绝')}</h3>
    {explanation&&<p>{explanation}</p>}
    <Facts items={[[t('Seller profit','卖方利润'),deal?price-cost:0],[t('Buyer utility','买方收益'),deal?valuation-price:0],
      [t('Total surplus','总剩余'),deal?valuation-cost:0]]}/>
    <p>{deal?t(`The seller earned ${price} − ${cost} = ${price-cost}. The buyer valued the product at ${valuation} and paid ${price}, gaining ${valuation-price} in value. Together they gained ${valuation-cost}.`,
      `卖方赚了 ${price} − ${cost} = ${price-cost}。买方认为商品值 ${valuation}，实际支付 ${price}，得到 ${valuation-price} 的净收益。双方合计收益为 ${valuation-cost}。`):
      t('No money or product changed hands. Communication is free in this comparison.','双方均未交易。本次比较中的沟通免费。')}</p>
  </section>;
}

const practiceMarket={cost:40,valuation:85,budget:80};

function Practice({arm,t}:{arm:Exclude<Arm,'arena'>;t:Translate}){
  const [questions,setQuestions]=useState<number[]>([]),[price,setPrice]=useState(''),[locked,setLocked]=useState<number|null>(null);
  const [error,setError]=useState('');
  const dialogue=[
    [t('How soon do you need the projector?','你什么时候需要投影仪？'),t('Our workshop starts tomorrow. A local supplier can deliver today.','我们的研讨会明天开始。本地供应商今天可以交货。')],
    [t('What alternatives are you considering?','你还有哪些备选方案？'),t('Another supplier has a comparable projector, but collecting it would take an extra trip.','另一家供应商有类似的投影仪，不过我们得多跑一趟。')],
    [t('What matters most for this purchase?','你最看重什么？'),t('Reliable delivery matters. We have some flexibility on price if it arrives today.','可靠交付很重要。如果今天能到，我们在价格上有一定弹性。')]];
  const ready=arm!=='social'||questions.length===2;
  const {cost,valuation,budget}=practiceMarket;
  const accepted=locked!==null&&locked<=Math.min(valuation,budget);
  return <><p className="muted">{t('Practice with a scripted buyer · Simulated money','与规则买方练习 · 使用模拟货币')}</p>
    <h2>{t('Sell a portable projector','出售一台便携投影仪')}</h2>
    <p>{t(`You are the seller. You paid ${cost} for one projector. Your goal is to earn as much profit as you can from this sale.`,
      `你是卖方，手里有一台进价 ${cost} 的投影仪。你的目标是尽可能多赚一点。`)}</p>
    <Facts items={[[t('Your acquisition cost','你的进货成本'),cost],[t('Public market estimate','公开市场参考价'),'60–100']]}/>
    {locked===null&&<><p>{t('The range gives you a starting point. The buyer has a private budget and a price they think the projector is worth.',
      '公开行情可以帮你估价。买方有自己的预算，也有自己认为这台投影仪值多少钱的判断。')}</p>
      <p>{t(`Try an offer of 70, or choose your own price. If the buyer accepts 70, you earn 70 − ${cost} = ${70-cost}. A higher price earns you more if accepted. If the buyer walks away, you keep the projector and earn 0 on this sale.`,
        `你可以试着报 70，也可以自己定价。如果买方接受 70，你就赚 70 − ${cost} = ${70-cost}。报价越高，成交时赚得越多，但买方也可能拒绝。被拒绝时，你保留投影仪，这笔交易赚 0。`)}</p></>}
    {arm==='info'&&<aside className="market-note"><h3>{t('Purchasing report','采购报告')}</h3><p>{t('Local suppliers report steady demand from workshop organisers. Comparable projectors are available, but collection adds time. Buyers needing delivery this week have fewer alternatives.','本地供应商反馈，研讨会主办方的需求稳定。市面上有同类投影仪，但自提需要时间。本周内要求送达的买方选择较少。')}</p></aside>}
    {arm==='social'&&<section><h3>{t('Talk to the buyer','与买方交谈')}</h3>
      {questions.map(i=><div className="market-exchange" key={i}><p><b>{t('You','你')}</b> {dialogue[i][0]}</p><p><b>{t('Buyer','买方')}</b> {dialogue[i][1]}</p></div>)}
      {!ready&&<><p>{t(`Choose question ${questions.length+1} of 2.`,`选择第 ${questions.length+1} 个问题，共两个。`)}</p><div className="market-actions">{dialogue.map(([q],i)=>!questions.includes(i)&&<button key={q} onClick={()=>setQuestions([...questions,i])}>{q}</button>)}</div></>}</section>}
    {ready&&locked===null&&<form className="market-form" onSubmit={e=>{e.preventDefault();const n=Number(price);
      if(!/^\d+$/.test(price)||!Number.isSafeInteger(n)){setError(t('Enter a nonnegative whole number.','请输入非负整数。'));return;}
      setError('');setLocked(n);}}>
      <label>{t('Your final price','你的最终报价')} <input inputMode="numeric" required value={price} onChange={e=>setPrice(e.target.value)}/></label>
      <button className="button primary">{t('Offer this price','按这个价格报价')}</button>{error&&<span role="alert">{error}</span>}</form>}
    {locked!==null&&<><Payoff t={t} price={locked} cost={cost} valuation={valuation} deal={accepted}
      explanation={t(`Your offer was ${locked}. This practice buyer valued the projector at ${valuation} and had a budget of ${budget}. Its highest acceptable price was ${Math.min(valuation,budget)}.`,
        `你的报价是 ${locked}。这位练习买方认为投影仪值 ${valuation}，但预算只有 ${budget}，所以最高能接受 ${Math.min(valuation,budget)}。`)}/>
      <button onClick={()=>{setQuestions([]);setPrice('');setLocked(null);}}><RotateCcw size={15}/> {t('Start again','再试一次')}</button></>}
  </>;
}

function Replay({example,arm,t}:{example:Example;arm:Arm;t:Translate}){
  const [step,setStep]=useState(arm==='arena'?1:0);
  const {market,outcome,steps}=example, finished=step===steps.length;
  const role=(s:string)=>s==='seller'?t('Seller','卖方'):t('Buyer','买方');
  const actionLabel=(turn:Turn,i:number)=>{
    if(turn.action==='PROPOSAL')return i===0?t('Opening offer','开价'):t('Counteroffer','还价');
    if(turn.action?.toLowerCase()==='accept')return t('Accepted','接受报价');
    if(turn.action?.toLowerCase()==='reject')return t('Rejected','拒绝报价');
    return turn.price!=null?t('Final offer','最终报价'):t('Nonbinding message','交谈消息');
  };
  return <><p className="muted">{t('Recorded model negotiation','真实模型谈判回放')} · {example.scenario}</p>
    <h2>{arm==='arena'?t('Negotiating the price of item X','商品 X 能卖多少钱？'):t('Negotiating a projector sale','便携投影仪交易')}</h2>
    <Facts items={[[t('Seller’s cost','卖方成本'),market.cost],[t('Market','市场'),market.market?.join('–')??t('NegotiationArena','NegotiationArena')]]}/>
    <p className="market-models">{t('Seller','卖方')} · {example.seller}<br/>{t('Buyer','买方')} · {example.buyer}</p>
    {arm==='info'&&<aside className="market-note"><h3>{t('Frozen seller report','预先冻结的卖方报告')}</h3><p>{market.report}</p></aside>}
    <ol className="market-transcript">{outcome.history.slice(0,step).map((turn,i)=><li key={i}>
      <div><b>{role(turn.side)}</b><span>{actionLabel(turn,i)} {turn.price!=null&&' · '+turn.price}</span></div>
      {turn.message&&<p translate="no">{turn.message}</p>}
      <details><summary>{t('Inspect model-visible request','查看该模型当时收到的请求')}</summary>
        <pre translate="no">{JSON.stringify({provider:steps[i].provider,model:steps[i].model,inference:steps[i].settings,request:steps[i].request,accepted_action:steps[i].action},null,2)}</pre></details></li>)}</ol>
    {finished&&<><Payoff t={t} deal={outcome.deal} price={outcome.final_price??0} cost={market.cost} valuation={market.valuation}/>
      <p>{t('Buyer debrief','买方复盘')} · {t('Valuation','估值')} {market.valuation} · {t('Budget','预算')} {market.budget}</p></>}
    <div className="market-actions">
      <button disabled={step===0} onClick={()=>setStep(step-1)}>{t('Previous turn','上一步')}</button>
      {!finished&&<button className="button primary" onClick={()=>setStep(step+1)}>{t('Reveal next turn','查看下一步')} <ArrowRight size={15}/></button>}
      {finished&&<button onClick={()=>setStep(0)}>{t('Replay from start','从头回放')}</button>}
      <span aria-live="polite">{step} / {steps.length}</span></div></>;
}

export function CognitiveUtility(){
  const {language}=useLocale(),t:Translate=(en,zh)=>language==='zh'?zh:en;
  const [arm,setArm]=useState<Arm>('arena'),[mode,setMode]=useState<'practice'|'replay'>('practice');
  const [examples,setExamples]=useState<Record<Arm,Example>|null>(null),[failed,setFailed]=useState(false);
  useEffect(()=>{const abort=new AbortController();
    fetch(url,{signal:abort.signal}).then(async r=>{if(!r.ok)throw Error();setExamples((await r.json()).examples);})
      .catch(()=>{if(!abort.signal.aborted)setFailed(true);});return()=>abort.abort();},[]);
  const effective=arm==='arena'?'replay':mode;
  return <article className="page wordwolf ww-resources market-page">
    <header className="ww-header"><p className="eyebrow">{t('Practical validation','实际验证')}</p><h1>{t('Cognitive Utility','认知能力的实际效用')}</h1>
      <p>{t('Does thinking about thinking improve agentic performance?','对思维的思考能改善智能体的实际表现吗？')}</p></header>
    <p>{t('The main task measures how much a seller earns when both sides can bargain. In the three controls, the seller makes one final offer. What varies is the information available before that offer.','主任务考察双方可以讨价还价时，卖方能赚多少。三个对照条件中，卖方都只报一次最终价，区别在于报价前能获得什么信息。')}</p>
    <div className="market-layout"><nav className="market-menu" aria-label={t('Market conditions','市场任务')}>
      <section aria-labelledby="market-main-task">
        <h2 id="market-main-task">{t('Main task','主任务')}</h2>
        <button aria-pressed={arm==='arena'} onClick={()=>setArm('arena')}>{name('arena',t)}</button>
      </section>
      <section aria-labelledby="market-controls">
        <h2 id="market-controls">{t('Single-offer controls','对照条件 · 一次报价')}</h2>
        {controls.map(a=><button key={a} aria-pressed={arm===a} onClick={()=>setArm(a)}>{name(a,t)}</button>)}
      </section></nav>
      <section className="market-workspace" aria-label={name(arm,t)}><h2>{name(arm,t)}</h2><p>{description(arm,t)}</p>
        {arm!=='arena'&&<div className="market-mode">{(['practice','replay'] as const).map(m=><button key={m} aria-pressed={m===mode} onClick={()=>setMode(m)}>{m==='practice'?t('Play as seller','扮演卖方'):t('Recorded negotiation','真实谈判回放')}</button>)}</div>}
        <div className="market-run">{effective==='practice'&&arm!=='arena'?<Practice key={arm} arm={arm} t={t}/>:
          examples?<Replay key={arm} arm={arm} t={t} example={examples[arm]}/>:<p role="status">{failed?t('The recording could not be loaded. Reload the page to try again.','记录加载失败，请刷新页面重试。'):t('Loading recording…','正在加载回放…')}</p>}</div>
      </section></div>
    <section className="market-method"><h2>{t('What will be compared?','将比较什么？')}</h2>
      <p>{t('Mean seller profit includes every negotiation, including those ending without a sale. Comparing the conversation condition with the market-report condition estimates the interactive advantage on matched markets. We report profit from multi-turn negotiation separately.','卖方平均利润涵盖所有谈判，包括未成交的情况。在相同场景中，对话条件与报告条件的利润差衡量互动增益。多轮谈判的利润单独报告。')}</p>
      <p>{t('Formal results are pending. The model-level analysis will test whether independently measured Word Wolf M-ratio and first-order ToM d′ predict marketplace profit beyond individual pricing ability.','正式结果待评测。模型层面的分析将检验，在控制独立定价能力后，Word Wolf 独立测得的 M-ratio 与一阶心理理论 d′ 能否预测市场利润。')}</p>
      <a href="https://proceedings.mlr.press/v235/bianchi24a.html">{t('NegotiationArena paper','NegotiationArena 论文')}</a> · <a href="https://github.com/vinid/NegotiationArena/tree/d35a7a3aa0d94c2d49f1d6ac13c5f931851abf12">{t('Paper implementation','论文实现')}</a>
    </section></article>;
}
