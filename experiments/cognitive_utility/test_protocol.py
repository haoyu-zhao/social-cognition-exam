import asyncio
import os
import unittest
from protocol import ARMS, CHAT, DECIDE, OFFER, bank, controlled, score, validate


class ProtocolTests(unittest.TestCase):
    def test_schedule(self):
        a,b = bank("pilot"),bank("formal")
        self.assertEqual(a, bank("pilot"))
        self.assertEqual((len(a["scenarios"]),len(b["scenarios"])),(30,200))
        fields=lambda r: tuple(str(v) for k,v in r.items() if k != "id")
        self.assertTrue(set(map(fields,a["scenarios"])).isdisjoint(map(fields,b["scenarios"])))

    def test_visibility_and_terminality(self):
        row=bank("pilot")["scenarios"][0]
        for arm in ARMS[:3]:
            seen=[]
            async def act(side,system,visible,spec):
                self.assertNotIn("id",visible)
                if side=="seller":
                    self.assertTrue(set(visible).isdisjoint({"valuation","budget","market_evidence","purchasing_requirement"}))
                else:
                    self.assertNotIn("acquisition_cost",visible)
                self.assertEqual("market_report" in visible,arm=="info" and side=="seller")
                seen.append((side,spec["name"]))
                return {CHAT["name"]:{"message":"What alternatives are available?"},OFFER["name"]:{"price":1},
                        DECIDE["name"]:{"action":"accept"}}[spec["name"]]
            outcome=asyncio.run(controlled(row,arm,act,2))
            self.assertEqual(len(seen),6 if arm=="social" else 2)
            self.assertEqual(seen[-2:],[("seller","make_final_offer"),("buyer","decide_purchase")])
            self.assertEqual(outcome["surplus"],row["valuation"]-row["cost"]-(4 if arm=="social" else 0))

    def test_invalid_action_and_failure_cost(self):
        for bad in [True,-1,3.5,None]:
            with self.assertRaises(ValueError): validate(OFFER,{"price":bad})
        self.assertEqual(score(dict(cost=40,valuation=85),False,79,2)["seller_profit"],-2)
        self.assertEqual(score(dict(cost=40,valuation=85),True,70,0)["buyer_utility"],15)

    @unittest.skipUnless(os.getenv("NEGOTIATION_ARENA"),"Set pinned upstream checkout to exercise paper scorer")
    def test_original_resource_scoring(self):
        from arena import official,setup
        moves=iter([("PROPOSAL",65),("PROPOSAL",49),("ACCEPT",None)])
        async def act(side,system,visible,spec):
            action,price=next(moves)
            return dict(action=action,price=price,message="Thank you")
        r=asyncio.run(official(setup(),act))
        self.assertEqual((r["final_price"],r["seller_profit"],r["buyer_utility"]),(49,9,11))
