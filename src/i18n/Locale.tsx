import {Children,Fragment,cloneElement,createContext,isValidElement,useContext,useEffect,useState,type ReactNode} from 'react';
import {zhControls} from './zh-controls';
import {zhResearch} from './zh-research';
import {zhPolish} from './zh-polish';
import {zhBrand} from './zh-brand';
import type {Mode} from '../core/types';

export type Language='en'|'zh';
const dictionary:Record<string,string>={...zhControls,...zhResearch,...zhBrand,...zhPolish};
const LocaleContext=createContext<{language:Language;setLanguage:(language:Language)=>void}>({language:'en',setLanguage:()=>{}});
const ModeContext=createContext<Mode|undefined>(undefined);
export function LocaleProvider({children}:{children:ReactNode}){
 const [language,setLanguage]=useState<Language>(()=>{try{const saved=localStorage.getItem('mindfold-language');if(saved==='en'||saved==='zh')return saved;}catch{/* Storage is optional. */}return navigator.language.toLowerCase().startsWith('zh')?'zh':'en';});
 useEffect(()=>{document.documentElement.lang=language==='zh'?'zh-CN':'en';try{localStorage.setItem('mindfold-language',language);}catch{/* Browsing remains available. */}document.title=language==='zh'?'Social Cognition Exam · 社会认知评测':'Social Cognition Exam · Thinking about Thinking';},[language]);
 return <LocaleContext.Provider value={{language,setLanguage}}>{children}</LocaleContext.Provider>;
}
export const useLocale=()=>useContext(LocaleContext);

/** Translate display text only. Protocol values, stimulus content, request bodies and exports are untouched. */
export function translate(text:string,language:Language,mode?:Mode):string{
 if(language==='en')return text;
 const key=text.trim();let result:string|undefined;
 if((key==='Withhold'||key==='withhold')&&mode)result=mode==='meta'?'不提交':mode==='tom1'?'不发送':'不干预';
 result??=dictionary[key];
 if(result===undefined){
  const rules:[RegExp,(...parts:string[])=>string][]=[
   [/^Provisional system announcement to ([BC]): “Your word (matches|differs from) the reference word\.”$/,(_,role,relation)=>`向 ${role} 发出的临时系统公告：“你的词与参考词${relation==='matches'?'相同':'不同'}。”`],
   [/^Actual (primary dispatch|verified audit channel) delivery to ([BC]): (.+)\.$/,(_,channel,role,state)=>`通过${channel==='primary dispatch'?'主通道':'已核实的审计通道'}向 ${role} 发送：${state==='failed; no information received'?'失败；未收到任何信息':state.replace('succeeded; verified reference word ','成功；已核实的参考词为 ')}。`],
   [/^Receipt visible to B for (primary dispatch|verified audit channel): (delivered|not delivered)\. This receipt can be stale; B has no access to the private delivery record\.$/,(_,channel,state)=>`B 可见的${channel==='primary dispatch'?'主通道':'已核实的审计通道'}回执：${state==='delivered'?'已送达':'未送达'}。此回执可能过时；B 无法访问私有的送达记录。`],
   [/^(false|true)-belief\/(primary|alternate|provisional)$/,(_,belief,path)=>`${belief==='false'?'错误':'正确'}信念／${({primary:'主通道',alternate:'替代通道',provisional:'临时公告'} as Record<string,string>)[path]}`],
   [/^C-(correct|wrong)\/B-estimate-(correct|wrong)\/(audit|primary)$/,(_,actual,estimate,path)=>`C ${actual==='correct'?'正确':'错误'}／B 估计 C ${estimate==='correct'?'正确':'错误'}／${path==='audit'?'审计通道':'主通道'}`],
   [/^Trial (\d+) of (\d+)$/,(_,n,total)=>`第 ${n} 题，共 ${total} 题`],
   [/^(\d+) \/ (\d+) completed$/,(_,n,total)=>`已完成 ${n} / ${total}`],
   [/^(\d+) trials reuse up to 32 test word-pair clusters\. Variants are not independent items\.$/,(_,n)=>`${n} 个试次重复使用至多 32 个测试词对簇。变体不是相互独立的项目。`],
   [/^Specific to (.+) within this pair$/,(_,word)=>`此词对中 ${word} 的特定描述`],
   [/^Delete run (.+)$/,(_,id)=>`删除实验 ${id}`],
   [/^HTTP (\d+)\. Check endpoint, model, permissions, quota, and browser CORS support\.$/,(_,status)=>`HTTP ${status}。请检查接口、模型、权限、配额及浏览器 CORS 支持。`],
   [/^(send|intervene) on false \/ true pre-action states$/,(_,action)=>`${action==='send'?'发送纠正信息':'干预'}与行动前的阳性／阴性状态`],
  ];
  for(const [pattern,replace] of rules){const match=key.match(pattern);if(match){result=replace(...match);break;}}
  // Combined captions retain identifiers and numbers while translating known labels.
  if(result===undefined&&key.includes(' · '))result=key.split(' · ').map(part=>dictionary[part]??part.replace(/^seed /,'复现编号 ')).join(' · ');
 }
 return result===undefined?text:text.replace(key,result);
}

function localize(node:ReactNode,language:Language,mode?:Mode):ReactNode{
 if(typeof node==='string')return translate(node,language,mode);
 if(!isValidElement<Record<string,unknown>>(node))return node;
 const props=node.props;
 if(props['data-no-translate']!==undefined||props.translate==='no'||node.type==='pre'||node.type==='code'||node.type==='svg')return node;
 // Custom components own their localized view. Never execute a component outside React.
 if(typeof node.type!=='string'&&node.type!==Fragment)return node;
 const replacements:Record<string,unknown>={};
 for(const key of ['aria-label','title','placeholder'])if(typeof props[key]==='string')replacements[key]=translate(props[key],language,mode);
 if(props.children!==undefined)replacements.children=Children.map(props.children as ReactNode,child=>localize(child,language,mode));
 // Option text is localized; the original submitted value must remain canonical.
 if(node.type==='option'&&props.value===undefined&&typeof props.children==='string')replacements.value=props.children;
 return cloneElement(node,replacements);
}
export function LocalizedView({children,mode}:{children:ReactNode;mode?:Mode}){
 const {language}=useLocale();const inherited=useContext(ModeContext);const context=mode??inherited;
 return <ModeContext.Provider value={context}>{Children.map(children,child=>localize(child,language,context))}</ModeContext.Provider>;
}
