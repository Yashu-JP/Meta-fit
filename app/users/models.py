from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, JSON, String, Text

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    name = Column(String(160), nullable=False, default="")
    avatar_url = Column(Text, nullable=True)
    auth_provider = Column(String(32), nullable=False, default="google")
    google_sub = Column(String(128), unique=True, nullable=True)
    password_hash = Column(String(255), nullable=True)
    is_demo = Column(Boolean, nullable=False, default=False)
    is_active = Column(Boolean, nullable=False, default=True)
    onboarding_complete = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    last_login_at = Column(DateTime, nullable=True)


class UserSettings(Base):
    __tablename__ = "user_settings"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    notifications = Column(
        JSON,
        nullable=False,
        default=lambda: {
            "protein_reminder": True,
            "workout_reminder": True,
            "hydration_reminder": True,
            "weekly_report": True,
            "ai_observations": True,
            "recovery_alert": True,
        },
    )
    privacy = Column(JSON, nullable=False, default=lambda: {"location_permission": False, "personalization": True, "research_opt_in": False})
    devices = Column(JSON, nullable=False, default=lambda: {"google_fit": "not_connected", "fitbit": "not_connected", "garmin": "not_connected", "apple_health": "not_connected"})
    appearance = Column(JSON, nullable=False, default=lambda: {"reduce_motion": False, "compact_mode": False})
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)
