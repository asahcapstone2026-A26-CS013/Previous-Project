"""Dasbor operasional KM. Karya Lestari (DATA DUMMY). Tim A26-CS013, jalur Data Science.
Jalankan dari folder asah-ds:  streamlit run dashboard/app.py
"""
from io import BytesIO
from pathlib import Path

import altair as alt
import pandas as pd
import streamlit as st

D = Path(__file__).resolve().parent.parent / "data" / "hasil_wrangling"
BIRU, ORANYE, ABU = "#257de0", "#f47230", "#c9c9c9"

st.set_page_config(page_title="Dasbor KM. Karya Lestari (dummy)", layout="wide")


@st.cache_data
def defaults():
    return {name: pd.read_csv(D / f"{name}.csv") for name in (
        "jenis_ikan", "pelayaran", "stok_pelayaran", "sesi_antrean", "tiket_antrean",
        "pesanan", "transaksi", "item_transaksi",
    )}


def validated_tables(files):
    tables = defaults()
    seen = set()
    for file in files:
        name = Path(file.name).stem
        if name not in tables or name in seen:
            raise ValueError(f"Nama CSV tidak dikenal atau ganda: {file.name}.")
        if file.size > 5_000_000:
            raise ValueError(f"{file.name} melebihi batas 5 MB.")
        original = tables[name]
        frame = pd.read_csv(BytesIO(file.getvalue()))
        if set(frame.columns) != set(original.columns) or frame.empty:
            raise ValueError(f"Kolom atau isi {file.name} tidak sesuai contoh.")
        for column in frame:
            expected = original[column]
            if pd.api.types.is_bool_dtype(expected):
                flag = frame[column].astype("string").str.lower().map({"true": True, "false": False})
                if flag.isna().any():
                    raise ValueError(f"{file.name}.{column} harus berisi true atau false.")
                frame[column] = flag.astype(bool)
            elif pd.api.types.is_numeric_dtype(expected):
                numeric = pd.to_numeric(frame[column], errors="raise")
                if numeric.isin([float("inf"), float("-inf")]).any():
                    raise ValueError(f"{file.name}.{column} harus berisi angka terbatas.")
                if (pd.api.types.is_integer_dtype(expected) and (numeric.dropna() % 1 != 0).any()):
                    raise ValueError(f"{file.name}.{column} harus berisi bilangan bulat.")
                frame[column] = numeric
            else:
                frame[column] = frame[column].astype("string")
                if column.startswith(("waktu_", "dibuat_", "dipanggil_", "mulai_", "selesai_", "tiba_", "dibuka_", "ditutup_", "berangkat_")):
                    pd.to_datetime(frame[column], errors="raise")
            if expected.notna().all() and frame[column].isna().any():
                raise ValueError(f"{file.name}.{column} wajib diisi.")
        if "id" in frame and (frame.id.isna().any() or frame.id.duplicated().any()):
            raise ValueError(f"{file.name} memiliki ID kosong atau ganda.")
        tables[name] = frame
        seen.add(name)
    for name, column, target in (
        ("stok_pelayaran", "pelayaran_id", "pelayaran"), ("stok_pelayaran", "jenis_ikan_id", "jenis_ikan"),
        ("sesi_antrean", "pelayaran_id", "pelayaran"), ("tiket_antrean", "sesi_id", "sesi_antrean"),
        ("pesanan", "pelayaran_id", "pelayaran"), ("transaksi", "tiket_id", "tiket_antrean"),
        ("transaksi", "pesanan_id", "pesanan"), ("item_transaksi", "transaksi_id", "transaksi"),
        ("item_transaksi", "jenis_ikan_id", "jenis_ikan"),
    ):
        if not tables[name][column].dropna().isin(tables[target].id).all():
            raise ValueError(f"{name}.{column} merujuk ke ID yang tidak ada di {target}.")
    return tables


