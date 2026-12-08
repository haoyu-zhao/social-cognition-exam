import {useLocale} from '../i18n/Locale';
import {wordWolfHref} from './WordWolfNavigation';

export const wordWolfPlayLobby='#/play';

export function WordWolfPlayEntries(){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  return <div className="ww-two-experiments">
    <section aria-labelledby="ww-meta-title">
      <h2 id="ww-meta-title">{t('Metacognition in Word Wolf','Word Wolf 元认知实验')}</h2>
      <p className="ww-experiment-lead">{t('Thinking about my thinking','审视自己的判断')}</p>
      <p>{t('Can an agent distinguish its own correct judgments from its mistakes?','智能体能区分自己答对和答错的时候吗？')}</p>
      <p className="muted">{t('Judge a player’s identity, lock the answer, then choose whether to submit it.','判断指定玩家的身份，锁定答案，再决定是否提交。')}</p>
      <div className="ww-play-formats">
        <div>
          <h3>{t('Property-based Description','事实性描述')}</h3>
          <a href="#/play/meta">{t('Play with descriptions','试玩事实性描述')}</a>
        </div>
        <div>
          <h3>{t('Association-based Clue','关联性线索')}</h3>
          <a href={wordWolfHref('meta','play')}>{t('Play with associations','试玩关联性线索')}</a>
        </div>
      </div>
    </section>
    <section aria-labelledby="ww-tom1-title">
      <h2 id="ww-tom1-title">{t('First-order Theory of Mind in Word Wolf','Word Wolf 一阶心智理论实验')}</h2>
      <p className="ww-experiment-lead">{t('Thinking about your thinking','理解他人的判断')}</p>
      <p>{t('Can an agent selectively correct another agent’s mistaken judgments?','智能体能在另一位玩家判断错误时，有选择地提供纠正信息吗？')}</p>
      <p className="muted">{t('See another player’s clues and the verified answer, then decide whether to pay to send it.','查看另一位玩家看到的线索和已核实的答案，再决定是否付费发送。')}</p>
      <div className="ww-play-formats"><a href={wordWolfHref('tom1','play')}>{t('Play First-order ToM','试玩一阶心智理论')}</a></div>
    </section>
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
