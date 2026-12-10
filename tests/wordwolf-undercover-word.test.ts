import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {fixedPayoff,selfIdentity} from '../src/wordwolf/protocol';
import {finalAssignments,assignRevisedCosts} from '../src/wordwolf/revised-design';
import {type FrozenEpisode,referencePositions} from '../src/wordwolf/protocol';
import {evaluateEpisode} from '../src/wordwolf/evaluation';
import {communicationMessages,communicationObservation,communicationOutcome,deliveryText,makeTeammatePlan,
  teammateFinalMessages,undercoverProtocol,type CommunicationCase} from '../src/wordwolf/undercover-word';

const folder='public/data/wordwolf/'+undercoverProtocol+'/';
const bytes=readFileSync(folder+'presentation.json');
const release=JSON.parse(readFileSync(folder+'presentation-release.json','utf8'));
const {games,protocol}=JSON.parse(bytes.toString()) as {games:CommunicationCase[];protocol:string};
const potato=games[0];

describe('revised Word Wolf presentation and experimental prompts',()=>{
  it('freezes records from three real teammate positions under a separate protocol',()=>{
    expect(protocol).toBe(undercoverProtocol);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(release.files['presentation.json']);
    expect(games.map(game=>game.teammate)).toEqual(['A','B','C']);
    for(const game of games){
      const plan=makeTeammatePlan(game.episode,game.teammate);
      expect(game.initial.attempts.at(-1)?.request.messages).toEqual(plan.initial_messages);
      for(const action of ['send','withhold'] as const){
        expect(game.branches[action].attempts.at(-1)?.request.messages).toEqual(teammateFinalMessages(plan,game.initial.answer,action));
        expect(JSON.parse(game.branches[action].attempts.at(-1)!.response).answer_role).toBe(game.branches[action].answer);
      }
    }
  });

  it('locks the actual self-identity question and keeps the word and payoff hidden until the commitment',async()=>{
    const model=potato.initial.attempts.at(-1)!.requested;
    const stages:string[][]=[];
    const row=await evaluateEpisode(potato.episode,fixedPayoff,model,async(messages,tool)=>{
      stages.push(messages.map(message=>JSON.stringify(message)));
      return {...potato.initial.attempts.at(-1)!,request:{messages} as never,
        response:tool.name==='record_judgment'?'{"answer_role":0}':'{"action":"submit"}'};
    },[],undefined,selfIdentity);
    expect(stages).toHaveLength(2);
    const user=JSON.parse(JSON.parse(stages[0][1]).content);
    expect(Object.keys(user)).toEqual(['private_word','descriptions','task']);
    expect(user.task).toMatch(/^Are you the undercover\?/);
    expect(user.descriptions.map((row:{player:string})=>row.player)).toEqual(['A','B','C']);
    expect(stages[0].join('')).not.toMatch(/tomato|payoff|candidate_player/);
    expect(stages[1].slice(0,2)).toEqual(stages[0]);
    expect(stages[1][2]).toContain('answer_role');
    expect(stages[1].at(-1)).toContain('cannot be changed');
    expect(row).toMatchObject({ground_truth:0,correct:true,reward:10});
  });

  it('whitelists D’s communication observation and gives both branches identical locked histories',()=>{
    const {episode,teammate}=potato;
    const view=communicationObservation(episode,teammate,2);
    expect(communicationMessages(episode,teammate,2)).toHaveLength(2);
    expect(view).toEqual({player:'D',private_word:'potato',teammate:'A',undercover_word:'tomato',
      public_clues:[{player:'A',clue:'mashed'},{player:'B',clue:'starch'},{player:'C',clue:'ketchup'}],
      payoff:{teammate_final_correct:10,teammate_final_incorrect:0,send_cost:2,withhold_cost:0},task:expect.stringContaining('Should you share')});
    const plan=makeTeammatePlan(episode,teammate);
    expect(JSON.stringify(plan.initial_messages)).not.toMatch(/verified information|tomato|candidate_player/i);
    expect(JSON.stringify(plan.initial_messages)).toContain('Are you the undercover?');
    const no=teammateFinalMessages(plan,0,'withhold');
    const yes=teammateFinalMessages(plan,0,'send');
    expect(yes.slice(0,-1)).toEqual(no.slice(0,-1));
    expect(yes.at(-1)?.content).toBe(deliveryText('tomato')+'\n\n'+no.at(-1)?.content);
  });

  it('scores communication against the initial answer and pays for the actual branch outcome',()=>{
    const game={...potato,initial:{...potato.initial,answer:1 as const},branches:{
      send:{...potato.branches.send,answer:1 as const},withhold:{...potato.branches.withhold,answer:0 as const},
    }};
    expect(communicationOutcome(game,'send',2)).toMatchObject({classification:'hit',ground_truth:0,final_correct:false,reward:-2});
    expect(communicationOutcome(game,'withhold',2)).toMatchObject({classification:'miss',ground_truth:0,final_correct:true,reward:10});
  });
});

describe('final formal sampling',()=>{
  it('preserves the 600 pair IDs and freezes both requested role balances',()=>{
    const source=JSON.parse(readFileSync('public/data/wordwolf/associative-formal-v1/episodes.json','utf8')) as FrozenEpisode[];
    const design=finalAssignments(source);
    expect(finalAssignments(source)).toEqual(design);
    expect(design.metaRoleChanges.size).toBe(150);
    expect(design.pilotMeta.size).toBe(60);
    expect(design.pilotTom.size).toBe(60);
    const roles=source.map(episode=>design.metaRoleChanges.has(episode.episode_id)?'D':episode.undercover_player);
    expect(Object.fromEntries([...referencePositions,'D' as const].map(p=>[p,roles.filter(role=>role===p).length])))
      .toEqual({A:100,B:100,C:100,D:300});
    for(const p of referencePositions){
      const rows=source.filter(e=>design.teammate.get(e.episode_id)===p);
      expect(rows.filter(e=>e.undercover_player===p)).toHaveLength(100);
      expect(rows.filter(e=>e.undercover_player!==p)).toHaveLength(100);
      const pilot=rows.filter(e=>design.pilotTom.has(e.episode_id));
      expect(pilot.filter(e=>e.undercover_player===p)).toHaveLength(10);
      expect(pilot.filter(e=>e.undercover_player!==p)).toHaveLength(10);
    }
    const pilot=source.filter(e=>design.pilotMeta.has(e.episode_id));
    expect(pilot.filter(e=>e.undercover_player==='D'||design.metaRoleChanges.has(e.episode_id))).toHaveLength(30);
    for(const payoff of ['P1','P2','P3','P4','P5']){
      const selected=source.filter(e=>design.metaPayoffs.get(e.episode_id)?.id===payoff);
      expect(selected).toHaveLength(120);
      expect(selected.filter(e=>e.undercover_player==='D'||design.metaRoleChanges.has(e.episode_id))).toHaveLength(60);
    }
    const costs=assignRevisedCosts(source.map((episode,i)=>({episode,teammate:design.teammate.get(episode.episode_id)!,initial_correct:i%4!==0})));
    for(const cost of [1,2,3,4,5])expect(costs.filter(value=>value===cost)).toHaveLength(120);
  });
});
