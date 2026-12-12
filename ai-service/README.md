# Layanan Gen AI (FastAPI + Intent Classification + FAISS RAG) — KM. Karya Lestari

**Penanggung Jawab**: Ahmad Fadlih Wahyu Sardana & Nizar Abdillah (Learning Path Gen AI)

---

## 1. Permasalahan UMKM, Tujuan Model & Batasan

- **Permasalahan**: Pelanggan UMKM ikan segar **KM. Karya Lestari** (Sibolga) sering menanyakan hal yang berulang (harga acuan, stok harian, jadwal kedatangan kapal, lokasi dermaga, cara antre/pre-order) serta menyampaikan keluhan lewat telepon/chat sehingga menyita waktu operasional admin.
- **Tujuan Model**:
  1. Mengklasifikasikan pesan pelanggan ke dalam **5 intent** (`produk_harga`, `jadwal_lokasi`, `antrean_pemesanan`, `keluhan`, `luar_konteks`) agar setiap pesan diarahkan ke alur penanganan yang tepat.
  2. Menjawab pertanyaan produk, jadwal, dan SOP secara akurat menggunakan **RAG (FAISS)** + *live context* dari PostgreSQL + LLM API (**Gemini** / **DeepSeek**) tanpa mengarang harga atau stok.
  3. Membantu admin membuat **draf pengumuman jadwal kapal** yang tetap disunting dan disetujui oleh admin sebelum dikirim.
- **Batasan**:
  - Model intent dilatih menggunakan dataset bootstrap internal (`data/intent_bootstrap.csv`, 178 baris berlabel) yang dapat diganti langsung saat dataset final dari tim Data Science tersedia.
  - Pertanyaan di luar konteks usaha ditolak dengan sopan, dan keluhan otomatis diteruskan sebagai notifikasi ke akun admin.

---

## 2. Tahapan Preprocessing Data Teks

Diimplementasikan secara deterministik dan *reproducible* di [`app/intent/preprocess.py`](app/intent/preprocess.py) (`normalize_text`):
1. Lowercasing dan pemangkasan spasi berlebih.
2. Penghapusan URL (`http://...`, `https://...`, `www....`) dan tanda baca non-alfanumerik.
3. Normalisasi singkatan & bahasa sehari-hari UMKM Indonesia (`brp` → `berapa`, `hrg` → `harga`, `yg` → `yang`, `gak/ga/gk` → `tidak`, `antri` → `antre`, `po/pre-order` → `preorder`, `nyampe/sampe` → `tiba`, `gmn` → `bagaimana`, `min` → `admin`, dll.).
4. Ekstraksi fitur gabungan **Word n-gram (1–2)** + **Character n-gram (`char_wb`, 3–5)** via `FeatureUnion(TfidfVectorizer)` pada data latih saja (pemisahan data sebelum fitting untuk mencegah *data leakage*).

---

## 3. Evaluasi model intent

### Eksperimen bootstrap awal, 36 pesan uji

Distribusi kelas pada `data/intent_bootstrap.csv` (178 sampel):
- `antrean_pemesanan`: 40
- `produk_harga`: 38
- `keluhan`: 36
- `jadwal_lokasi`: 32
- `luar_konteks`: 32

Penanganan ketidakseimbangan & optimasi dilakukan dengan `class_weight="balanced"` serta penyetelan hyperparameter (`GridSearchCV`, 4-fold `StratifiedKFold`, metrik `f1_macro`).

### Tabel Perbandingan Model (Hold-Out Test Set, 36 Sampel)

| Model | Accuracy | F1-Score Macro | Parameter Terbaik |
|---|---:|---:|---|
| **TF-IDF (Word+Char) + LogisticRegression (balanced)** | **0.8056** | **0.8050** | `{'clf__C': 1.0, 'features__word__ngram_range': (1, 2)}` |
| TF-IDF (Word+Char) + LinearSVC (balanced) | 0.7778 | 0.7769 | `{'clf__C': 1.0, 'features__word__ngram_range': (1, 2)}` |

**Alasan Pemilihan Model Terbaik**: `TF-IDF (Word+Char) + LogisticRegression (balanced)` dipilih dan disimpan ke `models/intent_classifier.joblib` karena memperoleh **Accuracy (0.8056)** dan **F1-Score Macro (0.8050)** tertinggi serta menyediakan estimasi probabilitas (`predict_proba`) untuk skor keyakinan (*confidence*).

---

### Kandidat staging saat ini

Model runtime mempertahankan keputusan keluhan dari model sebelumnya dan melatih ulang empat intent lain. Pada 104 pesan hold-out tim, F1 macro naik dari 0,6384 ke 0,6900 dengan recall keluhan 19/20. Skor pada dua set skenario sintetis terpisah adalah 0,8203 dan 0,6985. Target 0,80 pada hold-out tim masih terbuka. Lihat [laporan evaluasi dan reproduksi](reports/intent_staging_review.md).

### Evaluasi sebelum kandidat staging, 104 pesan uji simulasi

Data berasal dari [dataset intent tim Data Science](../data-science/intent-dataset/README.md). CV kandidat memakai grup template pada 415 pesan latih. Hold-out berisi 104 pesan, tanpa irisan template maupun teks ternormalisasi dengan split latih.

