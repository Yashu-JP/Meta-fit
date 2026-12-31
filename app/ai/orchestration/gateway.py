"""AI orchestration gateway.

The product's intelligence is local-first: every observation, structured answer
and recommendation is computed by the rules engine from stored data. A hosted
LLM (Gemini or Grok) is an optional refinement layer, and raw model output is
never allowed to invent metrics. API keys stay on the server.
"""

from __future__ import annotations

from app.ai.providers import get_text_provider, get_vision_provider, provider_status

__all__ = ["get_text_provider", "get_vision_provider", "provider_status", "refine_text", "analyze_food_image", "analyze_body_images", "VISION_SYSTEM_PROMPT"]

VISION_SYSTEM_PROMPT = "You identify food from photos and return strict JSON only."


async def refine_text(prompt: str, system: str | None = None, max_tokens: int = 420) -> str | None:
    """Optionally ask the configured LLM to polish language. Returns None on failure."""
    provider = get_text_provider()
    if not provider:
        return None
    try:
        text = await provider.generate(prompt, system=system, max_tokens=max_tokens)
    except Exception:  # pragma: no cover - defensive around third-party providers
        return None
    if not text:
        return None
    return text.strip()


async def analyze_food_image(raw: bytes, content_type: str, hint: str | None = None) -> dict | None:
    provider = get_vision_provider()
    if not provider:
        return None
    try:
        return await provider.analyze_image(raw, content_type, hint)
    except Exception:  # pragma: no cover - defensive around third-party providers
        return None


async def analyze_body_images(images: list[tuple[bytes, str, str]], hints: dict | None = None) -> dict | None:
    provider = get_vision_provider()
    if not provider or not hasattr(provider, "analyze_body_images"):
        return None
    try:
        return await provider.analyze_body_images(images, hints=hints)
    except Exception:  # pragma: no cover - defensive around third-party providers
        return None
