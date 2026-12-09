from typing import Literal
from pydantic import BaseModel, Field

IntentName = Literal[
    "produk_harga",
    "jadwal_lokasi",
    "antrean_pemesanan",
    "keluhan",
    "luar_konteks",
]
RouteName = Literal["rag", "sop", "escalate", "ood"]
ProviderName = Literal["gemini", "deepseek"]


class HealthResponse(BaseModel):
    status: str = "ok"
    intent_model_loaded: bool
    rag_documents: int
    vector_backend: str = "faiss"


class IntentPredictRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=500, examples=["brp harga ikan tongkol hari ini?"])


class IntentPredictResponse(BaseModel):
    intent: IntentName
    confidence: float
    normalized_text: str
    scores: dict[str, float]


class HistoryItem(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., max_length=2000)


class BusinessContext(BaseModel):
    name: str = "KM. Karya Lestari"
    address: str = "Dermaga KM. Karya Lestari, Sibolga, Sumatera Utara"
    phone: str = "+62 821-6208-5606"


class FishContext(BaseModel):
    name: str
    price: int
    stock: float


class VoyageContext(BaseModel):
    name: str
    status: str
    arrival_at: str
    estimated_tons: float


class LiveContext(BaseModel):
    business: BusinessContext = Field(default_factory=BusinessContext)
    fishes: list[FishContext] = Field(default_factory=list)
    voyages: list[VoyageContext] = Field(default_factory=list)
    queue_open: bool = False


class AssistantRuntimeSettings(BaseModel):
    name: str = "Asisten Lestari"
    instruction: str = "Gunakan bahasa Indonesia yang ramah, singkat, dan jelas."
    provider: ProviderName | None = None
    model: str = "gemini-2.5-flash"
    api_key: str = ""
    thinking: bool = False


class ChatRequest(BaseModel):
    message: str = Field(
        ...,
        min_length=1,
        max_length=500,
        examples=["Ikan tongkol masih ada stok dan berapa harganya?"],
    )
    history: list[HistoryItem] = Field(default_factory=list, max_length=20)
    live_context: LiveContext = Field(default_factory=LiveContext)
    settings: AssistantRuntimeSettings = Field(default_factory=AssistantRuntimeSettings)


class Citation(BaseModel):
    source: str
    section: str
    score: float


class ChatResponse(BaseModel):
    reply: str
    intent: IntentName
    confidence: float
    route: RouteName
    citations: list[Citation] = Field(default_factory=list)
    escalate_to_admin: bool = False
    complaint_summary: str | None = None


class AnnouncementDraftSettings(BaseModel):
    provider: ProviderName | None = None
    model: str = "gemini-2.5-flash"
    api_key: str = ""


class AnnouncementDraftRequest(BaseModel):
    voyage_name: str = Field(..., min_length=2, max_length=80, examples=["Pelayaran Perdana"])
    status: str = Field(..., min_length=2, max_length=20, examples=["tiba"])
    arrival_at: str = Field(..., min_length=4, max_length=40, examples=["2026-12-10 06:00 WIB"])
    estimated_tons: float = Field(default=0, ge=0, le=1000)
    note: str = Field(default="", max_length=300)
    settings: AnnouncementDraftSettings = Field(default_factory=AnnouncementDraftSettings)


class AnnouncementDraftResponse(BaseModel):
    title: str
    message: str