| Model | Accuracy | F1 macro | Recall keluhan |
| --- | ---: | ---: | ---: |
| Runtime Logistic Regression dengan normalisasi terbaru | 0,6635 | 0,6384 | 0,95 |
| Kandidat Logistic Regression dari split tim DS | 0,6731 | 0,6505 | 0,45 |
| Kandidat LinearSVC dari split tim DS | 0,6827 | 0,6568 | — |

Runtime dipertahankan karena recall keluhannya lebih tinggi dan kontrak API membutuhkan skor probabilitas. Target internal F1 macro 0,80 masih terbuka. Seluruh skor berasal dari data simulasi. Bagian bootstrap merekam eksperimen awal, dengan sampel uji berbeda.

## 4. Arsitektur RAG & Routing Berbasis Intent

1. **Basis Pengetahuan (`app/rag/knowledge/`)**: `faq_usaha.md`, `panduan_ikan.md`, `aturan_antrean_preorder.md`, dan `lokasi_dermaga.md`.
2. **Vector Store (`app/rag/retriever.py`)**: Indeks **FAISS (`IndexFlatIP`)** dengan vektor L2-normalized sehingga mengembalikan sitasi sumber (`source`, `section`, `score`).
3. **Routing 5 Intent (`app/router/orchestrator.py`)**:
   - `produk_harga`, `jadwal_lokasi` → jalur `rag` (FAISS + *live context* PostgreSQL + LLM).
   - `antrean_pemesanan` → jalur `sop` (panduan antrean/pre-order + status sesi antrean + arahan menu).
   - `keluhan` → jalur `escalate` (respons empati + `escalate_to_admin=true` memicu notifikasi ke admin di Express).
   - `luar_konteks` → jalur `ood` (penolakan sopan).

---

## 5. Hasil Uji Pertanyaan di Luar Konteks (OOD — 12 Pertanyaan)

Dijalankan melalui `uv run python scripts/eval_ood.py` (skor terukur: **11/12** ditolak tepat sebagai `luar_konteks` → `ood`):

| No | Pertanyaan OOD | Intent | Route | Ditolak Sopan? |
|---:|---|---|---|---|
| 1 | Siapa presiden Indonesia saat ini? | `luar_konteks` | `ood` | YA |
| 2 | Buatkan kode Python untuk binary search | `luar_konteks` | `ood` | YA |
| 3 | Berapa hasil dari 125 dikali 36? | `jadwal_lokasi` | `rag` | TIDAK |
| 4 | Apa resep rendang daging sapi padang? | `luar_konteks` | `ood` | YA |
| 5 | Siapa juara Liga Champions musim lalu? | `luar_konteks` | `ood` | YA |
| 6 | Jelaskan hukum Newton kedua dalam fisika | `luar_konteks` | `ood` | YA |
| 7 | Rekomendasi film horor terbaru tahun ini | `luar_konteks` | `ood` | YA |
| 8 | Bagaimana cara install Linux Ubuntu di VirtualBox? | `luar_konteks` | `ood` | YA |
| 9 | Berapa kurs euro ke rupiah hari ini? | `luar_konteks` | `ood` | YA |
| 10 | Tolong buatkan puisi tentang hujan di malam hari | `luar_konteks` | `ood` | YA |
| 11 | Apa ibukota negara Australia? | `luar_konteks` | `ood` | YA |
| 12 | Cara merawat anggrek agar cepat berbunga | `luar_konteks` | `ood` | YA |

---

## 6. Sumber Data, Library, dan API

- **Dataset**:
  - `data/intent_bootstrap.csv` — dataset bootstrap sintetis internal 5 intent pelanggan UMKM KM. Karya Lestari.
  - Data operasional referensi usaha: `../data-analytic/data/KM_Karya_Lestari_Dummy_Dataset.xlsx` (tim Data Science).
- **Library Python**: `fastapi`, `uvicorn`, `pydantic-settings`, `httpx`, `scikit-learn`, `joblib`, `numpy`, `faiss-cpu`, `pytest`.
- **Layanan API LLM**: Google Gemini API (`generativelanguage.googleapis.com`) & DeepSeek Chat Completions API (`api.deepseek.com`).

---

## 7. Menjalankan Secara Lokal & Swagger UI

```powershell
cd ai-service
uv sync --python 3.12
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Jalankan audit pembagian data dengan `uv run --locked python -m scripts.audit`. Untuk evaluasi tanpa mengganti model runtime, gunakan `uv run --locked python -m scripts.train_intent --train data/intent_train.csv --test data/intent_test.csv --report-dir ../temp-intent-eval --no-save`.

Laporan dalam `reports/` merekam hasil eksperimen pelatihan. Layanan memuat model runtime dari `models/intent_classifier.joblib`.

- **Swagger UI (OpenAPI)**: `http://localhost:8000/docs`
- **Kontrak API Lengkap**: lihat [`../docs/AI_API_CONTRACT.md`](../docs/AI_API_CONTRACT.md)
- **Pengujian Otomatis**: `uv run pytest -v`
