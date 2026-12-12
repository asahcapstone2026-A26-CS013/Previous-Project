"""Domain cues shared by training and the serialized intent pipeline."""
import re

# Terms are observed in the normalized training split only.
# Use word boundaries so short terms do not match unrelated words.
CUES = {
    "produk": r"ikan|tongkol|tenggiri|cakalang|kembung|selar|bawal|layang|cumi|udang",
    "niaga": r"stok|ready|sisa|tersedia|habis|harga|grosir|murah|mahal|potongan|dijual",
    "ukuran": r"kg|kilo|kwintal|sekilo|ekor|ukuran",
    "mutu": r"segar|bagus|bau|rusak|lembek",
    "lokasi": r"alamat|lokasi|rute|maps|peta|parkir|dermaga\w*|pelabuhan|terminal|kantor",
    "pelayaran": r"kapal\w*|pelayaran|sandar|berangkat|tiba|kedatangan|laut",
    "waktu": r"kapan|tanggal|jadwal\w*|jam|besok|pagi|hari|minggu|bulan|operasional",
    "antrean": r"antre\w*|nomor|sesi|terlewat|dipanggil|didaftarkan",
    "transaksi": r"pesan\w*|pre\s?order|booking|bayar\w*|transfer|cod|bukti|rekening",
    "permintaan": r"mau|tolong|bisa|cara|bagaimana|ambil|daftar|titip|tambah|ubah|batal\w*",
    "insiden": r"kecewa|mengecewakan|komplain|rusak|hancur|lembek|bau|lambat|salah|nyasar|ditolak|hilang|dilewati|tidak adil|tidak segar|tidak pernah|kurang ramah|padahal|tanpa alasan",
    "keterlambatan": r"dari tadi|sampai sekarang|belum diverifikasi|belum dikembalikan|lama sekali|tidak bisa dibuka|tidak bisa login",
    "lain": r"resep|wisata|cuaca|presiden|pemilu|kurs|emas|bbm|ayam|beras|pulsa|zodiak|lelucon|puisi|matematika|website|python|instagram|wifi|pinjam|bahasa|lowongan|kucing|rumah sakit",
}
PATTERNS = {key: re.compile(rf"\b(?:{pattern})\b") for key, pattern in CUES.items()}


def add_domain_cues(messages):
    """Append cue tokens while preserving the original words and spelling."""
    features = []
    for text in messages:
        tokens = [f"domain_{key}" for key, pattern in PATTERNS.items() if pattern.search(text)]
        features.append(" ".join([text, *tokens]))
    return features
