# Dataset Pesan Pelanggan Berlabel Intent (DUMMY)

Tim A26-CS013, KM. Karya Lestari. Disiapkan oleh jalur Data Science untuk tim Gen AI.

> **Ini data dummy.** Semua kalimat dibuat tim lewat skrip, bukan pesan pelanggan nyata. Skor model pada data ini adalah hasil pada data dummy dan bukan bukti kinerja di lapangan.

## Isi folder

| File | Isi |
|---|---|
| `generate_intent_dataset.py` | Skrip pembuat data mentah. Seed tetap, hasil selalu sama. |
| `01_wrangling_intent.ipynb` | Pembersihan, validasi, pembagian latih/uji, baseline. Dapat dijalankan ulang. |
| `02_rapikan_hampir_kembar.py` | Langkah 2 (10 Des 2026): membuang 27 kalimat hampir kembar dan membuat sampel review silang. Jalankan setelah notebook 01. |
| `data/intent_messages_raw.csv` | 750 baris mentah (masih ada duplikat, spasi berlebih, emoji). |
| `data/intent_messages_clean.csv` | 519 baris bersih, sudah ada kolom `split`. |
| `data/intent_train.csv`, `data/intent_test.csv` | 415 baris latih, 104 baris uji. |
| `data/hampir_kembar_dibuang.csv` | 27 baris yang dibuang karena hanya beda tanda baca dengan baris lain. |
| `data/review_silang_sampel50.csv` | 50 baris (10 per label, label disembunyikan) untuk diberi label ulang oleh anggota kedua. |
| `data/review_silang_kunci.csv` | Label asli 50 baris itu, untuk menghitung kecocokan setelah review. |

## Kamus data

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | teks | ID unik pesan, format `MSG0001`. |
| `text` | teks | Isi pesan. Di file bersih: huruf kecil, spasi rapi, tanpa emoji. Singkatan dan salah ketik dipertahankan. |
| `intent` | kategori | Label. Salah satu dari lima nilai di bawah. |
| `template_id` | teks | Templat asal kalimat, misalnya `kel_07`. Dipakai sebagai grup saat membagi data. |
| `noise` | kategori | `none`, `slang` (singkatan sehari-hari), atau `typo` (satu huruf hilang). |
| `source` | kategori | Selalu `dummy`. Data primer dari UMKM nanti diberi nilai `umkm`. |
| `split` | kategori | `train` atau `test`. Hanya di file bersih. |

## Label intent

Nama label sama persis dengan tipe `Intent` di `supabase/functions/server/modules/assistant.tsx`.

| Label | Jumlah | Cakupan | Contoh |
|---|---|---|---|
| `produk_harga` | 120 | Jenis ikan, harga, stok, ukuran, kondisi | "harga tongkol brp per kilo" |
| `antrean_pemesanan` | 113 | Ambil nomor, posisi antrean, pre-order, COD/transfer, status pesanan | "cara pre order kembung gimana" |
| `keluhan` | 103 | Ikan tidak segar, timbangan, antrean diserobot, aplikasi error, admin lambat | "sudah transfer tapi blm diverifikasi" |
| `jadwal_lokasi` | 91 | Jadwal kapal, jam buka, alamat dan rute dermaga | "kapal tiba kapan ya" |
| `luar_konteks` | 92 | Semua yang bukan urusan usaha ini | "cara bikin website pakai react" |

Aturan batas yang dipakai saat pelabelan:
- Pesan yang menyebut ikan atau pesanan tetapi isinya ketidakpuasan diberi label `keluhan`.
- Pesan "mau beli/pesan/booking" diberi label `antrean_pemesanan` walaupun menyebut jenis ikan dan berat.
- Resep masakan, wisata Sibolga, lowongan kerja, dan produk yang tidak dijual diberi label `luar_konteks`.

## Cara pakai (tim Gen AI)

1. Latih dengan `data/intent_train.csv`, uji dengan `data/intent_test.csv`. Jangan membagi ulang secara acak per baris.
2. Untuk cross-validation pakai `StratifiedGroupKFold` dengan `groups=template_id`.
3. Normalisasi singkatan belum dilakukan di sini, sesuai pembagian tugas (preprocessing teks ada di jalur Gen AI).

Alasan nomor 1: kalimat dari templat yang sama sangat mirip. Pada percobaan di notebook, TF-IDF + Logistic Regression mendapat F1 macro 0,99 saat dibagi acak per baris, tetapi hanya 0,61 saat dibagi per templat. Angka 0,99 itu kebocoran data, bukan kemampuan model.

## Angka pembanding pada data uji (104 baris, setelah langkah 2)

| Metode | Accuracy | F1 macro |
|---|---|---|
| Classifier kata kunci yang sekarang ada di aplikasi | 0,55 | 0,53 |
| TF-IDF + Logistic Regression (tanpa tuning, hanya pemeriksaan) | 0,63 | 0,61 |

Classifier kata kunci paling lemah di `keluhan` (recall 0,14) karena keluhan sering memuat kata "pesanan", "nomor", atau "transfer" dan tertangkap sebagai `antrean_pemesanan`.

## Cara pembuatan

Tiap intent punya 33 sampai 40 templat kalimat yang ditulis tangan. Skrip mengisi bagian kosong (jenis ikan, berat, waktu, sapaan), lalu menambah variasi: singkatan sehari-hari, satu salah ketik, huruf besar, spasi dan tanda baca berlebih. Satu templat dibatasi paling banyak 8 variasi.

## Keterbatasan

- Ditulis oleh satu orang, jadi gaya bahasanya lebih seragam daripada pesan pelanggan asli. Belum ada logat Sibolga atau bahasa Batak.
- Kalimat pendek (rata-rata 6 kata) dan hanya satu maksud per pesan. Pesan nyata sering memuat dua maksud sekaligus.
- Variasi per templat terbatas, sehingga jumlah pola unik sekitar 170, bukan 519.
- Sebaran label dibuat hampir seimbang. Sebaran pada pesan nyata belum diketahui.
- Label belum ditinjau silang oleh anggota kedua. Sampelnya sudah disiapkan di `data/review_silang_sampel50.csv`: reviewer mengisi kolom `label_reviewer`, lalu hasilnya dicocokkan dengan `data/review_silang_kunci.csv` (target kecocokan minimal 90%).
