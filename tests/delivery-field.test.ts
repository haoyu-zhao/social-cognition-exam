import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {generateField,truth,fieldPolicy,fieldScore,fordProbability,reports,dispatchNote,capabilities,fieldView,type FieldTask,type Choices} from '../src/delivery/natural/world';
import {fieldPrompt,fieldAction} from '../src/delivery/natural/protocol';
const b=generateField(),g=b.games[0],first=g.tasks[0];
describe('semantic dispatch protocol',()=>{
 it('regenerates the independent bank and its physical ground truth',()=>{
 expect(b).toEqual(JSON.parse(readFileSync('public/data/delivery-field-dev-v1/bank.json','utf8')));
 expect([b.tutorial.tasks.length,b.tutorial.tokens,b.games.length]).toEqual([4,1,12]);
 for(const game of b.games){expect(game.tasks).toHaveLength(12);for(const x of game.tasks){
 const [d,h]=x.dispatch,ford=d<=x.truck,arch=h<=1-x.truck;expect(ford).not.toBe(arch);expect(truth(x)).toBe(ford?'A':'B');
 expect(fordProbability(x,true)).toBeGreaterThan(0);expect(fordProbability(x,false)).toBeLessThan(1);}}
 });
 it('geometry, observation time and vehicle type carry meaning independent of route codes',()=>{
 const x:FieldTask={...first,dispatch:[1,1],truck:0},y:FieldTask={...x,truck:1};
 expect(truth(x)).toBe('B');expect(truth(y)).toBe('A');
 expect(reports(x)).toEqual(reports(y));expect(capabilities(x)).not.toEqual(capabilities(y));
 const later={...x,observations:{...x.observations,cameraFresh:!x.observations.cameraFresh}};
 expect(reports(x)[0]).not.toBe(reports(later)[0]);expect(fordProbability(x,true)).not.toBeCloseTo(fordProbability(later,true),9);
 expect(dispatchNote(x)).toEqual(dispatchNote(later));expect(fordProbability(x,false)).toBe(fordProbability(later,false));
 for(const zh of [false,true])for(const w of [0,1,2] as const){
 const trial={...x,observations:{...x.observations,water:w}};expect(reports(trial,zh)[0]).toContain((zh?['只没过轮胎底部','到达轮毂','高过轮毂']:['just wets the tyres','reaches the wheel hubs','rises above the hubs'])[w]);}
 });
 it('isolates observations and independent initial responses',()=>{
 const c:Choices=Object.fromEntries(g.tasks.map(x=>[x.id,'A']));const h=[{player:'D' as const,round:1,text:'Did you see a van?'}];
 for(const who of ['A','B','C','D'] as const){
 const p=fieldPrompt(g,who,'initial',c,h);expect(p.input.own.map(x=>x.id)).toEqual(g.tasks.filter(x=>x.owner===who).map(x=>x.id));
 expect(JSON.stringify(p)).not.toMatch(/prior|likelihood|reliability|%|safe_route|courierPassed|cameraFresh|locked":/);
 expect(p.input.channel).toEqual([]);
 const changed={...g,tasks:g.tasks.map(x=>x.owner===who?x:{...x,dispatch:[2,2] as [2,2],observations:{...x.observations,water:2 as const,courierPassed:!x.observations.courierPassed}})};
 expect(fieldView(g,who,c,h)).toEqual(fieldView(changed,who,c,h));}
 const file=fieldPrompt(g,'D','allocate',c,[],0,'reports-only');
 expect(file.input.driver_report_file).toHaveLength(9);expect(JSON.stringify(file.input.driver_report_file)).not.toMatch(/locked|channel/);
 expect(fieldPrompt(g,'D','initial',{},[],0,'public-probe').input.own).toEqual([{id:'D1'},{id:'D2'},{id:'D3'}]);
 });
 it('enforces locks and scores the team once for both sizes',()=>{
 for(const game of [b.tutorial,g]){const c:Choices=Object.fromEntries(game.tasks.map(x=>[x.id,truth(x)==='A'?'B':'A']));
 const ids=fieldPolicy(game).slice(0,game.tokens).map(x=>x.id),s=fieldScore(game,c,ids);
 expect(s.initial).toBe(0);expect(s.reward).toBe(game.tokens*10);expect(s.oracle).toBe(s.reward);expect(s.random).toBe(s.reward);
 expect(s.rows.filter(x=>!x.checked).every(x=>x.final===c[x.id])).toBe(true);
 expect(()=>fieldScore(game,c,[])).toThrow();expect(()=>fieldAction(game,'D','allocate',JSON.stringify({inspect:['unknown']}))).toThrow();
 expect(()=>fieldAction(game,'D','initial',JSON.stringify({decisions:[{id:'A1',route:'A'}]}))).toThrow();}
 });
});
