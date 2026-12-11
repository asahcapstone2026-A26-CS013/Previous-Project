# Data Operasional KM. Karya Lestari (DUMMY)

Tim A26-CS013, jalur Data Science. Dataset kedua di Project Plan (transaksi, antrean, dan pesanan), pasangan dari dataset pesan intent.

> **Ini data dummy.** Semua baris dibuat oleh skrip, bukan catatan usaha KM. Karya Lestari. Nama pelanggan berupa "Pelanggan 0001" dan tidak ada nomor HP. Hasil analisis dan model dari data ini adalah hasil pada data dummy, bukan temuan tentang usaha mitra.

## Isi folder

| File | Isi |
|---|---|
| `generate_transaksi_dummy.py` | Skrip pembuat data. Seed tetap, hasil selalu sama. Membuat `data/clean/` dan `data/raw/`. |
| `01_wrangling_transaksi.ipynb` | Assessing, cleaning, validasi, dan cek cepat 5 pertanyaan bisnis. Sudah dijalankan. |
| `02_analisis_pertanyaan_bisnis.ipynb` | Analisis lengkap 5 pertanyaan bisnis dengan grafik (tersimpan di `figures/`). |
| `03_model_waktu_tunggu.ipynb` | Perbandingan 3 model regresi dengan rumus repo, dengan dan tanpa feature engineering. Menyimpan `model_waktu_tunggu.joblib`. |
| `dashboard/app.py` | Dasbor Streamlit: indikator operasional dan filter pelayaran, tanggal, jenis ikan. |
| `LAPORAN_TEMUAN.md` | Draf laporan temuan dan rekomendasi untuk UMKM. |
| `requirements.txt` | Paket yang dibutuhkan. |
| `data/clean/` | 12 tabel versi benar + `fitur_waktu_tunggu.csv` untuk model. Dipakai sebagai acuan. |
| `data/raw/` | Salinan yang sengaja dikotori untuk latihan wrangling. Daftar masalahnya di `_catatan_masalah.json`. |
| `data/hasil_wrangling/` | Keluaran notebook 01. Isinya harus sama dengan `data/clean/`. |

Cara menjalankan ulang (dari folder ini): `pip install -r requirements.txt`, `python generate_transaksi_dummy.py`, jalankan notebook 01, 02, 03 berurutan, lalu `streamlit run dashboard/app.py`.

## Gambaran data

- 12 pelayaran (27 Jul sampai 2 Des 2026), 5 sampai 11 hari di laut, estimasi 8 sampai 20 ton per pelayaran.
- 7 jenis ikan (sama dengan dataset intent): tongkol, cakalang, layang, kembung, selar, tenggiri, bawal.
- 2 sesi antrean per pelayaran (hari kapal tiba dan pagi berikutnya), 1 sampai 3 petugas per sesi.
- 1.170 tiket antrean, 253 pre-order, 1.303 transaksi, 1.904 item transaksi, 240 pelanggan dummy.

## Tabel dan kolom

Nama tabel dan kolom mengikuti "Model Data (Entitas Utama)" di dokumen Rencana Pengembangan bagian 8. Repo tim memakai Supabase KV dengan nama camelCase (misalnya tiket punya `calledAt`, `finishedAt`, `status`; ikan punya `stock`, `estimatedKg`). Pemetaan nama lengkapnya perlu dicocokkan dengan Maulana sebelum data dimasukkan ke aplikasi.

| Tabel | Kolom penting | Catatan |
|---|---|---|
| `jenis_ikan` | id, nama, satuan, aktif | |
| `harga_acuan` | jenis_ikan_id, harga_per_kg, berlaku_mulai | Riwayat per bulan, tidak ditimpa. |
| `pengguna` | id, role, nama, tipe_pelanggan | `tipe_pelanggan`: pengepul, pengecer, rumah_makan, rumah_tangga. Kolom tambahan untuk analisis. |
| `pelayaran` | id, kode, tanggal_berangkat, estimasi_tiba, tiba_aktual, durasi_hari, estimasi_tangkapan_ton | |
| `stok_pelayaran` | pelayaran_id, jenis_ikan_id, estimasi_kg, aktual_kg, terjual_kg, penyesuaian_kg, sisa_hitung_fisik_kg | Tabel yang diusulkan ke tim FS supaya pertanyaan 5 bisa dijawab. `sisa_hitung_fisik_kg` = sisa yang dihitung saat sesi ditutup. |
| `penyesuaian_stok` | stok_id, selisih_kg, alasan | Ikan rusak, susut, dibagikan ke ABK. |
| `sesi_antrean` | pelayaran_id, dibuka_pada, ditutup_pada, batas_menit_tidak_hadir, jumlah_petugas | `jumlah_petugas` kolom tambahan, penting untuk model. |
| `tiket_antrean` | sesi_id, user_id (kosong untuk walk-in), nama_walkin, nomor_urut, kode_tampil, waktu_daftar, status, dipanggil_pada, mulai_dilayani, selesai_pada, dilayani_oleh | Status: Selesai, Dilewati (tidak hadir 5 menit), Dibatalkan. |
| `pesanan`, `item_pesanan` | status, metode_bayar (cod/transfer), total, harga_snapshot_per_kg | Status akhir: Selesai, Ditolak (alasan di `catatan_admin`), Dibatalkan. |
| `transaksi`, `item_transaksi` | sumber (antrean/preorder), tiket_id, pesanan_id, metode_bayar, total, dibatalkan, alasan_batal | Transaksi yang dibatalkan karena salah input dicatat ulang sebagai baris baru. |
| `fitur_waktu_tunggu` | posisi_di_depan, sedang_dilayani, jumlah_petugas, jam_daftar, menit_sejak_sesi_dibuka, sesi_ke, walkin, total_kg, jumlah_jenis_ikan, rata_durasi_20_terakhir, estimasi_rumus_repo, **waktu_tunggu_menit** (target) | 1 baris per tiket Selesai. Semua fitur dihitung dari kondisi saat pelanggan mendaftar. |

