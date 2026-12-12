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
