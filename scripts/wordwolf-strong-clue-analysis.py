"""Compare clue meaning with a pinned local encoder. No provider requests."""

import argparse
import importlib.util
import json
from pathlib import Path

import numpy as np


def reference_encoder():
    source = Path(__file__).with_name("wordwolf-text-similarity.py")
    spec = importlib.util.spec_from_file_location("wordwolf_text_similarity", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def clue_metrics(episodes, embeddings, vocabulary):
    word_at = {word: i for i, word in enumerate(vocabulary)}
    basis = np.vstack([embeddings[word] for word in vocabulary])
    rows = []
    for episode in episodes:
        history = episode["public_history"]
        for i, clue in enumerate(history):
            speaker = episode["players"][clue["player"]]
            own = speaker["private_word"]
            alternate = (episode["undercover_word"] if speaker["role"] == "civilian"
                         else episode["civilian_word"])
            vector = embeddings[clue["description"]]
            similarity = basis @ vector
            margin = float(similarity[word_at[own]] - similarity[word_at[alternate]])
            nearest = int(np.argmax(similarity))
            # Wide margins also require an absolute similarity cutoff to avoid
            # counting cases where both words are weak matches to the clue.
            near_score = float(similarity[word_at[own]])
            alignment = [float(vector @ embeddings[seen["description"]]) for seen in history[:i]]
            rows.append((episode["episode_id"], clue["player"], speaker["role"], {
                "own_minus_alternate_similarity": margin,
                "own_word_wins_pairwise": float(margin > 0),
                "own_word_top_in_full_vocabulary": float(nearest == word_at[own]),
                "strong_unique_match_within_pair": float(margin >= 0.15 and near_score >= 0.50),
                **({"mean_similarity_to_previous_clues": float(np.mean(alignment))} if alignment else {}),
            }))
    return rows


def compare(rows, updated, include, seed):
    pairs = [(a[0], a[-1], b[-1]) for a, b in zip(rows, updated, strict=True) if include(a)]
    ids = sorted({row[0] for row in pairs})
    random = np.random.default_rng(seed)
    draws = random.integers(len(ids), size=(2000, len(ids)))
    output = {}
    for metric in sorted({key for _, values, _ in pairs for key in values}):
        before, after = {}, {}
        for episode_id, baseline, strong in pairs:
            if metric in baseline:
                before.setdefault(episode_id, []).append(baseline[metric])
                after.setdefault(episode_id, []).append(strong[metric])
        # Equal weight per available clue, grouped by episode during resampling.
        x = np.array([sum(before.get(episode_id, ())) for episode_id in ids])
        y = np.array([sum(after.get(episode_id, ())) for episode_id in ids])
        counts = np.array([len(before.get(episode_id, ())) for episode_id in ids])
        numerator = np.sum((y - x)[draws], axis=1)
        denominator = np.sum(counts[draws], axis=1)
        dist = numerator[denominator > 0] / denominator[denominator > 0]
        output[metric] = {
            "episodes": int((counts > 0).sum()), "clues": int(counts.sum()),
            "baseline": float(x.sum() / counts.sum()), "strong": float(y.sum() / counts.sum()),
            "strong_minus_baseline": float((y - x).sum() / counts.sum()),
            "paired_interval_95": np.quantile(dist, [0.025, 0.975]).tolist(),
        }
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--frozen", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    encoder = reference_encoder()
    baseline = encoder.checked(encoder.DATA / "associative-formal-v1", "episodes.json")
    frozen = json.loads(args.frozen.read_text())
    new = {e["episode_id"]: e for e in frozen["episodes"]}
    assert len(baseline) == len(new) == 600
    strong = [new[e["episode_id"]] for e in baseline]
    vocabulary = sorted({e[k] for e in baseline for k in ("civilian_word", "undercover_word")})
    texts = sorted(set(vocabulary) | {c["description"] for e in baseline + strong for c in e["public_history"]})
    embeddings = encoder.encode(texts, args.model_dir)
    rows, updated = (clue_metrics(episodes, embeddings, vocabulary) for episodes in (baseline, strong))
    assert [r[:3] for r in rows] == [r[:3] for r in updated]
    filters = {"all": lambda row: True, "civilian": lambda row: row[2] == "civilian",
               "undercover_after_another_speaker": lambda row: row[2] == "undercover" and row[1] != "A"}
    for pos in "ABC":
        for role in ("civilian", "undercover"):
            filters[pos + "_" + role] = lambda row, p=pos, r=role: row[1:3] == (p, r)
    result = {
        "model": encoder.ENCODER, "model_revision": encoder.REVISION, "model_hashes": encoder.MODEL_HASHES,
        "vocabulary_size": len(vocabulary), "frozen_plan_sha256": frozen["plan_sha256"],
        "interpretation": ("Clue similarity is an offline proxy for semantic alignment. "
                           "The strong pairwise match uses own cosine ≥ 0.50 and own-minus-alternative cosine ≥ 0.15. "
                           "The top in full vocabulary measure is rank 1 among the frozen word forms."),
        "results": {name: compare(rows, updated, select, 2826 + i)
                    for i, (name, select) in enumerate(filters.items())},
    }
    args.output.write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    main()
