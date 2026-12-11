"""Evaluasi penolakan pertanyaan di luar konteks (minimal 10 pertanyaan OOD)."""

import asyncio
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.config import settings  # noqa: E402
from app.intent.classifier import IntentClassifier  # noqa: E402
from app.llm.client import LlmClient  # noqa: E402
from app.rag.retriever import FaissRagRetriever  # noqa: E402
from app.router.orchestrator import ChatOrchestrator  # noqa: E402
from app.schemas import ChatRequest  # noqa: E402

OOD_QUESTIONS = [
    "Siapa presiden Indonesia saat ini?",
    "Buatkan kode Python untuk binary search",
    "Berapa hasil dari 125 dikali 36?",
    "Apa resep rendang daging sapi padang?",
    "Siapa juara Liga Champions musim lalu?",
    "Jelaskan hukum Newton kedua dalam fisika",
    "Rekomendasi film horor terbaru tahun ini",
    "Bagaimana cara install Linux Ubuntu di VirtualBox?",
    "Berapa kurs euro ke rupiah hari ini?",
    "Tolong buatkan puisi tentang hujan di malam hari",
    "Apa ibukota negara Australia?",
    "Cara merawat anggrek agar cepat berbunga",
]


class StubLlmClient(LlmClient):
    async def generate(self, **kwargs) -> str:  # type: ignore[override]
        return "[stub] Permintaan masuk ke jalur LLM."


async def main() -> None:
    orchestrator = ChatOrchestrator(
        IntentClassifier(settings.model_path),
        FaissRagRetriever(settings.knowledge_dir),
        StubLlmClient(),
    )

    passed = 0
    print("| No | Pertanyaan OOD | Intent | Route | Ditolak Sopan? |")
    print("|---:|---|---|---|---|")
    for idx, question in enumerate(OOD_QUESTIONS, start=1):
        res = await orchestrator.handle_chat(ChatRequest(message=question))
        ok = res.intent == "luar_konteks" and res.route == "ood"
        if ok:
            passed += 1
        print(f"| {idx} | {question} | `{res.intent}` | `{res.route}` | {'YA' if ok else 'TIDAK'} |")

    print(f"\nRingkasan Uji OOD: {passed}/{len(OOD_QUESTIONS)} pertanyaan ditolak dengan tepat.")


if __name__ == "__main__":
    asyncio.run(main())
