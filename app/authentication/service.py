from __future__ import annotations

from datetime import datetime, timezone
from urllib.parse import urlencode

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.core.exceptions import IntegrationNotConfigured, MetaFitError
from app.core.security import create_access_token, create_oauth_state
from app.users.models import User

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"


def build_google_auth_url() -> str:
    if not settings.google_oauth_configured:
        raise IntegrationNotConfigured("Google OAuth", ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"])
    params = {
        "client_id": settings.google_client_id,
        "redirect_uri": settings.google_redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "access_type": "online",
        "include_granted_scopes": "true",
        "prompt": "select_account",
        "state": create_oauth_state(),
    }
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"


async def _verify_google_id_token(id_token: str) -> dict:
    if not settings.google_client_id:
        raise IntegrationNotConfigured("Google OAuth", ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"])
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(GOOGLE_TOKENINFO_URL, params={"id_token": id_token})
        response.raise_for_status()
        claims = response.json()
    except httpx.HTTPError:
        raise MetaFitError(401, "google_token_invalid", "Google sign-in could not be verified. Please try again.")
    audience = claims.get("aud")
    if audience != settings.google_client_id:
        raise MetaFitError(401, "google_audience_mismatch", "Google token audience does not match this application.")
    if claims.get("iss") not in {"accounts.google.com", "https://accounts.google.com"}:
        raise MetaFitError(401, "google_issuer_mismatch", "Google token issuer is not recognised.")
    if str(claims.get("email_verified", "")).lower() not in {"true", "1"} or not claims.get("email"):
        raise MetaFitError(401, "google_email_unverified", "Your Google email address is not verified.")
    return claims


async def exchange_google_code(code: str) -> dict:
    if not settings.google_oauth_configured:
        raise IntegrationNotConfigured("Google OAuth", ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"])
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            response = await client.post(
                GOOGLE_TOKEN_URL,
                data={
                    "code": code,
                    "client_id": settings.google_client_id,
                    "client_secret": settings.google_client_secret,
                    "redirect_uri": settings.google_redirect_uri,
                    "grant_type": "authorization_code",
                },
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
        response.raise_for_status()
        payload = response.json()
    except httpx.HTTPError:
        raise MetaFitError(401, "google_exchange_failed", "Google sign-in could not be completed. Please try again.")
    id_token = payload.get("id_token")
    if not id_token:
        raise MetaFitError(401, "google_token_missing", "Google did not return an identity token.")
    return await _verify_google_id_token(id_token)


async def verify_google_credential(credential: str) -> dict:
    return await _verify_google_id_token(credential)


def upsert_google_user(db: Session, claims: dict) -> User:
    google_sub = str(claims.get("sub"))
    email = str(claims["email"]).strip().lower()
    user = db.scalar(select(User).where(User.google_sub == google_sub))
    if not user:
        user = db.scalar(select(User).where(User.email == email))
    if user:
        user.google_sub = google_sub
        user.auth_provider = "google"
        user.name = claims.get("name") or user.name or email.split("@")[0]
        if claims.get("picture") and not (user.avatar_url and user.avatar_url.startswith("/uploads/")):
            user.avatar_url = claims["picture"]
    else:
        user = User(
            email=email,
            name=claims.get("name") or email.split("@")[0],
            avatar_url=claims.get("picture"),
            auth_provider="google",
            google_sub=google_sub,
            onboarding_complete=False,
            is_active=True,
        )
        db.add(user)
    user.last_login_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.commit()
    db.refresh(user)
    return user


def issue_token_for(user: User) -> str:
    return create_access_token(user.id, is_demo=user.is_demo, email=user.email)


def public_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "avatar_url": user.avatar_url,
        "auth_provider": user.auth_provider,
        "is_demo": bool(user.is_demo),
        "onboarding_complete": bool(user.onboarding_complete),
        "member_since": user.created_at.date().isoformat() if user.created_at else None,
    }
