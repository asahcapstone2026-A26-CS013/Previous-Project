import pandas as pd
from app.intent.preprocess import normalize_text

tr = pd.read_csv("data/intent_train.csv")
te = pd.read_csv("data/intent_test.csv")

print(tr.intent.value_counts(), te.intent.value_counts(), sep="\n\n")
print("noise di train:\n", tr.noise.value_counts())
print("template yang sama di train dan test:", set(tr.template_id) & set(te.template_id))
dup = set(tr.text.map(normalize_text)) & set(te.text.map(normalize_text))
print("kalimat sama setelah normalisasi:", len(dup))
print("\nJumlah template unik per intent (train):")
print(tr.groupby("intent").template_id.nunique())
print("\nJumlah template unik per intent (test):")
print(te.groupby("intent").template_id.nunique())