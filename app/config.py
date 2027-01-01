from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Environment-driven configuration. Never place secrets in frontend code."""

    model_config = SettingsConfigDict(env_file=str(BASE_DIR / ".env"), env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Meta-fit"
    app_version: str = "1.0.0"
    environment: str = "development"
    secret_key: str = "metafit-development-secret-change-me-please-32chars"
    access_token_expire_minutes: int = 60 * 24 * 7
    database_url: str = ""
    cors_origins: str = "http://localhost:8000,http://127.0.0.1:8000"
    cookie_secure: bool = False

    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:8000/api/v1/auth/google/callback"

    google_maps_api_key: str = ""

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.1-flash-lite"
    grok_api_key: str = ""
    grok_model: str = "grok-3-mini"

    fitbit_client_id: str = ""
    fitbit_client_secret: str = ""
    garmin_client_id: str = ""
    garmin_client_secret: str = ""

    max_upload_mb: int = 8

    @property
    def data_dir(self) -> Path:
        path = BASE_DIR / "data"
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def upload_dir(self) -> Path:
        path = self.data_dir / "uploads"
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def twin_photo_dir(self) -> Path:
        """Private storage for consented assessment photos — never mounted publicly."""
        path = self.data_dir / "twin_photos"
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def web_dir(self) -> Path:
        return BASE_DIR / "web"

    @property
    def sqlalchemy_database_url(self) -> str:
        if self.database_url:
            if self.database_url.startswith("sqlite:///./"):
                relative = self.database_url.removeprefix("sqlite:///./")
                db_file = BASE_DIR / relative
                db_file.parent.mkdir(parents=True, exist_ok=True)
                return f"sqlite:///{db_file.as_posix()}"
            return self.database_url
        db_file = self.data_dir / "metafit.db"
        return f"sqlite:///{db_file.as_posix()}"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def google_oauth_configured(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def ai_provider(self) -> str:
        if self.gemini_api_key:
            return "gemini"
        if self.grok_api_key:
            return "grok"
        return "rules"

    @property
    def ai_provider_configured(self) -> bool:
        return bool(self.gemini_api_key or self.grok_api_key)

    @property
    def maps_configured(self) -> bool:
        return bool(self.google_maps_api_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
