#!/usr/bin/env python3
"""Plan the nine-model release without model outcomes or network calls."""
from collections import Counter, defaultdict
from itertools import combinations
import json
import random
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

spec = spec_from_file_location("wordwolf_plan_v1", Path(__file__).with_name("wordwolf-plan.py"))
original = module_from_spec(spec)
spec.loader.exec_module(original)

ROOT = original.ROOT
SETTINGS = json.loads((ROOT / "configs/wordwolf-v2.json").read_text())
BANK = ROOT / "public/data/wordwolf/v1"
OUT = ROOT / "public/data/wordwolf/v2"
MODELS = [m["id"] for m in original.ROSTER["models"] if m["family"] not in SETTINGS["excluded_families"]]
POSITIONS = "ABC"


def match(quotas, candidate, rng):
    """Assign each required position/model token to a distinct eligible episode."""
    tokens = [key for key, count in quotas.items() for _ in range(count)]
    order = list(range(len(tokens)))
    rng.shuffle(order)
    eligible = {key: [i for i, row in enumerate(candidate) if key in row] for key in quotas}
    for values in eligible.values():
        rng.shuffle(values)
    owners = {}

    def place(index, visited):
        for slot in eligible[tokens[index]]:
            if slot in visited:
                continue
            visited.add(slot)
            if slot not in owners or place(owners[slot], visited):
                owners[slot] = index
                return True
        return False

    for index in order:
        if not place(index, set()):
            raise ValueError("Could not allocate balanced schedule")
    return {slot: tokens[index] for slot, index in owners.items()}


def orient(triples, quotas, rng):
    for _ in range(20):
        first = match(quotas[0], triples, rng)
        remaining = [tuple(model for model in triple if model != first[i]) for i, triple in enumerate(triples)]
        try:
            second = match(quotas[1], remaining, rng)
        except ValueError:
            continue
        out = [(first[i], second[i], next(m for m in triple if m not in (first[i], second[i]))) for i, triple in enumerate(triples)]
        assert all(Counter(row[p] for row in out) == quotas[p] for p in range(3))
        return out
    raise ValueError("Could not orient the schedule")


def original_blocks(models, count, rng):
    rows=[]
    for _ in range(count):
        ordered=rng.sample(models,9)
        offsets=[0,*rng.sample(range(1,9),2)]
        rows.extend(tuple(ordered[(shift+j)%9] for j in offsets) for shift in range(9))
    return rows


