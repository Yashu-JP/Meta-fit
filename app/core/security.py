from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.config import settings
from app.core.database import get_db

ALGORITHM = "HS256"
COOKIE_NAME = "metafit_token"


def create_access_token(user_id: int, *, is_demo: bool = False, email: str = "") -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "email": email,
        "demo": is_demo,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_expire_minutes),
        "iss": "metafit",
    }
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def decode_token(token: str, *, verify_exp: bool = True) -> dict[str, Any]:
    options = {"verify_exp": verify_exp}
    return jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM], options=options, issuer="metafit")


def create_oauth_state() -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {"purpose": "google_oauth_state", "nonce": now.timestamp(), "exp": now + timedelta(minutes=10), "iss": "metafit"},
        settings.secret_key,
        algorithm=ALGORITHM,
    )


def verify_oauth_state(state: str) -> bool:
    try:
        payload = jwt.decode(state, settings.secret_key, algorithms=[ALGORITHM], issuer="metafit")
        return payload.get("purpose") == "google_oauth_state"
    except jwt.PyJWTError:
        return False


def _extract_token(request: Request) -> str | None:
    header = request.headers.get("Authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    return request.cookies.get(COOKIE_NAME)


def get_current_user(request: Request, db: Session = Depends(get_db)):
    from app.users.models import User

    token = _extract_token(request)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    try:
        payload = decode_token(token)
        user_id = int(payload.get("sub", 0))
    except (jwt.PyJWTError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired or invalid", headers={"WWW-Authenticate": "Bearer"})
    user = db.get(User, user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account not found or inactive")
    return user


def get_optional_user(request: Request, db: Session = Depends(get_db)):
    try:
        return get_current_user(request, db)
    except HTTPException:
        return None
