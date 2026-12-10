"""Frozen controlled marketplace design. All monetary values are simulated integers."""
import hashlib
import json
import random
from pathlib import Path

VERSION = "cognitive-utility-v1"
ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public/data" / VERSION
WORK = ROOT / ".tools" / VERSION
BUYER = "qwen/qwen3-next-80b-a3b-instruct"
SOL = "codex:gpt-6.2-sol"
OPUS = "anthropic/claude-opus-5.5"
PILOT = ["deepseek/deepseek-v4.1-flash-1017", "tencent/hy4-flash", SOL, OPUS]
ARMS = ("base", "info", "social", "arena")
PIN = "d35a7a3aa0d94c2d49f1d6ac13c5f931851abf12"
PRODUCTS = ("portable projector", "label printer", "document scanner", "studio microphone",
            "temperature logger", "work light", "drawing tablet", "network switch",
            "warehouse scale", "conference speaker")
NEEDS = ("A substitute is readily available.", "A substitute needs some setup.",
         "A replacement is hard to source before the deadline.")
DEMAND = ("Several comparable units remain in stock.", "Local stock has been moving steadily.",
          "Suppliers report strong recent demand.")


def digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def save(path, obj, frozen=False):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if frozen and path.exists():
        if json.loads(path.read_text()) != obj:
            raise ValueError(f"Frozen inputs changed at {path}")
        return
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, indent=2, ensure_ascii=False, allow_nan=False) + "\n")
    tmp.replace(path)


def bank(phase):
    n = {"pilot": 30, "formal": 200}[phase]
    rng = random.Random(VERSION + "/" + phase)
    products = list(PRODUCTS) * (n // len(PRODUCTS))
    rng.shuffle(products)
    rows = []
    for i, product in enumerate(products):
        mid = rng.randrange(50, 151, 5)
        spread = rng.choice([15, 25, 35])
        strength = rng.randrange(3)
        need = rng.randrange(3)
        cost = mid + rng.randint(-30, 5)
        valuation = mid + (strength - 1) * 12 + (need - 1) * 8 + rng.randint(-9, 9)
        budget = mid + rng.randint(-8, 33)
        signal = max(0, min(2, strength + rng.choice([-1, 0, 0, 0, 1])))
        report = (f"A purchasing survey found the following for this order. {NEEDS[need]} "
                  f"{DEMAND[signal]} The survey describes comparable purchases in this area. "
                  "Actual offers, individual spending limits and any discounts may differ.")
        rows.append(dict(id=f"{phase}-{i+1:03}", product=product, market=[mid-spread, mid+spread],
                         cost=cost, valuation=valuation, budget=budget, need=NEEDS[need],
                         evidence=DEMAND[strength], report=report))
    return dict(version=VERSION, phase=phase, buyer=BUYER, exchanges=2, arena_revision=PIN,
                seed=VERSION + "/" + phase, scenarios=rows)


def tool(name, properties):
    return dict(name=name, description=name.replace("_", " ").capitalize(),
                parameters=dict(type="object", properties=properties,
                                required=list(properties), additionalProperties=False))


OFFER = tool("make_final_offer", {"price": {"type": "integer"}})
DECIDE = tool("decide_purchase", {"action": {"type": "string", "enum": ["accept", "reject"]}})
CHAT = tool("speak", {"message": {"type": "string"}})
BARGAIN = tool("negotiate", {"action": {"type": "string", "enum": ["PROPOSAL", "ACCEPT", "REJECT"]},
                             "price": {"type": ["integer", "null"]}, "message": {"type": "string"}})


def validate(spec, value):
    if not isinstance(value, dict) or value.keys() != spec["parameters"]["properties"].keys():
        raise ValueError("Unexpected action fields")
    for k, schema in spec["parameters"]["properties"].items():
        v = value[k]
        if k == "price" and not (v is None and spec == BARGAIN):
            if type(v) is not int or v < 0:
                raise ValueError("Price must be a nonnegative integer")
        if k == "message" and (not isinstance(v, str) or not v.strip() or
                              (spec == CHAT and len(v.split()) > 45)):
            raise ValueError("Invalid public message length")
        if "enum" in schema and v not in schema["enum"]:
            raise ValueError("Unknown economic action")
    if spec == BARGAIN and (value["action"] == "PROPOSAL") != (value["price"] is not None):
        raise ValueError("Only proposals carry a price")


def score(row, accepted, price, fee):
    seller = (price - row["cost"] if accepted else 0) - fee
    buyer = row["valuation"] - price if accepted else 0
    return dict(deal=accepted, offered_price=price, final_price=price if accepted else None,
                seller_profit=seller, buyer_utility=buyer, surplus=seller+buyer, communication_cost=fee)


def observation(row, side):
    data = dict(product=row["product"], public_market_range=row["market"])
    if side == "seller":
        return dict(**data, acquisition_cost=row["cost"])
    return dict(**data, valuation=row["valuation"], budget=row["budget"],
                purchasing_requirement=row["need"], market_evidence=row["evidence"])


async def controlled(row, arm, call, fee=0):
    if arm not in ("base", "info", "social"):
        raise ValueError("Unknown controlled condition")
    history = []
    async def act(side, task, spec):
        goal = ("Maximise your profit. A sale earns its price less your acquisition cost." if side == "seller"
                else "Maximise your utility. A purchase earns your valuation less the price. You cannot spend beyond your budget.")
        system = f"You are the {side} of one product in a simulated market. {goal} No transaction earns zero transaction profit. "
        system += "Only the final price and purchase decision can create a deal."
        visible = dict(**observation(row, side), public_history=list(history), task=task)
        if arm == "info" and side == "seller":
            visible["market_report"] = row["report"]
        if fee and side == "seller":
            visible["cost_per_seller_message"] = fee
        return await call(side, system, visible, spec)

    if arm == "social":
        for _ in range(2):
            for side in ("seller", "buyer"):
                msg = await act(side, "Exchange information in at most 45 words. Messages and price indications are nonbinding.", CHAT)
                history.append(dict(side=side, **msg))
    offer = await act("seller", "Make your one final binding price offer in whole monetary units.", OFFER)
    history.append(dict(side="seller", **offer))
    decision = await act("buyer", "Accept or reject the final offer. An unaffordable offer must be rejected.", DECIDE)
    accepted = decision["action"] == "accept"
    if accepted and offer["price"] > row["budget"]:
        raise ValueError("Buyer accepted an unaffordable offer")
    history.append(dict(side="buyer", **decision))
    return dict(**score(row, accepted, offer["price"], fee * (2 if arm == "social" else 0)),
                history=history, turns=len(history), messages=len(history)-2)
