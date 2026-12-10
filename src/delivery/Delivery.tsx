import {ArrowRight,Truck} from 'lucide-react';
import type {APISettings} from '../core/api';
import type {Bank} from './game';
import {Play} from './Play';
import {Evidence,Explorer,ResearchProtocol} from './Research';
import {useCopy,useFile} from './ui';
import './delivery.css';
export function DeliveryEntry(){
 const {t}=useCopy();
 return <section className="market-entry"><div><p className="eyebrow">{t('Practical validation','实际验证')}</p>
 <h2>{t('Cognitive Utility','认知能力的实际效用')}</h2><p className="ww-experiment-lead">{t('Thinking together, acting better.','共同思考，协同行动。')}</p>
 <p>{t('Can higher-order cognitive abilities improve collective performance under limited resources?','资源有限时，高阶认知能力能否改善团队表现？')}</p>
 <p>{t('Collaborative Delivery Game · Four dispatchers, twelve deliveries and three shared inspections.','协作配送 · 四位调度员、十二项配送，共享三次检查机会。')}</p>
 <div className="dl-options"><a className="button primary" href="#/delivery"><Truck size={16}/>{t('Play the Delivery Game','试玩协作配送')}</a>
 <a href="#/delivery/replay">{t('Watch a real multi-agent game','观看真实模型对局')} <ArrowRight size={15}/></a></div>
 <a className="dl-alternative" href="#/cognitive-utility">{t('Development alternative · Marketplace negotiation','备选开发环境 · 市场谈判')}</a></div></section>;
}
export function Delivery({tab,settings}:{tab:string;settings:APISettings}){
 const {t}=useCopy(),bank=useFile<Bank>('development.json');
 const views=[['play',t('Play','试玩')],['protocol',t('Protocol & scoring','流程与计分')],['dataset',t('Dataset explorer','题库浏览')],['replay',t('Replay & prompts','回放与提示词')],['results',t('Results','结果')]];
 return <article className="page wordwolf ww-resources dl-page"><header className="ww-header"><p className="eyebrow">{t('Cognitive Utility','认知能力的实际效用')}</p><h1>{t('Collaborative Delivery Game','协作配送')}</h1><p>{t('Thinking together, acting better.','共同思考，协同行动。')}</p></header>
 <p>{t('Your team has twelve deliveries and only three inspections. Choose your routes, talk to your teammates, then decide which deliveries to verify.','十二项配送，只有三次检查机会。先选路线，再和队友交谈，最后决定把检查机会用在哪里。')}</p>
 <nav className="dl-tabs" aria-label={t('Delivery navigation','配送导航')}>{views.map(([id,name])=><a key={id} aria-current={tab===id?'page':undefined} href={'#/delivery/'+id}>{name}</a>)}</nav>
 {tab==='dataset'?<Explorer/>:tab==='protocol'?<ResearchProtocol/>:!bank.value?<p role="status">{bank.error?t('Could not load the delivery games.','无法加载配送题库。'):t('Loading games…','正在加载…')}</p>:
 tab==='results'||tab==='replay'?<Evidence key={tab} bank={bank.value} tab={tab}/>:<Play bank={bank.value} settings={settings}/>}</article>;
}
