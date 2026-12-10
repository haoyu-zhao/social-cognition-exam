import {test,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {act,legal,newPractice,over,type Card} from '../src/hanabi/practice';
test('browser moves and end states match native four-player HLE traces',()=>{
 const cases=JSON.parse(readFileSync('tests/fixtures/hanabi-practice.json','utf8'));
 for(const g of cases){let s=newPractice(g.hands as Card[][],g.draws as Card[]);
 for(const row of g.steps){expect(legal(s).sort()).toEqual(row.legal);s=act(s,row.move);
 expect([s.info,s.lives,s.pile.length,s.fireworks,over(s)]).toEqual([row.info,row.lives,row.deck,row.fireworks,row.done]);}}
});
