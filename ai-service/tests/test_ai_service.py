from fastapi import HTTPException
from fastapi.testclient import TestClient
from app.config import settings
from app.intent.classifier import IntentClassifier
from app.llm.client import LlmClient
from app.main import create_app
from app.rag.retriever import FaissRagRetriever


class FakeLlmClient(LlmClient):
    def __init__(self, reply: str = "Ikan Tongkol tersedia Rp 28.000/kg.", error: HTTPException | None = None) -> None:
        self.reply = reply
        self.error = error

    async def generate(self, **kwargs) -> str:  # type: ignore[override]
        if self.error:
            raise self.error
        return self.reply


def make_client(llm: LlmClient | None = None) -> TestClient:
    app = create_app(
        classifier=IntentClassifier(settings.model_path),
        retriever=FaissRagRetriever(settings.knowledge_dir),
        llm=llm or FakeLlmClient(),
    )
    return TestClient(app)


def test_health_endpoint() -> None:
    client = make_client()
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["rag_documents"] >= 4
    assert body["vector_backend"] == "faiss"


def test_intent_predict_normalizes_slang() -> None:
    client = make_client()
    res = client.post("/api/v1/intent/predict", json={"message": "tlong sy mau tahu brp hrg ikan tongkol skrg?"})
    assert res.status_code == 200
    body = res.json()
    assert body["intent"] == "produk_harga"
    assert "tolong saya" in body["normalized_text"]
    assert "berapa harga ikan tongkol sekarang" in body["normalized_text"]
    assert body["confidence"] > 0


def test_chat_routes_five_intents() -> None:
    client = make_client()

    rag = client.post("/api/v1/chat", json={"message": "berapa harga ikan tongkol hari ini?"})
    assert rag.status_code == 200
    assert rag.json()["route"] == "rag"
    assert len(rag.json()["citations"]) > 0
    assert rag.json()["escalate_to_admin"] is False

    sop = client.post("/api/v1/chat", json={"message": "gimana cara ambil nomor antrean dan preorder?"})
    assert sop.status_code == 200
    assert sop.json()["route"] == "sop"

    esc = client.post(
        "/api/v1/chat",
        json={"message": "kecewa banget ikan tongkol yang dikirim bau dan busuk"},
    )
    assert esc.status_code == 200
    assert esc.json()["route"] == "escalate"
    assert esc.json()["escalate_to_admin"] is True
    assert esc.json()["complaint_summary"]

    ood = client.post("/api/v1/chat", json={"message": "tolong buatkan puisi tentang bulan"})
    assert ood.status_code == 200
    assert ood.json()["route"] == "ood"
    assert ood.json()["intent"] == "luar_konteks"


def test_announcement_draft_parses_structured_output() -> None:
    fake = FakeLlmClient(reply="JUDUL: Kapal Perdana Tiba Besok\nISI: Ikan tongkol dan cakalang segar siap dipesan mulai pukul 06.00 WIB.")
    client = make_client(fake)
    res = client.post(
        "/api/v1/announcements/draft",
        json={
            "voyage_name": "Pelayaran Perdana",
            "status": "tiba",
            "arrival_at": "2026-12-10 06:00 WIB",
            "estimated_tons": 12,
        },
    )
    assert res.status_code == 200
    assert res.json()["title"] == "Kapal Perdana Tiba Besok"
    assert "tongkol" in res.json()["message"].lower()


def test_invalid_inputs_and_upstream_errors() -> None:
    client = make_client()
    assert client.post("/api/v1/chat", json={"message": "???"}).status_code == 400
    assert client.post("/api/v1/chat", json={"message": ""}).status_code == 422

    timeout_client = make_client(FakeLlmClient(error=HTTPException(status_code=504, detail="Layanan AI terlalu lama merespons. Coba lagi.")))
    res_504 = timeout_client.post("/api/v1/chat", json={"message": "harga ikan tongkol berapa?"})
    assert res_504.status_code == 504
    assert "terlalu lama" in res_504.json()["message"].lower()

    quota_client = make_client(FakeLlmClient(error=HTTPException(status_code=502, detail="Kuota layanan AI sedang habis atau penuh. Coba lagi nanti.")))
    res_502 = quota_client.post("/api/v1/chat", json={"message": "harga ikan tongkol berapa?"})
    assert res_502.status_code == 502