## Pola yang sengaja dibuat (supaya analisis punya jawaban)

| Pertanyaan bisnis | Pola di data |
|---|---|
| 1. Lonjakan kedatangan | Sebagian besar pelanggan datang 30 sampai 60 menit setelah sesi dibuka, lalu menurun. |
| 2. Durasi layanan | Rata-rata sekitar 4 menit. Makin berat dan makin banyak jenis ikan, makin lama. Walk-in lebih lama karena nama diinput manual. |
| 3. Ikan cepat habis | Pembeli cenderung mengambil jenis yang stoknya paling banyak ("jenis terbanyak dahulu"). |
| 4. Pre-order vs antrean, COD vs transfer | Sekitar 17% transaksi dari pre-order. Pre-order selesai: sekitar 58% COD, 42% transfer. |
| 5. Selisih estimasi vs aktual | Tenggiri dan bawal cenderung dilebihkan saat estimasi (aktual sekitar 18% dan 10% lebih rendah). Pengaruh lama pelayaran sengaja dibuat kecil dan memang tidak terlihat di analisis (korelasi 0,03). Ada 3 stok dengan ikan hilang tanpa catatan (PL03 tenggiri, PL07 tongkol, PL10 cakalang), terlihat dari `aktual − terjual + penyesuaian − sisa ≠ 0`. |

## Masalah yang disisipkan di `data/raw/`

Duplikat persis (transaksi, tiket, item), `metode_bayar` kosong atau huruf besar, `dibuat_pada` berformat `dd/mm/yyyy`, `berat_kg` memakai koma desimal, nama ikan beda huruf besar dan spasi, berat salah ketik ×100 dan bernilai negatif, serta tiket Selesai yang `selesai_pada` kosong atau lebih awal dari `mulai_dilayani`. Jumlah per masalah ada di `data/raw/_catatan_masalah.json`. Notebook 01 memulihkan semuanya kecuali 11 `metode_bayar` transaksi antrean yang memang tidak bisa diketahui, sehingga diberi nilai `tidak_diketahui` dan tidak ditebak.

## Untuk model estimasi waktu tunggu

Pembanding di seluruh data (1.005 tiket yang punya riwayat 20 tiket):

| Metode | MAE (menit) | RMSE (menit) |
|---|---|---|
| Rata-rata waktu tunggu | 52,2 | 68,8 |
| Rumus di repo: orang di depan × rata-rata durasi 20 tiket terakhir | 23,2 | 37,8 |

Hasil lengkap di notebook 03. Pada 3 pelayaran uji: rumus repo meleset 37,6 menit, rumus dibagi jumlah petugas 19,0 menit, dan regresi linear dengan feature engineering (dipilih lewat validasi silang) 9,4 menit. Model regresi harus mengalahkan rumus repo, bukan hanya rata-rata. Rumus repo belum memperhitungkan jumlah petugas, jadi fitur `jumlah_petugas` kemungkinan besar paling membantu. Bagi data latih dan uji per `pelayaran_id` (misalnya 9 pelayaran latih, 3 uji), jangan acak per baris, karena tiket dalam satu sesi saling bergantung.

## Keterbatasan

- Pola dibuat dengan asumsi tim, bukan dari catatan usaha. Angka seperti porsi tangkapan, harga, dan durasi layanan adalah perkiraan.
- Harga acuan hanya berubah sekali sebulan. Belum ada harga beda per ukuran ikan.
- Sisa ikan di akhir sesi tidak dicatat dijual ke mana.
- Antrean disimulasikan FCFS murni. Aturan masuk ulang bagi pelanggan yang dilewati belum dimodelkan.
- Kalau Pak Verianto memberi contoh catatan antrean atau transaksi asli (tanpa nama), pola di skrip ini sebaiknya disesuaikan.
