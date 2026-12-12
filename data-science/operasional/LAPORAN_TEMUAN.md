# Laporan Temuan dan Rekomendasi (Draf, Data Dummy)

Tim A26-CS013, jalur Data Science. Untuk KM. Karya Lestari (PIC: Bapak Verianto Wijaya).

> **Penting dibaca dulu.** Semua angka di laporan ini dihitung dari **data dummy** buatan tim (12 pelayaran simulasi, Juli sampai Desember 2026), bukan dari catatan usaha KM. Karya Lestari. Laporan ini menunjukkan cara aplikasi dan dasbor membaca data setelah dipakai, bukan temuan tentang usaha Bapak. Angka nyata baru bisa dihitung setelah aplikasi dipakai beberapa pelayaran.

## Ringkasan dalam satu halaman

| Pertanyaan | Hasil pada data dummy | Yang bisa dilakukan |
|---|---|---|
| 1. Kapan pembeli paling ramai? | Puncak 1,5 sampai 2,5 jam setelah kapal tiba, yaitu 30 sampai 60 menit setelah antrean dibuka. 95% pendaftar datang dalam 2 jam pertama. | Siapkan petugas paling banyak di 2 jam pertama setelah antrean dibuka. |
| 2. Berapa lama melayani satu pembeli? | Median 3,4 menit. Pembeli di atas 200 kg butuh sekitar 6 menit, dan pembeli tanpa HP (didaftarkan petugas) sekitar 1 menit lebih lama. | Buat jalur atau jam khusus untuk pengepul besar. Dorong pelanggan tetap mendaftar akun sendiri. |
| 3. Ikan apa yang paling cepat habis? | Bawal dan kembung (90% terjual sekitar 5 sampai 6 jam setelah kapal tiba). Layang dan tenggiri paling lambat (sekitar 20 jam). | Umumkan sejak awal bahwa bawal dan kembung cepat habis, dan arahkan pembelinya ke pre-order. |
| 4. Seberapa dipakai pre-order? | 17% transaksi (20% berat) lewat pre-order. Pre-order 58% COD dan 42% transfer. 9% pre-order ditolak, paling sering karena pre-order sudah ditutup atau stok tidak cukup. | Tetapkan jam tutup pre-order yang jelas dan tampilkan di aplikasi. |
| 5. Seberapa meleset estimasi tangkapan? | Total hasil timbang 4,4% di bawah estimasi telepon. Tenggiri meleset paling jauh (−17,6%), lalu bawal (−10,4%). Tongkol hampir tepat. | Kurangi estimasi tenggiri dan bawal saat membuka pre-order, supaya tidak menjanjikan stok yang tidak ada. |

## Temuan yang perlu perhatian

**Ikan hilang tanpa catatan.** Di 3 dari 12 pelayaran simulasi, hasil timbang dikurangi penjualan, penyesuaian, dan sisa tidak sama dengan nol (27 kg tenggiri, 80 kg tongkol, 113 kg cakalang). Kasus ini sengaja dimasukkan ke data dummy untuk menguji apakah dasbor bisa menangkapnya, dan dasbor bisa. Di data nyata, angka ini menunjukkan ikan yang keluar tanpa dicatat, sehingga rekap stok per pelayaran perlu ada di aplikasi.

**Waktu tunggu bisa sangat lama kalau petugas hanya satu.** Rata-rata waktu tunggu 51 menit, tetapi sangat bergantung pada jumlah petugas. Faktor terbesar adalah jumlah orang di depan dibagi jumlah petugas.

## Estimasi waktu tunggu di aplikasi

Rumus yang sekarang ada di aplikasi (orang di depan × rata-rata durasi 20 tiket terakhir) belum memperhitungkan jumlah petugas. Pada 3 pelayaran uji:

| Cara menghitung | Rata-rata meleset (menit) |
|---|---|
| Rata-rata waktu tunggu (patokan Project Plan) | 42,6 |
| Rumus aplikasi sekarang | 37,6 |
| Rumus aplikasi dibagi jumlah petugas | 19,0 |
| Model regresi linear (dipilih lewat validasi silang) | 9,4 |

Rekomendasi untuk tim Full-Stack: perbaikan paling murah adalah membagi rumus yang ada dengan jumlah petugas yang sedang bertugas (meleset turun dari 37,6 ke 19,0 menit). Model regresi lebih akurat lagi, tetapi perlu tempat untuk dijalankan (FastAPI). Detailnya ada di `03_model_waktu_tunggu.ipynb`.

## Data yang perlu disimpan aplikasi supaya analisis ini bisa diulang dengan data asli

1. Stok per pelayaran per jenis ikan: estimasi, hasil timbang, terjual, penyesuaian, dan sisa. Saat ini aplikasi menimpa estimasi dan stok setiap pelayaran baru.
2. Jumlah petugas yang bertugas di setiap sesi antrean.
3. Waktu panggil, mulai dilayani, dan selesai untuk setiap tiket. Ini sudah ada di aplikasi.
4. Alasan penolakan pre-order dalam pilihan tetap, bukan teks bebas.

## Pertanyaan untuk Bapak Verianto

1. Kalau ikan tidak habis di dermaga, sisanya dijual ke mana dan apakah dicatat?
2. Jenis ikan mana yang menurut Bapak paling sering meleset estimasinya?
3. Bisakah kami meminta contoh catatan estimasi telepon dan hasil timbang dari beberapa pelayaran terakhir (tanpa nama pembeli)? Data itu akan menggantikan data dummy di laporan ini.

## Lampiran

- Grafik: folder `figures/`
- Analisis: `02_analisis_pertanyaan_bisnis.ipynb`
- Model: `03_model_waktu_tunggu.ipynb`
- Dasbor: `streamlit run dashboard/app.py`