def test_llm_client_supports_both_gemini_and_deepseek(monkeypatch) -> None:
    import asyncio
    import httpx
    from app.config import settings as app_settings

    captured: list[tuple[str, dict]] = []

    class MockResponse:
        def __init__(self, status_code: int, body: dict) -> None:
            self.status_code = status_code
            self._body = body

        def json(self) -> dict:
            return self._body

    class MockAsyncClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url: str, **kwargs):
            captured.append((url, kwargs))
            if "generativelanguage.googleapis.com" in url:
                return MockResponse(200, {"candidates": [{"content": {"parts": [{"text": "Jawaban Gemini"}]}}]})
            return MockResponse(200, {"choices": [{"message": {"content": "Jawaban DeepSeek"}}]})

    monkeypatch.setattr(httpx, "AsyncClient", MockAsyncClient)
    llm = LlmClient()

    gemini_reply = asyncio.run(
        llm.generate(
            provider="gemini",
            model="gemini-2.5-flash",
            api_key="AIzaTestKey123",
            system_prompt="System",
            messages=[{"role": "user", "content": "Halo"}],
        )
    )
    assert gemini_reply == "Jawaban Gemini"
    assert "gemini-2.5-flash:generateContent" in captured[0][0]

    deepseek_reply = asyncio.run(
        llm.generate(
            provider="deepseek",
            model="deepseek-flash",
            api_key="sk-test-deepseek",
            system_prompt="System",
            messages=[{"role": "user", "content": "Halo"}],
        )
    )
    assert deepseek_reply == "Jawaban DeepSeek"
    assert captured[1][1]["json"]["model"] == "deepseek-flash"
    assert captured[1][1]["json"]["thinking"] == {"type": "disabled"}
    client = LlmClient()
    assert client.resolve_model("deepseek", "deepseek-chat") == "deepseek-flash"
    assert client.resolve_model("deepseek", "deepseek-reasoner") == "deepseek-v4-pro"

    # Pastikan API key Gemini (AIza...) tidak dikirim ke DeepSeek jika tidak ada key DeepSeek
    monkeypatch.setattr(app_settings, "deepseek_api_key", "")
    try:
        asyncio.run(
            llm.generate(
                provider="deepseek",
                model="deepseek-chat",
                api_key="AIzaTestKey123",
                system_prompt="System",
                messages=[{"role": "user", "content": "Halo"}],
            )
        )
        assert False, "Harusnya melempar HTTPException 503"
    except HTTPException as exc:
        assert exc.status_code == 503


def test_queue_estimate_validates_token_and_input(monkeypatch) -> None:
    monkeypatch.setattr(settings, "ai_internal_token", "fixture-token")
    client = make_client()
    path = "/api/v1/queue/estimate"
    payload = {"waiting_ahead": 10, "called_ahead": 2, "recent_service_minutes": 4, "minutes_since_open": 20}
    assert client.post(path, json=payload).status_code == 401
    headers = {"X-Internal-Token": "fixture-token"}
    assert client.post(path, json={**payload, "waiting_ahead": -1}, headers=headers).status_code == 422
    result = client.post(path, json=payload, headers=headers)
    assert result.status_code == 200
    assert type(result.json()["estimate_minutes"]) is int
    assert result.json()["estimate_minutes"] >= 0

def test_runtime_keeps_baseline_complaint_routing() -> None:
    import csv
    from pathlib import Path
    from app.config import settings
    from app.intent.classifier import IntentClassifier

    candidate = IntentClassifier(settings.model_path)
    baseline = IntentClassifier(settings.model_path)
    baseline.pipeline = candidate.pipeline.previous
    root = Path(__file__).resolve().parents[1]
    for path in (root / "data/intent_test.csv", root / "evaluation/intent_challenge.tsv",
                 root / "evaluation/intent_boundary.tsv"):
        with path.open(encoding="utf-8-sig", newline="") as source:
            messages = ([row["text"] for row in csv.DictReader(source)] if path.suffix == ".csv"
                        else [row[1] for row in csv.reader(source, delimiter="\t")])
        for message in messages:
            assert (candidate.predict(message).intent == "keluhan") == (
                baseline.predict(message).intent == "keluhan")
