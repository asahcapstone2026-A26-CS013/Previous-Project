"""Pembuat dataset DUMMY pesan pelanggan berlabel intent (KM. Karya Lestari).
Tim A26-CS013, jalur Data Science. Jalankan: python generate_intent_dataset.py
Hasil selalu sama karena memakai SEED tetap. Tidak memakai data orang nyata.
"""
import csv, random, re

SEED = 13
PER_INTENT_RAW = 150      # jumlah baris mentah per intent (masih ada duplikat)
MAX_PER_TEMPLATE = 8      # batas variasi per templat supaya tidak didominasi satu pola

IKAN = ["tongkol", "cakalang", "layang", "kembung", "selar", "tenggiri", "bawal"]
SAPA = ["", "", "", "kak ", "bang ", "pak ", "min ", "halo, ", "permisi, ", "selamat pagi, "]
WAKTU = ["hari ini", "besok", "sekarang", "minggu ini", "sore ini", "pagi ini"]
BERAT = ["5 kg", "10 kg", "20 kilo", "50 kg", "setengah kwintal", "2 kg", "100 kg"]
HARI = ["senin", "rabu", "jumat", "sabtu", "minggu"]
TOPIK = ["cuaca di medan", "skor bola semalam", "harga emas", "jadwal kereta", "nilai tukar dolar",
         "pemilu", "harga bbm", "film bioskop terbaru", "lowongan kerja", "harga hp baru"]

