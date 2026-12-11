from dataclasses import dataclass
from pathlib import Path
import joblib
import numpy as np
from app.intent.preprocess import normalize_text
from app.schemas import IntentName

ALL_INTENTS: tuple[IntentName, ...] = (
    "produk_harga",
    "jadwal_lokasi",
    "antrean_pemesanan",
    "keluhan",
    "luar_konteks",
)

FALLBACK_RULES: list[tuple[IntentName, tuple[str, ...]]] = [
    ("keluhan", ("keluh", "kecewa", "komplain", "complain", "lambat", "tidak puas", "rusak", "busuk", "tidak segar", "salah", "protes", "marah", "hancur", "kurang")),
    ("antrean_pemesanan", ("antre", "nomor", "pesan", "order", "preorder", "cod", "transfer", "bayar", "beli", "booking", "checkout", "ongkir", "rekening")),
    ("jadwal_lokasi", ("jadwal", "kapal", "tiba", "datang", "lokasi", "alamat", "dermaga", "peta", "maps", "rute", "kapan", "buka", "sibolga", "berlayar")),
    ("produk_harga", ("harga", "stok", "stock", "ikan", "kg", "kilo", "berapa", "jenis", "tersedia", "katalog", "murah", "segar", "tongkol", "cakalang", "tenggiri", "bawal", "layang", "kembung", "selar")),
]


@dataclass
class IntentPrediction:
    intent: IntentName
    confidence: float
    normalized_text: str
    scores: dict[str, float]


def _softmax(values: np.ndarray) -> np.ndarray:
    shifted = values - np.max(values)
    exp = np.exp(shifted)
    return exp / np.sum(exp)


class IntentClassifier:
    def __init__(self, model_path: Path) -> None:
        self.model_path = model_path
        self.pipeline = joblib.load(model_path) if model_path.exists() else None

    @property
    def is_loaded(self) -> bool:
        return self.pipeline is not None

    def reload(self) -> None:
        self.pipeline = joblib.load(self.model_path) if self.model_path.exists() else None

    def predict(self, message: str) -> IntentPrediction:
        normalized = normalize_text(message)
        if not self.pipeline:
            return self._fallback_predict(normalized)

        classes = [str(c) for c in self.pipeline.classes_]
        if hasattr(self.pipeline, "predict_proba"):
            probs = self.pipeline.predict_proba([normalized])[0]
        elif hasattr(self.pipeline, "decision_function"):
            decision = self.pipeline.decision_function([normalized])[0]
            probs = _softmax(np.asarray(decision, dtype=float))
        else:
            pred = str(self.pipeline.predict([normalized])[0])
            probs = np.array([1.0 if c == pred else 0.0 for c in classes], dtype=float)

        scores: dict[str, float] = {intent: 0.0 for intent in ALL_INTENTS}
        for label, prob in zip(classes, probs):
            if label in scores:
                scores[label] = round(float(prob), 4)

        best_intent = max(scores, key=lambda k: scores[k])
        return IntentPrediction(
            intent=best_intent,  # type: ignore[arg-type]
            confidence=scores[best_intent],
            normalized_text=normalized,
            scores=scores,
        )

    def _fallback_predict(self, normalized: str) -> IntentPrediction:
        chosen: IntentName = "luar_konteks"
        for intent, words in FALLBACK_RULES:
            if any(word in normalized for word in words):
                chosen = intent
                break
        scores = {intent: (0.85 if intent == chosen else 0.0375) for intent in ALL_INTENTS}
        return IntentPrediction(
            intent=chosen,
            confidence=scores[chosen],
            normalized_text=normalized,
            scores=scores,
        )
