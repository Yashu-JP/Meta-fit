from __future__ import annotations

from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.authentication.service import (
    build_google_auth_url,
    exchange_google_code,
    issue_token_for,
    public_user,
    upsert_google_user,
    verify_google_credential,
)
from app.config import settings
from app.core.database import get_db
from app.core.exceptions import IntegrationNotConfigured, MetaFitError
from app.core.security import COOKIE_NAME, get_current_user, verify_oauth_state
from app.users.demo_service import create_demo_user
from app.users.models import User

router = APIRouter(prefix="/auth", tags=["authentication"])


class GoogleCredentialPayload(BaseModel):
    credential: str = Field(min_length=20)


def _set_auth_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        max_age=settings.access_token_expire_minutes * 60,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def _login_redirect(query: str) -> RedirectResponse:
    return RedirectResponse(url=f"/?{query}#/login", status_code=302)


@router.get("/google/url")
def google_url():
    return {"configured": settings.google_oauth_configured, "url": build_google_auth_url() if settings.google_oauth_configured else None}


@router.get("/google/callback")
async def google_callback(code: str | None = None, state: str | None = None, error: str | None = None, db: Session = Depends(get_db)):
    if error:
        return _login_redirect("auth=error&reason=" + quote(error))
    if not code or not state or not verify_oauth_state(state):
        return _login_redirect("auth=error&reason=state")
    try:
        claims = await exchange_google_code(code)
        user = upsert_google_user(db, claims)
    except IntegrationNotConfigured:
        return _login_redirect("auth=error&reason=not_configured")
    except MetaFitError:
        return _login_redirect("auth=error&reason=exchange")
    token = issue_token_for(user)
    response = RedirectResponse(url="/?auth=success#/app/home", status_code=302)
    _set_auth_cookie(response, token)
    return response


@router.post("/google")
async def google_credential_login(payload: GoogleCredentialPayload, response: Response, db: Session = Depends(get_db)):
    """Verify a Google ID-token credential (One Tap / GIS button) server-side."""
    claims = await verify_google_credential(payload.credential)
    user = upsert_google_user(db, claims)
    token = issue_token_for(user)
    _set_auth_cookie(response, token)
    return {"access_token": token, "token_type": "bearer", "user": public_user(user)}


@router.post("/demo")
def demo_login(response: Response, db: Session = Depends(get_db)):
    if not settings.allow_demo_workspace:
        raise MetaFitError(403, "demo_disabled", "The sample preview workspace is disabled on this deployment.")
    user = create_demo_user(db)
    token = issue_token_for(user)
    _set_auth_cookie(response, token)
    return {"access_token": token, "token_type": "bearer", "user": public_user(user), "preview": True}


@router.get("/me")
def me(user: User = Depends(get_current_user)):
    return public_user(user)


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(key=COOKIE_NAME, path="/")
    return {"ok": True}
