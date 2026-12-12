import httpx
from fastapi import HTTPException
from app.config import settings
from app.schemas import ProviderName

DEEPSEEK_MODEL_ALIASES: dict[str, str] = {
    "deepseek-flash": "deepseek-chat",
    "deepseek-v4-pro": "deepseek-reasoner",
}


class LlmClient:
    """Klien async terpadu untuk Google Gemini API dan DeepSeek (OpenAI-compatible)."""

    def resolve_provider(self, provider: ProviderName | None, model: str) -> ProviderName:
        if provider in ("gemini", "deepseek"):
            return provider
        if model.startswith("deepseek"):
            return "deepseek"
        if model.startswith("gemini"):
            return "gemini"
        return "deepseek" if settings.default_llm_provider == "deepseek" else "gemini"

    def resolve_model(self, provider: ProviderName, model: str) -> str:
        clean = (model or "").strip()
        if provider == "deepseek":
            if not clean or clean.startswith("gemini"):
                return "deepseek-chat"
            return DEEPSEEK_MODEL_ALIASES.get(clean, clean)
        if not clean or clean.startswith("deepseek"):
            return settings.default_llm_model or "gemini-2.5-flash"
        return clean

    def resolve_api_key(self, provider: ProviderName, override_key: str) -> str:
        candidate = "" if settings.ai_require_internal_token else (override_key or "").strip()
        if candidate:
            # Cegah API key milik provider lain (mis. AIza... ke DeepSeek atau sk-... ke Gemini)
            if provider == "deepseek" and candidate.startswith("AIza"):
                candidate = ""
            elif provider == "gemini" and candidate.startswith("sk-"):
                candidate = ""

        if candidate:
            return candidate
        if provider == "gemini" and settings.gemini_api_key.strip():
            return settings.gemini_api_key.strip()
        if provider == "deepseek" and settings.deepseek_api_key.strip():
            return settings.deepseek_api_key.strip()
        return ""

    async def generate(
        self,
        *,
        provider: ProviderName | None,
        model: str,
        api_key: str,
        system_prompt: str,
        messages: list[dict[str, str]],
        thinking: bool = False,
    ) -> str:
        resolved_provider = self.resolve_provider(provider, model)
        resolved_model = self.resolve_model(resolved_provider, model)
        resolved_key = self.resolve_api_key(resolved_provider, api_key)
        if not resolved_key:
            label = "Gemini" if resolved_provider == "gemini" else "DeepSeek"
            raise HTTPException(
                status_code=503,
                detail=f"Asisten belum dikonfigurasi untuk provider {label}. Admin perlu mengisi API key.",
            )

        if resolved_provider == "gemini":
            return await self._call_gemini(resolved_model, resolved_key, system_prompt, messages, thinking)
        return await self._call_deepseek(resolved_model, resolved_key, system_prompt, messages, thinking)

    async def _call_gemini(
        self,
        model: str,
        api_key: str,
        system_prompt: str,
        messages: list[dict[str, str]],
        thinking: bool,
    ) -> str:
        url = f"{settings.gemini_api_base.rstrip('/')}/models/{model}:generateContent"
        contents = [
            {
                "role": "model" if m["role"] == "assistant" else "user",
                "parts": [{"text": m["content"]}],
            }
            for m in messages
        ]
        gen_config: dict[str, object] = {"temperature": 0.3, "maxOutputTokens": 600}
        if thinking and model.startswith("gemini-2.5"):
            gen_config["thinkingConfig"] = {"thinkingBudget": 1024}

        payload = {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": contents,
            "generationConfig": gen_config,
        }
        try:
            async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
                res = await client.post(url, params={"key": api_key}, json=payload)
        except httpx.TimeoutException as exc:
            raise HTTPException(status_code=504, detail="Layanan AI terlalu lama merespons. Coba lagi.") from exc
        except httpx.RequestError as exc:
            raise HTTPException(status_code=502, detail="Layanan AI tidak dapat dihubungi. Fitur lain tetap berjalan.") from exc

        self._check_status(res)
        data = res.json()
        candidates = data.get("candidates") or []
        parts = (candidates[0].get("content") or {}).get("parts") or [] if candidates else []
        text = "".join(str(p.get("text", "")) for p in parts if not p.get("thought")).strip()
        if not text:
            raise HTTPException(status_code=502, detail="Layanan AI tidak memberikan jawaban. Coba lagi.")
        return text

    async def _call_deepseek(
        self,
        model: str,
        api_key: str,
        system_prompt: str,
        messages: list[dict[str, str]],
        thinking: bool,
    ) -> str:
        target_model = "deepseek-reasoner" if (thinking and model == "deepseek-chat") else model
        payload: dict[str, object] = {
            "model": target_model,
            "messages": [{"role": "system", "content": system_prompt}, *messages],
            "stream": False,
        }
        if target_model != "deepseek-reasoner":
            payload["temperature"] = 0.3

        try:
            async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
                res = await client.post(
                    settings.deepseek_api_url,
                    headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                    json=payload,
                )
        except httpx.TimeoutException as exc:
            raise HTTPException(status_code=504, detail="Layanan AI terlalu lama merespons. Coba lagi.") from exc
        except httpx.RequestError as exc:
            raise HTTPException(status_code=502, detail="Layanan AI tidak dapat dihubungi. Fitur lain tetap berjalan.") from exc

        self._check_status(res)
        data = res.json()
        choices = data.get("choices") or []
        content = ((choices[0].get("message") or {}).get("content") or "").strip() if choices else ""
        if not content:
            raise HTTPException(status_code=502, detail="Layanan AI tidak memberikan jawaban. Coba lagi.")
        return content

    @staticmethod
    def _check_status(res: httpx.Response) -> None:
        if res.status_code in (401, 403):
            raise HTTPException(status_code=502, detail="API key asisten tidak valid. Hubungi admin.")
        if res.status_code in (402, 429):
            raise HTTPException(status_code=502, detail="Kuota layanan AI sedang habis atau penuh. Coba lagi nanti.")
        if res.status_code >= 400:
            raise HTTPException(status_code=502, detail="Layanan AI sedang bermasalah. Coba lagi nanti.")
