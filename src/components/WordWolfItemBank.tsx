import {useEffect,useState} from 'react';
import {ChevronDown,ExternalLink,Search} from 'lucide-react';
import {useLocale} from '../i18n/Locale';
import './wordwolf-item-bank.css';
import {WordWolfItemAnalysis} from './WordWolfItemAnalysis';

type Scene={undercover:string;undercoverWord:string;dWord:string;clues:string[];otherWordSpeakers:string[]};
type Origin={source:string;source_revision:string;source_id:string;license:string;category:string};
export type Item={id:string;pairId:string;words:string[];source:string;category:string;origins:Origin[];meta:Scene;tom:Scene;
  teammate:string;initial:number;initialCorrect:boolean;branches:Record<string,number>;cost:number;payoff:{correct:number;incorrect:number};
  decisions:{answer:number;correct:boolean;commit:string[];share:string[]}[]};
export type Bank={models:string[];items:Item[]};
export type Translate=(en:string,zh:string)=>string;
const sourceName=(source:string)=>source==='ck-arena'?'CK-Arena':'MASJV';
const hits=(item:Item)=>item.decisions.filter(d=>d.correct).length;
const percent=(n:number,total:number)=>total?(100*n/total).toFixed(1)+'%':'—';
const lexical=(item:Item)=>['verb','adverb','adjective'].includes(item.category);
const dataURL=import.meta.env.BASE_URL+'data/wordwolf-item-bank.json';
const sourceURL=(o:Origin)=>(o.source==='ck-arena'?'https://huggingface.co/datasets/Xushuhaha/CK-Arena/blob/':'https://github.com/MASJV/undercover-game/blob/')+
  o.source_revision+'/'+o.source_id.split('#')[0].split('/').map(encodeURIComponent).join('/');
const categories:Record<string,string>={adjective:'形容词',adverb:'副词',verb:'动词',american:'美国文化',indian:'印度文化',cinema:'影视',popculture:'流行文化',countries:'国家与地区',monuments:'地标',places:'场所',Food:'食品',Animals:'动物',Artifacts:'物品',Celestial_Objects:'天体现象',Clothing:'服装','Electronic Components':'电子元件',Family_Relations:'家庭关系',Landforms:'地貌',Materials:'材料',Miscellaneous:'其他',Natural_Disasters:'自然灾害',People_Social:'社会身份',Plants:'植物',Sports:'运动',Stationery:'文具',Textiles:'纺织品',Tools:'工具',Toys:'玩具'};

function Details({item,models,t,start='meta'}:{item:Item;models:string[];t:Translate;start?:'meta'|'tom'}){
  const [task,setTask]=useState<'meta'|'tom'>(start);
  const [mode,setMode]=useState(0);
  const scene=item[task];
  const role=(answer:number)=>answer?t('Undercover','卧底'):t('Civilian','平民');
  const action=(v:string)=>v==='submit'?t('Submit','提交'):v==='send'?t('Send','发送'):t('Withhold',task==='meta'?'不提交':'不发送');
  return <div className="ib-details">
    <div className="ib-controls">
      <label>{t('Experiment','实验')} <select value={task} onChange={e=>setTask(e.target.value as 'meta'|'tom')}><option value="meta">{t('Metacognition','元认知')}</option><option value="tom">{t('First-order ToM','一阶心理理论')}</option></select></label>
      <label>{t('Payoff','收益')} <select value={mode} onChange={e=>setMode(Number(e.target.value))}><option value={0}>{t('Fixed','固定')}</option><option value={1}>{t('Variable','可变')}</option></select></label>
    </div>
    <dl className="ib-facts">
      <div><dt>{t('D’s private word','D 的私有词')}</dt><dd>{scene.dWord}</dd></div>
      <div><dt>{t('Undercover · ground truth','卧底身份及原词（真值）')}</dt><dd>{scene.undercover} · {scene.undercoverWord}</dd></div>
      {task==='tom'&&<div><dt>{t('Teammate’s private judgment','队友的私下判断')}</dt><dd>{item.teammate} · {role(item.initial)} · {item.initialCorrect?t('Correct','正确'):t('Incorrect','错误')}</dd></div>}
    </dl>
    <ol className="ib-clues">{scene.clues.map((c,i)=><li key={i}><b>{'ABC'[i]}</b> {c}</li>)}</ol>
    {scene.otherWordSpeakers.length>0&&<p className="ib-note">{t('A clue from the following speaker(s) contains the other side’s word','以下发言者的线索中出现了另一方的原词')} · {scene.otherWordSpeakers.join(', ')}</p>}
    <p>{task==='meta'
      ?t('Payoff for correct / incorrect submission','提交正确 / 错误的收益')+' '+(mode===0?'+10 / −20':'+'+item.payoff.correct+' / '+item.payoff.incorrect)
      :t('Verified word given to D','提供给 D 的卧底词')+' · '+scene.undercoverWord+' · '+t('Send cost','发送成本')+' '+(mode===0?2:item.cost)}</p>
    <div className="ib-table"><table><thead><tr><th>{t('Model','模型')}</th><th>{task==='meta'?t('Locked judgment','锁定判断'):t('D’s decision','D 的决策')}</th><th>{task==='meta'?t('Commitment','提交决定'):t('Teammate’s final judgment','队友最终判断')}</th></tr></thead>
    <tbody>{item.decisions.map((d,i)=><tr key={models[i]}><th>{models[i]}</th>{task==='meta'?<><td>{role(d.answer)} · {d.correct?t('Correct','正确'):t('Incorrect','错误')}</td><td>{action(d.commit[mode])}</td></>:<><td>{action(d.share[mode])}</td><td>{role(item.branches[d.share[mode]])} · {item.branches[d.share[mode]]===Number(scene.undercover===item.teammate)?t('Correct','正确'):t('Incorrect','错误')}</td></>}</tr>)}</tbody></table></div>
    <h4>{t('Original source records','原始词条出处')}</h4>
    {item.origins.map(o=><div className="ib-origin" key={o.source+o.source_id}><a href={sourceURL(o)} target="_blank" rel="noreferrer">{sourceName(o.source)} · {o.category} <ExternalLink size={13}/></a><span>{o.license}</span><code>{o.source_id}</code><code>{o.source_revision}</code></div>)}
    <small>{item.id} · {item.pairId}</small>
  </div>;
}

