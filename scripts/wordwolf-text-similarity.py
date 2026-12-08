"""Run the frozen Word Wolf first-stage benchmark using only cosine similarity."""

import argparse
import hashlib
import json
from itertools import combinations
from pathlib import Path
from statistics import NormalDist

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


ENCODER = "sentence-transformers/all-MiniLM-L6-v2"
REVISION = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
MODEL_HASHES = {
    "encoder.onnx": "4278337fd0ff3c68bfb6291042cad8ab363e1d9fbc43dcb499fe91c871902474",
    "tokenizer.json": "be50c3628f2bf5bb5e3a7f17b1f74611b2561a3a27eeab05e5aa30f411572037",
}
VERSIONS = {"descriptive": "candidate-balanced-v1", "associative": "associative-formal-v1"}
DATA = Path(__file__).resolve().parent.parent / "public/data/wordwolf"
VERSION = "text-similarity-v1"
STRONG_SOURCE = "wordwolf-associative-strong-reference-v1"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def checked(folder, name):
    manifest = json.loads((folder / "release.json").read_text())
    path = folder / name
    assert digest(path) == manifest["files"][name], f"Manifest mismatch for {path}"
    return json.loads(path.read_text())


def observations(episode):
    view = episode["target_observation"]
    assert [clue["player"] for clue in view["descriptions"]] == list("ABC")
    return [clue["description"] for clue in view["descriptions"]] + [view["private_word"]]


def encode(texts, directory):
    for name, expected in MODEL_HASHES.items():
        assert digest(directory / name) == expected, f"Wrong version of {name}"
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(directory / "encoder.onnx"), options, providers=["CPUExecutionProvider"])
    tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
    tokenizer.enable_padding()
    tokenizer.enable_truncation(max_length=256)
    representations = {}
    for start in range(0, len(texts), 96):
        batch = texts[start:start + 96]
        tokens = tokenizer.encode_batch(batch)
        inputs = {
            "input_ids": np.asarray([token.ids for token in tokens], dtype=np.int64),
            "token_type_ids": np.asarray([token.type_ids for token in tokens], dtype=np.int64),
            "attention_mask": np.asarray([token.attention_mask for token in tokens], dtype=np.int64),
        }
        output = session.run(None, inputs)[0]
        mask = inputs["attention_mask"][:, :, None]
        pooled = (output * mask).sum(axis=1) / mask.sum(axis=1)
        embeddings = pooled / np.linalg.norm(pooled, axis=1, keepdims=True)
        representations.update(zip(batch, embeddings, strict=True))
    return representations


def judge(observation, embeddings):
    vectors = np.vstack([embeddings[text] for text in observation])
    similarity = vectors @ vectors.T
    groups = [[j for j in range(4) if j != i] for i in range(4)]
    cohesion = [sum(similarity[i, j] for i, j in combinations(group, 2)) for group in groups]
    return "ABCD"[int(np.argmax(cohesion))]


def score(rows):
    positives = [row for row in rows if row["ground_truth"] == 1]
    negatives = [row for row in rows if row["ground_truth"] == 0]
    hits = sum(row["initial_answer"] == 1 for row in positives)
    rejections = sum(row["initial_answer"] == 0 for row in negatives)
    false_alarms = len(negatives) - rejections
    quantile = NormalDist().inv_cdf
    dprime = quantile((hits + .5) / (len(positives) + 1)) - quantile((false_alarms + .5) / (len(negatives) + 1))
    return {
        "n": len(rows), "correct": hits + rejections, "accuracy": (hits + rejections) / len(rows),
        "positives": len(positives), "hits": hits, "correct_rejections": rejections, "dprime": dprime,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--strong", action="store_true", help="score only the strong-reference games")
    args = parser.parse_args()
    version = "text-similarity-strong-v1" if args.strong else VERSION
    sources = {"strong": STRONG_SOURCE} if args.strong else VERSIONS
    folders = {arm: DATA / source for arm, source in sources.items()}
    assignments = checked(DATA / VERSIONS["associative"], "manifest.json")["assignments"]
    if args.strong:
        plan = checked(folders["strong"], "plan.json")["assignments"]
        assert [{k: row[k] for k in assignments[0]} for row in plan] == assignments
    else:
        assert assignments == checked(folders["descriptive"], "manifest.json")["assignments"]
    assert len(assignments) == 600 and sum(row["ground_truth"] for row in assignments) == 300
    games = {arm: {ep["episode_id"]: ep for ep in checked(folder, "episodes.json")}
             for arm, folder in folders.items()}
    inputs = list(dict.fromkeys(text for episodes in games.values()
                                for episode in episodes.values() for text in observations(episode)))
    embeddings = encode(inputs, args.model_dir)
    predictions = {}
    for arm, episodes in games.items():
        rows = []
        for assignment in assignments:
            episode = episodes[assignment["episode_id"]]
            candidate = assignment["candidate_player"]
            assert assignment["ground_truth"] == int(candidate == episode["undercover_player"])
            guess = judge(observations(episode), embeddings)
            rows.append({"episode_id": assignment["episode_id"], "candidate_player": candidate,
                         "ground_truth": assignment["ground_truth"], "predicted_undercover": guess,
                         "initial_answer": int(candidate == guess)})
        predictions[arm] = rows
    report = {
        "version": version, "model": ENCODER, "model_revision": REVISION,
        "weights": "onnx/model_qint8_arm64.onnx", "model_hashes": MODEL_HASHES,
        "task": "identity_judgment_only", "method": "maximum total cosine similarity among the three predicted civilians",
        "source_versions": sources,
        "input_checksums": {arm: json.loads((folder / "release.json").read_text())["files"]
                            for arm, folder in folders.items()},
        "metrics": {arm: score(rows) for arm, rows in predictions.items()},
    }
    args.output.mkdir(parents=True, exist_ok=True)
    for name, data in [("report.json", report), ("predictions.json", predictions)]:
        (args.output / name).write_text(json.dumps(data, indent=2) + "\n")
    files = {name: digest(args.output / name) for name in ("report.json", "predictions.json")}
    (args.output / "release.json").write_text(json.dumps({"version": version, "files": files}, indent=2) + "\n")
    print(json.dumps(report["metrics"]))


if __name__ == "__main__":
    main()
