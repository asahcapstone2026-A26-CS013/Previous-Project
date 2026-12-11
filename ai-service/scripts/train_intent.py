"""Training & perbandingan model klasifikasi 5 intent KM. Karya Lestari."""

import argparse
import csv
from collections import Counter
from pathlib import Path
import sys
import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import GridSearchCV, StratifiedKFold, train_test_split
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.intent.preprocess import normalize_text  # noqa: E402


def load_dataset(csv_path: Path) -> tuple[list[str], list[str]]:
    texts: list[str] = []
    labels: list[str] = []
    with csv_path.open("r", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            raw = (row.get("text") or "").strip()
            intent = (row.get("intent") or "").strip()
            if raw and intent:
                texts.append(normalize_text(raw))
                labels.append(intent)
    return texts, labels


def main() -> None:
    parser = argparse.ArgumentParser(description="Train and compare intent classification models.")
    parser.add_argument("--data", type=Path, default=ROOT / "data" / "intent_bootstrap.csv")
    parser.add_argument("--out", type=Path, default=ROOT / "models" / "intent_classifier.joblib")
    args = parser.parse_args()

    texts, labels = load_dataset(args.data)
    counts = Counter(labels)
    print("Distribusi kelas dataset:")
    for intent, count in sorted(counts.items()):
        print(f"  - {intent}: {count}")

    X_train, X_test, y_train, y_test = train_test_split(
        texts, labels, test_size=0.2, random_state=42, stratify=labels
    )

    def make_features() -> FeatureUnion:
        return FeatureUnion([
            ("word", TfidfVectorizer(analyzer="word", sublinear_tf=True)),
            ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True)),
        ])

    cv = StratifiedKFold(n_splits=4, shuffle=True, random_state=42)
    candidates = [
        (
            "TF-IDF (Word+Char) + LogisticRegression (balanced)",
            Pipeline([
                ("features", make_features()),
                ("clf", LogisticRegression(max_iter=1000, class_weight="balanced", random_state=42)),
            ]),
            {"features__word__ngram_range": [(1, 1), (1, 2)], "clf__C": [1.0, 5.0, 10.0]},
        ),
        (
            "TF-IDF (Word+Char) + LinearSVC (balanced)",
            Pipeline([
                ("features", make_features()),
                ("clf", LinearSVC(class_weight="balanced", random_state=42)),
            ]),
            {"features__word__ngram_range": [(1, 1), (1, 2)], "clf__C": [0.5, 1.0, 2.0]},
        ),
    ]

    best_name = ""
    best_model = None
    best_f1 = -1.0
    rows: list[tuple[str, float, float, dict]] = []

    for name, pipe, grid in candidates:
        search = GridSearchCV(pipe, grid, scoring="f1_macro", cv=cv, n_jobs=1)
        search.fit(X_train, y_train)
        preds = search.best_estimator_.predict(X_test)
        acc = float(accuracy_score(y_test, preds))
        f1 = float(f1_score(y_test, preds, average="macro"))
        rows.append((name, acc, f1, search.best_params_))
        if f1 > best_f1:
            best_f1 = f1
            best_name = name
            best_model = search.best_estimator_

    print("\n| Model | Accuracy | F1-Score Macro | Best Params |")
    print("|---|---:|---:|---|")
    for name, acc, f1, params in rows:
        print(f"| {name} | {acc:.4f} | {f1:.4f} | `{params}` |")

    assert best_model is not None
    print(f"\nModel terbaik: {best_name} (F1-macro={best_f1:.4f})")
    print("\nClassification report pada data uji:")
    print(classification_report(y_test, best_model.predict(X_test), digits=4))

    args.out.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(best_model, args.out)
    print(f"Model tersimpan ke: {args.out}")


if __name__ == "__main__":
    main()
