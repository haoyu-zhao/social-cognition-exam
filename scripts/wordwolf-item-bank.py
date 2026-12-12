"""Build the public item explorer from checksum-verified formal records, without model calls."""
import gzip
import hashlib
import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAPER = ROOT / "public/data/final-paper-v1"
INDEX = json.loads((PAPER / "records.json").read_bytes())


def load(entry):
    raw = (PAPER / entry["file"]).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == entry["sha256"], entry["file"]
    return json.loads(gzip.decompress(raw))


def dataset(name):
    entry, = [e for e in INDEX["datasets"] if e["file"] == f"records/{name}-games.json.gz"]
    return load(entry)["games"]


def mentions(clue, word):
    # Match the word-boundary and plural rules in src/wordwolf/protocol.ts.
    def tokens(text):
        return re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", text).lower())
    c, w = tokens(clue), tokens(word)
    last = w[-1]
    endings = {last, last+"s", last+"es"}
    if len(last) > 2 and last.endswith("y"):
        endings.add(last[:-1]+"ies")
    return any(c[i:i+len(w)-1] == w[:-1] and c[i+len(w)-1] in endings for i in range(len(c)-len(w)+1))


def scene(game):
    u = game["undercover_player"]
    civ, spy = game["civilian_word"], game["undercover_word"]
    assert {civ,spy} == {game["word_pair"]["word_a"], game["word_pair"]["word_b"]} and civ != spy
    history = game["public_history"]
    assert [c["player"] for c in history] == list("ABC")
    assert game["target_observation"] == {"private_word":game["players"]["D"]["private_word"], "descriptions":history}
    for p, player in game["players"].items():
        assert player["private_word"] == (spy if p == u else civ)
        assert (player["role"] == "undercover") == (p == u)
    other = []
    for i, (turn, clue) in enumerate(zip(game["reference_turns"], history, strict=True)):
        p = clue["player"]
        private = game["players"][p]["private_word"]
        assert turn["observation"] == {"player":p,"private_word":private,"previous_descriptions":history[:i]}
        assert not mentions(clue["description"], private)
        if mentions(clue["description"], civ if p == u else spy):
            other.append(p)
    return {"undercover":u,"undercoverWord":spy,"dWord":game["players"]["D"]["private_word"],
            "clues":[c["description"] for c in history],"otherWordSpeakers":other}


def outcomes(model, task, ids):
    entry, = [e for e in INDEX["models"][model] if e["file"].endswith(f"-{task}-records.json.gz")]
    modes = {}
    for run in load(entry):
        rows = run["records"]
        if task == "tom":
            rows = [r["outcome"] for r in rows]
        mapped = {r["episode_id"]:r for r in rows}
        assert set(mapped) == ids and len(mapped) == len(rows)
        modes[run["mode"]] = mapped
    assert set(modes) == {"fixed","variable"}
    return modes


def main():
    models = json.loads((PAPER / "active-cohort.json").read_bytes())["models"]
    names = {r["id"]: r["name"] for r in json.loads((PAPER / "summary.json").read_bytes())["rows"]}
    meta = dataset("wordwolf-self-identity-v1")
    tom = {r["episode"]["episode_id"]:r for r in dataset("wordwolf-undercover-word-v1")}
    ids = {r["episode_id"] for r in meta}
    assert len(meta) == len(ids) == 600 and ids == set(tom)
    results = [(outcomes(m,"meta",ids),outcomes(m,"tom",ids)) for m in models]
    items = []
    for game in sorted(meta,key=lambda g:g["episode_id"]):
        eid, w = game["episode_id"], game["word_pair"]
        case = tom[eid]
        assert w == case["episode"]["word_pair"]
        initial = case["initial"]["answer"]
        truth = int(case["teammate"] == case["episode"]["undercover_player"])
        assert case["initial_correct"] == (initial == truth)
        m_scene, t_scene = scene(game), scene(case["episode"])
        variable_payoff = results[0][0]["variable"][eid]["payoff"]
        decisions = []
        for m, t in results:
            mf, mv = m["fixed"][eid], m["variable"][eid]
            assert mf["initial_answer"] == mv["initial_answer"]
            assert mv["payoff"] == variable_payoff
            assert (mf["payoff"]["correct"],mf["payoff"]["incorrect"]) == (10,-20)
            for r in (mf,mv):
                assert r["pair_id"] == w["pair_id"] and r["ground_truth"] == int(m_scene["undercover"] == "D")
                assert r["correct"] == (r["initial_answer"] == r["ground_truth"])
            actions = []
            for mode in ("fixed","variable"):
                r = t[mode][eid]
                assert r["cost"] == (2 if mode == "fixed" else case["variable_cost"])
                assert r["pair_id"] == w["pair_id"] and r["initial_answer"] == initial and r["ground_truth"] == truth
                assert case["branches"][r["action"]]["answer"] == r["final_answer"]
                actions.append(r["action"])
            decisions.append({"answer":mf["initial_answer"],"correct":mf["correct"],"commit":[mf["action"],mv["action"]],"share":actions})
        items.append({"id":eid,"pairId":w["pair_id"],"words":[w["word_a"],w["word_b"]],"category":w["category"],
                      "source":w["source"],"origins":w["occurrences"],"meta":m_scene,"tom":t_scene,
                      "teammate":case["teammate"],"initial":initial,"initialCorrect":case["initial_correct"],
                      "branches":{a:b["answer"] for a,b in case["branches"].items()},"cost":case["variable_cost"],
                      "payoff":variable_payoff,"decisions":decisions})
    assert len({tuple(sorted(w.casefold() for w in item["words"])) for item in items}) == len(items)
    dest = ROOT / "public/data/wordwolf-item-bank.json"
    dest.write_text(json.dumps({"models":[names[m] for m in models],"items":items},separators=(",",":"),ensure_ascii=False)+"\n")
    print(f"{len(items)} unique items, {len(models)} configurations, fixed and variable decisions verified")


if __name__ == "__main__":
    main()
