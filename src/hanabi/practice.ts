// Browser practice only. The scientific runner calls the published HLE engine.
export const colors=['R','Y','G','W','B'] as const;
export type Color=typeof colors[number];
export type Card={color:Color;rank:number}; // native HLE ranks 0–4
export type Hint={color:Color|null;rank:number|null};
export type Frame={hands:Card[][];known:Hint[][];deck:number;info:number;lives:number;fireworks:number[];legal:string[]};
export type Practice={hands:Card[][];known:Hint[][];pile:Card[];fireworks:number[];info:number;lives:number;player:number;last:number|null;history:{seat:number;move:string;result:string}[]};
const unknown=():Hint=>({color:null,rank:null});
export function newPractice(hands?:Card[][],pile?:Card[]):Practice{
 if(!hands||!pile){
 const deck=colors.flatMap(color=>[0,0,0,1,1,2,2,3,3,4].map(rank=>({color,rank})));
 for(let i=deck.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[deck[i],deck[j]]=[deck[j],deck[i]];}
 hands=Array.from({length:4},()=>deck.splice(0,4));pile=deck;
 }
 return {hands,known:hands.map(h=>h.map(unknown)),pile,fireworks:[0,0,0,0,0],info:8,lives:3,player:0,last:null,history:[]};
}
export const total=(x:number[])=>x.reduce((a,b)=>a+b,0);
export const over=(s:Practice)=>s.lives===0||s.last===0||total(s.fireworks)===25;
export function legal(s:Practice){
 if(over(s))return [];
 const moves:string[]=[],h=s.hands[s.player];
 for(const a of ['Discard','Play'])if(a==='Play'||s.info<8)h.forEach((_,i)=>moves.push('('+a+' '+i+')'));
 if(s.info)for(const type of ['color','rank'] as const)for(let d=1;d<s.hands.length;d++){
 const other=s.hands[(s.player+d)%s.hands.length];
 for(const v of type==='color'?colors:[0,1,2,3,4])if(other.some(c=>c[type]===v))moves.push('(Reveal player +'+d+' '+type+' '+(typeof v==='number'?v+1:v)+')');
 }
 return moves;
}
export function act(s:Practice,move:string):Practice{
 if(!legal(s).includes(move))throw Error('Illegal Hanabi move');
 const n=structuredClone(s),p=n.player;let result='hint';
 if(n.last!==null)n.last--;
 if(move.startsWith('(Reveal')){
 const [,delta,field,value]=move.match(/^\(Reveal player \+(\d+) (color|rank) (\w)\)$/)!;
 const dest=(p+Number(delta))%n.hands.length;
 n.hands[dest].forEach((card,i)=>{
 if(field==='color'&&card.color===value)n.known[dest][i].color=card.color;
 if(field==='rank'&&card.rank===Number(value)-1)n.known[dest][i].rank=card.rank;
 });n.info--;
 }else{
 const [,kind,index]=move.match(/^\((Play|Discard) (\d+)\)$/)!;
 const [card]=n.hands[p].splice(Number(index),1);n.known[p].splice(Number(index),1);
 if(kind==='Discard'){n.info++;result='discard';}
 else if(n.fireworks[colors.indexOf(card.color)]===card.rank){n.fireworks[colors.indexOf(card.color)]++;if(card.rank===4)n.info=Math.min(8,n.info+1);result='success';}
 else{n.lives--;result='misplay';}
 if(n.pile.length){n.hands[p].push(n.pile.shift()!);n.known[p].push(unknown());if(!n.pile.length)n.last=n.hands.length;}
 }
 n.history.push({seat:p,move,result});n.player=(p+1)%n.hands.length;return n;
}
export function teammate(s:Practice){
 const actions=legal(s),p=s.player;
 for(const [i,k] of s.known[p].entries()){
 if(k.rank!==null&&(k.color?s.fireworks[colors.indexOf(k.color)]===k.rank:s.fireworks.every(f=>f===k.rank)))return '(Play '+i+')';
 }
 if(s.info)for(let d=1;d<s.hands.length;d++){
 const j=(p+d)%s.hands.length;
 for(const [i,c] of s.hands[j].entries())if(c.rank===s.fireworks[colors.indexOf(c.color)]){
 const k=s.known[j][i];if(k.rank===null)return '(Reveal player +'+d+' rank '+(c.rank+1)+')';
 if(k.color===null)return '(Reveal player +'+d+' color '+c.color+')';}
 }
 return actions.find(m=>m.startsWith('(Discard'))??actions.find(m=>m.startsWith('(Reveal'))??actions[0];
}
