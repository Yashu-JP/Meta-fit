from __future__ import annotations

from sqlalchemy import Column, Date, DateTime, Float, ForeignKey, Integer, JSON, String, UniqueConstraint

from app.core.database import Base
from app.users.models import utcnow


class ActivityDay(Base):
    __tablename__ = "activity_days"
    __table_args__ = (UniqueConstraint("user_id", "date", name="uq_activity_user_date"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(Date, nullable=False, index=True)
    steps = Column(Integer, nullable=False, default=0)
    step_goal = Column(Integer, nullable=False, default=8000)
    distance_km = Column(Float, nullable=False, default=0.0)
    active_minutes = Column(Integer, nullable=False, default=0)
    walking_minutes = Column(Integer, nullable=False, default=0)
    resting_hr = Column(Float, nullable=True)
    exercise_hr = Column(Float, nullable=True)
    vo2max = Column(Float, nullable=True)
    calories_burned = Column(Float, nullable=False, default=0.0)
    sedentary_minutes = Column(Integer, nullable=False, default=0)
    source = Column(String(32), nullable=False, default="manual")
    created_at = Column(DateTime, nullable=False, default=utcnow)
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)


class ActivitySession(Base):
    __tablename__ = "activity_sessions"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    mode = Column(String(16), nullable=False, default="walking")  # walking | running
    started_at = Column(DateTime, nullable=False)
    ended_at = Column(DateTime, nullable=False)
    duration_sec = Column(Integer, nullable=False, default=0)
    distance_km = Column(Float, nullable=False, default=0.0)
    avg_speed_kmh = Column(Float, nullable=False, default=0.0)
    max_speed_kmh = Column(Float, nullable=False, default=0.0)
    avg_pace_sec_km = Column(Float, nullable=False, default=0.0)
    steps = Column(Integer, nullable=False, default=0)
    stride_length_m = Column(Float, nullable=False, default=0.0)
    elevation_gain_m = Column(Float, nullable=False, default=0.0)
    calories = Column(Float, nullable=False, default=0.0)
    route = Column(JSON, nullable=False, default=list)
    avg_hr = Column(Float, nullable=True)
    max_hr = Column(Float, nullable=True)
    source = Column(String(32), nullable=False, default="gps")
    created_at = Column(DateTime, nullable=False, default=utcnow)
