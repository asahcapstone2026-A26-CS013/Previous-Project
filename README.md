# KM. Karya Lestari

Aplikasi katalog dan pemesanan ikan dengan frontend React/Vite, REST API Express.js, dan PostgreSQL. API berjalan di `/api/v1`; frontend menggunakan URL relatif tersebut dan Vite meneruskannya ke server lokal saat pengembangan.

## Prasyarat

- Node.js 22.12 atau lebih baru
- PostgreSQL 16 (bisa dijalankan lewat Docker Compose)

## Menjalankan secara lokal

1. Salin `.env.example` menjadi `.env`, lalu sesuaikan nilainya bila perlu.
2. Jalankan PostgreSQL:

   ```powershell
   docker compose up -d postgres
   ```

3. Pasang dependency dan mulai backend serta frontend:

   ```powershell
   npm install
   npm run dev:full
   ```

   Backend melakukan migrasi database saat mulai. Data awal dimasukkan otomatis jika `AUTO_SEED` aktif. Frontend tersedia di `http://localhost:8443` dan API di `http://localhost:3000`.

Untuk menjalankan proses satu per satu:

```powershell
npm run dev:server
npm run dev
```

Atau jalankan migrasi dan seeder secara manual:

```powershell
npm run db:migrate
npm run db:seed
```

## Konfigurasi

| Variabel | Kegunaan | Default |
| --- | --- | --- |
| `API_PORT` | Port Express | `3000` |
| `CORS_ORIGIN` | Origin frontend yang diizinkan; beberapa origin dipisahkan koma | `*` |
| `AUTO_SEED` | Memasukkan data awal saat server mulai | `true` |
| `DATABASE_URL` | Connection string PostgreSQL; jika diisi, menggantikan variabel `PG*` | — |
| `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` | Detail koneksi PostgreSQL bila `DATABASE_URL` tidak digunakan | `localhost:5432`, `km_karya_lestari`, `postgres` |
| `PGSSL` | Aktifkan SSL database (`true` atau `1`) | `false` |
| `PGPOOL_MAX` | Batas koneksi pada pool PostgreSQL | `20` |
| `VITE_API_BASE_URL` | URL dasar API yang digunakan browser | `/api/v1` |
| `VITE_API_PROXY_TARGET` | Tujuan proxy Vite untuk `/api` | `http://localhost:3000` |
| `AI_API_URL` | Endpoint kompatibel OpenAI untuk asisten | DeepSeek Chat Completions |

`VITE_API_BASE_URL` bukan tempat menyimpan secret. Untuk frontend yang di-host terpisah, arahkan nilainya ke URL API publik lengkap, misalnya `https://api.example.com/api/v1`, dan atur `CORS_ORIGIN` ke origin frontend. API key asisten diatur melalui halaman admin asisten dan disimpan di PostgreSQL, bukan di bundle frontend.

## Struktur backend

- `server/src/index.ts`: startup Express, migrasi, seeding opsional, dan shutdown.
- `server/src/app.ts`: middleware, health-check, routing, dan respons error API.
- `server/src/modules/`: modul fitur untuk autentikasi/pengguna, katalog, profil usaha, antrean, pesanan, transaksi/laporan, notifikasi, dan asisten.
- `server/src/db/`: koneksi PostgreSQL, migrasi SQL, dan data awal.
- `server/tests/`: pengujian API.

Endpoint health-check tersedia di `GET /health` dan `GET /api/v1/health`. Semua endpoint API lainnya menggunakan prefix `/api/v1`. Sesi dikirim browser melalui header `X-Session`.

## Data awal dan keamanan

Seeder membuat akun demo `superadmin` / `Superadmin123`, `admin` / `Admin12345`, dan `pelanggan` / `Pelanggan123`. Ganti kata sandi akun demo sebelum aplikasi digunakan di lingkungan bersama atau produksi. Jangan gunakan kredensial default PostgreSQL pada produksi. Batasi `CORS_ORIGIN` dan aktifkan SSL database jika diwajibkan oleh penyedia hosting.

## Build dan pengujian

```powershell
npm run typecheck
npm run test:server
npm run build:all
```

`npm start` menjalankan backend hasil kompilasi setelah `npm run build:server`. Server akan menjalankan migrasi ketika mulai.

Perintah `npm run db:reset` menghapus seluruh tabel aplikasi, lalu membuat ulang skema dan data awal. Perintah ini destruktif dan hanya untuk database lokal/pengujian.
