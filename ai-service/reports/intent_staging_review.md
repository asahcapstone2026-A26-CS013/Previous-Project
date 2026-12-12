# Evaluasi intent untuk staging

Model kandidat memperbarui produk/harga, jadwal/lokasi, antrean/pemesanan dan penolakan luar konteks. Keputusan keluhan tetap memakai model dari commit `579ad5f`. Jika model tersebut memilih keluhan, runtime mempertahankan kelas dan skornya. Empat kelas lainnya memakai pipeline baru dengan TF-IDF kata dan karakter, petunjuk domain dari data latih, dan Logistic Regression. Kebijakan ini mempertahankan recall dan presisi keluhan, termasuk kesalahan baseline.

## Hasil pada lima intent

| Set simulasi | Pesan | F1 macro lama | F1 macro baru | Keluhan terdeteksi lama dan baru |
| --- | ---: | ---: | ---: | ---: |
| Hold-out tim menurut templat | 104 | 0,6384 | 0,6900 | 19/20 |
| Skenario baru | 50 | 0,7750 | 0,8203 | 9/10 |
| Skenario batas antar-intent | 40 | 0,5847 | 0,6985 | 5/8 |

Target F1 macro 0,80 tercapai pada skenario 50 pesan. Target masih terbuka pada hold-out utama dan skenario batas. Akurasi hold-out utama naik dari 66,35% ke 71,15%. Pada skenario batas, recall antrean/pemesanan turun dari 4/8 ke 3/8. Uji penolakan terpisah tetap 11/12. Pertanyaan instalasi Linux kini ditolak, sementara satu soal perkalian salah masuk jalur jadwal.

Data uji berisi skenario sintetis. Tidak ada templat tim yang muncul pada split latih dan uji, atau teks ternormalisasi identik antarset. Skenario 50 pesan ditulis ulang untuk tugas ini dan sudah dipakai dalam perbandingan percobaan. Skenario batas 40 pesan disiapkan terpisah untuk menilai model akhir. Label skenario tambahan belum ditinjau oleh pihak kedua. Kinerja pelanggan riil belum disimpulkan dari hasil ini.

## Reproduksi

Jalankan dari direktori `ai-service` dalam environment yang mengikuti `uv.lock`.

```powershell
python -c "import pathlib, subprocess; pathlib.Path('baseline-579ad5f.joblib').write_bytes(subprocess.check_output(['git','show','579ad5f:ai-service/models/intent_classifier.joblib']))"
uv run python -m scripts.train_intent_candidate --baseline baseline-579ad5f.joblib --candidate-out staging-candidate.joblib
uv run python -m pytest -q
uv run python -m scripts.eval_ood
```

Empat intent dilatih dengan 332 baris nonkeluhan dari split latih tim dan 60 contoh nonkeluhan tambahan. Baris keluhan dalam tambahan data dikecualikan dari pelatihan, sesuai kebijakan menjaga keputusan baseline. Parameter dipilih dari empat fold validasi terkelompok (F1 macro 0,9089 untuk empat intent nonkeluhan saja). Setelah pemilihan, kandidat dan baseline diuji dari jalur prediksi runtime menggunakan data terpisah. Delapan tes FastAPI lulus, termasuk pengecekan bahwa keputusan keluhan tetap sama pada 194 pesan uji. Tes integrasi itu tidak memanggil provider eksternal.