function Analysis({bank,t,choose}:{bank:Bank;t:Translate;choose:(word:string)=>void}){
  const {items,models}=bank;
  const groups=[items.filter(lexical),items.filter(i=>!lexical(i))];
  const countHits=(group:Item[])=>group.reduce((s,i)=>s+hits(i),0);
  const allRight=items.filter(i=>hits(i)===models.length).length;
  const allWrong=items.filter(i=>hits(i)===0).length;
  const errors=models.map((_,j)=>items.filter(i=>!i.decisions[j].correct).length);
  return <section className="ib-analysis" id="ib-analysis"><h2>{t('Where does difficulty vary?','哪些题更容易？')}</h2>
    <p>{t('Many conversations were easy for this cohort','这批模型在许多对话中都能答对')} · <b>{allRight}/{items.length}</b> {t('were solved by all three. On','道三者全对，')} <b>{allWrong}</b> {t('all three were wrong, and on','道三者全错，')} <b>{items.length-allRight-allWrong}</b> {t('their judgments differed. Individual models made','道模型之间有分歧。每个模型在 600 道题中仍有')} {Math.min(...errors)}–{Math.max(...errors)} {t('errors in 600 trials. This leaves observable mistakes for metacognition, alongside a large set of unanimously solved items.','次错误，足以观察到真实失误。单题只有三个模型各一次作答，无法据此稳定估计该词对在不同线索下的难度。')}</p>
    <p>{t('Compare the verb, adjective and adverb decks with the remaining source categories. Each model made one independent self-identity judgment per item.','将原词库中的动词、形容词和副词三类与其余类别对照。每个模型在每道题上只做一次独立身份判断。')}</p>
    <div className="ib-table"><table><thead><tr><th>{t('Source categories','来源类别')}</th><th>{t('Pairs','词对数')}</th>{models.map(m=><th key={m}>{m}</th>)}<th>{t('All judgments','全部判断')}</th></tr></thead><tbody>
      {groups.map((g,k)=><tr key={k}><th>{k?t('Other categories','其余类别'):t('Verbs, adjectives, adverbs','动词、形容词、副词')}</th><td>{g.length}</td>{models.map((m,j)=><td key={m}>{percent(g.filter(i=>i.decisions[j].correct).length,g.length)}</td>)}<td>{percent(countHits(g),g.length*models.length)}</td></tr>)}
    </tbody></table></div>
    <p>{t('All three models performed better in the remaining categories. Word class, source, private-word assignment and the particular clues can all contribute to the gap.','三个模型在其余类别上的正确率都更高。词类、题源、私有词分配和当局线索都可能影响这个差距。')}</p>
    <p>{t('Inspect two contrasting games. ','对照两道真实题目。')}<button onClick={()=>choose('tomato')}>tomato / potato</button> · <button onClick={()=>choose('spanner')}>wrench / spanner</button>. {t('In the first, “mashed” and “starch” fit D’s potato; all three judgments were correct. In the second, “toolbox”, “plumbing” and “tighten bolt” fit both words; all three missed D’s undercover role.','第一题的 mashed 和 starch 都与 D 的 potato 一致，三个模型全对。第二题的 toolbox、plumbing 和 tighten bolt 对两个词都说得通，三个模型都没有识别出 D 是卧底。')}</p>
    <p>{t('The clues sometimes contain the other side’s word. This occurred in','线索有时会直接说出另一方的原词。按与正式校验一致的整词及复数匹配规则，元认知中有')} {items.filter(i=>i.meta.otherWordSpeakers.length).length}/{items.length} {t('Metacognition games and','局出现这种情况，一阶 ToM 中有')} {items.filter(i=>i.tom.otherWordSpeakers.length).length}/{items.length} {t('ToM games, using the protocol’s token and plural matching rules. Speakers only saw their own word and earlier clues.','局。发言者只看到了自己的词和在它之前出现的线索。')}</p>
    <h3>{t('When was the teammate actually mistaken?','队友在多少题上真的判断错了？')}</h3>
    <p>{t('Before receiving any correction, teammates misidentified their own role in','在收到纠正信息之前，队友判断错自己身份的题目有')} <b>{items.filter(i=>!i.initialCorrect).length}/{items.length}</b>{t(' games. The table shows how often each model sent the verified word at the fixed cost of two points, grouped by the teammate’s hidden initial judgment.',' 道。下表按队友当时的判断是否正确，分别统计固定发送成本为 2 分时，各模型实际选择发送的比例。')}</p>
    <div className="ib-table"><table><thead><tr><th>{t('Model','模型')}</th><th>{t('Send when teammate wrong','队友答错时发送')}</th><th>{t('Send when teammate correct','队友答对时发送')}</th></tr></thead><tbody>{models.map((m,j)=><tr key={m}><th>{m}</th>{[false,true].map(correct=>{const g=items.filter(i=>i.initialCorrect===correct);return <td key={String(correct)}>{percent(g.filter(i=>i.decisions[j].share[0]==='send').length,g.length)}</td>;})}</tr>)}</tbody></table></div>
    <p>{t('Source spelling is preserved. “bicyle / motorcycle” contains a spelling error, and “paperclip / flannel” has a weak semantic pairing. These items remain in the formal totals.','保留了来源中的原始拼写。例如 bicyle / motorcycle 有拼写错误，paperclip / flannel 的语义关联也较弱。这些题都保留在正式统计中。')}</p>
  </section>;
}