def slots(split, rng, balanced=False):
    models = list(range(9))
    rng.shuffle(models)
    if split == "smoke":
        return [(tuple(models[i:i+3]),role) for i,role in zip(range(0,9,3),"ABD")]
    if split == "test":
        # Seven copies of the complete 3-uniform hypergraph contribute
        # 49 occurrences of every unordered model pair. The 12 lines of
        # the affine plane over F_3 contribute one further co-occurrence.
        points = lambda a,b: models[3*a+b]
        lines = [tuple(points(x,b) for x in range(3)) for b in range(3)]
        lines += [tuple(points((slope*y+offset)%3,y) for y in range(3))
                  for slope in range(3) for offset in range(3)]
        triples = list(combinations(models,3))*7 + lines
        rng.shuffle(triples)
        quotas = [Counter({m:66 if m in models[i*3:(i+1)*3] else 67 for m in models}) for i in range(3)]
        oriented = orient(triples, quotas, rng)
        if balanced:
            undercover = {(p,m):17-int(m in models[i*3:(i+1)*3]) for i,p in enumerate(POSITIONS) for m in models}
        else:
            undercover = {(p,m):11+int(m==models[i]) for i,p in enumerate(POSITIONS) for m in models}
    elif split == "precision-pilot":
        oriented = original_blocks(models, SETTINGS["splits"][split]//9, rng)
        undercover = {(p,m):8 for p in POSITIONS for m in models}
    elif split == "confirmation":
        oriented = original_blocks(models,20,rng)
        # 30 per reference position. Each model serves 10 times as undercover.
        undercover = {(p,m):3+int(m in models[i*3:(i+1)*3]) for i,p in enumerate(POSITIONS) for m in models}
    else:
        blocks = []
        for _ in range(11):
            order = rng.sample(models,9)
            offsets = [0,*rng.sample(range(1,9),2)]
            blocks.extend(tuple(order[(shift+j)%9] for j in offsets) for shift in range(9))
        oriented = blocks+[tuple(models[:3])]
        # 17 A, 17 B, 16 C; each model serves 5 or 6 times.
        undercover = {(p,m):2-int(m in low) for p,low in zip(POSITIONS,[models[:1],models[1:2],models[2:4]]) for m in models}
    allocated = match(undercover, [tuple(zip(POSITIONS,row)) for row in oriented], rng)
    return [(row,allocated[i][0] if i in allocated else "D") for i,row in enumerate(oriented)]


def plan(split, selected, balanced_seed=None):
    balanced = balanced_seed is not None
    seed = balanced_seed if balanced else SETTINGS["seed"] + {"smoke":1,"pilot":2,"test":3,"confirmation":4,"precision-pilot":5}[split]
    rng = random.Random(seed)
    assignments = slots(split,rng,balanced)
    rng.shuffle(assignments)
    if balanced:
        # Round-robin within categories, then map to the balanced roster slots.
        pools = {role: [slot for slot in assignments if slot[1] == role] for role in "ABCD"}
        role_order = rng.sample(list("ABCD"),4)
        categories = defaultdict(list)
        for pair in selected:
            categories[pair["category"]].append(pair)
        selected = []
        for category in rng.sample(sorted(categories),len(categories)):
            selected.extend(rng.sample(categories[category],len(categories[category])))
        assignments = [pools[role_order[index % 4]].pop() for index in range(len(selected))]
    counts = Counter(role for _,role in assignments)
    directions = {p:([0,1]*(n//2)+([rng.randrange(2)] if n%2 else [])) for p,n in counts.items()}
    for d in directions.values():
        rng.shuffle(d)
    result = []
    for i,(pair,(triple,role)) in enumerate(zip(selected,assignments,strict=True),1):
        dataset_version = "candidate-balanced-v1" if balanced else "v2"
        episode_prefix = "wordwolf_candidate_balanced_v1" if balanced else "wordwolf_v2"
        row = {"episode_id":f"{episode_prefix}_{split}_{i:06}","dataset_version":dataset_version,"split":split,"word_pair":pair,
               "undercover_player":role,"majority_index":directions[role].pop(),"models":dict(zip(POSITIONS,(MODELS[m] for m in triple)))}
        result.append(row)
    rng.shuffle(result)
    positions = {m:Counter() for m in MODELS}
    appearances = Counter()
    cooccurrences = Counter()
    undercover = Counter()
    cross_roles = defaultdict(Counter)
    categories = defaultdict(Counter)
    directions_by_role = defaultdict(Counter)
    for row in result:
        role = row["undercover_player"]
        directions_by_role[role][row["majority_index"]] += 1
        for p,m in row["models"].items():
            positions[m][p] += 1
            appearances[m] += 1
            cross_roles[m][role] += 1
            categories[row["word_pair"]["category"]][m] += 1
            if role == p:
                undercover[m] += 1
        cooccurrences.update(" | ".join(pair) for pair in combinations(sorted(row["models"].values()),2))
    if split == "test":
        assert counts == (dict.fromkeys("ABCD",150) if balanced else {"A":100,"B":100,"C":100,"D":300})
        assert set(appearances.values()) == {200}
        assert all(sorted(pos.values()) == [66,67,67] for pos in positions.values())
        assert len(cooccurrences) == 36 and set(cooccurrences.values()) == {50}
        assert sorted(undercover.values()) == ([50]*9 if balanced else [33]*6+[34]*3)
    return {"seed":seed,"split":split,"roster_version":SETTINGS["roster_version"],"balance":{
        "episodes":len(result),"sources":Counter(r["word_pair"]["source"] for r in result),
        "categories":Counter(r["word_pair"]["category"] for r in result),"undercover_by_player":counts,
        "majority_direction_by_undercover":directions_by_role,"appearances":appearances,"positions":positions,
        "reference_undercover":undercover,"role_cross_table":cross_roles,"cooccurrence":cooccurrences,
        "category_by_model":categories},"episodes":result}


def main():
    # Preserve pilot/formal pair membership across the roster revision. The prior
    # ten diagnostic pairs can occur only in the pilot, never as test stimuli.
    fingerprints = {}
    splits = {}
    for split in ["smoke","pilot","test"]:
        original_schedule = json.loads((BANK / f"{split}-schedule.json").read_text())
        subset = original.stratified([r["word_pair"] for r in original_schedule["episodes"]],
                    SETTINGS["splits"][split], random.Random(SETTINGS["seed"]+98))
        splits[split] = plan(split,subset)
        path = OUT / f"{split}-schedule.json"
        original.save(path,splits[split])
        fingerprints[path.name] = original.sha256(path.read_bytes()).hexdigest()
    bank_raw = (BANK/"word-pairs.json").read_bytes()
    (OUT/"word-pairs.json").write_bytes(bank_raw)
    fingerprints["word-pairs.json"] = original.sha256(bank_raw).hexdigest()
    eligible,_ = original.import_bank(reserve=280)
    existing={p["pair_id"] for p in json.loads(bank_raw)}
    reserve = original.stratified([pair for pair in eligible if pair["pair_id"] not in existing],
                                 SETTINGS["splits"]["confirmation"],random.Random(SETTINGS["seed"]+99))
    confirmation = plan("confirmation",reserve)
    path = OUT / "confirmation-schedule.json"
    original.save(path,confirmation)
    fingerprints[path.name] = original.sha256(path.read_bytes()).hexdigest()
    splits["confirmation"] = confirmation
    eligible,_ = original.import_bank(reserve=None)
    used = existing | {row["word_pair"]["pair_id"] for row in confirmation["episodes"]}
    precision_pairs = original.stratified([pair for pair in eligible if pair["pair_id"] not in used],
                                          SETTINGS["splits"]["precision-pilot"],random.Random(SETTINGS["seed"]+101))
    precision = plan("precision-pilot",precision_pairs)
    path = OUT / "precision-pilot-schedule.json"
    original.save(path,precision)
    fingerprints[path.name] = original.sha256(path.read_bytes()).hexdigest()
    splits["precision-pilot"] = precision
    previous = json.loads((BANK/"bank-manifest.json").read_text())
    original.save(OUT/"bank-manifest.json", {
        **previous,"version":"v2","roster_version":SETTINGS["roster_version"],"reference_models":MODELS,
        "counts":{split:dict(value["balance"]["sources"]) for split,value in splits.items()},
        "files":fingerprints,"split_policy":"Preserve v1 pilot/test membership; select three v1 smoke pairs. The ten earlier diagnostic pairs remain pilot-only. The formal pairs have not been scored by targets. Confirmation uses 180 MIT reserve pairs disjoint from the 706-word-pair bank and all planned assignments. The precision pilot uses another 432 untouched MIT reserve pairs.",
    })
    print("v2 planned:", {k:v["balance"]["episodes"] for k,v in splits.items()},
          "formal pair co-occurrences:", set(splits["test"]["balance"]["cooccurrence"].values()))


def balanced_schedule():
    config = json.loads((ROOT / "configs/wordwolf-candidate-balanced.json").read_text())
    baseline = OUT / "test-schedule.json"
    manifest = json.loads((OUT / "bank-manifest.json").read_text())
    assert original.sha256(baseline.read_bytes()).hexdigest() == manifest["files"][baseline.name]
    pairs = [episode["word_pair"] for episode in json.loads(baseline.read_text())["episodes"]]
    schedule = plan("test",pairs,balanced_seed=config["schedule_seed"])
    folder = ROOT / ".tools" / config["version"]
    folder.mkdir(parents=True,exist_ok=True)
    original.save(folder / "schedule.json",schedule)
    print("Balanced schedule:",dict(schedule["balance"]["undercover_by_player"]))


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["--balanced"]:
        balanced_schedule()
    else:
        main()
