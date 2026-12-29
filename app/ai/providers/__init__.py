from __future__ import annotations

from app.ai.providers.base import GeminiProvider, GrokProvider, TextProvider, VisionProvider
from app.config import settings


def get_text_provider() -> TextProvider | None:
    if settings.gemini_api_key:
        return GeminiProvider(settings.gemini_api_key, settings.gemini_model)
    if settings.grok_api_key:
        return GrokProvider(settings.grok_api_key, settings.grok_model)
    return None


def get_vision_provider() -> VisionProvider | None:
    if settings.gemini_api_key:
        return GeminiProvider(settings.gemini_api_key, settings.gemini_model)
    if settings.grok_api_key:
        return GrokProvider(settings.grok_api_key, settings.grok_model)
    return None


def provider_status() -> dict:
    if settings.gemini_api_key:
        return {"provider": "gemini", "configured": True, "label": "Gemini refinement", "model": settings.gemini_model, "vision": True}
    if settings.grok_api_key:
        return {"provider": "grok", "configured": True, "label": "Grok refinement", "model": settings.grok_model, "vision": True}
    return {
        "provider": "rules",
        "configured": False,
        "label": "Meta-fit rules engine",
        "model": None,
        "vision": False,
        "note": "Deterministic fitness intelligence is active. Add GEMINI_API_KEY or GROK_API_KEY on the server to enable LLM refinement and food-photo recognition.",
    }
