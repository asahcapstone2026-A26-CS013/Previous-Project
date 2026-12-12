"""Pembuat data DUMMY operasional KM. Karya Lestari (pelayaran, stok, antrean, pesanan, transaksi).
Tim A26-CS013, jalur Data Science. Jalankan: python generate_transaksi_dummy.py
Seed tetap, hasil selalu sama. Tidak memakai data orang nyata.
Struktur tabel mengikuti "Model Data (Entitas Utama)" di dokumen Rencana Pengembangan, bagian 8.
Output: data/clean/*.csv (data benar) dan data/raw/*.csv (salinan dengan masalah yang sengaja disisipkan
untuk latihan wrangling; daftar masalahnya di data/raw/_catatan_masalah.json).
"""
import json, os
from datetime import datetime, timedelta
import numpy as np
import pandas as pd

SEED = 26
rng = np.random.default_rng(SEED)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
MULAI = datetime(2026, 7, 27)
N_PELAYARAN = 12
N_PELANGGAN = 240

# ---------------------------------------------------------------- master data
IKAN = pd.DataFrame({
    "id": [f"IK{i:02d}" for i in range(1, 8)],
    "nama": ["tongkol", "cakalang", "layang", "kembung", "selar", "tenggiri", "bawal"],
    "satuan": "kg", "aktif": True,
})
HARGA_DASAR = dict(IK01=28000, IK02=32000, IK03=24000, IK04=35000, IK05=30000, IK06=75000, IK07=62000)
PORSI = dict(IK01=.26, IK02=.20, IK03=.16, IK04=.13, IK05=.11, IK06=.07, IK07=.07)   # porsi tangkapan
# faktor aktual/estimasi per jenis: rata-rata (bias) dan sebaran. Tenggiri & bawal cenderung dilebihkan.
FAKTOR = dict(IK01=(1.01, .05), IK02=(.98, .05), IK03=(.96, .06), IK04=(.97, .06),
              IK05=(.99, .05), IK06=(.86, .08), IK07=(.90, .07))

def rnd_time(base, minutes):
    return base + timedelta(minutes=float(minutes))

def fmt(t):
    return None if t is None or (isinstance(t, float) and np.isnan(t)) else t.strftime("%Y-%m-%d %H:%M:%S")

# harga acuan: berubah tiap awal bulan (riwayat, bukan ditimpa)
harga_rows = []
for m in range(5):
    tgl = datetime(2026, 7 + m, 1)
    for ik, h in HARGA_DASAR.items():
        harga = int(round(h * rng.normal(1 + .02 * m, .03), -2))
        harga_rows.append(dict(id=f"HA{len(harga_rows)+1:03d}", jenis_ikan_id=ik, harga_per_kg=harga,
                               berlaku_mulai=tgl.strftime("%Y-%m-%d"), diubah_oleh="USR-ADM01"))
HARGA = pd.DataFrame(harga_rows)

def harga_pada(ik, t):
    h = HARGA[(HARGA.jenis_ikan_id == ik) & (pd.to_datetime(HARGA.berlaku_mulai) <= t)]
    return int(h.sort_values("berlaku_mulai").harga_per_kg.iloc[-1])

TIPE = ["pengepul", "pengecer", "rumah_makan", "rumah_tangga"]
TIPE_P = [.22, .45, .13, .20]
KG_MEDIAN = dict(pengepul=320, pengecer=40, rumah_makan=14, rumah_tangga=4)
pengguna = [dict(id="USR-ADM01", role="admin", nama="Admin Dummy", tipe_pelanggan=None),
            dict(id="USR-PTG01", role="petugas", nama="Petugas Dummy 1", tipe_pelanggan=None),
            dict(id="USR-PTG02", role="petugas", nama="Petugas Dummy 2", tipe_pelanggan=None),
            dict(id="USR-PTG03", role="petugas", nama="Petugas Dummy 3", tipe_pelanggan=None)]
