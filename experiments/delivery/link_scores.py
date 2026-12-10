"""Join validated downstream releases to current fixed-payoff Word Wolf releases only."""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
from scipy.stats import pearsonr, spearmanr

ROOT = Path(__file__).resolve().parents[2]
PROTOCOLS = ("wordwolf-self-identity-v1", "wordwolf-undercover-word-v1")
def load(path):
    return json.loads(path.read_bytes())

def same_settings(a, b):
    return all(k in a and k in b and a[k] == b[k] for k in
               ("id", "canonical_slug", "reasoning", "requested_temperature"))

def cognitive(pilot, root):
    model = pilot["seats"]["D"]
    config = pilot["configs"][model]
    events = [e for row in pilot["records"] for e in row["events"] if e["player"] == "D"]
    resolved = {e["resolved_model"] for e in events}
    providers = {e["provider"] for e in events}
    def backend(p):
        return {"OpenAI Codex subscription":"Codex subscription"}.get(p,p)
    result = dict(task_dprime=None, meta_dprime=None, m_ratio=None, tom_dprime=None, criterion=None)
    status = {}
    for protocol in PROTOCOLS:
        directory = root / protocol
        if not (directory/"release.json").exists():
            status[protocol] = "current formal release unavailable"
            continue
        release = load(directory/"release.json")
        if (release["protocol"], release["phase"], release["source"]) != (protocol,"formal","associative-formal-v1"):
            raise ValueError("Incompatible cognitive release")
        path = directory/"target-records.json"
        if hashlib.sha256(path.read_bytes()).hexdigest() != release["files"][path.name]:
            raise ValueError("Cognitive release checksum mismatch")
        runs = [x for x in load(path) if x["target"] == model and x["mode"] == "fixed"]
        if len(runs) != 1 or len(runs[0]["records"]) != 600:
            status[protocol] = "no complete matching fixed-payoff release"
            continue
        run, meta = runs[0], protocol == PROTOCOLS[0]
        if meta and any(r.get("cognitive_task") != "self_identity" or r["protocol_version"] != protocol or
                        r["status"] != "valid" for r in run["records"]):
            raise ValueError("Invalid self-identity record")
        calls = [c for r in run["records"] for c in
                 (r["requests"] if meta else [r["receipt"]["attempts"][-1]])]
        if not calls or any(c.get("error") or not same_settings(config["settings"],c["requested"]) or
                            backend(c.get("provider")) not in {backend(p) for p in providers} or
                            c.get("response_model") not in resolved for c in calls):
            status[protocol] = "inference configuration or provider mismatch"
            continue
        s = run["summary"]
        if meta:
            result.update(task_dprime=s["first_order"]["dprime"],meta_dprime=s["fit"]["meta_d"],
                          m_ratio=s["fit"]["m_ratio"] if run["estimable"] else None,
                          meta_uncertainty=s["uncertainty"])
        else:
            result.update(tom_dprime=s["overall"]["dprime"],criterion=s["overall"]["criterion"],
                          tom_uncertainty=s["overall"]["intervals"])
        status[protocol] = "joined"
    return {**result, "release_status":status}

def analyse(pilots, root):
    rows, seen = [], set()
    design = None
    for pilot in pilots:
        # The same D model with a different inference setting is a distinct observation.
        name = pilot["seats"]["D"]
        config = pilot["configs"][name]
        identity = json.dumps(config,sort_keys=True)
        if identity in seen:
            raise ValueError("Repeated model configuration")
        seen.add(identity)
        covariates = (pilot["bank"],pilot["ids"],pilot["limit"],
                      [pilot["configs"][pilot["seats"][p]] for p in "ABC"])
        if design is not None and design != covariates:
            raise ValueError("Unmatched games or reference configurations")
        design = covariates
        rows.append(dict(model=name,configuration=config,**cognitive(pilot,root),**pilot["summary"]))
    pairs = {}
    for x,y in [("m_ratio","self"),("tom_dprime","other"),("m_ratio","interactive"),("tom_dprime","interactive")]:
        values = [(r[x],r[y]["excess_per_token"] if y in ("self","other") else r[y]) for r in rows]
        v=np.array([(a,b) for a,b in values if a is not None and b is not None])
        ok=len(v)>=3 and np.all(np.ptp(v,axis=0)>0)
        pairs[x+" vs "+y]=dict(n=len(v),pearson=float(pearsonr(*v.T).statistic) if ok else None,
                                spearman=float(spearmanr(*v.T).statistic) if ok else None)
    cols=["initial","headroom","m_ratio","tom_dprime"]
    complete=[r for r in rows if all(r[k] is not None for k in cols)]
    cv={"status":"insufficient independent configurations or rank","n":len(complete)}
    if len(complete)>=7:
        X=np.array([[1]+[r[k] for k in cols] for r in complete]); y=np.array([r["interactive"] for r in complete])
        errors=[]
        for i in range(len(y)):
            train=np.arange(len(y))!=i
            if np.linalg.matrix_rank(X[train])<X.shape[1]:break
            errors.append([(float(X[i,:k]@np.linalg.lstsq(X[train,:k],y[train],rcond=None)[0])-y[i])**2 for k in (3,5)])
        if len(errors)==len(y):
            cv=dict(status="leave-one-configuration-out",n=len(y),baseline_rmse=float(np.mean(errors,axis=0)[0]**.5),
                    with_cognition_rmse=float(np.mean(errors,axis=0)[1]**.5))
    return dict(model_level=rows,associations=pairs,incremental_prediction=cv)

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("releases",nargs="*",type=Path,default=[ROOT/"public/data/delivery-v1/pilot.json"])
    parser.add_argument("--output",type=Path,default=ROOT/"public/data/delivery-v1/model-results.json")
    args=parser.parse_args()
    args.output.write_text(json.dumps(analyse([load(p) for p in args.releases],ROOT/"public/data/wordwolf"),indent=2,allow_nan=False)+"\n")
