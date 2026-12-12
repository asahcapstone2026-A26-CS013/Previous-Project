"""Pelatihan, perbandingan, dan evaluasi model klasifikasi 5 intent KM. Karya Lestari (v2).

Perbedaan dari versi bootstrap:
- Memakai pembagian train/test dari tim Data Science (intent_train.csv dan intent_test.csv),
  tidak membagi ulang 80/20.
- GridSearch dan cross-validation hanya memakai data train. Bila CSV punya kolom
  template_*, cross-validation memakai StratifiedGroupKFold agar template yang sama
  tidak muncul di lipatan latih dan validasi sekaligus.
- Model dipilih berdasarkan skor cross-validation, bukan skor test. Test dipakai sekali
  untuk pelaporan.
- Baseline kata kunci (porting dari KeywordIntentClassifier di server/assistant) ikut
  dibandingkan dengan metrik yang sama.
- Menghasilkan laporan per kelas, confusion matrix, F1 per jenis noise, interval
  bootstrap, dan daftar kesalahan untuk error analysis.
"""

from __future__ import annotations

import argparse
import csv
import shutil
import sys
from collections import Counter
from pathlib import Path

import joblib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.model_selection import GridSearchCV, StratifiedGroupKFold, StratifiedKFold
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.intent.preprocess import normalize_text  # noqa: E402

LABELS = ["produk_harga", "jadwal_lokasi", "antrean_pemesanan", "keluhan", "luar_konteks"]
SEED = 42

# Salinan aturan KeywordIntentClassifier (assistant.tsx). Urutan aturan menentukan hasil.
KEYWORD_RULES: list[tuple[str, list[str]]] = [
    ("keluhan", ["keluh", "kecewa", "komplain", "complain", "lambat", "tidak puas", "rusak", "busuk", "tidak segar", "salah", "protes", "marah"]),
    ("antrean_pemesanan", ["antre", "antri", "nomor", "pesan", "order", "pre-order", "preorder", "cod", "transfer", "bayar", "beli", "booking"]),
    ("jadwal_lokasi", ["jadwal", "kapal", "tiba", "datang", "lokasi", "alamat", "dermaga", "peta", "maps", "rute", "kapan", "buka"]),
    ("produk_harga", ["harga", "stok", "stock", "ikan", "kg", "berapa", "jenis", "tersedia", "katalog", "murah", "segar"]),
]


def keyword_intent(message: str) -> str:
    lower = message.lower()
    for intent, words in KEYWORD_RULES:
        if any(word in lower for word in words):
            return intent
    return "luar_konteks"


# ---------------------------------------------------------------- data

def load_split(path: Path) -> tuple[list[dict], str | None]:
    rows: list[dict] = []
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        fields = reader.fieldnames or []
        group_col = next((f for f in fields if f.lower().startswith("template")), None)
        for row in reader:
            raw = (row.get("text") or "").strip()
            intent = (row.get("intent") or "").strip()
            if not raw or not intent:
                continue
            rows.append({
                "raw": raw,
                "text": normalize_text(raw),
                "intent": intent,
                "noise": (row.get("noise") or "").strip() or "-",
                "group": (row.get(group_col) or "").strip() if group_col else None,
            })
    return rows, group_col


def check_labels(rows: list[dict], name: str) -> None:
    unknown = sorted({r["intent"] for r in rows} - set(LABELS))
    if unknown:
        sys.exit(f"Label tidak dikenal di {name}: {unknown}. Harus salah satu dari {LABELS}.")


# ---------------------------------------------------------------- model

def make_features() -> FeatureUnion:
    return FeatureUnion([
        ("word", TfidfVectorizer(analyzer="word", sublinear_tf=True)),
        ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True)),
    ])


def candidates() -> list[tuple[str, Pipeline, dict]]:
    return [
        (
            "TF-IDF (Word+Char) + LogisticRegression (balanced)",
            Pipeline([
                ("features", make_features()),
                ("clf", LogisticRegression(max_iter=1000, class_weight="balanced", random_state=SEED)),
            ]),
            {"features__word__ngram_range": [(1, 1), (1, 2)], "clf__C": [1.0, 5.0, 10.0]},
        ),
        (
            "TF-IDF (Word+Char) + LinearSVC (balanced)",
            Pipeline([
                ("features", make_features()),
                ("clf", LinearSVC(class_weight="balanced", random_state=SEED)),
            ]),
            {"features__word__ngram_range": [(1, 1), (1, 2)], "clf__C": [0.5, 1.0, 2.0]},
        ),
    ]


# ---------------------------------------------------------------- evaluasi

def macro_f1(y_true: list[str], y_pred: list[str]) -> float:
    return float(f1_score(y_true, y_pred, labels=LABELS, average="macro", zero_division=0))


