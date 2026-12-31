from __future__ import annotations

from fastapi import APIRouter

from app.ai.orchestration.gateway import provider_status
from app.config import settings

router = APIRouter(tags=["public-config"])


@router.get("/config/public")
def public_config():
    """Non-secret runtime configuration for the frontend.

    The Maps JavaScript key is a browser key by design; restrict it by HTTP
    referrer in Google Cloud. All other provider secrets stay server-side.
    """
    provider = provider_status()
    return {
        "app_name": settings.app_name,
        "version": settings.app_version,
        "environment": settings.environment,
        "google_oauth_configured": settings.google_oauth_configured,
        "ai_provider": provider["provider"],
        "ai_label": provider["label"],
        "ai_configured": provider["configured"],
        "maps": {"provider": "google" if settings.maps_configured else "google_embed", "api_key": settings.google_maps_api_key or None},
        "uploads": {"max_mb": settings.max_upload_mb},
        "features": {"food_photo_vision": provider["configured"], "body_photo_vision": provider["configured"], "google_maps": True, "google_maps_js": settings.maps_configured, "device_sync": False},
    }


@router.get("/health")
def health():
    return {"status": "ok", "app": settings.app_name, "version": settings.app_version}