tipe_pel = rng.choice(TIPE, N_PELANGGAN, p=TIPE_P)
for i, t in enumerate(tipe_pel, 1):
    pengguna.append(dict(id=f"USR-{i:04d}", role="pelanggan", nama=f"Pelanggan {i:04d}", tipe_pelanggan=t))
PENGGUNA = pd.DataFrame(pengguna)
PENGGUNA["dibuat_pada"] = [fmt(MULAI - timedelta(days=int(rng.integers(1, 20)))) for _ in range(len(PENGGUNA))]
PELANGGAN = PENGGUNA[PENGGUNA.role == "pelanggan"].reset_index(drop=True)
# sebagian pelanggan lebih sering datang (pelanggan tetap)
bobot_pel = rng.pareto(1.6, len(PELANGGAN)) + .2
bobot_pel /= bobot_pel.sum()
PETUGAS = ["USR-PTG01", "USR-PTG02", "USR-PTG03"]

def kg_beli(tipe):
    return float(np.clip(round(rng.lognormal(np.log(KG_MEDIAN[tipe]), .55) * 2) / 2, 1, 1200))

def durasi_layanan(kg, n_jenis, walkin):
    # menit: dasar + per jenis + per kg (menimbang keranjang) + walk-in (input nama manual)
    d = 1.6 + .7 * n_jenis + .011 * kg + (1.3 if walkin else 0)
    return float(d * rng.lognormal(0, .22))

# ---------------------------------------------------------------- simulasi
pel_rows, stok_rows, peny_rows, sesi_rows, tiket_rows = [], [], [], [], []
pes_rows, ipes_rows, trx_rows, itrx_rows = [], [], [], []
tak_tercatat = {}          # (pelayaran_id, ik) -> kg hilang tanpa catatan (untuk pertanyaan bisnis 5)

