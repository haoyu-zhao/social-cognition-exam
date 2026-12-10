import {useState} from 'react';
import {ArrowRight,ArrowLeft,Radio,ScanLine,UserRound} from 'lucide-react';
import {useCopy} from '../ui';
import {FieldOutcome,RadioLog,Reports,RouteMap,TaskHead,practiceChoices,practiceMessage} from './Board';
import {fieldPolicy,routeName,type FieldBank,type Message,type Player} from './world';
import type {Recording} from './protocol';
export type RecordFile={model:string;records:Recording[]};
export function VisualReplay({bank,record}:{bank:FieldBank;record?:Recording}){
 const {zh,t}=useCopy(),[step,setStep]=useState(0),[seat,setSeat]=useState<Player>('D');
 const g=record?bank.games.find(x=>x.id===record.id)!:bank.tutorial,c=record?.choices??practiceChoices(g);
 // In the teaching example D1 follows the dawn bulletin. Its camera report is revisited at inspection.
 if(!record)c.D1=fieldPolicy({...g,tasks:g.tasks.filter(x=>x.id==='D1')},false)[0].route;
 const peers=[...new Set(g.tasks.map(x=>x.owner))],own=g.tasks.filter(x=>x.owner===seat);
 const h:Message[]=record?.history??[];
 if(!record)for(const round of [1,2]){
 h.push({player:'A',round,text:practiceMessage(g,'A',round,h,zh)});
 h.push({player:'D',round,text:round===1?t('What happened at A2?','A2 的路况如何？'):t('Copy that. I’ll assign our inspection.','收到，我来安排检查。')});
 }
 const allocation=record?.interactive??fieldPolicy(g,true,c).slice(0,g.tokens).map(x=>x.id);
 const allocationStep=2+h.length,resultStep=allocationStep+1,radio=step>=2&&step<allocationStep;
 const event=record?.events.find(e=>step<=1?e.key===seat+'-lock':radio?e.key===h[step-2].player+'-radio-'+h[step-2].round:step===allocationStep?e.key==='interactive':false);
 const label=step===0?t('At the depot','货站简报'):step===1?t('Routes locked','路线已锁定'):radio?t('On the radio','团队通话'):step===allocationStep?t('Inspections assigned','已分配检查'):t('The deliveries arrive','配送结果');
 return <section className="field-board"><div className="field-heading"><h2>{label}</h2><span className="field-token">{step+1} / {resultStep+1}</span></div>
 {step<=1&&<><label className="field-seat"><UserRound size={16}/>{t('Driver’s perspective','司机视角')} <select value={seat} onChange={e=>setSeat(e.target.value as Player)}>{peers.map(p=><option key={p}>{p}</option>)}</select></label>
 <div className="field-grid">{own.map(x=><article className="field-card" key={x.id}><TaskHead x={x}/><RouteMap selected={step===1?c[x.id]:undefined}/><Reports x={x}/>
 {step===1&&<div><strong>{t('Chose','已选')} · {routeName(c[x.id],zh)}</strong>{!record&&x.id==='D1'&&<p>{t('In this example D followed the dawn bulletin. Its newer camera frame showed shallow water at the ford.','在这个示例中，D 依照清晨的简报选路。更新的摄像头画面却显示渡口水很浅。')}</p>}</div>}</article>)}</div>
 <details><summary>{t('Other public road bulletins','其他配送的公开路况')}</summary>{g.tasks.filter(x=>x.owner!==seat).map(x=><div key={x.id}><TaskHead x={x}/><Reports x={x} privateView={false}/></div>)}</details></>}
 {radio&&<><p><Radio size={16}/> {t('Public team channel','团队公开频道')}</p><RadioLog history={h.slice(0,step-1)}/></>}
 {step===allocationStep&&<><p>{t('D spent the available inspections on these deliveries. The other drivers keep their locked routes.','D 把检查机会用在以下配送上。其他司机依照锁定的路线出发。')}</p><div className="field-pick">{allocation.map(id=><span className="field-token" key={id}><ScanLine size={16}/>{id}</span>)}</div></>}
 {step===resultStep&&<FieldOutcome g={g} c={c} ids={allocation}/>}
 {event&&<details key={event.key+'-'+step}><summary>{t('Prompt Inspector','提示词检查器')}</summary><h3>{t('Exact request','实际请求')}</h3><pre>{JSON.stringify(event.request,null,2)}</pre>{step!==0&&<><h3>{t('Recorded response','实际回复')}</h3><pre>{event.raw}</pre></>}</details>}
 <div className="field-replay-steps"><button onClick={()=>setStep(step-1)} disabled={step===0}><ArrowLeft size={16}/>{t('Back','上一步')}</button><button className="button primary" onClick={()=>setStep(step===resultStep?0:step+1)}>{step===resultStep?t('Replay again','重新回放'):t('Next scene','下一幕')}<ArrowRight size={16}/></button></div></section>;
}
