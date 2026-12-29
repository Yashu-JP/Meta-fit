from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.ai.orchestration.gateway import provider_status, refine_text
from app.ai.providers.base import parse_json_object
from app.core.database import get_db
from app.core.security import get_current_user
from app.intelligence.rules_engine.service import (
    SUGGESTED_QUESTIONS,
    answer_question,
    build_intelligence,
    llm_refinement_prompt,
)
from app.users.models import User

router = APIRouter(prefix="/ai", tags=["ai"])


class ChatPayload(BaseModel):
    message: str = Field(min_length=2, max_length=600)


@router.get("/status")
def status():
    provider = provider_status()
    return {
        **provider,
        "engine": "Meta-fit rules engine" + (f" + {provider['label']} refinement" if provider["configured"] else ""),
        "capabilities": {
            "deterministic_observations": True,
            "structured_chat": True,
            "llm_refinement": provider["configured"],
            "food_photo_vision": provider["configured"],
        },
        "privacy_note": "Profile and fitness data stay in this deployment. If an LLM key is configured, only de-identified summary metrics are sent when refining an answer.",
    }


@router.get("/observations")
def observations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return build_intelligence(db, user)


@router.post("/chat")
async def chat(payload: ChatPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    intelligence = build_intelligence(db, user)
    answer = answer_question(db, user, payload.message, intelligence=intelligence)
    provider = provider_status()
    if provider["configured"]:
        refined = await refine_text(
            llm_refinement_prompt(answer),
            system="You are a careful fitness analyst. Use only supplied facts and return strict JSON only.",
            max_tokens=300,
        )
        parsed = parse_json_object(refined or "")
        if parsed:
            changed = False
            for key in ("analysis", "recommendation"):
                value = parsed.get(key)
                if isinstance(value, str) and 20 <= len(value.strip()) <= 900:
                    answer[key] = value.strip()
                    changed = True
            if changed:
                answer["llm_refined"] = True
                answer["engine"] = f"Meta-fit rules engine + {provider['label']}"
    return answer


@router.get("/suggestions")
def suggestions():
    return {"items": SUGGESTED_QUESTIONS}
