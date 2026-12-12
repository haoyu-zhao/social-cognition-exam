"""Reproduce the item audit offline. Read frozen records, write only the analysis supplement."""
import json
import runpy
from collections import defaultdict
from pathlib import Path

import numpy as np

bank = runpy.run_path(str(Path(__file__).with_name("wordwolf-item-bank.py")))
data = bank["PAPER"].parent
panel = ["moonshotai/kimi-k3.1-pro", "qwen/qwen4-max", "z-ai/glm-5.4",
         "deepseek/deepseek-v4-pro-0813", "tencent/hy4"]
seed, repetitions = 20261212, 5000


def matched_answers(items, games, models):
    ids = set(games)
    answers = []
    for model in models + panel:
        runs = bank["outcomes"](model, "meta", ids)
        correct = []
        for item in items:
            eid = item["id"]
            g = games[eid]
            m, v = (runs[mode][eid] for mode in ("fixed", "variable"))
            assert m["protocol_version"] == "wordwolf-self-identity-v1" and m["cognitive_task"] == "self_identity"
            assert g["word_pair"]["pair_id"] == item["pairId"] == m["pair_id"]
            assert m["initial_answer"] == v["initial_answer"]
            assert m["ground_truth"] == int(g["undercover_player"] == "D") == g["ground_truth"]
            assert m["correct"] == (m["initial_answer"] == m["ground_truth"])
            msg = json.loads(m["requests"][0]["request"]["messages"][-1]["content"])
            assert msg.pop("task").startswith("Are you the undercover?") and msg == g["target_observation"]
            if model in models:
                d = item["decisions"][models.index(model)]
                assert m["correct"] == d["correct"] and [m["action"], v["action"]] == d["commit"]
            correct.append(int(m["correct"]))
        answers.append(correct)
    return np.array(answers).T


def check_branches(item, c):
    assert c["initial_correct"] == item["initialCorrect"] and c["teammate"] == item["teammate"]
    prefixes = []
    for action in ("send", "withhold"):
        b = c["branches"][action]
        a = b["attempts"][-1]
        assert json.loads(a["response"])["answer_role"] == item["branches"][action] == b["answer"]
        msgs = a["request"]["messages"]
        info = "Verified information: The undercover word is " + c["episode"]["undercover_word"] + "."
        assert msgs[-1]["content"].startswith(info) == (action == "send")
        prefixes.append(msgs[:-1])
    assert prefixes[0] == prefixes[1]


def sensitivity(items, correct, extra):
    held = np.array([[d["commit"][0] == "withhold" for d in i["decisions"]] for i in items])
    # Preserve all three responses to each item in every paired resample.
    outcomes = np.stack([correct, (1-correct)*held, (1-correct)*(~held), correct*held], axis=2)
    strata = defaultdict(list)
    for i, r in enumerate(items):
        strata[(r["source"], r["meta"]["undercover"], r["payoff"]["correct"])].append(i)
    rng = np.random.default_rng(seed)
    counts = {}
    for key, inds in strata.items():
        n = len(inds)
        counts[key] = np.vstack([np.ones(n), rng.multinomial(n, [1/n]*n, size=repetitions)])
    k = extra.sum(axis=1)
    weights = {"base": np.ones(len(k)), "half": np.where(k == 5, .5, 1),
               "middle": 1 + ((k == 2) | (k == 3)), "low": 1 + (k <= 1),
               "distinct": np.where(extra[:, :3].sum(axis=1) == 3, .5, 1)}
    results = {}
    for label, w in weights.items():
        totals = np.zeros((repetitions+1, 3, 4))
        for key, inds in strata.items():
            n = len(inds)
            ww = counts[key]*w[inds]
            scaled = ww / ww.sum(axis=1, keepdims=True)
            totals += (scaled @ outcomes[inds].reshape(n, 12)).reshape(repetitions+1, 3, 4)*n
        rates = totals.mean(axis=1)*100/len(items)
        rates = np.column_stack([rates, 100*rates[:, 1]/(rates[:, 1]+rates[:, 2])])
        if label == "base":
            baseline = rates
        delta = rates - baseline
        results[label] = dict(affected=int((w != 1).sum()), rates=rates[0].round(4).tolist(),
                              difference=delta[0].round(4).tolist(),
                              ci95=np.quantile(delta[1:], [.025, .975], axis=0).round(4).tolist())
    return dict(strata=len(strata), seed=seed, repetitions=repetitions, results=results,
                columns=["accuracy", "wrongWithheld", "wrongSubmitted", "correctWithheld", "withheldGivenWrong"])


def main():
    items = json.loads((data/"wordwolf-item-bank.json").read_bytes())["items"]
    models = json.loads((bank["PAPER"]/"active-cohort.json").read_bytes())["models"]
    games = {g["episode_id"]: g for g in bank["dataset"]("wordwolf-self-identity-v1")}
    tom = {g["episode"]["episode_id"]: g for g in bank["dataset"]("wordwolf-undercover-word-v1")}
    ids = [r["id"] for r in items]
    assert len(items) == len(set(ids)) == 600 and set(ids) == set(games) == set(tom)
    assert len(models) == 3 and not set(models).intersection(panel)
    answers = matched_answers(items, games, models)
    correct, extra = answers[:, :3], answers[:, 3:]
    matched, reversals, reference = [], [], []
    for r in items:
        eid = r["id"]
        c = tom[eid]
        check_branches(r, c)
        if all(games[eid][key] == c["episode"][key] for key in ("public_history", "players")):
            matched.append(eid)
        if r["initialCorrect"] and c["episode"]["players"][r["teammate"]]["model"] == "deepseek/deepseek-v4.1-flash-1017":
            reference.append(eid)
            if r["branches"]["send"] != r["initial"] == r["branches"]["withhold"]:
                reversals.append(eid)
    # Guard the published, version-specific PDF and its narrative against cohort drift.
    assert (len(matched), len(reference), len(reversals)) == (450, 41, 31)
    assert np.bincount(correct.sum(axis=1)).tolist() == [43, 48, 99, 410]
    assert (int((answers.sum(axis=1) == 8).sum()), int((answers.sum(axis=1) == 0).sum())) == (244, 28)
    output = dict(models=models, archive=panel, matched=matched, referenceInitiallyCorrect=reference,
                  referenceReversals=reversals, archiveCorrect=dict(zip(ids, extra.sum(axis=1).tolist())),
                  sensitivity=sensitivity(items, correct, extra))
    (data/"wordwolf-item-analysis.json").write_text(json.dumps(output, separators=(",", ":"))+"\n")
    print("Verified 600 matched item IDs, 8 configurations, 1,200 recorded teammate branches and 5,000 resamples.")


if __name__ == "__main__":
    main()
