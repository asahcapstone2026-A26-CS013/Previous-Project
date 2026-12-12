"""Artifact wrapper that keeps existing complaint decisions while updating other intents."""
import numpy as np

from app.intent.classifier import ALL_INTENTS


class ComplaintGuard:
    def __init__(self, pipeline, previous):
        self.pipeline = pipeline
        self.previous = previous
        self.classes_ = previous.classes_
        self.candidate_columns = [list(self.classes_).index(label) for label in pipeline.classes_]
        self.priority_columns = [list(self.classes_).index(label) for label in ALL_INTENTS]

    def predict_proba(self, messages):
        previous = self.previous.predict_proba(messages)
        current = self.pipeline.predict_proba(messages)
        scores = np.zeros_like(previous)
        scores[:, self.candidate_columns] = current
        # Match the runtime's rounding and tie order when identifying existing complaints.
        complaint = [
            max(range(len(ALL_INTENTS)), key=lambda i: round(float(row[i]), 4)) == ALL_INTENTS.index("keluhan")
            for row in previous[:, self.priority_columns]
        ]
        scores[complaint] = previous[complaint]
        return scores
