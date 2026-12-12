import re
from hmac import compare_digest

import joblib
import sklearn
from pydantic import BaseModel, Field
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from app.config import settings
from app.intent.classifier import IntentClassifier
from app.llm.client import LlmClient
from app.rag.retriever import FaissRagRetriever
from app.router.orchestrator import ChatOrchestrator
from app.schemas import (
    AnnouncementDraftRequest,
    AnnouncementDraftResponse,
    ChatRequest,
    ChatResponse,
    HealthResponse,
    IntentPredictRequest,
    IntentPredictResponse,
)

_HAS_ALNUM_RE = re.compile(r"[\w]", flags=re.UNICODE)


class QueueEstimateRequest(BaseModel):
    waiting_ahead: int = Field(ge=0)
    called_ahead: int = Field(ge=0)
    recent_service_minutes: float = Field(gt=0, allow_inf_nan=False)
    minutes_since_open: float = Field(ge=0, allow_inf_nan=False)


def verify_internal_token(x_internal_token: str = Header(default="")) -> None:
    expected = settings.ai_internal_token.strip()
    if (expected or settings.ai_require_internal_token) and (not expected or not compare_digest(x_internal_token.encode(), expected.encode())):
        raise HTTPException(status_code=401, detail="Akses layanan AI ditolak.")


def create_app(
    classifier: IntentClassifier | None = None,
    retriever: FaissRagRetriever | None = None,
    llm: LlmClient | None = None,
) -> FastAPI:
    app = FastAPI(
        title="KM. Karya Lestari Gen AI Service",
        version="1.0.0",
        description="REST API untuk klasifikasi 5 intent, RAG (FAISS), asisten pelanggan, dan draf pengumuman jadwal kapal.",
    )

    intent_classifier = classifier or IntentClassifier(settings.model_path)
    rag_retriever = retriever or FaissRagRetriever(settings.knowledge_dir)
    llm_client = llm or LlmClient()
    queue_path = settings.base_dir / "models" / "queue_wait.joblib"
    queue_artifact = joblib.load(queue_path) if queue_path.is_file() else None
    if queue_artifact and queue_artifact["sklearn"] != sklearn.__version__:
        queue_artifact = None
    orchestrator = ChatOrchestrator(intent_classifier, rag_retriever, llm_client)

    app.state.orchestrator = orchestrator
    app.state.classifier = intent_classifier
    app.state.retriever = rag_retriever

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_req: Request, exc: HTTPException) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content={"message": str(exc.detail)})

    @app.get("/health", response_model=HealthResponse, tags=["System"])
    async def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            intent_model_loaded=intent_classifier.is_loaded,
            rag_documents=rag_retriever.document_count,
            vector_backend="faiss",
        )

    @app.post(
        "/api/v1/intent/predict",
        response_model=IntentPredictResponse,
        dependencies=[Depends(verify_internal_token)],
        tags=["Intent"],
    )
    async def predict_intent(req: IntentPredictRequest) -> IntentPredictResponse:
        if not _HAS_ALNUM_RE.search(req.message):
            raise HTTPException(status_code=400, detail="Tulis pertanyaan dengan huruf atau angka.")
        pred = intent_classifier.predict(req.message)
        return IntentPredictResponse(
            intent=pred.intent,
            confidence=pred.confidence,
            normalized_text=pred.normalized_text,
            scores=pred.scores,
        )

    @app.post(
        "/api/v1/chat",
        response_model=ChatResponse,
        dependencies=[Depends(verify_internal_token)],
        tags=["Assistant"],
    )
    async def chat(req: ChatRequest) -> ChatResponse:
        if not _HAS_ALNUM_RE.search(req.message):
            raise HTTPException(status_code=400, detail="Tulis pertanyaan dengan huruf atau angka.")
        return await orchestrator.handle_chat(req)

    @app.post(
        "/api/v1/announcements/draft",
        response_model=AnnouncementDraftResponse,
        dependencies=[Depends(verify_internal_token)],
        tags=["Announcements"],
    )
    async def draft_announcement(req: AnnouncementDraftRequest) -> AnnouncementDraftResponse:
        return await orchestrator.draft_announcement(req)

    @app.post("/api/v1/queue/estimate", dependencies=[Depends(verify_internal_token)], tags=["Queue"])
    def estimate_queue(req: QueueEstimateRequest) -> dict[str, int]:
        if not settings.ai_internal_token.strip():
            raise HTTPException(status_code=401, detail="Token layanan belum dikonfigurasi.")
        if queue_artifact is None:
            raise HTTPException(status_code=503, detail="Model antrean belum tersedia.")
        values = req.model_dump()
        prediction = queue_artifact["model"].predict([[values[key] for key in queue_artifact["features"]]])[0]
        return {"estimate_minutes": max(0, int(prediction + 0.5))}

    return app


app = create_app()
