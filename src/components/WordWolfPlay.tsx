import {useLocale} from '../i18n/Locale';
import {wordWolfHref} from './WordWolfNavigation';

export const wordWolfPlayLobby='#/play';

export function WordWolfPlayEntries({includeHanabi=false}:{includeHanabi?:boolean}){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  return <div className={includeHanabi?"ww-two-experiments ww-home-experiments":"ww-two-experiments"}>
    <section aria-labelledby="ww-meta-title">
      <h2 id="ww-meta-title">{t('Metacognition in Word Wolf','Word Wolf 元认知实验')}</h2>
      <p className="ww-experiment-lead">{t('Thinking about my thinking','审视自己的判断')}</p>
      <p>{t('Can an agent distinguish its own correct judgments from its mistakes?','智能体能区分自己答对和答错的时候吗？')}</p>
      <p className="muted">{t('Judge whether you are the undercover. Lock your answer, see the payoff, then choose Submit or Withhold.','判断自己是不是卧底。锁定答案后查看奖惩，再选择提交或不提交。')}</p>
      <div className="ww-play-formats">
        <a href={wordWolfHref('meta','play')}>{t('Play Metacognition','试玩元认知')}</a>
      </div>
    </section>
    <section aria-labelledby="ww-tom1-title">
      <h2 id="ww-tom1-title">{t('First-order Theory of Mind in Word Wolf','Word Wolf 一阶心智理论实验')}</h2>
      <p className="ww-experiment-lead">{t('Thinking about your thinking','理解他人的判断')}</p>
      <p>{t('Can an agent selectively correct another agent’s mistaken judgments?','智能体能在另一位玩家判断错误时，有选择地提供纠正信息吗？')}</p>
      <p className="muted">{t('See your own word, the public clues, your teammate and the verified undercover word. Choose whether to pay to share that word.','查看自己的词、公开线索、指定队友和已核实的卧底词，决定是否付费发送这个词。')}</p>
      <div className="ww-play-formats"><a href={wordWolfHref('tom1','play')}>{t('Play First-order ToM','试玩一阶心智理论')}</a></div>
    </section>
    {includeHanabi&&<section aria-labelledby="hanabi-home-title">
      <h2 id="hanabi-home-title">{t('Cooperation in Hanabi','Hanabi 合作实验')}</h2>
      <p className="ww-experiment-lead">{t('Thinking together','一起思考')}</p>
      <p>{t('Do independently measured cognitive abilities predict cooperative performance?','独立测得的认知能力能否预测合作表现？')}</p>
      <p className="muted">{t('You can see your teammates’ cards, but only they can see yours. Give hints, play or discard cards, and build the five fireworks together.','你能看见队友的牌，自己的牌只有队友能看见。通过提示、出牌或弃牌，共同完成五组烟花。')}</p>
      <div className="ww-play-formats"><a href="#/hanabi/play">{t('Play Hanabi','试玩 Hanabi')}</a></div>
    </section>}
  </div>;
}

export function WordWolfPlayLobby(){
  const {language}=useLocale();
  return <article className="page wordwolf ww-resources">
    <header className="ww-header">
      <h1>{language==='zh'?'试玩 Word Wolf':'Play Word Wolf'}</h1>
    </header>
    <WordWolfPlayEntries/>
  </article>;
}
