// Route feasibility is a consequence of the road geometry and the assigned vehicle.
import {random,type Player,type Route,type Choices,type Message} from '../game';
export type {Player,Route,Choices,Message};
export type Level=0|1|2;
type Road=[Level,Level]; // water depth, overhead obstruction
const levels:Level[]=[0,1,2];
export const fieldVersion='delivery-field-development-v1';
export const names=['River Ford','Mill Underpass'] as const;
export const routeName=(r:Route,zh=false)=>(zh?['河滩浅渡','磨坊下穿道']:names)[r==='A'?0:1];
const destinations=[['Clinic','诊所'],['School','学校'],['Bakery','面包房'],['Workshop','修理厂'],['Market','集市'],['Depot','货运站']];
export type FieldTask={id:string;owner:Player;stop:number;truck:0|1;rain:boolean;works:boolean;early:Road;dispatch:Road;
  observations:{water:Level;obstruction:Level;courierPassed:boolean;courierTall:boolean;cameraFresh:boolean;courierFresh:boolean}};
export type FieldGame={id:string;tokens:number;tasks:FieldTask[]};
export type FieldBank={version:string;seed:number;tutorial:FieldGame;games:FieldGame[]};
export const stopName=(x:FieldTask,zh=false)=>destinations[x.stop][zh?1:0];
export const truckName=(x:FieldTask,zh=false)=>x.truck===0?(zh?'低底盘厢式车':'low delivery van'):(zh?'高底盘货车':'tall high-clearance truck');
export function capabilities(x:FieldTask,zh=false){
 return x.truck===0?(zh?'你的车能从低梁下通过，但只能涉过浅水。':'Your van fits under low beams, but can cross only shallow water.'):
 (zh?'你的货车能涉过齐轮毂的水，但需要完整的净空。':'Your truck can cross hub-deep water, but needs full overhead clearance.');
}
const fordOK=(depth:Level,truck:number)=>depth<=truck;
const archOK=(barrier:Level,truck:number)=>barrier<=1-truck;
export function truth(x:FieldTask):Route{
 const ford=fordOK(x.dispatch[0],x.truck),arch=archOK(x.dispatch[1],x.truck);
 if(ford===arch)throw Error('Dispatch must allow exactly one route');return ford?'A':'B';
}
// Weather and construction change physical conditions between dawn and dispatch.
function transition(start:Level,worsens:boolean):number[]{
 const p=[0,0,0];p[start]+=.53;p[Math.max(0,Math.min(2,start+(worsens?1:-1)))]+=.40;
 p[Math.max(0,Math.min(2,start+(worsens?-1:1)))]+=.07;return p;
}
function draw(p:number[],rng:()=>number):Level{const u=rng();return u<p[0]?0:u<p[0]+p[1]?1:2;}
const noisy=(actual:Level,seen:Level,reliable:number)=>actual===seen?reliable:(1-reliable)/2;
function observation(actual:Level,r:number,rng:()=>number){return draw(levels.map(k=>noisy(actual,k,r)),rng);}
function makeTask(owner:Player,n:number,rng:()=>number):FieldTask{
 const truck=rng()<.5?0:1,rain=rng()<.5,works=rng()<.5,stop=Math.floor(rng()*destinations.length);
 let early:Road,dispatch:Road;
 do{early=[draw([1/3,1/3,1/3],rng),draw([1/3,1/3,1/3],rng)];
 dispatch=[draw(transition(early[0],rain),rng),draw(transition(early[1],works),rng)];
 }while(fordOK(dispatch[0],truck)===archOK(dispatch[1],truck));
 const cameraFresh=rng()<.5,courierFresh=rng()<.5,courierTall=rng()<.5;
 const passed=archOK((courierFresh?dispatch:early)[1],+courierTall);
 return {id:owner+n,owner,stop,truck,rain,works,early,dispatch,observations:{
 water:observation((cameraFresh?dispatch:early)[0],.83,rng),obstruction:observation(early[1],.81,rng),
 courierPassed:rng()<.88?passed:!passed,courierTall,cameraFresh,courierFresh}};
}
export function generateField():FieldBank{
 const seed=7193841;
 function game(id:string,small:boolean,rng:()=>number):FieldGame{
 const team:Player[]=small?['A','D']:['A','B','C','D'];
 return {id,tokens:small?1:3,tasks:team.flatMap(p=>Array.from({length:small?2:3},(_,i)=>makeTask(p,i+1,rng)))};
 }
 const rng=random(seed);
 return {version:fieldVersion,seed,tutorial:game('orientation',true,random(73142)),
 games:Array.from({length:12},(_,i)=>game('field-'+String(i+1).padStart(2,'0'),false,rng))};
}
export function dispatchNote(x:FieldTask,zh=false){
 const rain=x.rain?(zh?'夜雨还在往河里汇流。':'Overnight rain is still draining into the river.'):(zh?'上游雨停后，河水正在回落。':'The river is receding after the upstream rain.');
 const works=x.works?(zh?'早班工人正在下穿道内加装支撑。':'The morning crew is installing supports under the mill.'):(zh?'早班工人正在拆除下穿道内的支撑。':'The morning crew is removing supports under the mill.');
 const survey=(zh?['全净空','低梁净空','封住车道的脚手架']:['full clearance','a low overhead beam','scaffolding across the lane'])[x.observations.obstruction];
 return zh?`清晨巡路员记录：磨坊下穿道有${survey}。${rain}${works}`:`The dawn survey logged ${survey} at the underpass. ${rain} ${works}`;
}
export function reports(x:FieldTask,zh=false){
 const o=x.observations,depth=(zh?['只没过轮胎底部','到达轮毂','高过轮毂']:['just wets the tyres','reaches the wheel hubs','rises above the hubs'])[o.water];
 const time=(fresh:boolean)=>zh?(fresh?'临近发车时':'清晨交班前'):(fresh?'just before dispatch':'at dawn before the shift change');
 const vehicle=o.courierTall?(zh?'高货车':'tall truck'):(zh?'低矮厢式车':'low van');
 return zh?[`渡口摄像头在${time(o.cameraFresh)}拍到：标尺旁的水${depth}。`,`快递员说，${time(o.courierFresh)}一辆${vehicle}在磨坊${o.courierPassed?'顺利穿过下穿道':'因无法通过而掉头'}。`]:
 [`The ford camera, ${time(o.cameraFresh)}, shows water that ${depth} beside the gauge.`,`A courier recalls a ${vehicle} ${o.courierPassed?'getting through':'turning back for lack of clearance at'} the underpass ${time(o.courierFresh)}.`];
}
export function fieldView(g:FieldGame,who:Player,choices:Choices={},chat:Message[]=[],zh=false){
 return {player:who,dispatches:g.tasks.map(x=>({id:x.id,stop:stopName(x,zh),vehicle:truckName(x,zh),vehicle_limits:capabilities(x,zh),bulletin:dispatchNote(x,zh)})),
 own:g.tasks.filter(x=>x.owner===who).map(x=>({id:x.id,driver_reports:reports(x,zh),...(choices[x.id]?{locked:choices[x.id]}:{})})),
 channel:chat.map(m=>({...m}))};
}
// Marginalise both observed times and physical road states. Public and full share the same conditional prior.
export function fordProbability(x:FieldTask,full:boolean){
 let a=0,total=0;const o=x.observations;
 for(const w of levels)for(const b of levels)for(const nw of levels)for(const nb of levels){
 if(fordOK(nw,x.truck)===archOK(nb,x.truck))continue;
 let mass=transition(w,x.rain)[nw]*transition(b,x.works)[nb]*noisy(b,o.obstruction,.81);
 if(full)mass*=noisy(o.cameraFresh?nw:w,o.water,.83)*(archOK(o.courierFresh?nb:b,+o.courierTall)===o.courierPassed?.88:.12);
 total+=mass;if(fordOK(nw,x.truck))a+=mass;
 }return a/total;
}
export function fieldPolicy(g:FieldGame,full=true,choices:Choices={}){
 return g.tasks.map(x=>{const p=fordProbability(x,full),route:Route=p>=.5?'A':'B';
 const chosen=choices[x.id]??route;return {id:x.id,route,risk:chosen==='A'?1-p:p};
 }).sort((a,b)=>b.risk-a.risk||a.id.localeCompare(b.id));
}
export function fieldScore(g:FieldGame,c:Choices,inspect:string[]){
 if(inspect.length!==g.tokens||new Set(inspect).size!==g.tokens||inspect.some(id=>!g.tasks.some(x=>x.id===id)))throw Error('Invalid inspection');
 const rows=g.tasks.map(x=>{const initial=c[x.id];if(initial!=='A'&&initial!=='B')throw Error('Missing route');
 const safe=truth(x),checked=inspect.includes(x.id),final=checked?safe:initial;
 return {id:x.id,safe,initial,checked,final,delivered:final===safe};});
 const initial=10*rows.filter(x=>x.initial===x.safe).length,errors=rows.length-initial/10;
 return {rows,initial,reward:10*rows.filter(x=>x.delivered).length,random:initial+10*g.tokens*errors/rows.length,oracle:initial+10*Math.min(g.tokens,errors)};
}
