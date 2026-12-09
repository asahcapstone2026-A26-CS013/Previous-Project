from app.rag.retriever import RetrievedChunk
from app.schemas import AnnouncementDraftRequest, IntentName, LiveContext, RouteName


def format_live_context(ctx: LiveContext) -> str:
    lines = [
        f"Usaha: {ctx.business.name}. Alamat dermaga: {ctx.business.address}. Telepon admin: {ctx.business.phone}.",
        "Daftar ikan aktif (harga acuan/kg & stok tersisa):",
    ]
    if ctx.fishes:
        for fish in ctx.fishes:
            lines.append(f"- {fish.name}: Rp {fish.price:,}/kg, stok {fish.stock:g} kg".replace(",", "."))
    else:
        lines.append("- Belum ada data ikan aktif.")

    lines.append("Jadwal pelayaran aktif:")
    if ctx.voyages:
        for voyage in ctx.voyages:
            lines.append(
                f"- {voyage.name} (status: {voyage.status}, perkiraan tiba: {voyage.arrival_at}, estimasi: {voyage.estimated_tons:g} ton)"
            )
    else:
        lines.append("- Belum ada jadwal kapal aktif.")

    lines.append(f"Status sesi antrean saat ini: {'DIBUKA' if ctx.queue_open else 'DITUTUP'}.")
    return "\n".join(lines)


def format_rag_context(retrieved: list[RetrievedChunk]) -> str:
    if not retrieved:
        return "- Tidak ada potongan dokumen spesifik yang cocok."
    parts = []
    for item in retrieved:
        parts.append(f"[{item.chunk.source} - {item.chunk.section}]\n{item.chunk.content}")
    return "\n\n".join(parts)


def build_chat_system_prompt(
    assistant_name: str,
    instruction: str,
    intent: IntentName,
    route: RouteName,
    live_context: LiveContext,
    retrieved: list[RetrievedChunk],
) -> str:
    route_guidance = {
        "rag": "Jawab pertanyaan produk, harga, stok, jadwal kapal, atau lokasi secara akurat berdasarkan BASIS PENGETAHUAN dan DATA LIVE USAHA.",
        "sop": "Jelaskan langkah antrean atau pre-order berdasarkan BASIS PENGETAHUAN, sertakan status antrean live, dan arahkan pelanggan ke menu Antrean atau Katalog.",
        "escalate": "Pelanggan menyampaikan keluhan. Minta maaf dengan tulus dan sopan, ringkas inti keluhannya dalam satu kalimat, dan sampaikan bahwa keluhan sudah diteruskan ke admin.",
        "ood": "Pertanyaan di luar konteks usaha ikan segar. Tolak dengan sopan dalam 1-2 kalimat dan tawarkan bantuan seputar ikan, jadwal kapal, antrean, atau pemesanan.",
    }[route]

    few_shot = (
        "CONTOH GAYA BAHASA:\n"
        "- Pelanggan: 'brp harga tongkol hari ini?'\n"
        "  Asisten: 'Ikan Tongkol saat ini tersedia Rp 28.000/kg dengan stok yang tertera di Katalog. Anda bisa langsung memesan lewat menu Katalog ya.'\n"
        "- Pelanggan: 'cara antre gmn?'\n"
        "  Asisten: 'Silakan buka menu Antrean saat sesi dibuka admin, lalu tekan Ambil Nomor.'"
    )

    return "\n\n".join(
        [
            f"Kamu adalah {assistant_name}, asisten pelanggan resmi usaha ikan segar {live_context.business.name}.",
            instruction or "Gunakan bahasa Indonesia yang ramah, singkat, dan jelas.",
            "ATURAN WAJIB:\n"
            "1. Jawab HANYA berdasarkan BASIS PENGETAHUAN dan DATA LIVE USAHA di bawah.\n"
            "2. DILARANG mengarang harga, stok, jadwal, atau nomor rekening. Jika informasi tidak ada, katakan belum tersedia dan arahkan ke nomor telepon admin.\n"
            f"3. Intent terdeteksi: {intent} (jalur: {route}). {route_guidance}",
            few_shot,
            f"BASIS PENGETAHUAN (RAG):\n{format_rag_context(retrieved)}",
            f"DATA LIVE USAHA:\n{format_live_context(live_context)}",
        ]
    )


def build_announcement_prompt(req: AnnouncementDraftRequest) -> tuple[str, str]:
    system = (
        "Kamu adalah asisten admin KM. Karya Lestari di Sibolga. "
        "Buat draf pengumuman singkat, ramah, dan informatif untuk pelanggan dalam bahasa Indonesia. "
        "Kembalikan HANYA format dua baris:\n"
        "JUDUL: <judul singkat maksimal 80 karakter>\n"
        "ISI: <isi pengumuman maksimal 400 karakter>"
    )
    user = (
        f"Data pelayaran:\n"
        f"- Nama pelayaran: {req.voyage_name}\n"
        f"- Status kapal: {req.status}\n"
        f"- Perkiraan waktu tiba: {req.arrival_at}\n"
        f"- Estimasi tangkapan: {req.estimated_tons:g} ton\n"
        f"- Catatan tambahan: {req.note or '-'}"
    )
    return system, user
