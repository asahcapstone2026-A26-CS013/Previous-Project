# Review integrasi `develop`

Cakupan review meliputi riwayat seluruh branch di `origin`, perubahan aplikasi pada `otw_main` dan `ai-service-audit`, serta notebook terbaru pada `branchds`. Pemeriksaan kode berfokus pada batas Express–FastAPI, akses admin, penulisan pesanan dan stok, serta pemisahan data latih dan uji.

| Sumber | Tip | Isi yang masuk |
| --- | --- | --- |
| `feat/genai-fastapi-rag` | `94a4dff` | Basis Express/PostgreSQL, FastAPI/FAISS, draf pengumuman, dan pemilihan provider |
| `otw_main` | `6908586` | Perbaikan pesan login dan fallback chat, melalui riwayat `ai-service-audit` |
| `ai-service-audit` | `1aa3c23` | Normalisasi slang, pembagian data latih/uji, skrip evaluasi, dan laporan |
| `data-science` | `5e3fc89` | Dataset dummy, analisis waktu tunggu, dan dasbor |
| `branchds` | `7bf0cfd` | Notebook pembersihan dan analisis bisnis |

Tip `main`, `branchai`, `pemisahantipepembelian`, dan `feat/express-postgres-backend` merupakan leluhur hasil integrasi.

## Temuan dan keputusan

| Prioritas | Temuan | Hasil integrasi |
| --- | --- | --- |
| Tinggi | `package.json` dan `package-lock.json` pada `otw_main` merujuk ke folder pribadi lewat dependensi `figma-make-app`. Instalasi baru bergantung pada isi komputer pembuat branch. | Memakai manifest dan lockfile GenAI. Pengaturan editor pribadi dari branch audit dikeluarkan. |
| Tinggi | Jalur FastAPI dan fallback provider bisa menghabiskan seluruh timeout 60 detik dari frontend sebelum riwayat chat disimpan. | Jalur panggilan AI berbagi tenggat 50 detik sejak handler chat mulai, dengan maksimum 15 detik untuk fallback provider. Setelah anggaran provider habis, jawaban dibuat dari data aplikasi. Fallback berlaku untuk `502` dan `504`. |
| Sedang | Notebook pembersihan mencari workbook di direktori notebook. Skrip audit membutuhkan `pandas` di luar dependensi layanan. Panduan juga menggunakan perintah Compose dan argumen training lama. | Notebook memakai path yang sesuai struktur repo. Audit memakai pembaca CSV yang sudah ada. Panduan menjelaskan profil Compose, pembagian data, dan evaluasi tanpa mengganti model. |
| Tinggi sebelum produksi | Seeder otomatis aktif secara default dan mengisi akun demo dengan sandi tetap pada database kosong. FastAPI menerima request tanpa token jika konfigurasi token kosong dan Compose memublikasikan port AI. | Konfigurasi pengembangan dipertahankan. Untuk penerapan bersama, siapkan akun produksi, matikan seeding demo, isi token internal, dan batasi akses jaringan ke FastAPI. Lihat `server/src/config/env.ts`, `server/src/db/seed.ts`, `ai-service/app/main.py`, dan `docker-compose.yml`. |

## Verifikasi

- `npm ci`, `npm run typecheck`, dan `npm run build:all` lulus. Vite masih memperingatkan penggunaan `__dirname` pada config loader native mendatang.
- `npm run test:server` lulus 3 tes dengan PostgreSQL 16 sementara dan stub upstream AI. Test meliputi migrasi ulang, login, izin antrean, pembuatan tiket dan pesanan, perubahan stok, respons FastAPI sukses, fallback 502/504, penolakan 401, notifikasi ke staf, dan izin draf pengumuman. Untuk mengulang tes PostgreSQL, set `KMKL_TEST_DATABASE_URL` ke database pengujian kosong.
- `uv run --locked pytest -q` lulus 6 tes. Driver TestClient mencetak peringatan deprecation. Kedua notebook dijalankan dari folder notebook lewat IPython dengan workbook Git LFS dan backend plot headless.
- Audit CSV memeriksa 415 baris latih dan 104 baris uji, dengan nol irisan ID template dan teks ternormalisasi. Pada model runtime yang sama, normalisasi baru mengubah F1 macro dari 0,6225 ke 0,6384 dan recall keluhan dari 85% ke 95%.
- Evaluasi training dengan `--no-save` menghasilkan F1 macro 0,6505 dan recall keluhan 45% untuk kandidat Logistic Regression. Model runtime tetap dipakai karena recall keluhan kandidat turun pada data dummy yang sama. Hasil ini belum tervalidasi pada data mitra.
- Provider AI eksternal, interaksi melalui browser, dan penerapan produksi berada di luar verifikasi ini.
