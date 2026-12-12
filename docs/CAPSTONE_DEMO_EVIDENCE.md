# Bukti kesiapan demo capstone

Audit 12 Desember 2026 WIB. Dasar integrasi `develop` adalah commit `63c6ba7`. Verifikasi di bawah berlaku untuk kandidat lokal. URL publik belum tersedia melalui akun hosting tim.

| Kriteria | Status | Bukti |
| --- | --- | --- |
| Build dan tipe aplikasi | Lulus lokal | `npm run typecheck`, `npm run build:all`, dan Git LFS fsck. |
| Login, hak akses, antrean, pesanan dan stok | Lulus lokal | 3 tes Express. PostgreSQL 16 menguji migrasi ulang, tiket pelanggan, 50 permintaan walk-in serentak dengan nomor unik berurutan, pemesanan dan pengembalian stok saat batal. |
| Tiket memakai model dan menampilkan fallback | Lulus pada uji integrasi lokal | Express memeriksa respons model tiruan dan nilai tidak valid. FastAPI memuat model aktual dan menguji input, token serta respons angka. Smoke HTTP Uvicorn lokal menghasilkan estimasi 51 menit pada satu permintaan sintetis. |
| Kualitas prediksi waktu tunggu | Lulus pada simulasi | 7.540 snapshot latih dan 3.679 snapshot uji dari pelayaran berbeda. MAE 12,63 menit dibanding rumus 41,13 menit pada sampel yang sama. RMSE 17,98 dibanding 57,53 menit. |
| Asisten, eskalasi dan draf pengumuman | Lulus lokal dengan provider tiruan | 7 tes FastAPI, plus tes Express untuk eskalasi, peran, kegagalan dan draf. F1 macro runtime 0,6384 pada 104 pesan sintetis. OOD 11/12. Target internal F1 0,80 masih terbuka. |
| Analitik dan unggahan CSV | Lulus pada validasi dan pemrosesan data lokal | 1.170 tiket pada contoh. Satu unggahan valid dan tiga penolakan diuji, mencakup kolom kurang, tipe salah, dan referensi tidak ada. Uji UI Streamlit dan akses dari admin publik masih terbuka. |
| Deployment dan ketahanan | Menunggu verifikasi | Konfigurasi Netlify, Render, dan panduan Neon serta Streamlit tersedia. Verifikasi pada hosting, build image final, persistence setelah restart, request ke provider aktif dan cadangan rekaman masih terbuka. |
| Penerimaan UMKM | Menunggu verifikasi | Uji HTTPS di ponsel/jaringan seluler, refresh tautan, posisi berubah ≤5 detik, dan minimal 4 dari 5 penguji awam menyelesaikan dua tugas. Catat waktu, URL, SHA, perangkat, hasil, serta bukti tiap skenario. |
| Deck | Draf latihan | 9 slide utama, 2 lampiran teknis, dan catatan enam pembicara untuk 10 menit. Tambahkan tangkapan layar, URL/QR, serta rekaman cadangan dari rilis yang lulus uji publik. |

Validasi skema Express menggunakan validator internal. Panduan Project Plan menyebut Joi. Side Quest yang sudah tersedia termasuk Axios, Git/GitHub, Swagger, penyimpanan PostgreSQL, responsif melalui Tailwind, dan riwayat AI. Keberhasilan hosting bukan bagian dari bukti lokal.

Saat layanan publik sudah tersedia, uji menggunakan commit yang sama pada semua layanan. Simpan log health check dan waktu respons demo. Jika rilis regresi, gunakan deploy terakhir yang lulus pada Netlify dan Render dan pertahankan data Neon. Ulangi smoke test dan gunakan rekaman cadangan untuk presentasi bila jadwalnya sudah tetap.
