# Eksperimen kandidat intent pada 104 pesan

Laporan ini merekam satu eksperimen pelatihan kandidat. Skor 0,6239 di bawah adalah skor estimator hasil eksperimen ini. Untuk artefak yang dilayani aplikasi dan normalisasi runtime, lihat [evaluasi runtime](../README.md#evaluasi-sebelum-kandidat-staging-104-pesan-uji-simulasi), dengan F1 macro 0,6384 pada 104 pesan simulasi. Eksperimen bootstrap 36 pesan juga dicatat terpisah di README.

Data: 415 train, 104 test. Semua data bersumber dari data dummy berlabel.

## Perbandingan model

| Model | CV F1 macro (train) | Accuracy (test) | F1 macro (test) | Parameter terbaik |
|---|---:|---:|---:|---|
| Baseline kata kunci (aturan lama di Express) | - | 0.5481 | 0.5280 | `-` |
| TF-IDF (Word+Char) + LogisticRegression (balanced) | 0.6868 | 0.6442 | 0.6239 | `{'clf__C': 10.0, 'features__word__ngram_range': (1, 1)}` |
| TF-IDF (Word+Char) + LinearSVC (balanced) | 0.6971 | 0.6635 | 0.6394 | `{'clf__C': 1.0, 'features__word__ngram_range': (1, 1)}` |

Model terpilih: **TF-IDF (Word+Char) + LogisticRegression (balanced)**. F1 macro test 0.6239 (bootstrap 95%: 0.521 - 0.716).

## Laporan per kelas

```
                   precision    recall  f1-score   support

     produk_harga     0.8750    0.8750    0.8750        24
    jadwal_lokasi     0.5833    0.3889    0.4667        18
antrean_pemesanan     0.5455    0.7826    0.6429        23
          keluhan     0.5294    0.4500    0.4865        20
     luar_konteks     0.6667    0.6316    0.6486        19

         accuracy                         0.6442       104
        macro avg     0.6400    0.6256    0.6239       104
     weighted avg     0.6471    0.6442    0.6369       104

```

## Confusion matrix

| asli \ prediksi | produk_harga | jadwal_lokasi | antrean_pemesanan | keluhan | luar_konteks |
|---|---:|---:|---:|---:|---:|
| **produk_harga** | 21 | 2 | 0 | 0 | 1 |
| **jadwal_lokasi** | 1 | 7 | 2 | 3 | 5 |
| **antrean_pemesanan** | 1 | 0 | 18 | 4 | 0 |
| **keluhan** | 0 | 0 | 11 | 9 | 0 |
| **luar_konteks** | 1 | 3 | 2 | 1 | 12 |

## Per jenis noise

| noise | n | accuracy | F1 macro |
|---|---:|---:|---:|
| none | 56 | 0.7321 | 0.6748 |
| slang | 31 | 0.4516 | 0.4157 |
| typo | 17 | 0.7059 | 0.6267 |

## Kesalahan

37 dari 104 (lihat intent_errors.csv).
