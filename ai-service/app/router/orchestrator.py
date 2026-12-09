import re
from app.intent.classifier import IntentClassifier
from app.llm.client import LlmClient
from app.prompts.templates import build_announcement_prompt, build_chat_system_prompt
from app.rag.retriever import FaissRagRetriever
from app.schemas import (
    AnnouncementDraftRequest,
    AnnouncementDraftResponse,
    ChatRequest,
    ChatResponse,
    IntentName,
    RouteName,
)

OOD_REPLY = (
    "Maaf, saya hanya dapat membantu pertanyaan seputar ikan segar, harga, stok, jadwal kapal, "
    "antrean, atau pemesanan di KM. Karya Lestari. Ada yang bisa saya bantu terkait layanan kami?"
)


def route_for_intent(intent: IntentName) -> RouteName:
    if intent in ("produk_harga", "jadwal_lokasi"):
        return "rag"
    if intent == "antrean_pemesanan":
        return "sop"
    if intent == "keluhan":
        return "escalate"
    return "ood"


class ChatOrchestrator:
    def __init__(self, classifier: IntentClassifier, retriever: FaissRagRetriever, llm: LlmClient) -> None:
        self.classifier = classifier
        self.retriever = retriever
        self.llm = llm

    async def handle_chat(self, req: ChatRequest) -> ChatResponse:
        pred = self.classifier.predict(req.message)
        route = route_for_intent(pred.intent)

        if route == "ood":
            return ChatResponse(
                reply=OOD_REPLY,
                intent=pred.intent,
                confidence=pred.confidence,
                route="ood",
                citations=[],
                escalate_to_admin=False,
                complaint_summary=None,
            )

        retrieved = self.retriever.retrieve(req.message, top_k=3)
        citations = self.retriever.to_citations(retrieved)
        system_prompt = build_chat_system_prompt(
            assistant_name=req.settings.name,
            instruction=req.settings.instruction,
            intent=pred.intent,
            route=route,
            live_context=req.live_context,
            retrieved=retrieved,
        )
        history_msgs = [{"role": item.role, "content": item.content} for item in req.history[-8:]]
        history_msgs.append({"role": "user", "content": req.message})

        reply = await self.llm.generate(
            provider=req.settings.provider,
            model=req.settings.model,
            api_key=req.settings.api_key,
            system_prompt=system_prompt,
            messages=history_msgs,
            thinking=req.settings.thinking,
        )

        is_complaint = route == "escalate"
        summary = f"Keluhan pelanggan: {req.message.strip()}" if is_complaint else None
        return ChatResponse(
            reply=reply,
            intent=pred.intent,
            confidence=pred.confidence,
            route=route,
            citations=citations,
            escalate_to_admin=is_complaint,
            complaint_summary=summary,
        )

    async def draft_announcement(self, req: AnnouncementDraftRequest) -> AnnouncementDraftResponse:
        system_prompt, user_prompt = build_announcement_prompt(req)
        raw = await self.llm.generate(
            provider=req.settings.provider,
            model=req.settings.model,
            api_key=req.settings.api_key,
            system_prompt=system_prompt,
            messages=[{"role": "user", "content": user_prompt}],
            thinking=False,
        )
        title_match = re.search(r"JUDUL:\s*(.+)", raw, flags=re.IGNORECASE)
        body_match = re.search(r"ISI:\s*([\s\S]+)", raw, flags=re.IGNORECASE)
        title = (title_match.group(1).strip() if title_match else f"Info Kapal {req.voyage_name}")[:100]
        message = (body_match.group(1).strip() if body_match else raw.strip())[:1000]
        return AnnouncementDraftResponse(title=title, message=message)
