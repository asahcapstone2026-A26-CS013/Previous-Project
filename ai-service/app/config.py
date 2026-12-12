from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    ai_host: str = "0.0.0.0"
    ai_port: int = 8000
    ai_internal_token: str = ""
    ai_require_internal_token: bool = False

    default_llm_provider: str = "gemini"
    default_llm_model: str = "gemini-2.5-flash"

    gemini_api_key: str = ""
    deepseek_api_key: str = ""
    gemini_api_base: str = "https://generativelanguage.googleapis.com/v1beta"
    deepseek_api_url: str = "https://api.deepseek.com/chat/completions"

    llm_timeout_seconds: float = 30.0

    base_dir: Path = Path(__file__).resolve().parent.parent
    model_path: Path = base_dir / "models" / "intent_classifier.joblib"
    knowledge_dir: Path = Path(__file__).resolve().parent / "rag" / "knowledge"


settings = Settings()