berangkat = MULAI + timedelta(days=int(rng.integers(0, 3)), hours=17)
for p in range(1, N_PELAYARAN + 1):
    durasi = int(rng.integers(5, 12))                       # 5-11 hari di laut
    est_tiba = (berangkat + timedelta(days=durasi)).replace(hour=int(rng.integers(5, 12)), minute=0)
    tiba = est_tiba + timedelta(minutes=float(np.clip(rng.normal(30, 70), -60, 180)))
    kode = f"KL-{tiba:%y%m}-{p:02d}"
    pid = f"PL{p:02d}"
    est_ton = float(rng.uniform(8, 20))
    pel_rows.append(dict(id=pid, kode=kode, tanggal_berangkat=fmt(berangkat), estimasi_tiba=fmt(est_tiba),
                         tiba_aktual=fmt(tiba), status="Selesai", durasi_hari=durasi,
                         estimasi_tangkapan_ton=round(est_ton, 1)))
    # stok per jenis: estimasi (telepon kapal) dan aktual (setelah sortir)
    porsi = rng.dirichlet(np.array(list(PORSI.values())) * 40)
    stok = {}
    for (ik, _), share in zip(PORSI.items(), porsi):
        est = round(est_ton * 1000 * share / 10) * 10
        mu, sd = FAKTOR[ik]
        faktor = rng.normal(mu - .006 * (durasi - 5), sd)   # pelayaran lebih lama -> susut lebih besar
        akt = round(est * faktor, 1)
        stok[ik] = dict(id=f"ST{p:02d}{ik[2:]}", pelayaran_id=pid, jenis_ikan_id=ik, estimasi_kg=float(est),
                        aktual_kg=akt, sisa=akt, terjual_kg=0.0, penyesuaian_kg=0.0)

    if p in (3, 7, 10):                       # 3 pelayaran sengaja punya ikan hilang tanpa catatan (saat bongkar)
        ik = str(rng.choice(["IK01", "IK02", "IK06"]))
        hilang = round(stok[ik]["aktual_kg"] * rng.uniform(.02, .05), 1)
        stok[ik]["sisa"] -= hilang
        tak_tercatat[(pid, ik)] = hilang

    # ---- pre-order: dibuat antara keberangkatan dan kedatangan, dipenuhi lebih dulu dari stok aktual
    n_pes = int(rng.integers(14, 32))
    for _ in range(n_pes):
        uid = rng.choice(PELANGGAN.id, p=bobot_pel)
        tipe = PELANGGAN.set_index("id").tipe_pelanggan[uid]
        dibuat = rnd_time(berangkat, rng.uniform(60, (tiba - berangkat).total_seconds() / 60 - 30))
        metode = rng.choice(["cod", "transfer"], p=[.56, .44])
        n_j = int(rng.choice([1, 2, 3], p=[.65, .27, .08]))
        jenis = rng.choice(list(PORSI), n_j, replace=False, p=list(PORSI.values()))
        items = [(ik, max(2.0, kg_beli(tipe) / n_j)) for ik in jenis]
        items = [(ik, round(kg)) for ik, kg in items]
        oid = f"PS{len(pes_rows)+1:04d}"
        r = rng.random()
        if r < .07:
            status, alasan, konf = "Dibatalkan", "dibatalkan pelanggan sebelum konfirmasi", None
        elif any(stok[ik]["sisa"] < kg for ik, kg in items):
            status, alasan = "Ditolak", "stok tidak cukup"
            konf = rnd_time(dibuat, rng.uniform(10, 240))
        elif r < .13:
            status, alasan = "Ditolak", str(rng.choice(["pre-order untuk pelayaran ini sudah ditutup", "bukti transfer tidak valid", "jumlah melebihi batas maksimum pre-order"]))
            konf = rnd_time(dibuat, rng.uniform(10, 240))
        else:
            status, alasan, konf = "Selesai", None, rnd_time(dibuat, rng.uniform(5, 300))
        total = 0
        for ik, kg in items:
            h = harga_pada(ik, dibuat)
            ipes_rows.append(dict(id=f"IP{len(ipes_rows)+1:05d}", pesanan_id=oid, jenis_ikan_id=ik, berat_kg=float(kg),
                                  harga_snapshot_per_kg=h, subtotal=int(kg * h)))
            total += int(kg * h)
        diambil = None
        if status == "Selesai":
            diambil = rnd_time(tiba, rng.uniform(70, 420))
            for ik, kg in items:
                stok[ik]["sisa"] -= kg; stok[ik]["terjual_kg"] += kg
            tid = f"TR{len(trx_rows)+1:05d}"
            trx_rows.append(dict(id=tid, sumber="preorder", tiket_id=None, pesanan_id=oid, user_id=uid,
                                 metode_bayar=metode, status_bayar="lunas", total=total,
                                 dicatat_oleh="USR-ADM01", dibuat_pada=fmt(diambil), dibatalkan=False, alasan_batal=None))
            for ik, kg in items:
                h = harga_pada(ik, dibuat)   # harga snapshot saat pesan
                itrx_rows.append(dict(id=f"IT{len(itrx_rows)+1:05d}", transaksi_id=tid, jenis_ikan_id=ik,
                                      berat_kg=float(kg), harga_snapshot_per_kg=h, subtotal=int(kg * h)))
        pes_rows.append(dict(id=oid, user_id=uid, pelayaran_id=pid, status=status, metode_bayar=metode, total=total,
                             catatan_admin=alasan, dibuat_pada=fmt(dibuat), dikonfirmasi_pada=fmt(konf),
                             diambil_pada=fmt(diambil)))

    # ---- sesi antrean: hari tiba (dibuka ~1 jam setelah sandar) dan pagi berikutnya
    for s, buka in enumerate([tiba + timedelta(minutes=float(rng.uniform(50, 100))),
                              (tiba + timedelta(days=1)).replace(hour=6, minute=int(rng.integers(0, 30)))], 1):
        sid = f"SA{p:02d}{s}"
        n_ptg = int(rng.choice([1, 2, 3], p=[.25, .5, .25]))
        petugas = list(rng.choice(PETUGAS, n_ptg, replace=False))
        n_tiket = int(rng.integers(55, 100) if s == 1 else rng.integers(30, 60))
        # lonjakan kedatangan: mayoritas 15-90 menit setelah sesi dibuka
        offs = np.sort(np.clip(rng.gamma(2.2, 26 if s == 1 else 35, n_tiket), 0, 330))
        server_free = [buka] * n_ptg
        sudah = set()
        hist_dur = []
        for n, off in enumerate(offs, 1):
            daftar = buka + timedelta(minutes=float(off), seconds=float(rng.uniform(0, 59)))
            walkin = rng.random() < .07
            if walkin:
                uid, nama_w, tipe = None, f"Walk-in {n:03d}", rng.choice(TIPE, p=[.15, .35, .1, .4])
            else:
                kandidat = [u for u in rng.choice(PELANGGAN.id, 6, p=bobot_pel) if u not in sudah]
                if not kandidat:
                    continue
                uid, nama_w = kandidat[0], None
                sudah.add(uid)
                tipe = PELANGGAN.set_index("id").tipe_pelanggan[uid]
            tik = dict(id=f"TK{len(tiket_rows)+1:05d}", sesi_id=sid, user_id=uid, nama_walkin=nama_w,
                       nomor_urut=n, kode_tampil=f"A-{n:03d}", waktu_daftar=daftar, status=None,
                       dipanggil_pada=None, mulai_dilayani=None, selesai_pada=None, dilayani_oleh=None)
            k = int(np.argmin(server_free))
            panggil = max(daftar, server_free[k])
            r = rng.random()
            sisa_total = sum(v["sisa"] for v in stok.values())
            if sisa_total < 30:
                break                                   # stok habis: sesi tidak menerima nomor baru
            if r < .04 and (panggil - daftar).total_seconds() > 600:
                tik["status"] = "Dibatalkan"            # batal sendiri saat menunggu
                tik["selesai_pada"] = rnd_time(daftar, rng.uniform(5, (panggil - daftar).total_seconds() / 60))
            elif r < .09:
                tik["status"] = "Dilewati"              # tidak hadir 5 menit setelah dipanggil
                tik["dipanggil_pada"] = panggil
                server_free[k] = rnd_time(panggil, 5)
                tik["dilayani_oleh"] = petugas[k]
            else:
                mulai = rnd_time(panggil, rng.uniform(.3, 2.0))
                # pilih ikan: jenis dengan sisa terbanyak lebih mungkin dibeli ("jenis terbanyak dahulu")
                tersedia = [ik for ik, v in stok.items() if v["sisa"] >= 1]
                w = np.array([stok[ik]["sisa"] for ik in tersedia]); w = w / w.sum()
                n_j = min(len(tersedia), int(rng.choice([1, 2, 3], p=[.6, .3, .1])))
                jenis = rng.choice(tersedia, n_j, replace=False, p=w)
                kg_tot = kg_beli(tipe)
                items = []
                for ik in jenis:
                    kg = min(round(kg_tot / n_j * 2) / 2, round(stok[ik]["sisa"], 1))
                    if kg >= .5:
                        items.append((ik, kg))
                dur = durasi_layanan(sum(kg for _, kg in items), len(items), walkin)
                selesai = rnd_time(mulai, dur)
                server_free[k] = selesai
                tik.update(status="Selesai", dipanggil_pada=panggil, mulai_dilayani=mulai, selesai_pada=selesai,
                           dilayani_oleh=petugas[k])
                tid = f"TR{len(trx_rows)+1:05d}"
                total = 0
                for ik, kg in items:
                    h = harga_pada(ik, mulai)
                    itrx_rows.append(dict(id=f"IT{len(itrx_rows)+1:05d}", transaksi_id=tid, jenis_ikan_id=ik,
                                          berat_kg=float(kg), harga_snapshot_per_kg=h, subtotal=int(kg * h)))
                    total += int(kg * h)
                    stok[ik]["sisa"] -= kg; stok[ik]["terjual_kg"] += kg
                metode = rng.choice(["tunai", "transfer"], p=[.74, .26])
                batal = rng.random() < .015
                trx_rows.append(dict(id=tid, sumber="antrean", tiket_id=tik["id"], pesanan_id=None, user_id=uid,
                                     metode_bayar=metode, status_bayar="lunas", total=total, dicatat_oleh=petugas[k],
                                     dibuat_pada=fmt(selesai), dibatalkan=batal,
                                     alasan_batal="salah input berat, dicatat ulang" if batal else None))
                if batal:   # transaksi dibatalkan lalu dicatat ulang dengan nilai benar (item disalin)
                    tid2 = f"TR{len(trx_rows)+1:05d}"
                    for it in [x for x in itrx_rows if x["transaksi_id"] == tid]:
                        itrx_rows.append({**it, "id": f"IT{len(itrx_rows)+1:05d}", "transaksi_id": tid2})
                    trx_rows.append({**trx_rows[-1], "id": tid2, "dibatalkan": False, "alasan_batal": None,
                                     "dibuat_pada": fmt(rnd_time(selesai, rng.uniform(1, 4)))})
            tiket_rows.append(tik)
            hist_dur.append(None)
        tutup = max(server_free + [t["selesai_pada"] or t["waktu_daftar"] for t in tiket_rows if t["sesi_id"] == sid])
        sesi_rows.append(dict(id=sid, pelayaran_id=pid, status="tutup", dibuka_oleh="USR-ADM01", dibuka_pada=fmt(buka),
                              ditutup_pada=fmt(rnd_time(tutup, rng.uniform(2, 15))), batas_menit_tidak_hadir=5,
                              jumlah_petugas=n_ptg))

    # ---- penyesuaian stok (rusak/susut) dan ikan hilang tanpa catatan
    for ik, v in stok.items():
        if rng.random() < .45 and v["sisa"] > 20:
            kg = round(min(v["sisa"] * .5, v["aktual_kg"] * rng.uniform(.004, .02)), 1)
            alasan = rng.choice(["ikan rusak/busuk", "susut timbangan setelah es mencair", "dibagikan ke ABK"])
            peny_rows.append(dict(id=f"PY{len(peny_rows)+1:04d}", stok_id=v["id"], selisih_kg=-kg, alasan=alasan,
                                  dibuat_oleh="USR-ADM01", dibuat_pada=fmt(tiba + timedelta(days=1, hours=6))))
            v["sisa"] -= kg; v["penyesuaian_kg"] -= kg
    for ik, v in stok.items():
        stok_rows.append(dict(id=v["id"], pelayaran_id=pid, jenis_ikan_id=ik, estimasi_kg=v["estimasi_kg"],
                              aktual_kg=v["aktual_kg"], terjual_kg=round(v["terjual_kg"], 1), dicadangkan_kg=0.0,
                              penyesuaian_kg=round(v["penyesuaian_kg"], 1),
                              sisa_hitung_fisik_kg=round(max(v["sisa"], 0), 1)))
    berangkat = tiba + timedelta(days=float(rng.uniform(1, 4)))
    berangkat = berangkat.replace(hour=17, minute=0, second=0, microsecond=0)

