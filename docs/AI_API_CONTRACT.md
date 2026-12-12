# Kontrak API Layanan AI (Express ↔ FastAPI) — KM. Karya Lestari

**Versi**: `1.0.0`  
**Disusun bersama**: Ahmad Fadlih Wahyu Sardana (Gen AI) & Maulana (Full-Stack)  
**Base URL Lokal**: `http://localhost:8000` (Swagger UI tersedia di `/docs`, OpenAPI JSON di `/openapi.json`)

---

## 1. Autentikasi Antar-Layanan

- Header opsional: `X-Internal-Token: <AI_SERVICE_TOKEN>`
- Jika `AI_SERVICE_TOKEN` dikonfigurasi di environment FastAPI dan Express, setiap request ke `/api/v1/*` wajib menyertakan header tersebut. Jika tidak cocok, FastAPI mengembalikan `401 Unauthorized`.

---

## 2. Daftar Endpoint

### 2.1 `GET /health`
Mengecek kesiapan layanan FastAPI, status model intent (`.joblib`), dan jumlah dokumen pada indeks RAG.

**Response `200 OK`**:
```json
{
  "status": "ok",
  "intent_model_loaded": true,
  "rag_documents": 12,
  "vector_backend": "faiss"
}
```

---

### 2.2 `POST /api/v1/intent/predict`
Mengklasifikasikan pesan pelanggan ke dalam salah satu dari 5 intent:
`produk_harga` | `jadwal_lokasi` | `antrean_pemesanan` | `keluhan` | `luar_konteks`.

**Request Body**:
```json
{
  "message": "brp harga ikan tongkol hari ini?"
}
```

**Response `200 OK`**:
```json
{
  "intent": "produk_harga",
  "confidence": 0.91,
  "normalized_text": "berapa harga ikan tongkol hari ini",
  "scores": {
    "produk_harga": 0.91,
    "jadwal_lokasi": 0.04,
    "antrean_pemesanan": 0.03,
    "keluhan": 0.01,
    "luar_konteks": 0.01
  }
}
```

---

### 2.3 `POST /api/v1/chat`
Menjalankan pipeline penuh: **Preprocessing → Klasifikasi Intent → Intent Routing → RAG + Live Context → LLM Generation**.

**Request Body**:
```json
{
  "message": "Ikan tongkol masih ada stok dan berapa harganya?",
  "history": [
    { "role": "user", "content": "Halo" },
    { "role": "assistant", "content": "Halo, ada yang bisa dibantu?" }
  ],
  "live_context": {
    "business": {
      "name": "KM. Karya Lestari",
      "address": "Dermaga KM. Karya Lestari, Sibolga, Sumatera Utara",
      "phone": "+62 821-6208-5606"
    },
    "fishes": [
      { "name": "Tongkol", "price": 28000, "stock": 1200 }
    ],
    "voyages": [
      {
        "name": "Pelayaran Perdana",
        "status": "berlayar",
        "arrival_at": "2026-12-11T01:00",
        "estimated_tons": 12
      }
    ],
    "queue_open": true
  },
  "settings": {
    "name": "Asisten Lestari",
    "instruction": "Gunakan bahasa Indonesia yang ramah, singkat, dan jelas.",
    "provider": "gemini",
    "model": "gemini-2.5-flash",
    "api_key": "<opsional-dari-admin-db>",
    "thinking": false
  }
}
```

**Response `200 OK`**:
```json
{
  "reply": "Ikan Tongkol saat ini tersedia dengan stok 1.200 kg seharga Rp 28.000/kg. Anda bisa langsung memesan lewat menu Katalog.",
  "intent": "produk_harga",
  "confidence": 0.92,
  "route": "rag",
  "citations": [
    { "source": "panduan_ikan.md", "section": "Harga Acuan & Stok", "score": 0.84 }
  ],
  "escalate_to_admin": false,
  "complaint_summary": null
}
```

**Aturan Routing (`route`)**:
- `rag`: `produk_harga` dan `jadwal_lokasi`
- `sop`: `antrean_pemesanan` (arahan ke menu `/antrean` atau `/katalog`)
- `escalate`: `keluhan` (`escalate_to_admin: true`, `complaint_summary` terisi untuk diteruskan Express ke notifikasi admin)
- `ood`: `luar_konteks` (ditolak dengan sopan tanpa memanggil LLM berlebih)

---

### 2.4 `POST /api/v1/announcements/draft`
Menghasilkan draf judul dan isi pengumuman jadwal kapal untuk admin (wajib disunting dan disetujui admin sebelum dikirim ke pelanggan).

**Request Body**:
```json
{
  "voyage_name": "Pelayaran Perdana",
  "status": "tiba",
  "arrival_at": "2026-12-10 06:00 WIB",
  "estimated_tons": 12,
  "note": "Ikan tongkol dan cakalang segar siap bongkar",
  "settings": {
    "provider": "gemini",
    "model": "gemini-2.5-flash",
    "api_key": "<opsional-dari-admin-db>"
  }
}
```

**Response `200 OK`**:
```json
{
  "title": "Kapal Pelayaran Perdana Tiba di Dermaga",
  "message": "Halo pelanggan KM. Karya Lestari, kapal Pelayaran Perdana dijadwalkan tiba pada 2026-12-10 06:00 WIB dengan estimasi tangkapan 12 ton (tongkol dan cakalang segar). Silakan pantau menu Katalog atau Antrean untuk pemesanan."
}
```

---

## 3. Standar Kode Error HTTP

| Status | Arti | Contoh Penyebab | Pesan ke Pengguna (Express) |
|---|---|---|---|
| `400` | Input tidak valid secara logika | Pesan hanya tanda baca tanpa huruf/angka | `Tulis pertanyaan dengan huruf atau angka.` |
| `401` | Token internal tidak valid | `X-Internal-Token` tidak sesuai | `Akses layanan AI ditolak.` |
| `422` | Validasi skema gagal | Field wajib hilang / tipe salah | `Format permintaan asisten tidak valid.` |
| `502` | Upstream LLM gagal / kuota habis | API key LLM salah (`401`) atau kuota penuh (`402`/`429`) | `API key asisten tidak valid` / `Kuota layanan AI sedang habis atau penuh.` |
| `503` | Layanan belum siap / nonaktif | API key belum diisi atau asisten dinonaktifkan | `Asisten belum dikonfigurasi. Admin perlu mengisi API key.` |
| `504` | Gateway Timeout | Upstream LLM melewati batas waktu (30 detik) | `Layanan AI terlalu lama merespons. Coba lagi.` |

## Prediksi waktu tunggu

`POST /api/v1/queue/estimate` menerima `waiting_ahead` dan `called_ahead` sebagai bilangan bulat nonnegatif, `recent_service_minutes` sebagai angka positif, dan `minutes_since_open` sebagai angka nonnegatif. Respons berisi `estimate_minutes` sebagai bilangan bulat nonnegatif. Token internal wajib. Express memakai batas tunggu 800 ms dan beralih ke estimasi sederhana jika respons gagal atau tidak valid. API tiket mengembalikan `estimateSource` bernilai `model` atau `formula` selama tiket menunggu.
