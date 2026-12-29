from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.intelligence.analytics.service import analytics_overview, daily_report
from app.users.models import User

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("/overview")
def overview(period: str = Query(default="weekly"), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return analytics_overview(db, user, period)


@router.get("/daily-report")
def daily(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return daily_report(db, user)