# ---------------------------------------------------------------- rapikan ke DataFrame
for t in tiket_rows:
    for c in ["waktu_daftar", "dipanggil_pada", "mulai_dilayani", "selesai_pada"]:
        t[c] = fmt(t[c])
T = dict(
    jenis_ikan=IKAN, harga_acuan=HARGA, pengguna=PENGGUNA, pelayaran=pd.DataFrame(pel_rows),
    stok_pelayaran=pd.DataFrame(stok_rows), penyesuaian_stok=pd.DataFrame(peny_rows),
    sesi_antrean=pd.DataFrame(sesi_rows), tiket_antrean=pd.DataFrame(tiket_rows),
    pesanan=pd.DataFrame(pes_rows), item_pesanan=pd.DataFrame(ipes_rows),
    transaksi=pd.DataFrame(trx_rows), item_transaksi=pd.DataFrame(itrx_rows),
)
T["tiket_antrean"]["nomor_urut"] = T["tiket_antrean"].groupby("sesi_id").cumcount() + 1   # nomor tanpa celah
T["tiket_antrean"]["kode_tampil"] = "A-" + T["tiket_antrean"].nomor_urut.astype(str).str.zfill(3)
T["tiket_antrean"]["sumber"] = "dummy"

# ---------------------------------------------------------------- fitur model waktu tunggu
tk = T["tiket_antrean"].copy()
for c in ["waktu_daftar", "dipanggil_pada", "mulai_dilayani", "selesai_pada"]:
    tk[c] = pd.to_datetime(tk[c])
