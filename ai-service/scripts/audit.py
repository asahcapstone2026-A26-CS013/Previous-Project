from collections import Counter

from scripts.train_intent import ROOT, load_split

train, _ = load_split(ROOT / "data" / "intent_train.csv")
test, _ = load_split(ROOT / "data" / "intent_test.csv")

for name, rows in (("train", train), ("test", test)):
    print(name, Counter(row["intent"] for row in rows))
    print("noise", Counter(row["noise"] for row in rows))
    print("template unik per intent", {
        intent: len({row["group"] for row in rows if row["intent"] == intent})
        for intent in sorted({row["intent"] for row in rows})
    })

print("template yang sama", {row["group"] for row in train} & {row["group"] for row in test})
print("kalimat sama setelah normalisasi", len(
    {row["text"] for row in train} & {row["text"] for row in test}
))