T = {
"produk_harga": [
 "{sapa}harga {ikan} berapa per kilo?", "{ikan} sekilo berapa ya {waktu}?", "stok {ikan} masih ada?",
 "ikan apa aja yang tersedia {waktu}?", "{sapa}ada {ikan} tidak?", "{ikan} masih sisa berapa kg?",
 "yang paling murah ikan apa ya", "{ikan} sama {ikan2} lebih mahal yang mana?",
 "harga {ikan} naik tidak {waktu}?", "minta daftar harga ikan dong", "{ikan} nya kondisinya bagus tidak {waktu}",
 "ukuran {ikan} nya besar besar atau kecil?", "kalau ambil {berat} {ikan} totalnya jadi berapa",
 "ada potongan kalau ambil banyak?", "{sapa}jenis ikan nya apa saja ya", "{ikan} sudah habis belum",
 "harganya ikut harga acuan KKP ya?", "ready {ikan} {waktu}?", "selain {ikan} ada apa lagi",
 "{ikan} per kg nya berapa {sapa2}", "{sapa}masih ada stok yang {berat} tidak untuk {ikan}",
 "paling banyak stoknya apa {waktu}", "{ikan} ukuran besar harganya beda tidak?",
 "bisa minta info harga {ikan} dan {ikan2}", "ikan yang cocok untuk dijual lagi di pasar apa ya",
 "{ikan} dijual per ekor atau per kilo?", "total stok {waktu} berapa ton", "ada cumi atau udang tidak?",
 "harga grosir {ikan} berapa", "{sapa}{ikan} kosong ya?", "berapaan {ikan} sekarang",
 "katalog ikannya bisa dilihat di mana", "minimal pembelian {ikan} berapa kg", "{ikan} masuk lagi tidak {waktu}",
],
"jadwal_lokasi": [
 "{sapa}kapal tiba kapan ya?", "kapal sandar {waktu} tidak?", "jadwal kapal minggu ini kapan saja",
 "alamat dermaganya di mana?", "{sapa}lokasi penjualannya di sebelah mana ya", "bisa kirim titik maps nya?",
 "kapal datang hari {hari} jam berapa", "dermaga buka sampai jam berapa", "dari terminal sibolga ke dermaga lewat mana",
 "kapal berikutnya masuk tanggal berapa", "{waktu} ada kapal masuk?", "kapalnya sudah merapat belum",
 "ada tempat parkir mobil pick up di dermaga?", "penjualan mulai jam berapa setelah kapal tiba",
 "{sapa}sebulan kapal masuk berapa kali", "rute ke dermaga dari pasar sibolga bagaimana",
 "dermaganya dekat pelabuhan lama atau yang baru", "kapal telat tidak {waktu}?", "hari {hari} libur tidak?",
 "info kedatangan kapal dong {sapa2}", "kapal masih di laut ya?", "perkiraan sampai dermaga jam berapa",
 "saya dari luar kota, patokan lokasinya apa", "jam operasional kantor nya kapan", "bisa datang malam hari?",
 "lokasi KM Karya Lestari di google maps namanya apa", "{sapa}kapal jadi berangkat {waktu}?",
 "kira kira hari {hari} sudah sandar belum", "jadwal pelayaran bulan depan sudah ada?", "motor bisa masuk sampai dermaga?",
 "berapa lama lagi kapalnya sampai", "pengumuman jadwal dilihat di mana", "dermaga nya yang di jalan mana ya",
],
"antrean_pemesanan": [
 "{sapa}cara ambil nomor antrean bagaimana?", "saya antrean nomor berapa sekarang", "antrean sudah dibuka belum {waktu}",
 "bisa pesan {ikan} {berat} dari rumah?", "cara pre order {ikan} gimana", "saya mau booking {ikan} {berat} untuk {waktu}",
 "bayarnya bisa transfer?", "bisa COD di dermaga?", "pesanan saya sudah dikonfirmasi belum",
 "mau batalkan pesanan bisa?", "{sapa}nomor yang dipanggil sekarang berapa", "berapa orang lagi di depan saya",
 "kalau tidak punya hp bisa didaftarkan petugas?", "saya mau order {ikan} {berat}", "bukti transfer diunggah di mana",
 "bisa titip ambil nomor untuk teman?", "kalau nomor saya terlewat bagaimana", "pesan dulu ambil besok bisa?",
 "{sapa}daftar akun nya lewat mana", "mau tambah pesanan {ikan} {berat} lagi bisa?", "status pesanan saya apa ya",
 "rekening untuk transfer atas nama siapa", "pre order ditutup jam berapa", "satu akun bisa ambil berapa nomor",
 "estimasi giliran saya berapa menit lagi", "sudah transfer, selanjutnya apa", "bisa ubah berat pesanan dari {berat} jadi {berat2}?",
 "ambil nomor harus di lokasi atau bisa dari rumah", "saya mau beli {ikan} tapi tidak bisa datang", "pesanan diambil paling lambat kapan",
 "maksimal pre order berapa kg", "{sapa}tolong bookingkan {ikan} {berat}", "kalau sesi antrean ditutup masih bisa daftar?",
],
"keluhan": [
 "{ikan} yang saya terima kemarin sudah tidak segar", "timbangannya kurang, saya pesan {berat} dapatnya tidak sampai",
 "antrean saya diserobot orang lain", "{sapa}admin lama sekali balasnya", "pesanan saya dari kemarin belum dikonfirmasi juga",
 "aplikasinya error terus waktu ambil nomor", "sudah transfer tapi belum diverifikasi sampai sekarang",
 "kecewa, {ikan} nya banyak yang rusak", "petugasnya kurang ramah", "nomor saya dilewati padahal saya ada di lokasi",
 "kenapa pesanan saya ditolak tanpa alasan", "ikan yang datang beda dengan yang saya pesan", "saya komplain, {ikan} nya bau",
 "sudah nunggu dua jam belum dipanggil juga", "harga di dermaga beda dengan yang di aplikasi", "tidak bisa login dari tadi",
 "{sapa}saya mau protes soal antrean tadi pagi", "stok di aplikasi ada tapi di dermaga katanya habis", "uang saya belum dikembalikan",
 "pelayanannya lambat sekali {waktu}", "notifikasi tidak pernah masuk ke saya", "{ikan} {berat} yang saya ambil banyak yang hancur",
 "sistem antreannya tidak adil", "saya dirugikan, pesanan dobel tercatat", "tolong diperbaiki, halaman pesanan tidak bisa dibuka",
 "es nya kurang, ikan sampai rumah sudah lembek", "saya sudah datang jauh jauh tapi kapal batal tanpa kabar",
 "kok nomor antrean saya hilang", "{sapa}ini bagaimana, pesanan saya diambil orang lain", "mengecewakan sekali pelayanan {waktu}",
 "kembalian saya kurang tadi", "peta lokasinya salah, saya jadi nyasar", "sudah bayar lunas tapi tercatat belum bayar",
],
"luar_konteks": [
 "{topik} bagaimana ya", "tolong buatkan puisi tentang laut", "siapa presiden indonesia sekarang", "bisa bantu kerjakan pr matematika?",
 "resep ikan bakar yang enak apa", "kamu robot atau manusia", "cara bikin website pakai react", "info {topik} dong",
 "rekomendasi tempat wisata di sibolga", "pinjam uang bisa tidak", "terjemahkan kalimat ini ke bahasa inggris",
 "berapa hasil 125 dikali 8", "ceritakan lelucon dong", "saya lagi sedih nih", "jual pulsa tidak?", "ada {topik} tidak di sini",
 "cara daftar bpjs gimana", "hotel murah dekat pelabuhan di mana", "kamu dibuat pakai apa", "tolong pesankan ojek online",
 "menurutmu {topik} bakal naik?", "bisa nyanyi tidak", "cara merawat kucing yang sakit", "siapa pemilik kapal terbesar di dunia",
 "buatkan caption instagram untuk warung saya", "jam berapa sekarang di london", "tips diet cepat kurus", "jual ayam potong juga?",
 "cara memancing di sungai yang benar", "nomor telepon rumah sakit sibolga berapa", "ramalan zodiak hari ini", "tolong buatkan cv",
 "apa itu machine learning", "saya mau melamar kerja jadi abk bisa?", "wifi di sini passwordnya apa", "kenapa langit warnanya biru",
 "ajarin bahasa batak dong", "kurs {topik} hari ini", "tulis kode python untuk sorting", "harga beras sekarang berapa",
],
}

