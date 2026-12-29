from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.activity import service as svc
from app.activity.models import ActivitySession
from app.core.database import get_db
from app.core.exceptions import NotFoundError, ValidationError
from app.core.security import get_current_user
from app.gps.service import clean_route, route_distance_km
from app.users.models import User

router = APIRouter(prefix="/activity", tags=["activity"])


class StepsPayload(BaseModel):
    date: str | None = None
    steps: int = Field(ge=0, le=200000)
    mode: str = "set"
    distance_km: float | None = Field(default=None, ge=0, le=500)
    walking_minutes: int | None = Field(default=None, ge=0, le=1440)
    active_minutes: int | None = Field(default=None, ge=0, le=1440)


class RoutePoint(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    t: int | None = None


class SessionCreate(BaseModel):
    mode: str = "walking"
    started_at: datetime
    ended_at: datetime
    duration_sec: int | None = Field(default=None, ge=1, le=86400)
    distance_km: float | None = Field(default=None, ge=0, le=500)
    steps: int = Field(default=0, ge=0, le=200000)
    max_speed_kmh: float | None = Field(default=None, ge=0, le=80)
    elevation_gain_m: float | None = Field(default=None, ge=0, le=5000)
    calories: float | None = Field(default=None, ge=0, le=10000)
    avg_hr: float | None = Field(default=None, ge=30, le=250)
    max_hr: float | None = Field(default=None, ge=30, le=250)
    route: list[RoutePoint] = []
    source: str = "gps"


def _parse_day(value: str | None) -> date:
    if not value:
        return date.today()
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        raise ValidationError("Use YYYY-MM-DD for dates.")


@router.get("/summary")
def summary(day: str | None = Query(default=None, alias="date"), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return svc.activity_summary(db, user, _parse_day(day))


@router.post("/steps")
def steps(payload: StepsPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    target_day = _parse_day(payload.date)
    if target_day > date.today():
        raise ValidationError("Steps cannot be logged for future dates.")
    if payload.mode not in {"set", "add"}:
        raise ValidationError("Mode must be set or add.")
    row = svc.log_steps(db, user, target_day, payload.model_dump())
    return {"day": svc.serialize_day(row, row.step_goal, target_day)}


@router.get("/sessions")
def sessions(days: int = Query(default=30, ge=1, le=365), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    end = date.today()
    start = end - timedelta(days=days - 1)
    rows = svc._sessions_in_range(db, user.id, start, end)
    return {"items": [svc.serialize_session(s) for s in rows], "count": len(rows)}


@router.post("/sessions")
def create_session(payload: SessionCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.mode not in {"walking", "running"}:
        raise ValidationError("Activity mode must be walking or running.")
    data = payload.model_dump()
    route = clean_route(data.get("route") or [])
    data["route"] = route
    if not data.get("distance_km") and len(route) >= 2:
        data["distance_km"] = route_distance_km(route)
    if not data.get("duration_sec"):
        data["duration_sec"] = max(int((payload.ended_at - payload.started_at).total_seconds()), 1)
    session = svc.create_session(db, user, data)
    return svc.serialize_session(session)


@router.delete("/sessions/{session_id}")
def delete_session(session_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    session = db.scalar(select(ActivitySession).where(ActivitySession.id == session_id, ActivitySession.user_id == user.id))
    if not session:
        raise NotFoundError("Activity session not found.")
    svc.delete_session(db, session)
    return {"ok": True}


@router.get("/analytics")
def analytics(days: int = Query(default=30, ge=7, le=180), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return svc.activity_analytics(db, user, days)


@router.get("/reports")
def reports(period: str = Query(default="weekly"), days: int = Query(default=30, ge=7, le=180), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if period not in {"daily", "weekly", "monthly"}:
        raise ValidationError("Report period must be daily, weekly or monthly.")
    data = svc.activity_analytics(db, user, days)
    if period == "daily":
        rows = data["series"][-14:]
        columns = ["date", "steps", "distance_km", "active_minutes", "calories_burned", "resting_hr"]
    elif period == "weekly":
        rows = data["weekly"]
        columns = ["week_start", "steps", "distance_km", "active_minutes", "sessions", "load"]
    else:
        rows = data["monthly"]
        columns = ["key", "steps", "distance_km", "active_minutes", "days"]
    return {
        "period": period,
        "rows": rows,
        "columns": columns,
        "totals": data["totals"],
        "has_data": data["has_data"],
        "endurance": data["endurance"],
    }
