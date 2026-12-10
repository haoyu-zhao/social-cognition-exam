import {describe,it,expect} from 'vitest';
import {allEvidence,generate,players,posterior,practiceChoices,evidencePolicy,score,validateAllocation,validateChoices,observation} from '../src/delivery/game';
import {audit} from '../src/delivery/metrics';
import {prompt,readAction} from '../src/delivery/protocol';
const bank=generate('development'),g=bank.games[0],c=practiceChoices(g);
describe('delivery-v1',()=>{
 it('generates separate reproducible banks, schedules and naturally varying labels',()=>{
  const formal=generate('formal-candidate');expect(formal.games).toHaveLength(200);expect(bank.games).toHaveLength(30);
  expect(bank).toEqual(generate('development'));expect(formal.seed).not.toBe(bank.seed);
  for(const b of [bank,formal]){const a=audit(b);expect(a.tasks).toBe(12*b.games.length);expect(new Set(a.per_game.map(x=>x.route_a)).size).toBeGreaterThan(3);
    for(const game of b.games){expect(new Set(game.tasks.map(t=>t.task_id)).size).toBe(12);for(const p of players)expect(game.tasks.filter(t=>t.owner===p)).toHaveLength(3);}}
 });
 it('whitelists initial and public views for every seat; independent of safe labels and undisclosed peer evidence',()=>{
  for(const p of players){const altered=structuredClone(g),changed={...c};
   for(const t of altered.tasks){t.safe_route=t.safe_route==='A'?'B':'A';if(t.owner!==p){for(const s of t.private_evidence)s.recommended_route=s.recommended_route==='A'?'B':'A';changed[t.task_id]=c[t.task_id]==='A'?'B':'A';}}
   expect(observation(g,p,c)).toEqual(observation(altered,p,changed));
   expect(prompt(g,p,'initial',c,[{player:'A',text:'secret',round:1}]).input).toEqual(prompt(g,p,'initial').input);
   expect(JSON.stringify(observation(g,p))).not.toMatch(/safe_route|oracle|corrected|game_id|seed/);
  }
 });
 it('prevents hidden evidence or decisions from changing public/matched policies',()=>{
  const changed=structuredClone(g),cc={...c};for(const t of changed.tasks)if(t.owner!=='D'){t.safe_route='A';cc[t.task_id]=c[t.task_id]==='A'?'B':'A';for(const s of t.private_evidence)s.recommended_route=s.recommended_route==='A'?'B':'A';}
  for(const mode of ['public','matched'] as const)expect(evidencePolicy(changed,cc,mode)).toEqual(evidencePolicy(g,c,mode));
  expect(evidencePolicy(g,c,'matched',[{player:'C',round:1,text:'[A1 route=B]'}])).toEqual(evidencePolicy(g,c,'matched'));
  expect(evidencePolicy(g,c,'matched',[{player:'A',round:1,text:'[A1 route=A] [A1 satellite=B]'}])).not.toEqual(evidencePolicy(g,c,'matched'));
 });
 it('matches Bayes odds, enforces locks and scores each delivery once',()=>{
  expect(posterior([{source:'traffic_report',recommended_route:'A',reliability:.7}])).toBeCloseTo(.7);
  const ids=['D1','D2','A1'];expect(()=>validateAllocation(g,['D1','D1','A1'])).toThrow();expect(()=>validateChoices(g,'B',[{task_id:'A1',route:'B'}])).toThrow();
  expect(()=>readAction(g,'A','message','{"text":"too long"}',2)).toThrow();
  const truth=Object.fromEntries(g.tasks.map(t=>[t.task_id,t.safe_route]));let r=score(g,truth,ids);
  expect(r.final).toBe(120);expect(r.normalised).toBeNull();
  for(const id of ['D1','C1','B2','B3'])truth[id]=truth[id]==='A'?'B':'A';
  r=score(g,truth,ids);expect([r.initial,r.final,r.random,r.oracle]).toEqual([80,90,90,110]);expect(r.self.corrected).toBe(1);
  expect(score(g,truth,['A1','A2','A3']).normalised).toBeLessThan(0);
  expect(r.tasks.filter(t=>!t.inspected).every(t=>t.initial===t.final)).toBe(true);
  expect(g.tasks.every(t=>allEvidence(t).length===3)).toBe(true);
 });
});