tk = tk.merge(T["sesi_antrean"][["id", "pelayaran_id", "dibuka_pada", "jumlah_petugas"]].rename(columns={"id": "sesi_id"}))
tk["dibuka_pada"] = pd.to_datetime(tk.dibuka_pada)
it = T["item_transaksi"].merge(T["transaksi"][~T["transaksi"].dibatalkan][["id", "tiket_id"]], left_on="transaksi_id", right_on="id")
agg = it.groupby("tiket_id").agg(total_kg=("berat_kg", "sum"), jumlah_jenis_ikan=("jenis_ikan_id", "nunique"))
fitur = []
for sid, g in tk.groupby("sesi_id"):
    g = g.sort_values("nomor_urut")
    for _, r in g[g.status == "Selesai"].iterrows():
        t0 = r.waktu_daftar
        di_depan = g[(g.nomor_urut < r.nomor_urut) & ((g.dipanggil_pada.isna() & (g.status != "Dibatalkan")) |
                    (g.dipanggil_pada > t0)) & ~((g.status == "Dibatalkan") & (g.selesai_pada <= t0))]
        sedang = g[(g.mulai_dilayani <= t0) & (g.selesai_pada > t0)]
        sel = g[(g.status == "Selesai") & (g.selesai_pada <= t0)].sort_values("selesai_pada").tail(20)
        rata20 = ((sel.selesai_pada - sel.mulai_dilayani).dt.total_seconds() / 60).mean() if len(sel) else np.nan
        fitur.append(dict(
            tiket_id=r.id, sesi_id=sid, pelayaran_id=r.pelayaran_id, sesi_ke=int(sid[-1]),
            jam_daftar=t0.hour + t0.minute / 60, menit_sejak_sesi_dibuka=(t0 - r.dibuka_pada).total_seconds() / 60,
            hari=t0.day_name(), posisi_di_depan=len(di_depan), sedang_dilayani=len(sedang),
            jumlah_petugas=r.jumlah_petugas, walkin=r.user_id is None or pd.isna(r.user_id),
            total_kg=agg.total_kg.get(r.id, 0.0), jumlah_jenis_ikan=agg.jumlah_jenis_ikan.get(r.id, 0),
            rata_durasi_20_terakhir=rata20,
            estimasi_rumus_repo=(len(di_depan) * rata20) if not np.isnan(rata20) else np.nan,
            waktu_tunggu_menit=(r.mulai_dilayani - t0).total_seconds() / 60,
            durasi_layanan_menit=(r.selesai_pada - r.mulai_dilayani).total_seconds() / 60))