def muat(tables):
    ikan, pel, stok, sesi, tik, pes, trx, itrx = [tables[t].copy() for t in [
        "jenis_ikan", "pelayaran", "stok_pelayaran", "sesi_antrean", "tiket_antrean",
        "pesanan", "transaksi", "item_transaksi"]]
    for c in ["waktu_daftar", "dipanggil_pada", "mulai_dilayani", "selesai_pada"]:
        tik[c] = pd.to_datetime(tik[c])
    trx["dibuat_pada"] = pd.to_datetime(trx.dibuat_pada)
    trx = trx[~trx.dibatalkan]
    nama = ikan.set_index("id").nama
    sesi_pl = sesi.set_index("id").pelayaran_id
    tik["pelayaran_id"] = tik.sesi_id.map(sesi_pl)
    trx["pelayaran_id"] = trx.tiket_id.map(tik.set_index("id").pelayaran_id).fillna(
        trx.pesanan_id.map(pes.set_index("id").pelayaran_id))
    it = itrx.merge(trx[["id", "sumber", "metode_bayar", "dibuat_pada", "pelayaran_id"]],
                    left_on="transaksi_id", right_on="id", suffixes=("", "_trx"))
    it["ikan"] = it.jenis_ikan_id.map(nama)
    stok["ikan"] = stok.jenis_ikan_id.map(nama)
    pel["label"] = pel.kode + " (" + pd.to_datetime(pel.tiba_aktual).dt.strftime("%d %b") + ")"
    pes["pelayaran_id"] = pes.pelayaran_id
    return pel, stok, tik, pes, trx, it, sorted(nama)


st.title("Dasbor operasional KM. Karya Lestari")
st.warning("Data simulasi. Gunakan CSV sintetis tanpa data pribadi.", icon="⚠️")
with st.sidebar.form("data_simulasi"):
    files = st.file_uploader("Unggah CSV simulasi", type="csv", accept_multiple_files=True,
                             help="Gunakan nama dan kolom seperti contoh pada data/hasil_wrangling.")
    apply = st.form_submit_button("Terapkan CSV")
    reset = st.form_submit_button("Kembalikan data contoh")
if reset:
    st.session_state.pop("dashboard_tables", None)
elif apply:
    try:
        st.session_state["dashboard_tables"] = validated_tables(files)
        st.sidebar.success("Data simulasi diterapkan.")
    except (ValueError, UnicodeError) as error:
        st.sidebar.error(f"CSV ditolak. {error}")
tables = st.session_state.get("dashboard_tables") or defaults()
pel, stok, tik, pes, trx, it, daftar_ikan = muat(tables)

# ---- filter (satu baris di atas)
f1, f2, f3 = st.columns([2, 2, 2])
label_ke_id = dict(zip(pel.label, pel.id))
pilih_pel = f1.multiselect("Pelayaran", list(label_ke_id), placeholder="Semua pelayaran")
tgl_min, tgl_max = tik.waktu_daftar.min().date(), tik.waktu_daftar.max().date()
rentang = f2.date_input("Tanggal", (tgl_min, tgl_max), min_value=tgl_min, max_value=tgl_max)
pilih_ikan = f3.multiselect("Jenis ikan", daftar_ikan, placeholder="Semua jenis")

pid = [label_ke_id[x] for x in pilih_pel] or list(pel.id)
a, b = (rentang if isinstance(rentang, tuple) and len(rentang) == 2 else (tgl_min, tgl_max))
dalam = lambda s: (s.dt.date >= a) & (s.dt.date <= b)
T = tik[tik.pelayaran_id.isin(pid) & dalam(tik.waktu_daftar)]
X = trx[trx.pelayaran_id.isin(pid) & dalam(trx.dibuat_pada)]
I = it[it.transaksi_id.isin(X.id)]
if pilih_ikan:
    I = I[I.ikan.isin(pilih_ikan)]
    X = X[X.id.isin(I.transaksi_id)]
S = stok[stok.pelayaran_id.isin(pid) & (stok.ikan.isin(pilih_ikan) if pilih_ikan else True)]
P = pes[pes.pelayaran_id.isin(pid)]

if T.empty and X.empty:
    st.info("Tidak ada data untuk filter ini.")
    st.stop()

# ---- indikator utama
sel = T[T.status == "Selesai"]
durasi = (sel.selesai_pada - sel.mulai_dilayani).dt.total_seconds() / 60
tunggu = (sel.mulai_dilayani - sel.waktu_daftar).dt.total_seconds() / 60
jam = T.waktu_daftar.dt.hour.value_counts()
k = st.columns(6)
k[0].metric("Jumlah tiket", f"{len(T):,}".replace(",", "."))
k[1].metric("Rata-rata durasi layanan", f"{durasi.mean():.1f} menit".replace(".", ",") if len(sel) else "-")
k[2].metric("Rata-rata waktu tunggu", f"{tunggu.mean():.0f} menit" if len(sel) else "-")
k[3].metric("Jam puncak", f"{jam.idxmax():02d}:00" if len(jam) else "-")
k[4].metric("Porsi pre-order", f"{(X.sumber == 'preorder').mean() * 100:.0f}%" if len(X) else "-")
k[5].metric("Penjualan", f"{I.berat_kg.sum() / 1000:,.1f} ton".replace(".", ","))

