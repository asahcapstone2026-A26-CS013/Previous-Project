# Bukti kesiapan demo capstone

Audit 12 Desember 2026 WIB. Dasar integrasi `develop` adalah commit `63c6ba7`. Pemeriksaan lanjutan memakai kandidat lokal berbasis commit `ce88e80` dan perbaikan fallback HTTP 503. Verifikasi di bawah berlaku untuk kandidat lokal. URL publik belum tersedia melalui akun hosting tim.

| Kriteria | Status | Bukti |
| --- | --- | --- |
| Build dan tipe aplikasi | Lulus lokal | `npm run typecheck`, `npm run build:all`, dan Git LFS fsck. |
| Login, hak akses, antrean, pesanan dan stok | Lulus lokal | 3 tes Express. PostgreSQL 16 menguji migrasi ulang, tiket pelanggan, 50 permintaan walk-in serentak dengan nomor unik berurutan, pemesanan dan pengembalian stok saat batal. |
| Tiket memakai model dan menampilkan fallback | Lulus pada uji integrasi lokal | Express memeriksa respons model tiruan dan nilai tidak valid. FastAPI memuat model aktual dan menguji input, token serta respons angka. Browser pelanggan menampilkan Prediksi waktu tunggu melalui FastAPI aktual. Setelah FastAPI dihentikan, browser menampilkan Estimasi sederhana. |
| Kualitas prediksi waktu tunggu | Lulus pada simulasi | 7.540 snapshot latih dan 3.679 snapshot uji dari pelayaran berbeda. MAE 12,63 menit dibanding rumus 41,13 menit pada sampel yang sama. RMSE 17,98 dibanding 57,53 menit. |
| Asisten, eskalasi dan draf pengumuman | Lulus lokal dengan provider tiruan | 7 tes FastAPI, plus tes Express untuk eskalasi, peran, kegagalan dan draf. Browser lokal menampilkan stok dan jadwal dari PostgreSQL saat FastAPI mengembalikan 503 karena provider belum dikonfigurasi. F1 macro runtime 0,6384 pada 104 pesan sintetis. OOD 11/12. Target internal F1 0,80 masih terbuka. |
| Analitik dan unggahan CSV | Lulus pada browser lokal | Admin berizin laporan membuka Streamlit dari tautan Analitik Operasional, dan tautan tersembunyi untuk admin tanpa izin. Filter PL01 cocok dengan CSV (95 tiket dari 1.170). CSV valid diterapkan, CSV invalid ditolak sambil mempertahankan data sebelumnya. Akses admin publik masih terbuka. |
| Deployment dan ketahanan | Menunggu verifikasi | Konfigurasi Netlify, Render, dan panduan Neon serta Streamlit tersedia. Verifikasi pada hosting, build image final, persistence setelah restart, request ke provider aktif dan cadangan rekaman masih terbuka. |
| Penerimaan UMKM | Menunggu verifikasi | Pada satu uji browser lokal, posisi antrean berubah dalam 3,379 detik. Uji HTTPS di ponsel/jaringan seluler, refresh tautan, pengulangan pengukuran pembaruan posisi ≤5 detik, dan minimal 4 dari 5 penguji awam menyelesaikan dua tugas masih terbuka. Catat waktu, URL, SHA, perangkat, hasil, serta bukti tiap skenario. |
| Deck | Draf latihan | 9 slide utama, 2 lampiran teknis, catatan enam pembicara untuk 10 menit, dan tangkapan layar web serta Streamlit lokal berlabel simulasi. Tambahkan URL/QR dan rekaman cadangan setelah rilis lolos uji publik. |

Validasi skema Express menggunakan validator internal. Panduan Project Plan menyebut Joi. Side Quest yang sudah tersedia termasuk Axios, Git/GitHub, Swagger, penyimpanan PostgreSQL, responsif melalui Tailwind, dan riwayat AI. Keberhasilan hosting bukan bagian dari bukti lokal.

Saat layanan publik sudah tersedia, uji menggunakan commit yang sama pada semua layanan. Simpan log health check dan waktu respons demo. Jika rilis regresi, gunakan deploy terakhir yang lulus pada Netlify dan Render dan pertahankan data Neon. Ulangi smoke test dan gunakan rekaman cadangan untuk presentasi bila jadwalnya sudah tetap.

## Preflight hosting tim

Pemeriksaan ini menyiapkan staging dengan data simulasi. Status checklist publik tidak berubah sampai ada hasil dari hosting tim.

| Pemeriksaan | Bukti |
| --- | --- |
| Build frontend | Build Netlify menolak environment tanpa URL HTTPS layanan. Build lengkap dan typecheck lulus dengan URL contoh. |
| Build backend | Blueprint Render mengunci kedua layanan pada branch develop. Instalasi build Express menyertakan devDependencies untuk compiler. |
| Streamlit | Entrypoint tetap dashboard/app.py. Manifest dependensi langsung kini berada di samping entrypoint. |
| Token antar-layanan | Respons upstream 401/403 dipetakan sebagai gangguan konfigurasi. Tes PostgreSQL memastikan sesi pelanggan tetap dapat menerima jawaban cadangan. |
| Provider | Tes FastAPI memeriksa ID API DeepSeek yang aktif, kompatibilitas alias lama, dan mode thinking. Tes memakai respons tiruan. Verifikasi live memerlukan kunci environment, pemilihan model yang cocok, dan draf pengumuman yang berhasil lewat provider. |
| F1 macro | Model runtime 0,6384 dengan recall keluhan 0,95 pada 104 pesan simulasi. Eksperimen Logistic Regression berbobot char 2 dan word 1, C=5, dipilih dari Group CV empat fold pada 415 pesan latih. F1 validasi 0,7089 dan F1 hold-out 0,6703. Recall keluhan turun menjadi 0,50, sehingga kandidat tidak dipromosikan. Target 0,80 masih terbuka. |
| Checklist | A7, A8, A31, C7, C9, C18 tetap menunggu bukti. Status kriteria lokal yang sudah lulus tetap dipertahankan. |

Pilih branch develop di Netlify dan Streamlit. Gunakan proyek Neon demo terpisah dan set environment sebagaimana tertulis dalam panduan. Uji publik minimal mencatat SHA, URL, tanggal, perangkat, jaringan, dan hasil. Untuk Gemini 2.5, Google mendokumentasikan pengalihan ke model pengganti. Catat model yang dijawab provider saat smoke test karena hasil dan tarif dapat mengikuti model pengganti.

## Evaluasi model intent lanjutan

Model staging menaikkan F1 macro hold-out tim dari 0,6384 ke 0,6900, menjaga recall keluhan 19/20. Target internal 0,80 pada hold-out utama masih terbuka. Uji 50 skenario tambahan mencapai 0,8203 dan uji 40 skenario batas mencapai 0,6985. Lihat [laporan model](../ai-service/reports/intent_staging_review.md). Status hosting, provider aktif, dan penerimaan UMKM tetap menunggu bukti.