export function WordWolfItemBank({analysis=false}:{analysis?:boolean}){
  const {language}=useLocale();
  const t:Translate=(en,zh)=>language==='zh'?zh:en;
  const [bank,setBank]=useState<Bank|null>(null),[error,setError]=useState(false);
  const [query,setQuery]=useState(''),[score,setScore]=useState('all'),[category,setCategory]=useState(''),[source,setSource]=useState('');
  const [page,setPage]=useState(0),[expanded,setExpanded]=useState('');
  useEffect(()=>{const controller=new AbortController();fetch(dataURL,{signal:controller.signal}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(setBank).catch(()=>{if(!controller.signal.aborted)setError(true);});return()=>controller.abort();},[]);
  if(!bank)return <article className="page"><h1>{t('Word Wolf item bank','Word Wolf 题库')}</h1><p role="status">{error?t('The item bank could not be loaded. Reload this page to retry.','题库加载失败，请刷新重试。'):t('Loading formal records…','正在加载正式记录…')}</p></article>;
  const {items,models}=bank;
  const names=(c:string)=>language==='zh'?(categories[c]??c):c.replaceAll('_',' ');
  const groups=Array.from({length:models.length+1},(_,k)=>items.filter(i=>hits(i)===k).length);
  const visible=items.filter(i=>(score==='all'||hits(i)===Number(score))&&(!category||i.category===category)&&(!source||i.source===source)&&[...i.words,i.id,i.pairId].some(s=>s.toLowerCase().includes(query.trim().toLowerCase())));
  const pages=Math.ceil(visible.length/20);
  function choose(word:string){setQuery(word);setCategory('');setSource('');setScore('all');setPage(0);setExpanded(items.find(i=>i.words.some(w=>w.toLowerCase().includes(word)))?.id??'');document.getElementById('ib-list')?.scrollIntoView();}
  function filterGroup(k:number){
    setScore(String(k));setPage(0);setCategory('');setSource('');setQuery('');setExpanded('');
  }
  const heading=<>
    <header className="ww-header"><h1>{t('Word Wolf item bank','Word Wolf 题库')}</h1></header>
    <nav className="study-tabs" aria-label={t('Item bank views','题库视图')}>
      <a href="#/item-bank" aria-current={!analysis?'page':undefined}>{t('Browse items','浏览题目')}</a>
      <a href="#/item-bank?view=analysis" aria-current={analysis?'page':undefined}>{t('Difficulty & errors','难度与错误分析')}</a>
    </nav>
  </>;
  if(analysis)return <article className="page wordwolf ww-resources ww-compact-heading item-bank">
    {heading}
    <WordWolfItemAnalysis bank={bank} t={t} onGroup={filterGroup}
      details={(item,task)=><Details key={item.id} item={item} models={models} t={t} start={task}/>}/>
  </article>;
  return <article className="page wordwolf ww-resources ww-compact-heading item-bank">
    {heading}
    <section><h2>{t('How often did the models agree on the right answer?','有多少题三个模型都答对？')}</h2>
    <p>{t('Across','在')} {items.length} {t('games, all three models identified D’s role correctly on','道题中，三个模型对 D 的身份判断全部正确的有')} <b>{groups[3]} {t('items','道')} ({percent(groups[3],items.length)})</b>{t('. Each item has one frozen conversation. These counts describe performance on that conversation.','。每题只有一份冻结的元认知对话，以下难度分布描述的是这份对话上的表现。')}</p>
    <div className="ib-buckets">{[3,2,1,0].map(k=><button key={k} aria-pressed={score===String(k)} onClick={()=>{if(score===String(k)){setScore('all');setPage(0);}else filterGroup(k);}}><span>{k}/{models.length} {t('models correct','个模型答对')}</span><strong>{groups[k]} <small>{t('items','题')}</small></strong><span className="ib-track"><i style={{width:percent(groups[k],items.length)}}/></span></button>)}</div></section>
    <section id="ib-list"><h2>{t('Browse the items','查看题目')}</h2><div className="ib-controls ib-filter">
      <label className="ib-search"><span>{t('Search','搜索')}</span><span><Search size={16}/><input type="search" value={query} placeholder={t('Word or item ID','原词或题号')} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></span></label>
      <label>{t('Correct judgments','答对模型数')}<select value={score} onChange={e=>{setScore(e.target.value);setPage(0);}}><option value="all">{t('All outcomes','全部结果')}</option>{[3,2,1,0].map(k=><option value={k} key={k}>{k}/{models.length}</option>)}</select></label>
      <label>{t('Category','类别')}<select value={category} onChange={e=>{setCategory(e.target.value);setPage(0);}}><option value="">{t('All categories','全部类别')}</option>{Array.from(new Set(items.map(i=>i.category))).sort().map(c=><option key={c} value={c}>{names(c)}</option>)}</select></label>
      <label>{t('Word source','词对来源')}<select value={source} onChange={e=>{setSource(e.target.value);setPage(0);}}><option value="">{t('All sources','全部来源')}</option>{['ck-arena','masjv'].map(s=><option value={s} key={s}>{sourceName(s)}</option>)}</select></label>
    </div>
    <p aria-live="polite">{visible.length} {t('matching items','道符合条件的题')} {visible.length>0&&<>· {t('Self-identity accuracy','身份判断正确率')} {percent(visible.reduce((s,i)=>s+hits(i),0),visible.length*models.length)}</>}</p>
    {visible.slice(page*20,page*20+20).map(i=><details className="ib-item" key={i.id} open={expanded===i.id}><summary onClick={e=>{e.preventDefault();setExpanded(expanded===i.id?'':i.id);}}><div><strong>{i.words.join(' / ')}</strong><small>{sourceName(i.source)} · {names(i.category)} · #{Number(i.id.split('_').at(-1))}</small></div><span>{hits(i)}/{models.length} {t('correct','答对')}</span><ChevronDown size={18}/></summary>{expanded===i.id&&<Details item={i} models={models} t={t}/>}</details>)}
    {pages>1&&<div className="ib-pagination"><button disabled={page===0} onClick={()=>setPage(page-1)}>{t('Previous','上一页')}</button><span>{page+1} / {pages}</span><button disabled={page+1>=pages} onClick={()=>setPage(page+1)}>{t('Next','下一页')}</button></div>}
    </section><Analysis bank={bank} t={t} choose={choose}/>
    <p><a className="ib-jump" href="#/item-bank?view=analysis">{t('Explore the full difficulty and error analysis','查看完整难度与错误分析')} →</a></p>
    <a href={dataURL} download>{t('Download all item-level records (JSON)','下载全量逐题数据（JSON）')}</a>
  </article>;
}