F = pd.DataFrame(fitur).round(3)
T["fitur_waktu_tunggu"] = F

os.makedirs(f"{OUT}/clean", exist_ok=True)
for k, df in T.items():
    df.to_csv(f"{OUT}/clean/{k}.csv", index=False)

# ---------------------------------------------------------------- versi mentah (sengaja dikotori)
R = {k: v.copy() for k, v in T.items() if k != "fitur_waktu_tunggu"}
catat = {}
def ambil(df, frac):
    return rng.choice(df.index, max(1, int(len(df) * frac)), replace=False)

# 1) duplikat persis (data terkirim dua kali)
for k, frac in [("transaksi", .02), ("tiket_antrean", .015), ("item_transaksi", .01)]:
    idx = ambil(R[k], frac); R[k] = pd.concat([R[k], R[k].loc[idx]]).sort_index().reset_index(drop=True)
    catat[f"{k}: baris duplikat persis"] = int(len(idx))
# 2) nilai kosong
idx = ambil(R["transaksi"], .012); R["transaksi"].loc[idx, "metode_bayar"] = np.nan
catat["transaksi: metode_bayar kosong"] = int(len(idx))
sel = R["tiket_antrean"][R["tiket_antrean"].status == "Selesai"].index
idx = rng.choice(sel, 9, replace=False); R["tiket_antrean"].loc[idx, "selesai_pada"] = np.nan
catat["tiket_antrean: selesai_pada kosong padahal status Selesai"] = 9
# 3) format tidak konsisten
it = R["item_transaksi"]; it["berat_kg"] = it.berat_kg.astype(object)
idx = ambil(it, .03); it.loc[idx, "berat_kg"] = [str(v).replace(".", ",") for v in it.loc[idx, "berat_kg"]]
catat["item_transaksi: berat_kg pakai koma desimal (teks)"] = int(len(idx))
nama = IKAN.set_index("id").nama
it["nama_ikan"] = it.jenis_ikan_id.map(nama)
idx = ambil(it, .05)
it.loc[idx, "nama_ikan"] = [rng.choice([n.upper(), n.title() + " ", " " + n, n.replace("a", "a", 1)]) for n in it.loc[idx, "nama_ikan"]]
catat["item_transaksi: nama_ikan beda huruf besar/spasi (kolom tambahan khusus versi mentah)"] = int(len(idx))
tr = R["transaksi"]
idx = ambil(tr, .04)
tr.loc[idx, "dibuat_pada"] = [pd.to_datetime(v).strftime("%d/%m/%Y %H:%M") for v in tr.loc[idx, "dibuat_pada"]]
catat["transaksi: dibuat_pada format dd/mm/yyyy HH:MM"] = int(len(idx))
idx = ambil(tr, .03); tr.loc[idx, "metode_bayar"] = tr.loc[idx, "metode_bayar"].str.upper()
catat["transaksi: metode_bayar huruf besar"] = int(len(idx))
# 4) outlier / salah ketik
idx = rng.choice(it[it.berat_kg.map(lambda v: isinstance(v, float))].index, 6, replace=False)
it.loc[idx, "berat_kg"] = it.loc[idx, "berat_kg"].astype(float) * 100
catat["item_transaksi: berat_kg salah ketik x100 (outlier)"] = 6
idx = rng.choice(it[it.berat_kg.map(lambda v: isinstance(v, float))].index, 3, replace=False)
it.loc[idx, "berat_kg"] = -it.loc[idx, "berat_kg"].astype(float)
catat["item_transaksi: berat_kg negatif"] = 3
sel = R["tiket_antrean"][(R["tiket_antrean"].status == "Selesai") & R["tiket_antrean"].selesai_pada.notna()].index
idx = rng.choice(sel, 4, replace=False)
R["tiket_antrean"].loc[idx, "selesai_pada"] = R["tiket_antrean"].loc[idx, "mulai_dilayani"].map(
    lambda v: fmt(pd.to_datetime(v) - timedelta(minutes=3)))
catat["tiket_antrean: selesai_pada lebih awal dari mulai_dilayani"] = 4
R["item_transaksi"] = it
os.makedirs(f"{OUT}/raw", exist_ok=True)
for k, df in R.items():
    df.to_csv(f"{OUT}/raw/{k}.csv", index=False)
with open(f"{OUT}/raw/_catatan_masalah.json", "w") as f:
    json.dump(catat, f, indent=2, ensure_ascii=False)
json.dump({f"{a}|{b}": c for (a, b), c in tak_tercatat.items()}, open(f"{OUT}/clean/_kunci_selisih_tak_tercatat.json", "w"), indent=2)
print({k: len(v) for k, v in T.items()})
print(json.dumps(catat, indent=1, ensure_ascii=False))