SLANG = {"tidak": ["gak", "ga", "nggak", "tdk"], "berapa": ["brp", "brapa"], "bagaimana": ["gimana", "gmn"],
         "sudah": ["udah", "udh", "sdh"], "yang": ["yg"], "saja": ["aja"], "sekali": ["banget"], "dengan": ["dgn", "sama"],
         "belum": ["blm"], "bisa": ["bs", "bisa"], "saya": ["sy", "aku", "gue"], "untuk": ["utk", "buat"], "kenapa": ["knp"],
         "sekarang": ["skrg"], "kemarin": ["kmrn"], "tolong": ["tlg"], "di mana": ["dimana", "dmn"], "tapi": ["tp"]}

def fill(tpl, rng):
    a, b = rng.sample(IKAN, 2); w1, w2 = rng.sample(BERAT, 2)
    return tpl.format(sapa=rng.choice(SAPA), sapa2=rng.choice(["kak", "bang", "min", "pak"]), ikan=a, ikan2=b,
                      waktu=rng.choice(WAKTU), berat=w1, berat2=w2, hari=rng.choice(HARI), topik=rng.choice(TOPIK))

def noisy(text, rng):
    kind = rng.choices(["none", "slang", "typo"], [0.35, 0.45, 0.20])[0]
    original = text
    if kind == "slang":
        for k, v in SLANG.items():
            if rng.random() < 0.7: text = re.sub(r"\b%s\b" % k, rng.choice(v), text)
    elif kind == "typo":
        words = text.split()
        i = rng.randrange(len(words)); w = words[i]
        if len(w) > 4:
            j = rng.randrange(1, len(w) - 1); words[i] = w[:j] + w[j + 1:]
        text = " ".join(words).replace("?", "")
    if text == original: kind = "none"
    style = rng.random()
    if style < 0.15: text = text.upper()
    elif style < 0.30: text = text.capitalize()
    if rng.random() < 0.10: text = "  " + text + " "       # spasi berlebih, sengaja untuk tahap pembersihan
    if rng.random() < 0.10: text = text + rng.choice(["??", "!!", " ...", " 🙏"])
    return text, kind

def main():
    rng = random.Random(SEED); rows = []
    for intent, tpls in T.items():
        used = {i: 0 for i in range(len(tpls))}
        while sum(used.values()) < PER_INTENT_RAW:
            i = rng.randrange(len(tpls))
            has_slot = "{" in tpls[i]
            if used[i] >= (MAX_PER_TEMPLATE if has_slot else 4): continue
            text, kind = noisy(fill(tpls[i], rng), rng)
            used[i] += 1
            rows.append({"text": text, "intent": intent, "template_id": "%s_%02d" % (intent[:3], i + 1), "noise": kind, "source": "dummy"})
    rng.shuffle(rows)
    with open("data/intent_messages_raw.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["id", "text", "intent", "template_id", "noise", "source"]); w.writeheader()
        for n, r in enumerate(rows, 1): w.writerow({"id": "MSG%04d" % n, **r})
    print("baris mentah:", len(rows))

if __name__ == "__main__":
    main()
