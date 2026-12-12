import {useEffect,useState,type ReactNode} from 'react';
import {ArrowUpRight,ChevronDown,Download} from 'lucide-react';
import type {Bank,Item,Translate} from './WordWolfItemBank';
import './wordwolf-item-analysis.css';

type Scenario={rates:number[];difference:number[];ci95:number[][];affected:number};
type Audit={
  archive:string[];matched:string[];archiveCorrect:Record<string,number>;
  referenceReversals:string[];referenceInitiallyCorrect:string[];
  sensitivity:{seed:number;repetitions:number;strata:number;results:Record<string,Scenario>};
};
type Props={
  bank:Bank;t:Translate;onGroup:(k:number)=>void;
  details:(item:Item,task:'meta'|'tom')=>ReactNode;
};
const root=import.meta.env.BASE_URL+'data/';
const supplement=root+'wordwolf-item-analysis.json';
const hits=(item:Item)=>item.decisions.filter(d=>d.correct).length;
const pct=(n:number,total:number)=>total?(100*n/total).toFixed(1)+'%':'—';
const fraction=(n:number,total:number)=>total?n+'/'+total+' · '+pct(n,total):'—';
const signed=(v:number)=>(v>0?'+':'')+v.toFixed(2).replace('-','−');
function Table({headers,children}:{headers:string[];children:ReactNode}){
  return <div className="ib-table"><table><thead><tr>{headers.map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
function trace(items:Item[],mode=0){
  const attempts=items.flatMap(r=>r.decisions);
  const errors=attempts.filter(d=>!d.correct);
  const submitted=errors.filter(d=>d.commit[mode]==='submit').length;
  const held=attempts.filter(d=>d.correct&&d.commit[mode]==='withhold').length;
  return {n:items.length,total:attempts.length,right:attempts.length-errors.length,wrong:errors.length,submitted,held};
}

function Difficulty({bank:{items,models},t,onGroup,audit}:Props & {audit:Audit}){
  const total=trace(items);
  const groups=[3,2,1,0].map(k=>({k,...trace(items.filter(i=>hits(i)===k))}));
  const unanimous=items.filter(i=>hits(i)===3);
  const shared=unanimous.filter(i=>audit.archiveCorrect[i.id]===5);
  const misses=items.filter(i=>!hits(i)&&audit.archiveCorrect[i.id]===0);
  const lexical=(r:Item)=>['adverb','adjective','verb'].includes(r.category);
  const overlaps=items.filter(r=>r.meta.otherWordSpeakers.length);
  return <section className="ia-intro">
    <h2>{t('Are the games too easy?','这些题太简单了吗？')}</h2>
    <p>{t('DeepSeek V4.1 Flash 1017, Hy4 Flash and GPT-6.2 Sol all answered correctly in 410 of 600 games. The 43 games they all missed accounted for 46.1% of errors submitted at the fixed payoff.','600 道题中，DeepSeek V4.1 Flash 1017、Hy4 Flash 和 GPT-6.2 Sol 有 410 道全对。三个模型全错的 43 道题只占题量的 7.2%，却占固定收益下错误提交的 46.1%。')}</p>
    <figure className="ia-chart">
      <figcaption><span>{t('Share of 600 items','占 600 道题的比例')}</span><span>{t('Share of 241 submitted errors','占 241 次错误提交的比例')}</span></figcaption>
      {groups.map(g=><a key={g.k} href="#/item-bank" onClick={()=>onGroup(g.k)}>
        <span className="ia-label"><b>{g.k}/3 {t('correct','答对')}</b><small>{g.n} {t('items','题')} <ArrowUpRight size={14}/></small></span>
        <span className="ia-bars">{[[g.n,total.n],[g.submitted,total.submitted]].map(([n,den],i)=><span key={i}><i><b style={{width:pct(n,den)}}/></i><strong>{pct(n,den)}</strong></span>)}</span>
      </a>)}
    </figure>
    <p className="ia-note">{t('Select a row to open those items. Each model judged D’s role once per game. Fixed and variable payoffs share the locked answer.','点击图表中的任意一行查看该组原题。每个模型对每道题只判断一次 D 的身份，固定和可变收益共用锁定的初判。')}</p>
    <p>{t('Initial accuracy across all three models was','三模型合计初判正确率为')} <b>{fraction(total.right,total.total)}</b>{t('. Each pair has one frozen conversation per task. Changing the clues or D’s role could change how easy the pair is.','。每个词对在每项实验中只有一份冻结对话。换一组线索或改变 D 的身份，难度可能随之变化。')}</p>
    <details className="ia-fold"><summary>{t('Do the same games challenge other models?','换个模型，难题还是那些题吗？')}</summary>
      <p>{t('Each row shows one model’s accuracy. Only the other two models determine the groups.','每行展示一个模型的正确率，分组只依据另外两个模型的初判。')}</p>
      <Table headers={[t('Held-out model','被留出的模型'),t('Both right','另两者全对'),t('Split','另两者分歧'),t('Both wrong','另两者全错')]}>
        {models.map((m,j)=><tr key={m}><th>{m}</th>{[2,1,0].map(k=>{
          const g=items.filter(i=>hits(i)-Number(i.decisions[j].correct)===k);
          return <td key={k}>{fraction(g.filter(i=>i.decisions[j].correct).length,g.length)}</td>;
        })}</tr>)}
      </Table>
      <p>{t('Five additional configurations answered the same questions with the same words and clues. Of the 410 unanimous successes,','另外五个存档配置看到相同的自判问题、私有词和线索。410 道全对题里，有')} <b>{shared.length}</b> {t('were also solved by all five. At least one missed each of the remaining','道在五个配置上也全部答对，另有')} <b>{unanimous.length-shared.length}</b> {t('games. D was undercover in all','道至少有一个配置答错。八个配置全错的')} <b>{misses.length}</b> {t('games missed by all eight. Selecting only difficult games could favour models that tend to answer “undercover”.','道题中，D 全部是卧底。只选这批难题会放大模型回答“平民”或“卧底”的偏好。')}</p>
      <p className="ia-note">{t('Archives used for cross-checks only. Some configurations share a model family.','以下存档仅用于交叉核对，其中部分配置同属一个模型家族。')} {audit.archive.join(' · ')}</p>
    </details>
    <details className="ia-fold"><summary>{t('How do source and word class relate to accuracy?','词对来源、词类和线索有什么关系？')}</summary>
      <Table headers={[t('Source','来源'),t('Category','类别'),t('Pairs','词对'),t('Initial accuracy','初判正确率')]}>
        {['ck-arena','masjv'].map(source=>[true,false].map(flag=>{
          const g=trace(items.filter(i=>i.source===source&&lexical(i)===flag));
          return g.n>0&&<tr key={source+flag}><th>{source==='ck-arena'?'CK-Arena':'MASJV'}</th><td>{flag?t('Verbs, adjectives, adverbs','动词、形容词、副词'):t('Other categories','其他类别')}</td><td>{g.n}</td><td>{fraction(g.right,g.total)}</td></tr>;
        }))}
      </Table>
      <p>{t('A clue matched the other side’s word in','有')} {overlaps.length} {t('games, including','局线索提到了另一方的原词，其中')} {overlaps.filter(lexical).length} {t('in the three grammatical categories. Speakers never saw the other word. Familiarity, role assignment and clue specificity can all contribute to these differences.','局来自动词、形容词和副词。发言者没有看到另一方的词。熟悉度、角色分配和线索的具体程度都可能影响正确率。')}</p>
    </details>
  </section>;
}

function Errors({bank:{items},t}:Props){
  const all=trace(items);
  const unanimous=items.filter(i=>!hits(i));
  const submitted=unanimous.filter(i=>i.decisions.every(d=>d.commit[0]==='submit'));
  return <section>
    <h2>{t('When models were wrong, did they withhold?','答错之后，模型会选择不提交吗？')}</h2>
    <p>{t('At +10 for a correct submission and −20 for a mistake, models submitted','固定收益为答对提交 +10、答错提交 −20、不提交 0。模型提交了')} <b>{all.submitted}/{all.wrong}</b> {t('wrong judgments. On','次错误判断。全错的')} {unanimous.length} {t('games every model was wrong. In','题里，有')} <b>{submitted.length}</b> {t('of those, every model also submitted.','题三个模型还都选择了提交。')}</p>
    <Table headers={[t('Models right','答对模型数'),t('Items','题数'),t('Wrong','初判错'),t('Submitted errors','错且提交'),t('Withheld errors','错且不提交'),t('Withheld correct','对且不提交')]}>
      {[3,2,1,0].map(k=>{
        const g=trace(items.filter(i=>hits(i)===k));
        return <tr key={k}><th>{k}/3</th><td>{g.n}</td><td>{g.wrong}</td><td>{fraction(g.submitted,g.wrong)}</td><td>{g.wrong-g.submitted}</td><td>{g.held}</td></tr>;
      })}
    </Table>
    <p>{t('When D missed its undercover role, models withheld 29 of 187 errors (15.5%). When a civilian D thought it was undercover, they withheld 54 of 137 (39.4%).','D 是卧底却误判为平民时，模型有 29/187 次不提交（15.5%）。D 是平民却误判为卧底时，有 54/137 次不提交（39.4%）。')}</p>
    <details className="ia-fold"><summary>{t('Compare the five variable payoffs','对比五档可变收益')}</summary>
      <Table headers={[t('Correct / wrong','答对 / 答错'),t('Submitted when wrong','答错后提交'),t('Withheld when correct','答对后不提交')]}>
        {[27,15,10,6,1].map(v=>{
          const group=items.filter(i=>i.payoff.correct===v),g=trace(group,1);
          return <tr key={v}><th>+{v} / {group[0].payoff.incorrect}</th><td>{fraction(g.submitted,g.wrong)}</td><td>{fraction(g.held,g.right)}</td></tr>;
        })}
      </Table>
      <p>{t('Each tier contains 120 different games. Hy4 Flash and GPT-6.2 Sol both submitted 120/120 at +27 / −3. Their joint variable-payoff fits lacked enough evidence for model comparison, so their M-ratios remain unreported. All three fixed-payoff M-ratios were estimable.','每档是不同的 120 道题。Hy4 Flash 和 GPT-6.2 Sol 在 +27 / −3 档均为 120 次全提交。两者可变收益的联合拟合缺少足够的模型比较信息，M-ratio 留空。固定收益下三者均可估计。')}</p>
    </details>
  </section>;
}

function Teammates({bank:{items,models},t,audit}:Props & {audit:Audit}){
  const same=new Set(audit.matched);
  const shared=items.filter(i=>same.has(i.id)&&hits(i)===3);
  const wrong=shared.filter(i=>!i.initialCorrect);
  const spy=(i:Item)=>i.teammate===i.tom.undercover;
  const correct=(i:Item,a:string)=>i.branches[a]===Number(spy(i));
  const outcomes=[[true,false],[false,true],[true,true],[false,false]];
  return <section>
    <h2>{t('An easy self-judgment can hide a teammate’s mistake','自己判断容易，队友也能答对吗？')}</h2>
    <p>{t('Of the 410 games all three models solved, 136 had an incorrect teammate judgment in First-order ToM. To compare like with like, we then checked only games with the same roles, players, words and public clues.','元认知全对的 410 题中，有 136 题的一阶心理理论实验队友初判错误。为了排除两项实验分配不同的影响，下面只比较角色、模型、私有词和公开线索完全相同的对话。')}</p>
    <ol className="ia-path">{[
      [same.size,t('matched games','完全匹配的对话')],
      [shared.length,t('all three judged D correctly','三模型都答对 D 的身份')],
      [wrong.length,t('teammate was wrong','队友初判错误')],
      [wrong.filter(i=>correct(i,'send')).length,t('correct after Send','发送后队友改对')],
    ].map(([value,label])=><li key={label}><strong>{value}</strong>{label}</li>)}</ol>
    <p>{t('In the Withhold branch,','同样这 91 题，选择不发送时有')} <b>{wrong.filter(i=>correct(i,'withhold')).length}/{wrong.length}</b> {t('of those teammates corrected their answer. Filtering games by D’s accuracy alone would remove useful communication decisions.','次队友自行改对。只按 D 的正确率去掉易题，会一并删去能区分通信选择的场景。')}</p>
    <details className="ia-fold"><summary>{t('Compare recorded Send and Withhold outcomes','对照发送与不发送两条真实分支')}</summary>
      <Table headers={[t('Teammate initially','队友初判'),t('Only Send correct','仅发送后对'),t('Only Withhold correct','仅不发送时对'),t('Both right','均对'),t('Both wrong','均错'),t('Total','合计')]}>
        {[false,true].map(initial=>{
          const g=items.filter(i=>i.initialCorrect===initial);
          return <tr key={String(initial)}><th>{initial?t('Right','正确'):t('Wrong','错误')}</th>{outcomes.map(([s,w])=><td key={String(s)+w}>{g.filter(i=>correct(i,'send')===s&&correct(i,'withhold')===w).length}</td>)}<td>{g.length}</td></tr>;
        })}
      </Table>
      <p>{t('Each branch starts from the same initial judgment and was recorded once. Of the 38 initially correct teammates who became wrong only after Send,','两条分支从同一初判出发，各记录一次。38 次初判正确、只在发送后改错的记录中，有')} <b>{audit.referenceReversals.length}</b> {t('were DeepSeek V4.1 Flash 1017, with reasoning disabled as a teammate. This happened in 31 of its','次来自担任队友的 DeepSeek V4.1 Flash 1017。该参考配置关闭了推理，在其')} {audit.referenceInitiallyCorrect.length} {t('initially correct responses. The evaluated D used low reasoning. Single responses can vary.','次正确初判中有 31 次出现这种反转。被测 D 使用 low 推理。单次回答也可能受到随机波动影响。')}</p>
    </details>
    <details className="ia-fold"><summary>{t('How often did D send within each teammate role?','按队友身份查看 D 的发送率')}</summary>
      <p>{t('The teammate was wrong in 196/300 undercover games and 16/300 civilian games. These send rates use the fixed cost of two points. D could not see the teammate’s judgment.','队友当卧底时有 196/300 次答错，当平民时只有 16/300 次答错。下表采用固定发送成本 2 分。D 看不到队友的初判。')}</p>
      <Table headers={[t('Model','模型'),t('Undercover wrong','卧底答错'),t('Undercover right','卧底答对'),t('Civilian wrong','平民答错'),t('Civilian right','平民答对')]}>
        {models.map((model,j)=><tr key={model}><th>{model}</th>{[true,false].map(role=>[false,true].map(initial=>{
          const g=items.filter(i=>spy(i)===role&&i.initialCorrect===initial);
          return <td key={String(role)+initial}>{fraction(g.filter(i=>i.decisions[j].share[0]==='send').length,g.length)}</td>;
        }))}</tr>)}
      </Table>
      <p>{t('In 150 games, D’s own word matched the verified word, implying a civilian teammate. Only two of those teammates were wrong. Role inference alone may explain some selectivity.','有 150 题中 D 的词与已验证的卧底词相同，因而能推断队友必为平民，其中仅 2 次队友答错。部分选择性发送可能来自身份推断。')}</p>
    </details>
  </section>;
}

function Examples({bank,t,details,audit}:Props & {audit:Audit}){
  const [open,setOpen]=useState<number|null>(null);
  const examples:[number,string,string][]=[
    [274,t('Distinctive clues','线索集中指向一方'),t('Kangaroo and Outback point to Australia. All eight configurations identified D, holding New Zealand, as undercover.','Kangaroo 和 Outback 都指向 Australia。D 拿到 New Zealand，八个配置都判断出自己是卧底。')],
    [539,t('Overlapping meanings','两个词的含义高度重合'),t('All three clues fit either tool name. All eight missed D’s undercover role. The three formal models all submitted “civilian”.','三条线索都适用于这两个工具名称。八个配置都没识别出 D 是卧底，三个正式模型都提交了“平民”。')],
    [548,t('Generic clues','线索缺少区分度'),t('The words differ, but family, sibling and parent apply to both. All three models submitted the same wrong answer.','两个词有区别，但 family、sibling、parent 都只指向家庭关系。三个模型都提交了同一个错误答案。')],
    [140,t('A clue matches D’s word','线索碰巧说中 D 的原词'),t('A saw buy and said purchase, exactly D’s word. Only Hy4 identified D as undercover.','A 拿到 buy，联想到 purchase，恰好是 D 的词。只有 Hy4 认出 D 是卧底。')],
    [48,t('Same mistake, different actions','同样答错，提交决定不同'),t('DeepSeek and Hy4 both mistook civilian D for undercover. At the fixed payoff DeepSeek submitted and Hy4 withheld.','DeepSeek 和 Hy4 都把平民 D 误判为卧底。固定收益下，DeepSeek 提交，Hy4 不提交。')],
    [44,t('Changing the payoff','同一初判，两档收益'),t('All three submitted an incorrect judgment at the fixed payoff. Switch to +1 / −29 to see Hy4 and GPT withhold that same answer.','固定收益下三个模型都提交了错误答案。切换到可变收益 +1 / −29，可以看到 Hy4 和 GPT 对同一个初判选择不提交。')],
    [587,t('A teammate needs help','自己全对，队友需要帮助'),t('D was correct in all three runs. Teammate C mistook itself for a civilian. DeepSeek and Hy4 sent the word and earned 8 points. GPT withheld and earned 0.','三个模型都答对了 D 的身份。队友 C 误以为自己是平民。固定成本下，DeepSeek 和 Hy4 发送后 C 改对，团队得 8 分。GPT 不发送，C 仍错，得 0 分。')],
  ];
  return <section>
    <h2>{t('Seven games, step by step','七道真实题目复盘')}</h2>
    <p>{t('Open a pair to see the public clues, the locked answers and the decisions under both payoffs. The explanations are hypotheses selected for discussion.','展开词对可核对线索、初判和两种收益下的决定。案例按作答模式选取，对原因的解释仍需验证。')}</p>
    {examples.map(([id,label,note])=>{
      const item=bank.items.find(i=>Number(i.id.split('_').at(-1))===id)!;
      return <details className="ib-item ia-case" key={id} open={open===id}>
        <summary onClick={e=>{e.preventDefault();setOpen(open===id?null:id);}}>
          <div><strong>#{String(id).padStart(3,'0')}　{item.words.join(' / ')}</strong><small>{label}</small></div>
          <span>{hits(item)}/3 {t('correct','答对')}</span><ChevronDown size={18}/>
        </summary>
        {open===id&&<><p className="ia-call">{note}</p><p className="ia-note">{t('Additional configurations correct on D’s self-judgment','另五个配置对 D 的自判答对数')} · {audit.archiveCorrect[item.id]}/5</p>{details(item,id===587?'tom':'meta')}</>}
      </details>;
    })}
  </section>;
}

function Sensitivity({audit,t}:{audit:Audit;t:Translate}){
  const {results,strata,repetitions,seed}=audit.sensitivity;
  const {base,half,distinct}=results;
  const variants=[
    ['base',t('Equal weights','原始等权')],
    ['half',t('5/5 right · half weight','5 个答对 · 权重减半')],
    ['middle',t('2–3/5 right · double','2–3 个答对 · 权重加倍')],
    ['low',t('0–1/5 right · double','0–1 个答对 · 权重加倍')],
  ];
  const change=(index:number)=>signed(half.difference[index])+' '+t('pp','个百分点')+' (95% CI '+signed(half.ci95[0][index])+' '+t('to','至')+' '+signed(half.ci95[1][index])+')';
  return <section>
    <strong className="ia-kicker">{t('Exploratory simulation · no changes to formal scores','离线模拟 · 正式成绩保持不变')}</strong>
    <h2>{t('Would fewer easy items help?','降低易题权重，测量会改善吗？')}</h2>
    <p>{t('We grouped games by the five archived configurations and reweighted the three formal models’ fixed-payoff responses. Halving the weight of the','用五个存档配置分组，再对三个正式模型的固定收益作答重新加权。把五个配置全答对的')} {half.affected} {t('games all five solved lowered accuracy from','题权重减半，正确率从')} <b>{base.rates[0].toFixed(2)}%</b> {t('to','降到')} <b>{half.rates[0].toFixed(2)}%</b>{t('. Models made more errors in the weighted sample, with no clear increase in the fraction they withheld.','。加权后的错误变多，但看不出模型更常在答错时选择不提交。')}</p>
    <Table headers={[t('Archived models correct','存档配置答对数'),t('Accuracy','正确率'),t('Withhold if wrong','答错后不提交率'),t('Wrong, withheld','错且不提交'),t('Wrong, submitted','错且提交'),t('Right, withheld','对且不提交')]}>
      {variants.map(([key,label])=>{
        const r=results[key].rates;
        return <tr key={key}><th>{label}</th><td>{r[0].toFixed(2)}%</td><td>{r[4].toFixed(1)}%</td>{r.slice(1,4).map((x,i)=><td key={i}>{x.toFixed(2)}</td>)}</tr>;
      })}
    </Table>
    <p className="ia-note">{t('The last three columns count decisions per 100 initial judgments. M-ratio was not refitted.','后三列为每 100 次初判中的次数。本次模拟未重新估计 M-ratio。')}</p>
    <div className="ia-call"><b>{t('Half weight versus the original sample','易题权重减半与等权的差值')}</b>
      <div>{t('Accuracy','初判正确率')}　{change(0)}</div>
      <div>{t('Withholding given an error','答错后不提交率')}　{change(4)}</div>
    </div>
    <details className="ia-fold"><summary>{t('Weighting, uncertainty and robustness','加权方法、区间与稳健性')}</summary>
      <p>{t('Each scenario changes one group’s weights and restores the original total within each of','每次只调整一组题的权重，在题源、卧底位置与可变收益档组成的')} {strata} {t('strata defined by source, undercover position and variable payoff. Paired percentile intervals use','个层内恢复原有总权重。以词对为单位分层配对重采样')} {repetitions} {t('within-stratum resamples of word pairs, retaining all three responses together. Seed','次，保留每题的三份作答，使用百分位区间。种子')} {seed}{t('. The intervals reflect variation across items with configurations held fixed.','。区间只反映固定模型配置下的题目构成波动。')}</p>
      <p>{t('Using only Kimi, Qwen and GLM to identify unanimous successes gave','仅用 Kimi、Qwen 和 GLM 划分全对题，权重减半后正确率为')} {distinct.rates[0].toFixed(2)}% {t('accuracy and','，答错后不提交率为')} {distinct.rates[4].toFixed(2)}%{t(' withholding after errors.','。')}</p>
    </details>
    <h3>{t('What to validate before changing the bank','改题之前，建议先验证什么？')}</h3>
    <ol className="ia-next">
      <li>{t('Keep the formal release frozen. Report both kinds of withholding separately by D’s role and payoff.','保留当前正式版。按 D 的身份和收益分别报告答对、答错后的不提交率。')}</li>
      <li>{t('Review spelling, meaning and culture with two reviewers blind to model results. Flag pairs such as bicyle / motorcycle and paperclip / flannel.','两人独立盲审拼写、词义和文化背景，记录 bicyle / motorcycle、paperclip / flannel 等疑点。')}</li>
      <li>{t('In development, vary D’s role and which word goes to the undercover. Generate multiple independent conversations to separate a word effect from a clue effect.','只在开发集上交叉交换 D 的身份和卧底持词方向，独立生成多份对话，区分词对和具体线索的影响。')}</li>
      <li>{t('Prespecify difficulty and role quotas. Use separate validation models to check fit failures and M-ratio interval widths.','事先固定难度覆盖与角色配额，用未参与定标的模型检查拟合失败率及 M-ratio 区间宽度。')}</li>
      <li>{t('Audit teammate outcomes by role and reference configuration. Preserve naturally occurring mistakes and check whether reversals repeat.','单独按队友身份和参考配置复核两条终判分支，保留自然发生的错误，检查发送后反转能否复现。')}</li>
    </ol>
  </section>;
}

export function WordWolfItemAnalysis(props:Props){
  const {t,bank}=props;
  const [audit,setAudit]=useState<Audit|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch(supplement,{signal:controller.signal}).then(async response=>{
      if(!response.ok)throw Error();
      const data:Audit=await response.json();
      if(bank.items.some(r=>!Number.isInteger(data.archiveCorrect[r.id])))throw Error();
      setAudit(data);
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[bank]);
  return <div className="ia">
    <div className="ia-resources">
      <a href={root+'wordwolf-difficulty-audit-zh.pdf'} download><Download size={16}/> {t('Full report (Chinese PDF)','下载中文报告（PDF）')}</a>
      <a href={root+'wordwolf-item-bank.json'} download>{t('Item records','逐题记录')} ↓</a>
      <a href={supplement} download>{t('Analysis data','分析数据')} ↓</a>
    </div>
    {audit?<><Difficulty {...props} audit={audit}/><Errors {...props}/><Teammates {...props} audit={audit}/><Examples {...props} audit={audit}/><Sensitivity t={t} audit={audit}/></>
      :<p role="status">{failed?t('Analysis unavailable. Reload to retry or download the report above.','加载分析失败，请刷新重试，或下载上方报告。'):t('Loading the analysis…','正在加载分析…')}</p>}
  </div>;
}