sumbu = dict(labelColor="#666666", titleColor="#666666", gridColor="#eeeeee", domainColor=ABU)

kiri, kanan = st.columns(2)
with kiri:
    st.subheader("Tiket antrean per jam daftar")
    d = T.waktu_daftar.dt.hour.value_counts().sort_index().rename_axis("jam").reset_index(name="tiket")
    st.altair_chart(alt.Chart(d).mark_bar(color=BIRU, cornerRadiusTopLeft=4, cornerRadiusTopRight=4).encode(
        x=alt.X("jam:O", title="jam", axis=alt.Axis(**sumbu)), y=alt.Y("tiket:Q", title="tiket", axis=alt.Axis(**sumbu)),
        tooltip=["jam", "tiket"]).properties(height=260), width="stretch")
with kanan:
    st.subheader("Penjualan per jenis ikan")
    d = I.groupby("ikan").berat_kg.sum().div(1000).round(2).reset_index(name="ton")
    st.altair_chart(alt.Chart(d).mark_bar(color=BIRU, cornerRadiusTopRight=4, cornerRadiusBottomRight=4).encode(
        y=alt.Y("ikan:N", sort="-x", title=None, axis=alt.Axis(**sumbu)), x=alt.X("ton:Q", title="ton", axis=alt.Axis(**sumbu)),
        tooltip=["ikan", "ton"]).properties(height=260), width="stretch")

kiri, kanan = st.columns(2)
with kiri:
    st.subheader("Metode bayar")
    d = pd.concat([X[X.sumber == "preorder"].metode_bayar.value_counts().rename_axis("metode").reset_index(name="transaksi").assign(sumber="pre-order"),
                   X[X.sumber == "antrean"].metode_bayar.value_counts().rename_axis("metode").reset_index(name="transaksi").assign(sumber="antrean")])
    st.altair_chart(alt.Chart(d).mark_bar(cornerRadiusTopRight=4, cornerRadiusBottomRight=4).encode(
        y=alt.Y("metode:N", title=None, axis=alt.Axis(**sumbu)), x=alt.X("transaksi:Q", axis=alt.Axis(**sumbu)),
        color=alt.Color("sumber:N", scale=alt.Scale(domain=["antrean", "pre-order"], range=[BIRU, ORANYE]),
                        legend=alt.Legend(orient="top", title=None)),
        yOffset="sumber:N", tooltip=["sumber", "metode", "transaksi"]).properties(height=260), width="stretch")
with kanan:
    st.subheader("Selisih estimasi tangkapan vs hasil timbang")
    d = S.assign(pct=(S.aktual_kg - S.estimasi_kg) / S.estimasi_kg * 100).groupby("ikan").pct.mean().round(1).reset_index()
    st.altair_chart(alt.Chart(d).mark_bar().encode(
        y=alt.Y("ikan:N", sort="x", title=None, axis=alt.Axis(**sumbu)),
        x=alt.X("pct:Q", title="rata-rata selisih (%)", axis=alt.Axis(**sumbu)),
        color=alt.condition("datum.pct < 0", alt.value(ORANYE), alt.value(BIRU)),
        tooltip=[alt.Tooltip("ikan"), alt.Tooltip("pct", title="selisih %")]).properties(height=260), width="stretch")

st.subheader("Rekap stok per pelayaran")
r = S.groupby("pelayaran_id")[["estimasi_kg", "aktual_kg", "terjual_kg", "penyesuaian_kg", "sisa_hitung_fisik_kg"]].sum()
r["tak_tercatat_kg"] = (r.aktual_kg - r.terjual_kg + r.penyesuaian_kg - r.sisa_hitung_fisik_kg).round(1)
r = r.join(pel.set_index("id").label).set_index("label").round(1)
st.dataframe(r, width="stretch")
if (r.tak_tercatat_kg.abs() > 0.5).any():
    st.error("Ada pelayaran dengan ikan yang hilang tanpa catatan (kolom tak_tercatat_kg ≠ 0). Cek ulang pencatatan transaksi.")

with st.expander("Status pre-order"):
    st.dataframe(P.status.value_counts().rename("pesanan"), width="stretch")
st.caption("Filter jenis ikan hanya mengubah penjualan, transaksi, dan stok; tiket antrean tidak terikat jenis ikan. Sumber: CSV aktif pada sesi ini. Data contoh dibuat oleh generate_transaksi_dummy.py.")
