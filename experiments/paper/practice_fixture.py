"""Emit a compact differential test against the pinned upstream engine."""
from hanabi_learning_environment import pyhanabi as h
import random,json
from pathlib import Path
out=[]
for seed in [301,302]:
    rng=random.Random(seed);game=h.HanabiGame({'players':4,'seed':seed,'random_start_player':False});s=game.new_initial_state()
    def deal():
        while s.cur_player()==h.CHANCE_PLAYER_ID:s.deal_random_card()
    deal()
    case=dict(hands=[[c.to_dict() for c in hand] for hand in s.player_hands()],draws=[],steps=[])
    while not s.is_terminal():
        moves=s.legal_moves();p=s.cur_player()
        safe=[i for i,m in enumerate(moves) if str(m).startswith('(Play') and s.player_hands()[p][m.card_index()].rank()==s.fireworks()[s.player_hands()[p][m.card_index()].color()]]
        discards=[i for i,m in enumerate(moves) if str(m).startswith('(Discard')]
        index=(rng.choice(safe or discards or list(range(len(moves)))) if seed==301 else rng.randrange(len(moves)))
        before=s.deck_size();chosen=moves[index];legal=sorted(str(m) for m in moves)
        s.apply_move(chosen);deal()
        if before>s.deck_size():case['draws'].append(s.player_hands()[p][-1].to_dict())
        case['steps'].append(dict(legal=legal,move=str(chosen),info=s.information_tokens(),lives=s.life_tokens(),deck=s.deck_size(),fireworks=list(s.fireworks()),done=s.is_terminal()))
    # Preserve draw count at the start even for a game ending before the deck empties.
    case['draws'] += [dict(color='R',rank=0)]*s.deck_size()
    out.append(case)
Path('tests/fixtures/hanabi-practice.json').write_text(json.dumps(out,separators=(',',':'))+'\n')