def bootstrap_ci(y_true: list[str], y_pred: list[str], n: int = 1000) -> tuple[float, float]:
    rng = np.random.default_rng(SEED)
    yt, yp = np.array(y_true), np.array(y_pred)
    scores = []
    for _ in range(n):
        idx = rng.integers(0, len(yt), len(yt))
        scores.append(macro_f1(list(yt[idx]), list(yp[idx])))
    return float(np.percentile(scores, 2.5)), float(np.percentile(scores, 97.5))


def per_noise(test_rows: list[dict], y_pred: list[str]) -> list[tuple[str, int, float, float]]:
    out = []
    for noise in sorted({r["noise"] for r in test_rows}):
        idx = [i for i, r in enumerate(test_rows) if r["noise"] == noise]
        yt = [test_rows[i]["intent"] for i in idx]
        yp = [y_pred[i] for i in idx]
        out.append((noise, len(idx), float(accuracy_score(yt, yp)), macro_f1(yt, yp)))
    return out


def md_confusion(y_true: list[str], y_pred: list[str]) -> str:
    cm = confusion_matrix(y_true, y_pred, labels=LABELS)
    lines = ["| asli \\ prediksi | " + " | ".join(LABELS) + " |", "|---|" + "---:|" * len(LABELS)]
    for label, row in zip(LABELS, cm):
        lines.append(f"| **{label}** | " + " | ".join(str(int(v)) for v in row) + " |")
    return "\n".join(lines)


# ---------------------------------------------------------------- main

