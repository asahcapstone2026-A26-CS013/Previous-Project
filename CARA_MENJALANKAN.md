# Cara Menjalankan Proyek KM. Karya Lestari

## Prasyarat
- Pastikan **Docker Desktop** sudah berjalan.
- Pastikan sudah menjalankan `npm install` (jika baru clone dari GitHub).
- Salin `.env.example` menjadi `.env` (dan `ai-service/.env.example` menjadi `ai-service/.env` jika belum ada).

## Langkah Menjalankan (Mode Pengembangan Lokal)

1. Jalankan database PostgreSQL:
   ```powershell
   docker compose up -d postgres
   ```

2. Jalankan backend Express dan frontend Vite secara bersamaan:
   ```powershell
   npm run dev:full
   ```
   - Frontend: `http://localhost:8443`
   - Express API: `http://localhost:3000`

## Langkah Menjalankan Seluruh Stack (dengan AI Service FastAPI + RAG Penuh)

3. Jalankan seluruh layanan (PostgreSQL, Express API, Frontend, dan FastAPI AI Service) agar hasil jawaban AI menggunakan LLM + FAISS RAG penuh:
   ```powershell
   docker compose up --build
   ```

## Akun Testing
- **Superadmin:** `Superadmin` / `Superadmin123`
- **Admin:** `Admin` / `Admin12345`
- **Pelanggan:** `Pelanggan` / `Pelanggan123`

> **Catatan AI Asisten:** Masuk sebagai Admin/Superadmin ke menu **Pengaturan Asisten** lalu isi **API Key** (Gemini atau DeepSeek) agar LLM aktif.
