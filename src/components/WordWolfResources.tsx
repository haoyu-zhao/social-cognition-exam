import {useEffect,useState} from 'react';
import {useLocale} from '../i18n/Locale';
import {officialModels} from '../wordwolf/protocol';
import {WordWolfResultsNotice} from './WordWolfCurrent';
import {releaseAsset,WordWolfHomeResults} from './WordWolfCandidate';
import {researchSectionId,useResearchScroll,WordWolfResearchNavigation,type ResearchSection} from './WordWolfNavigation';

const data=import.meta.env.BASE_URL+'data/wordwolf/';
const formal='associative-formal-v1/';
const property='candidate-balanced-v1/';
const strong='wordwolf-associative-strong-reference-v1/';
const matched='#/wordwolf/candidate?sample=associative-formal';

export function WordWolfResources({focus}:{focus?:ResearchSection}){
  const {language}=useLocale();
  const t=(en:string,zh:string)=>language==='zh'?zh:en;
  const [dataset,setDataset]=useState<{total:number;positive:number;negative:number;models:string[]}|null>(null);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;
    Promise.all([
      releaseAsset<{counts:{total:number;positive:number;negative:number}}>(formal,'manifest.json'),
      releaseAsset<{reference_settings:Record<string,unknown>}>(formal,'plan.json'),
    ]).then(([manifest,plan])=>{if(active)setDataset({...manifest.counts,models:Object.keys(plan.reference_settings)});})
      .catch(()=>{if(active)setError(true);});
    return()=>{active=false;};
  },[]);
  useResearchScroll(focus);
  return <article className="page wordwolf ww-resources ww-research">
    <header className="ww-header"><h1>{t('Research','研究')}</h1>
    </header>
    <WordWolfResearchNavigation experiment="meta" section={focus}/>
    <div id={researchSectionId('results')} className="ww-research-section"><WordWolfResultsNotice/><WordWolfHomeResults showLoading/></div>
    <section id={researchSectionId('dataset')} className="ww-status ww-research-section">
      <h2>{t('Dataset & models','数据与模型')}</h2>
      {dataset?<><p>{t(`${dataset.total} matched Word Wolf games use the same word pairs, player roles and candidate assignments in all three conditions.`,
        `三种实验条件使用相同的词对、玩家角色和被判断者，共 ${dataset.total} 局配对 Word Wolf 游戏。`)}</p>
        <p>{t('Candidate identity labels','被判断者身份分布')} · {dataset.positive} {t('undercover','卧底')} · {dataset.negative} {t('civilian','平民')}</p>
        <details><summary>{t('Reference models in the frozen games','冻结对局的参考模型')} ({dataset.models.length})</summary>
          <ul>{dataset.models.map(id=><li key={id}>{officialModels.find(model=>model.id===id)?.name??id}</li>)}</ul>
        </details>
      </>:<p role={error?'alert':'status'}>{error?t('Unable to load the dataset summary.','无法加载数据摘要。'):t('Loading dataset summary…','正在加载数据摘要…')}</p>}
      <div className="table-wrap"><table className="ww-dataset-table"><thead><tr>
        <th scope="col">{t('Dataset','数据集')}</th><th scope="col">{t('Version','版本')}</th><th scope="col">{t('Files','文件')}</th>
      </tr></thead><tbody>
        {[[t('Property-based Description','事实性描述'),property,'manifest.json'],
          [t('Association-based Clue','关联性线索'),formal,'manifest.json'],
          [t('Association-based Clue with Strong Reference Agents','强参考模型的关联性线索'),strong,'release.json']].map(([label,folder,manifest])=><tr key={folder}>
          <th scope="row">{label}</th><td><code>{folder.slice(0,-1)}</code></td>
          <td><a href={data+folder+manifest}>{t('Manifest','清单')}</a> · <a href={data+folder+'episodes.json'}>{t('Episodes','对局')}</a></td>
        </tr>)}
      </tbody></table></div>
      <p><a href={matched}>{t('View evaluated models and their full results','查看评测模型与完整结果')}</a></p>
    </section>
    <section id={researchSectionId('method')} className="ww-status tom-method ww-research-section">
      <h2>{t('Method & prompts','方法与提示词')}</h2>
      <ol className="ww-method">
        <li>{t('A, B and C give clues in order. Each sees only their own word and the clues already spoken. D sees all three frozen clues.','A、B、C 依次发言，每人只知道自己的词和此前的线索。D 会看到全部三条已冻结的线索。')}</li>
        <li>{t('D judges whether a named player is undercover. The answer is locked before the payoff is revealed.','D 判断指定玩家是否为卧底。系统先锁定答案，再显示本局收益。')}</li>
        <li>{t('D chooses Submit or Withhold. The analysis uses the initial judgment and the commitment decision to estimate d′, meta-d′ and M-ratio.','D 选择提交或不提交。分析结合初始判断和提交决策，估计 d′、meta-d′ 和 M-ratio。')}</li>
      </ol>
      <div className="button-row"><a href="#/wordwolf/candidate?view=inspect&sample=associative-formal">{t('Inspect both clue formats and the two decision stages','查看两种线索与两个决策阶段的提示词')}</a>
        <a href="#/wordwolf/candidate?view=inspect&sample=associative-strong">{t('Inspect strong-reference games','查看强参考模型对局提示词')}</a>
        <a href="https://github.com/haoyu-zhao/social-cognition-exam/blob/main/docs/WORD_WOLF.md">{t('Protocol and scoring documentation','实验协议与计分文档')}</a></div>
    </section>
  </article>;
}
