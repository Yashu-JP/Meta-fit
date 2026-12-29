from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.exceptions import ValidationError
from app.core.security import get_current_user
from app.intelligence.fitness_engine.engine import dashboard as build_dashboard
from app.intelligence.rules_engine.service import build_ai_overview
from app.users.models import User

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard")
def dashboard(day: str | None = Query(default=None, alias="date"), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    target_day = date.today()
    if day:
        try:
            target_day = datetime.strptime(day, "%Y-%m-%d").date()
        except ValueError:
            raise ValidationError("Use YYYY-MM-DD for the dashboard date.")
    data = build_dashboard(db, user, target_day)
    data["ai_overview"] = build_ai_overview(data)
    return data
