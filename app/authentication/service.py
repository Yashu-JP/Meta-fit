from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timezone
from urllib.parse import urlencode

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.core.exceptions import IntegrationNotConfigured, MetaFitError, ValidationError
from app.core.security import create_access_token, create_oauth_state
from app.users.models import User

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PBKDF2_ITERATIONS = 240_000


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def hash_password(password: str) -> str:
    """Hash a password with PBKDF2-HMAC-SHA256 and a per-user random salt."""
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored or not stored.startswith("pbkdf2_sha256$"):
        return False
    try:
        _scheme, iterations, salt_b64, digest_b64 = stored.split("$", 3)
        salt = base64.urlsafe_b64decode(salt_b64 + "=" * (-len(salt_b64) % 4))
        expected = base64.urlsafe_b64decode(digest_b64 + "=" * (-len(digest_b64) % 4))
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, int(iterations))
        return hmac.compare_digest(candidate, expected)
    except (ValueError, TypeError):
        return False


def _normalize_email(value: str) -> str:
    return (value or "").strip().lower()


def signup_user(db: Session, name: str, email: str, password: str) -> User:
    errors: dict[str, str] = {}
    clean_name = (name or "").strip()
    clean_email = _normalize_email(email)
    if len(clean_name) < 2:
        errors["name"] = "Enter your full name (at least 2 characters)."
    elif len(clean_name) > 120:
        errors["name"] = "Name must be 120 characters or fewer."
    if not EMAIL_RE.match(clean_email):
        errors["email"] = "Enter a valid email address."
    if len(password or "") < 8:
        errors["password"] = "Use a password with at least 8 characters."
    elif len(password or "") > 128:
        errors["password"] = "Password must be 128 characters or fewer."
    if errors:
        raise ValidationError("Please review the highlighted fields.", {"fields": errors})

    existing = db.scalar(select(User).where(User.email == clean_email))
    if existing:
        if existing.auth_provider == "google" and not existing.password_hash:
            raise MetaFitError(409, "email_in_use_google", "This email is already registered with Google. Continue with Google to sign in.", {"fields": {"email": "Already registered with Google sign-in."}})
        raise MetaFitError(409, "email_taken", "An account with this email already exists. Sign in instead.", {"fields": {"email": "This email is already registered."}})

    user = User(
        email=clean_email,
        name=clean_name,
        auth_provider="password",
        password_hash=hash_password(password),
        onboarding_complete=False,
        is_active=True,
        last_login_at=datetime.now(timezone.utc).replace(tzinfo=None),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def authenticate_user(db: Session, email: str, password: str) -> User:
    clean_email = _normalize_email(email)
    if not clean_email or not password:
        raise ValidationError("Please review the highlighted fields.", {"fields": {"email": "Enter your email and password."}})
    user = db.scalar(select(User).where(User.email == clean_email))
    if not user or not user.is_active or not verify_password(password, user.password_hash):
        raise MetaFitError(401, "invalid_credentials", "Incorrect email or password. Please try again.")
    user.last_login_at = datetime.now(timezone.utc).replace(tzinfo=None)
    if not user.auth_provider or user.auth_provider == "demo":
        user.auth_provider = "password"
    db.commit()
    db.refresh(user)
    return user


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
    return create_access_token(user.id, email=user.email)


def public_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "avatar_url": user.avatar_url,
        "auth_provider": user.auth_provider,
        "onboarding_complete": bool(user.onboarding_complete),
        "member_since": user.created_at.date().isoformat() if user.created_at else None,
    }