def main() -> None:
    parser = argparse.ArgumentParser(description="Latih dan bandingkan model intent.")
    parser.add_argument("--train", type=Path, default=ROOT / "data" / "intent_train.csv")
    parser.add_argument("--test", type=Path, default=ROOT / "data" / "intent_test.csv")
    parser.add_argument("--out", type=Path, default=ROOT / "models" / "intent_classifier.joblib")
    parser.add_argument("--report-dir", type=Path, default=ROOT / "reports")
    parser.add_argument("--no-save", action="store_true", help="Jangan menimpa file model.")
    args = parser.parse_args()

    train_rows, group_col = load_split(args.train)
    test_rows, _ = load_split(args.test)
    check_labels(train_rows, "train")
    check_labels(test_rows, "test")

    print("Distribusi kelas (train / test):")
    ct, cs = Counter(r["intent"] for r in train_rows), Counter(r["intent"] for r in test_rows)
    for label in LABELS:
        print(f"  - {label}: {ct[label]} / {cs[label]}")
    print(f"Total: {len(train_rows)} train, {len(test_rows)} test")

    overlap = {r["text"] for r in train_rows} & {r["text"] for r in test_rows}
    if overlap:
        print(f"PERINGATAN: {len(overlap)} kalimat ternormalisasi sama di train dan test (kebocoran).")

    X_train = [r["text"] for r in train_rows]
    y_train = [r["intent"] for r in train_rows]
    X_test = [r["text"] for r in test_rows]
    y_test = [r["intent"] for r in test_rows]
    groups = [r["group"] for r in train_rows] if group_col else None

    if group_col:
        cv = StratifiedGroupKFold(n_splits=4, shuffle=True, random_state=SEED)
        print(f"Cross-validation: StratifiedGroupKFold (kelompok = kolom '{group_col}')")
    else:
        cv = StratifiedKFold(n_splits=4, shuffle=True, random_state=SEED)
        print("PERINGATAN: kolom template_* tidak ditemukan, memakai StratifiedKFold biasa.")

    # Baseline kata kunci pada teks mentah, sama seperti di Express.
    base_pred = [keyword_intent(r["raw"]) for r in test_rows]
    results = [{
        "name": "Baseline kata kunci (aturan lama di Express)",
        "cv": None,
        "acc": float(accuracy_score(y_test, base_pred)),
        "f1": macro_f1(y_test, base_pred),
        "params": "-",
        "model": None,
        "pred": base_pred,
    }]

    for name, pipe, grid in candidates():
        print(f"\nGridSearch: {name}")
        search = GridSearchCV(pipe, grid, scoring="f1_macro", cv=cv, n_jobs=1)
        search.fit(X_train, y_train, groups=groups)
        pred = list(search.best_estimator_.predict(X_test))
        results.append({
            "name": name,
            "cv": float(search.best_score_),
            "acc": float(accuracy_score(y_test, pred)),
            "f1": macro_f1(y_test, pred),
            "params": str(search.best_params_),
            "model": search.best_estimator_,
            "pred": pred,
        })

    table = ["| Model | CV F1 macro (train) | Accuracy (test) | F1 macro (test) | Parameter terbaik |",
             "|---|---:|---:|---:|---|"]
    for r in results:
        cv_txt = "-" if r["cv"] is None else f"{r['cv']:.4f}"
        table.append(f"| {r['name']} | {cv_txt} | {r['acc']:.4f} | {r['f1']:.4f} | `{r['params']}` |")
    print("\n" + "\n".join(table))

    # Pemilihan berdasarkan CV. Layanan butuh predict_proba untuk confidence dan scores.
    eligible = [r for r in results if r["model"] is not None and hasattr(r["model"], "predict_proba")]
    skipped = [r for r in results if r["model"] is not None and not hasattr(r["model"], "predict_proba")]
    if not eligible:
        sys.exit("Tidak ada model dengan predict_proba. Kontrak API butuh confidence dan scores.")
    best = max(eligible, key=lambda r: r["cv"])
    best_overall_cv = max((r for r in results if r["cv"] is not None), key=lambda r: r["cv"])
    print(f"\nModel terpilih (CV tertinggi di antara model dengan predict_proba): {best['name']}")
    for r in skipped:
        note = " dan CV-nya lebih tinggi" if r["cv"] > best["cv"] else ""
        print(f"Catatan: {r['name']} tidak menyediakan predict_proba{note}, sehingga tidak disimpan.")
    if best_overall_cv is not best and best_overall_cv in skipped:
        print("Tulis alasan ini di README bagian pemilihan model.")

    y_pred = best["pred"]
    lo, hi = bootstrap_ci(y_test, y_pred)
    print(f"\nF1 macro test: {best['f1']:.4f} (bootstrap 95%: {lo:.3f} - {hi:.3f}, n={len(y_test)})")
    report = classification_report(y_test, y_pred, labels=LABELS, digits=4, zero_division=0)
    print("\nClassification report (test):\n" + report)
    cm_md = md_confusion(y_test, y_pred)
    print("Confusion matrix (test):\n" + cm_md)

    noise_rows = per_noise(test_rows, y_pred)
    noise_md = ["| noise | n | accuracy | F1 macro |", "|---|---:|---:|---:|"]
    noise_md += [f"| {n} | {c} | {a:.4f} | {f:.4f} |" for n, c, a, f in noise_rows]
    print("\nPer jenis noise (test):\n" + "\n".join(noise_md))

    proba = best["model"].predict_proba(X_test)
    classes = list(best["model"].classes_)
    errors = []
    for i, (true, pred) in enumerate(zip(y_test, y_pred)):
        if true != pred:
            errors.append({
                "asli": true,
                "prediksi": pred,
                "keyakinan": round(float(proba[i][classes.index(pred)]), 3),
                "noise": test_rows[i]["noise"],
                "teks_asli": test_rows[i]["raw"],
                "teks_normalisasi": test_rows[i]["text"],
            })
    print(f"\nJumlah kesalahan: {len(errors)} dari {len(y_test)}")
    for e in errors[:15]:
        print(f"  [{e['asli']} -> {e['prediksi']}] ({e['keyakinan']}) {e['teks_asli']}")

    # Laporan ke file
    args.report_dir.mkdir(parents=True, exist_ok=True)
    with (args.report_dir / "intent_errors.csv").open("w", encoding="utf-8", newline="") as handle:
        fields = ["asli", "prediksi", "keyakinan", "noise", "teks_asli", "teks_normalisasi"]
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(errors)
    md = [
        "# Laporan evaluasi model intent", "",
        f"Data: {len(train_rows)} train, {len(test_rows)} test. Semua data bersumber dari data dummy berlabel.", "",
        "## Perbandingan model", "", *table, "",
        f"Model terpilih: **{best['name']}**. F1 macro test {best['f1']:.4f} "
        f"(bootstrap 95%: {lo:.3f} - {hi:.3f}).", "",
        "## Laporan per kelas", "", "```", report, "```", "",
        "## Confusion matrix", "", cm_md, "",
        "## Per jenis noise", "", *noise_md, "",
        "## Kesalahan", "", f"{len(errors)} dari {len(y_test)} (lihat intent_errors.csv).", "",
    ]
    (args.report_dir / "intent_eval.md").write_text("\n".join(md), encoding="utf-8")
    print(f"\nLaporan tersimpan di: {args.report_dir}")

    if args.no_save:
        print("--no-save aktif: model tidak disimpan.")
        return
    args.out.parent.mkdir(parents=True, exist_ok=True)
    if args.out.exists():
        backup = args.out.with_name(args.out.stem + ".prev.joblib")
        shutil.copy2(args.out, backup)
        print(f"Model lama dicadangkan ke: {backup}")
    joblib.dump(best["model"], args.out)
    print(f"Model tersimpan ke: {args.out}")


if __name__ == "__main__":
    main()