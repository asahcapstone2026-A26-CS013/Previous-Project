"""Train on the team split, select by grouped CV, and compare the frozen pipeline on two test sets."""
import argparse
import csv
from pathlib import Path

import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, f1_score, precision_score, recall_score
from sklearn.model_selection import GridSearchCV, StratifiedGroupKFold
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.preprocessing import FunctionTransformer

from app.intent.classifier import IntentClassifier
from app.intent.complaint_guard import ComplaintGuard
from app.intent.features import add_domain_cues
from app.intent.preprocess import normalize_text
from scripts.train_intent import LABELS, ROOT, load_split

F1_TARGET = 0.80


def complaint_recall(y, pred):
    return recall_score(y, pred, labels=["keluhan"], average="macro", zero_division=0)


def check_disjoint(train, holdout):
    train_groups = {r["group"] for r in train}
    assert None not in train_groups and "" not in train_groups
    assert not train_groups & {r["group"] for r in holdout}
    assert not {r["text"] for r in train} & {r["text"] for r in holdout}


def score(name, classifier, rows):
    y = [r["intent"] for r in rows]
    pred = [classifier.predict(r["raw"]).intent for r in rows]
    f1 = f1_score(y, pred, labels=LABELS, average="macro", zero_division=0)
    recall = complaint_recall(y, pred)
    precision = precision_score(y, pred, labels=["keluhan"], average="macro", zero_division=0)
    print(f"{name}: F1={f1:.4f} recall keluhan={recall:.4f} presisi keluhan={precision:.4f}")
    print(classification_report(y, pred, labels=LABELS, digits=4, zero_division=0))
    return f1, recall


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--baseline", type=Path, required=True)
    cli.add_argument("--candidate-out", type=Path, help="Write the candidate outside the runtime path for review.")
    args = cli.parse_args()
    if not args.baseline.is_file():
        cli.error("--baseline must be an existing versioned model")
    if args.candidate_out and args.candidate_out.exists():
        cli.error("--candidate-out must be a new file")

    train, _ = load_split(ROOT / "data/intent_train.csv")
    with (ROOT / "data/intent_supplement.tsv").open(encoding="utf-8", newline="") as handle:
        extra = [{"intent": label, "raw": raw, "text": normalize_text(raw), "group": f"supplement-{i}"}
                 for i, (label, raw) in enumerate(csv.reader(handle, delimiter="\t"))]
    earlier = {r["text"] for r in train}
    for row in extra:
        if row["text"] in earlier:
            raise ValueError("Duplicate supplemental training row")
        earlier.add(row["text"])
    train.extend(extra)
    features = FeatureUnion([
        ("word", TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)),
        ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True)),
    ])
    pipeline = Pipeline([
        ("cues", FunctionTransformer(add_domain_cues)),
        ("features", features),
        ("clf", LogisticRegression(max_iter=2000, random_state=42)),
    ])
    grid = GridSearchCV(
        pipeline,
        {
            "clf__C": [0.5, 2, 8],
            "clf__class_weight": [None, "balanced"],
            "features__transformer_weights": [{"word": w, "char": 1} for w in (0.5, 1, 2)],
        },
        scoring="f1_macro",
        cv=StratifiedGroupKFold(4, shuffle=True, random_state=42),
        refit=False,
        error_score="raise",
    )
    non_complaints = [r for r in train if r["intent"] != "keluhan"]
    x, y, groups = ([r[k] for r in non_complaints] for k in ("text", "intent", "group"))
    grid.fit(x, y, groups=groups)
    metrics = grid.cv_results_
    idx = metrics["mean_test_score"].argmax()
    print(f"CV selection: {metrics['params'][idx]}")
    print(f"CV F1={metrics['mean_test_score'][idx]:.4f} (empat intent nonkeluhan)")
    pipeline.set_params(**metrics["params"][idx]).fit(x, y)
    baseline = IntentClassifier(args.baseline)
    candidate = IntentClassifier(args.baseline)
    candidate.pipeline = ComplaintGuard(pipeline, baseline.pipeline)

    holdout, _ = load_split(ROOT / "data/intent_test.csv")
    check_disjoint(train, holdout)
    tests = [("holdout tim", holdout)]
    seen = train + holdout
    for name in ("intent_challenge", "intent_boundary"):
        with (ROOT / f"evaluation/{name}.tsv").open(encoding="utf-8", newline="") as handle:
            rows = [{"intent": label, "raw": raw, "text": normalize_text(raw), "group": name}
                    for label, raw in csv.reader(handle, delimiter="\t")]
        check_disjoint(seen, rows)
        seen.extend(rows)
        tests.append((name, rows))
    result = []
    for split, rows in tests:
        print(f"\n{split} (n={len(rows)})")
        old_f1, old_recall = score("baseline", baseline, rows)
        new_f1, new_recall = score("kandidat", candidate, rows)
        result.append(new_f1 >= max(old_f1, F1_TARGET) and new_recall >= old_recall)
    print(f"Lulus target dan tanpa penurunan recall pada seluruh set: {all(result)}")
    if args.candidate_out:
        joblib.dump(candidate.pipeline, args.candidate_out)


if __name__ == "__main__":
    main()
