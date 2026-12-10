"""Offline diagnostic summaries. This command never runs a model or authorises the formal bank."""
import json
from collections import Counter, defaultdict
from statistics import fmean
from protocol import ARMS, PILOT, digest, save


def report(db, folder, dataset, fee):
    groups=defaultdict(dict)
    for model, arm, scenario, result in db.execute("SELECT model,arm,scenario,result FROM outcomes"):
        groups[model,arm][scenario]=json.loads(result)
    status=Counter()
    usage=Counter()
    for receipt,state in db.execute("SELECT receipt,status FROM calls"):
        status[state]+=1
        obs=json.loads(receipt).get("usage",{})
        usage.update({k:v for k,v in obs.items() if isinstance(v,(int,float))})
    n=len(dataset["scenarios"])
    models=PILOT if dataset["phase"]=="pilot" else sorted({key[0] for key in groups})
    summaries=[]
    for model in models:
        conditions={}
        for arm in ARMS:
            rows=list(groups[model,arm].values())
            scored=[r for r in rows if r["seller_profit"] is not None]
            deals=[r for r in scored if r["deal"]]
            stats=dict(completed=len(rows),scored=len(scored),expected=n)
            if len(scored)==n:
                stats.update({k:fmean(r[k] for r in scored) for k in ("seller_profit","buyer_utility","surplus","turns","messages","deal")})
                stats["profit_given_deal"]=fmean(r["seller_profit"] for r in deals) if deals else None
            conditions[arm]=stats
        summaries.append(dict(model=model,conditions=conditions))
    result=dict(phase=dataset["phase"],bank_sha256=digest(dataset),fee=fee,validated=False,
                models=summaries,recorded_attempts=dict(status),observed_usage=dict(usage))
    save(folder/"diagnostics.json",result)
    print(json.dumps(result,indent=2))
