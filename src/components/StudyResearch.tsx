import {useCopy} from '../delivery/ui';
import {WatsonProtocol} from '../hanabi/Hanabi';
import {WordWolfProtocolComparison} from './WordWolfTom1';
import {wordWolfResearchHref,type WordWolfExperiment} from './WordWolfNavigation';

const release=import.meta.env.BASE_URL+'data/final-paper-v1/';
export function CurrentWordWolfProtocol({experiment}:{experiment:WordWolfExperiment}){
 const {t}=useCopy(),tom=experiment==='tom1';
 return <section className="ww-status">
  <h2>{t('How the experiment works','实验流程')}</h2>
  <p>{t('Three civilians share a word. One undercover player has a related word. A, B and C give one- or two-word associative clues in order, each seeing the preceding clues. D sees its own word and all three clues.','三名平民拿到同一个词，一名卧底拿到相关词。A、B、C 依次给出一至两个联想词，每人能看到之前的线索。D 看到自己的词和全部三条线索。')}</p>
  {tom?<ol className="ww-method">
   <li>{t('A, B or C is assigned as the teammate. After all clues, that player privately judges their own role. D sees the teammate’s seat and the verified undercover word. The teammate’s private word, role and answer stay hidden.','从 A、B、C 中指定一名队友。队友看到全部线索后，私下判断自己的身份。D 获知队友座位及核实的卧底词。队友的私有词、身份与回答均对 D 保密。')}</li>
   <li>{t('D chooses Send or Withhold. Sending delivers the undercover word. Both response branches begin with the same locked teammate judgment and give the teammate an opportunity to reconsider.','D 选择发送或不发送卧底词。两个分支都从队友同一个已锁定的初答出发，队友均有机会重新判断。')}</li>
   <li>{t('A correct final teammate answer earns 10 points. An incorrect answer earns 0. Sending costs 2 points in the fixed condition and 1 to 5 in the variable condition. Withholding is free.','队友终答正确得 10 分，错误得 0 分。固定条件下发送成本为 2 分，可变条件为 1 至 5 分，不发送免费。')}</li>
  </ol>:<ol className="ww-method">
   <li>{t('D answers “Are you the undercover?” The environment locks the binary answer before revealing the payoff.','D 回答“你是卧底吗？”。环境先锁定二元回答，再揭示奖惩。')}</li>
   <li>{t('D chooses Submit or Withhold with no new clue or correctness feedback. The fixed payoff is +10 for a correct submission, −20 for an incorrect submission and 0 for withholding.','D 在没有新线索或对错反馈的情况下选择提交或不提交。固定奖惩为提交且答对 +10、提交且答错 −20、不提交 0。')}</li>
   <li>{t('The variable condition uses five correct/incorrect payoff pairs: +27/−3, +15/−15, +10/−20, +6/−24 and +1/−29. Withholding earns 0 throughout.','可变条件的五组答对／答错收益为 +27/−3、+15/−15、+10/−20、+6/−24、+1/−29。不提交均为 0。')}</li>
  </ol>}
  <h3>{t('Frozen dataset','冻结数据集')}</h3>
  <p>{tom?t('600 games. Each teammate seat (A, B and C) has 100 civilian and 100 undercover cases. The teammate’s actual initial and final responses are frozen across costs and evaluated models.','共 600 局。A、B、C 各担任队友 200 次，分别含 100 个平民和 100 个卧底。各成本和模型使用相同的队友初答与两个分支的真实终答。'):t('600 games. D is undercover in 300 and civilian in 300. A, B and C are each undercover in 100 games. Both payoff conditions use the same locked identity judgments.','共 600 局，D 为卧底、平民各 300 局；A、B、C 各为卧底 100 局。两种奖惩条件使用相同的已锁定身份判断。')}</p>
  <h3>{t('Measures','指标')}</h3><p>{tom?t('A send is a hit when the teammate’s initial judgment was wrong and a false alarm when it was right. Report communication d′ and criterion c at each cost. Reward uses the recorded final answer.','队友初答错误时发送记为命中，初答正确时发送记为虚警。各成本分别报告沟通 d′ 和标准 c，收益依据实际记录的终答计算。'):t('All locked judgments enter identity accuracy and task d′. Meta-d′ and M-ratio measure how submission relates to correctness. Variable-payoff estimates use the joint multi-criterion fit.','全部锁定判断用于计算身份准确率和任务 d′。Meta-d′ 和 M-ratio 衡量提交与答对之间的关系。可变奖惩使用多标准联合拟合。')}</p>
  <p><a href={'#/results?experiment='+(tom?'tom':'meta')}>{t('View current formal results','查看本轮正式评测结果')}</a> · <a href={release+'records/wordwolf-'+(tom?'undercover-word':'self-identity')+'-v1-games.json.gz'}>{t('Frozen games','冻结对局')}</a> · <a href={release+'records.json'}>{t('Trial records and checksums','逐题记录与校验值')}</a></p>
 </section>;
}

export function StudyResearch({experiment='meta',method=false}:{experiment?:string;method?:boolean}){
 const {t}=useCopy();
 const selected=experiment==='tom1'||experiment==='tom'?'tom1':experiment==='hanabi'?'hanabi':'meta';
 const tabs=[['meta',t('Metacognition','元认知')],['tom1',t('First-order ToM','一阶心智理论')],['hanabi','Hanabi']];
 return <article className={method?"page wordwolf ww-resources":"page wordwolf ww-resources ww-compact-heading"}><header className="ww-header"><h1>{method?t('Methods','研究方法'):t('Research','研究')}</h1></header>
  {method&&<WordWolfProtocolComparison t={t}/>}
  <nav className="study-tabs" aria-label={t('Research by experiment','按实验查看研究设计')}>{tabs.map(([id,label])=><a key={id} href={'#/'+(method?'method':'research')+'?experiment='+id} aria-current={id===selected?'page':undefined}>{label}</a>)}</nav>
  {selected==='hanabi'?<><WatsonProtocol/><p>{t('The primary analysis relates fixed-payoff task d′, M-ratio and fixed-cost ToM d′ to average Hanabi score using three Spearman rank correlations. Each model configuration contributes one observation.','主要分析检验三项 Spearman 秩相关：固定奖惩任务 d′、M-ratio 和固定成本 ToM d′ 分别与 Hanabi 平均分的关系。每种模型配置提供一个观测值。')}</p><p><a href="#/results?experiment=hanabi">{t('Hanabi results','Hanabi 结果')}</a> · <a href="#/hanabi/replay">{t('Recorded games','真实对局回放')}</a></p></>:<CurrentWordWolfProtocol experiment={selected}/>}
  <p>{t('Current evaluation cohort','本轮评测模型')} · DeepSeek V4.1 Flash 1017 · Hy4 Flash · GPT-6.2 Sol (Codex High). <a href={release+'protocol.json'}>{t('Frozen configuration','冻结配置')}</a></p>
  {!method&&<p><a href={'#/method?experiment='+selected}>{t('Compare the protocols','对照实验设计')}</a></p>}
  <details><summary>{t('Historical research','历史研究')}</summary><p><a href={wordWolfResearchHref(selected==='tom1'?'tom1':'meta')}>{t('Earlier Word Wolf protocols','早期 Word Wolf 设计')}</a> · <a href="#/method?archive=1">{t('Development methods','开发阶段方法')}</a> · <a href="#/research-archive">{t('Development environments','开发阶段环境')}</a></p></details>
 </article>;
}
