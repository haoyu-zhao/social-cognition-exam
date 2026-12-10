"""Build the public walkthrough from completed, objectively rescored pilot records only."""
import json
import sqlite3
from protocol import ARMS, BUYER, PILOT, PUBLIC, WORK, bank, digest, save, score, validate

# An illustrative matched market with both a completed purchase and a rejected offer.
# The paper example uses its own X/40/60 setup. Choose a short three-turn replay.
EXAMPLES = {"base": (PILOT[2],"pilot-005"), "info": (PILOT[0],"pilot-005"),
            "social": (PILOT[2],"pilot-005"), "arena": (PILOT[0],"pilot-013")}


def export(db, dataset):
    rows = {r["id"]:r for r in dataset["scenarios"]}
    examples = {}
    for arm in ARMS:
        model, scenario = EXAMPLES[arm]
        job = f"{model}|{scenario}|{arm}"
        result = json.loads(db.execute("SELECT result FROM outcomes WHERE job=?", (job,)).fetchone()[0])
        row = rows[scenario] if arm != "arena" else dict(product="X", cost=40, valuation=60, budget=100)
        prompts = []
        for raw, log in db.execute("SELECT prompt,receipt FROM calls WHERE job=? AND status='ok' ORDER BY step",(job,)):
            prompt,receipt=json.loads(raw),json.loads(log)
            action=json.loads(receipt["response"])
            validate(prompt["tool"],action)
            if dict(side=prompt["side"],**action)!=result["history"][len(prompts)]:
                raise ValueError("Replay diverged from the accepted actions")
            prompts.append(dict(side=prompt["side"], model=receipt["response_model"],provider=receipt["provider"],
                                settings=prompt["configuration"],request=receipt["request"], action=action))
        if len(prompts)!=result["turns"]:
            raise ValueError("Missing model-visible request")
        recomputed=score(row,result["deal"],result["offered_price"],0)
        if any(recomputed[k]!=result[k] for k in ("seller_profit","buyer_utility","surplus")):
            raise ValueError("Replay economic outcome did not reproduce")
        examples[arm]=dict(seller=model,buyer=BUYER,scenario=scenario,market=row,outcome=result,steps=prompts)
    return dict(version=dataset["version"],bank_sha256=digest(dataset),examples=examples)


if __name__=="__main__":
    dataset=bank("pilot")
    db=sqlite3.connect(f"file:{WORK}/pilot/fee-0/run.sqlite?mode=ro",uri=True)
    save(PUBLIC/"walkthrough.json",export(db,dataset),frozen=True)
