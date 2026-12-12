"""Train the deployed queue estimator from synthetic ticket events."""
import csv
from datetime import datetime, timedelta
from pathlib import Path
from statistics import mean

import joblib
import numpy as np
import sklearn
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, root_mean_squared_error

AI = Path(__file__).resolve().parents[1]
DATA = AI.parent / "data-science/operasional/data/hasil_wrangling"
HOLDOUT = {"PL10", "PL11", "PL12"}
STEP = timedelta(minutes=5)
FEATURES = ("waiting_ahead", "called_ahead", "recent_service_minutes", "minutes_since_open")


def read_table(name):
    with (DATA / f"{name}.csv").open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def timestamp(value):
    return datetime.fromisoformat(value) if value else None


def snapshots(session, rows):
    opened = timestamp(session["dibuka_pada"])
    events = [
        (int(row["nomor_urut"]), timestamp(row["waktu_daftar"]),
         timestamp(row["dipanggil_pada"]), timestamp(row["selesai_pada"]), row["status"])
        for row in rows
    ]
    for number, joined, called, _, status in events:
        if status != "Selesai" or called is None:
            continue
        at = joined
        while at <= called:
            ahead = [event for event in events if event[0] < number and event[1] <= at]
            waiting = sum((call is None or call > at) and (end is None or end > at)
                          for _, _, call, end, _ in ahead)
            active = sum(call is not None and call <= at and (end is None or end > at)
                         for _, _, call, end, _ in ahead)
            completed = [(end - call).total_seconds() / 60 for _, _, call, end, state in events
                         if state == "Selesai" and call is not None and end is not None and end <= at]
            average = max(1, round(mean(completed[-20:]), 1)) if completed else 4
            yield [waiting, active, average, max(0, (at - opened).total_seconds() / 60)], (called - at).total_seconds() / 60
            at += STEP


def main():
    tickets = read_table("tiket_antrean")
    train, test = [], []
    for session in read_table("sesi_antrean"):
        rows = sorted((row for row in tickets if row["sesi_id"] == session["id"]),
                      key=lambda row: int(row["nomor_urut"]))
        split = test if session["pelayaran_id"] in HOLDOUT else train
        split.extend(snapshots(session, rows))

    x_train, y_train = zip(*train)
    x_test, y_test = zip(*test)
    model = LinearRegression().fit(x_train, y_train)
    predicted = np.maximum(0, np.floor(model.predict(x_test) + 0.5))
    baseline = [int((waiting + active) * average + 0.5) for waiting, active, average, _ in x_test]
    mae = mean_absolute_error(y_test, predicted)
    reference = mean_absolute_error(y_test, baseline)
    print(f"Snapshot latih={len(train)} uji={len(test)} | MAE model={mae:.2f}, rumus={reference:.2f} menit")
    print(f"RMSE model={root_mean_squared_error(y_test, predicted):.2f}, rumus={root_mean_squared_error(y_test, baseline):.2f} menit")
    if mae >= reference:
        raise SystemExit("Model tidak mengalahkan rumus. Artefak tidak diganti.")
    joblib.dump({"features": FEATURES, "model": model, "sklearn": sklearn.__version__},
                AI / "models/queue_wait.joblib")


if __name__ == "__main__":
    main()
