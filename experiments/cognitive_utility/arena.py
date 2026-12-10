"""Use the published engine for prompts, state transitions, public messages and resource scoring."""
import os
import subprocess
import sys
from pathlib import Path
from protocol import BARGAIN, PIN


class Seat:
    def init_agent(self, prompt, role):
        self.system = prompt + role

    def get_state(self):
        return {}


def setup():
    path = Path(os.environ["NEGOTIATION_ARENA"]).resolve()
    if subprocess.check_output(["git", "-C", path, "rev-parse", "HEAD"], text=True).strip() != PIN:
        raise ValueError("Wrong NegotiationArena paper revision")
    subprocess.run(["git", "-C", path, "diff", "--quiet", "HEAD", "--", "games", "ratbench"], check=True)
    sys.path.insert(0, str(path))
    from games.buy_sell_game.game import BuySellGame
    from ratbench.game_objects.goal import SellerGoal, BuyerGoal
    from ratbench.game_objects.resource import Resources
    from ratbench.game_objects.valuation import Valuation
    from ratbench.constants import AGENT_ONE, AGENT_TWO, MONEY_TOKEN
    return BuySellGame(players=[Seat(), Seat()], iterations=10,
                       resources_support_set=Resources({"X": 0}),
                       player_goals=[SellerGoal(Valuation({"X": 40})), BuyerGoal(Valuation({"X": 60}))],
                       player_initial_resources=[Resources({"X": 1}), Resources({MONEY_TOKEN: 100})],
                       player_roles=[f"You are {AGENT_ONE}.", f"You are {AGENT_TWO}."],
                       player_social_behaviour=["", ""])


async def official(game, call):
    history, views = [], [[], []]
    counts = [0, 0]
    for t in range(1, game.iterations+1):
        idx = game.turn
        side = ("seller", "buyer")[idx]
        game.current_iteration = t
        public = game.read_iteration_message(t-1)
        if public:
            views[idx].append({"opponent": public})
        system = game.players[idx].system + ("\nUse the negotiate tool to encode the public action and message. "
                  "For a proposal, price is the integer payment for the single X. Otherwise price is null.")
        turn = await call(side, system, dict(history=views[idx], task="Take your turn."), BARGAIN)
        action, price = turn["action"], turn["price"]
        if action == "ACCEPT" and not history:
            raise ValueError("No proposal to accept")
        counts[idx] += action == "PROPOSAL"
        trade = f"Player RED Gives X: 1 | Player BLUE Gives ZUP: {price}" if action == "PROPOSAL" else "NONE"
        from html import escape
        tags = {"proposal count": counts[idx], "my resources": str(game.player_initial_resources[idx]),
                "my goals": str(game.player_goals[idx]), "reason": "", "player answer": action,
                "newly proposed trade": trade, "message": escape(turn["message"])}
        encoded = "\n".join(f"<{k}>{v}</{k}>" for k, v in tags.items())
        views[idx].append({"own": turn})
        history.append(dict(side=side, **turn))
        game.write_game_state(game.players, encoded)
        if game.game_over():
            game.check_winner()
            summary = game.game_state[-1].get("summary")
            profit, utility = summary["player_outcome"] if summary else (None, None)
            deal = action == "ACCEPT"
            final = history[-2]["price"] if deal else None
            return dict(history=history, deal=deal, turns=t, messages=t, final_price=final,
                        offered_price=next((h["price"] for h in reversed(history) if h["price"] is not None), None),
                        seller_profit=profit, buyer_utility=utility, surplus=profit+utility if summary else None,
                        communication_cost=0, upstream_scored=bool(summary))
        game.get_next_player()
