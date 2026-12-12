"""Langkah 2 setelah 01_wrangling_intent.ipynb: buang kalimat yang hampir kembar dan siapkan sampel review silang.
Jalankan: python 02_rapikan_hampir_kembar.py   (seed tetap, hasil selalu sama)

Hampir kembar = sama persis setelah huruf kecil dan tanda baca dibuang, misalnya
"bisa cod di dermaga" dan "bisa cod di dermaga?". Yang disimpan baris pertama (ID terkecil).
Pembagian train/test tidak diubah: kembarannya selalu ada di split yang sama, jadi tidak ada kebocoran.
"""
import re
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score
from sklearn.pipeline import make_pipeline

SEED = 13
df = pd.read_csv("data/intent_messages_clean.csv")
kunci = df.text.str.lower().str.replace(r"[^\w\s]", "", regex=True).str.split().str.join(" ")
assert df.groupby(kunci).split.nunique().max() == 1, "ada kembaran beda split"
assert df.groupby(kunci).intent.nunique().max() == 1, "ada kembaran beda label"
dibuang = df[kunci.duplicated()]
df = df[~kunci.duplicated()].reset_index(drop=True)
print("hampir kembar dibuang:", len(dibuang), "| sisa:", len(df))
dibuang[["id", "text", "intent", "split"]].to_csv("data/hampir_kembar_dibuang.csv", index=False)

cnt = df.intent.value_counts()
assert len(df) >= 500 and (cnt >= 80).all(), "syarat Project Plan tidak terpenuhi"
print(pd.crosstab(df.intent, df.split, margins=True))

df.to_csv("data/intent_messages_clean.csv", index=False)
df[df.split == "train"].to_csv("data/intent_train.csv", index=False)
df[df.split == "test"].to_csv("data/intent_test.csv", index=False)

# angka pembanding ulang (sama dengan notebook 01)
RULES = [
 ('keluhan', ['keluh','kecewa','komplain','complain','lambat','tidak puas','rusak','busuk','tidak segar','salah','protes','marah']),
 ('antrean_pemesanan', ['antre','antri','nomor','pesan','order','pre-order','preorder','cod','transfer','bayar','beli','booking']),
 ('jadwal_lokasi', ['jadwal','kapal','tiba','datang','lokasi','alamat','dermaga','peta','maps','rute','kapan','buka']),
 ('produk_harga', ['harga','stok','stock','ikan','kg','berapa','jenis','tersedia','katalog','murah','segar']),
]
def keyword(t):
    for intent, words in RULES:
        if any(w in t for w in words):
            return intent
    return "luar_konteks"
tr, te = df[df.split == "train"], df[df.split == "test"]
p = te.text.map(keyword)
print("kata kunci       | acc", round(accuracy_score(te.intent, p), 2), "| F1 macro", round(f1_score(te.intent, p, average="macro"), 2))
m = make_pipeline(TfidfVectorizer(ngram_range=(1, 2)), LogisticRegression(max_iter=1000)).fit(tr.text, tr.intent)
p = m.predict(te.text)
print("TF-IDF + LogReg  | acc", round(accuracy_score(te.intent, p), 2), "| F1 macro", round(f1_score(te.intent, p, average="macro"), 2))

# sampel review silang: 10 baris per label, label asli disembunyikan supaya reviewer tidak terpengaruh
sampel = df.groupby("intent", group_keys=False).sample(10, random_state=SEED).sample(frac=1, random_state=SEED)
sampel[["id", "text"]].assign(label_reviewer="", catatan="").to_csv("data/review_silang_sampel50.csv", index=False)
sampel[["id", "intent"]].to_csv("data/review_silang_kunci.csv", index=False)
print("sampel review silang: 50 baris -> data/review_silang_sampel50.csv")
