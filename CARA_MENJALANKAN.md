# Menjalankan KM Karya Lestari

Siapkan Node 22, Docker, dan Git LFS. Dari root repo, jalankan `npm ci`, lalu salin `.env.example` menjadi `.env`.

## Aplikasi lokal

```powershell
docker compose up -d postgres
npm run dev:full
```

Vite melayani frontend di <http://localhost:8443> dan Express melayani API di <http://localhost:3000>. Express menjalankan migrasi saat startup. `AUTO_SEED=true` mengisi database demo lokal. Gunakan `AUTO_SEED=false` pada lingkungan bersama atau produksi. Untuk mencoba database demo lokal, akun `pelanggan` memakai sandi `Pelanggan123` dan akun `admin` memakai sandi `Admin12345`.

## Asisten AI dan draf pengumuman

Isi `AI_SERVICE_TOKEN` di `.env`. Opsional, tambahkan `GEMINI_API_KEY` atau `DEEPSEEK_API_KEY` di file yang sama, atau konfigurasi kunci lewat Pengaturan Asisten.

```powershell
docker compose --profile ai up -d --build postgres ai-service
npm run dev:full
```

Health check FastAPI tersedia di <http://localhost:8000/health>. Chat bisa memakai fallback berbasis data aplikasi saat FastAPI gagal dihubungi. Draf pengumuman memerlukan FastAPI dan provider yang aktif.

## Notebook analitik

Jalankan `git lfs pull` untuk mengambil workbook. Di environment Jupyter yang memiliki `pandas`, `openpyxl`, dan `matplotlib`, buka kedua notebook dari folder `data-analytic/notebooks` dan jalankan seluruh sel.

## Panduan demo bagi pelanggan dan petugas

1. Pelanggan masuk, buka **Antrean**, lalu tekan **Ambil nomor** setelah petugas membuka sesi. Nomor dan posisi tampil pada tiket. **Prediksi waktu tunggu** memakai model simulasi. **Estimasi sederhana** memakai kondisi antrean lokal.
2. Pelanggan buka **Katalog**, pilih ikan dan berat, pilih COD atau transfer, lalu kirim pesanan. Cek perkembangan di **Pesanan** dan **Notifikasi**.
3. Petugas membuka sesi di **Kelola Antrean**, memanggil nomor, lalu menandai layanan selesai. Di **Pesanan**, konfirmasi atau tolak pesanan yang masuk. Pesanan yang dibatalkan atau ditolak mengembalikan stok.
4. Admin berizin laporan membuka **Analitik Operasional** dari Beranda Admin. Filter menurut pelayaran, tanggal, atau ikan. Untuk menguji unggahan, gunakan nama dan kolom CSV yang sama dengan contoh `data-science/operasional/data/hasil_wrangling`. Perubahan hanya aktif selama sesi dasbor. Gunakan data sintetis tanpa identitas pelanggan.

## Menyiapkan rilis demo publik

Gunakan database demo Neon PostgreSQL 16 tersendiri dengan URL langsung dan `sslmode=verify-full`. Deploy commit yang sama ke Render melalui `render.yaml` dan Netlify melalui `netlify.toml`. Aktifkan Git LFS di checkout build dan verifikasi aset. Atur `VITE_API_BASE_URL=https://<express>/api/v1`, `VITE_ANALYTICS_URL=https://<dasbor>`, dan `CORS_ORIGIN=https://<frontend>`. Gunakan satu token kuat yang sama untuk `AI_SERVICE_TOKEN` di Express dan `AI_INTERNAL_TOKEN` di FastAPI. Simpan kunci Gemini atau DeepSeek di environment layanan AI. Pilih model yang cocok di menu Asisten admin. Seed memakai model DeepSeek, jadi pilih model Gemini apabila hanya GEMINI_API_KEY yang tersedia.

Jalankan `npm run db:seed` satu kali dari checkout tepercaya memakai konfigurasi produksi untuk database demo. Siapkan tiga kata sandi acak berbeda dalam `DEMO_SUPERADMIN_PASSWORD`, `DEMO_ADMIN_PASSWORD` dan `DEMO_CUSTOMER_PASSWORD`. Sampaikan akses uji kepada tim lewat kanal yang disepakati. Startup produksi menonaktifkan seeding otomatis. Jangan sebarkan akun admin ke pengunjung.

Pada Streamlit Community Cloud gunakan entrypoint `data-science/operasional/dashboard/app.py` dan requirements yang ada di samping entrypoint. Periksa health check, refresh deep link, serta antrean dan pre-order dari jaringan ponsel. Jalankan demo AI dengan data simulasi. Sebagai bukti provider aktif, buat draf pengumuman dari admin dan cek respons sukses serta log provider. Simpan draf tanpa menerbitkannya. Uji juga estimasi model dan fallback; health check saja belum memeriksa provider atau model antrean. Panaskan Render sebelum sesi dan siapkan rekaman layar cadangan setelah verifikasi.
