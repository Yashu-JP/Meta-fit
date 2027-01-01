from __future__ import annotations

from sqlalchemy import Boolean, Column, Date, DateTime, Float, ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import relationship

from app.core.database import Base
from app.users.models import utcnow


class BodyAssessment(Base):
    """An evidence snapshot of the user's actual body state.

    A row is only created from a real photo submission / measurement entry.
    The simulated game avatar never writes to this table.
    """

    __tablename__ = "body_assessments"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(24), nullable=False, default="initial")  # initial | reassessment
    date = Column(Date, nullable=False, index=True, default=lambda: __import__("datetime").date.today())
    consent_given = Column(Boolean, nullable=False, default=False)
    consent_version = Column(String(24), nullable=False, default="v1")
    source = Column(String(40), nullable=False, default="photo_estimate")
    height_cm = Column(Float, nullable=True)
    weight_kg = Column(Float, nullable=True)
    age = Column(Integer, nullable=True)
    gender = Column(String(32), nullable=True)
    measurements = Column(JSON, nullable=False, default=dict)
    composition = Column(JSON, nullable=False, default=dict)
    posture = Column(JSON, nullable=False, default=dict)
    visible_muscle = Column(JSON, nullable=False, default=dict)
    proportions = Column(JSON, nullable=False, default=dict)
    photo_slots = Column(JSON, nullable=False, default=dict)
    photo_quality = Column(JSON, nullable=False, default=dict)
    twin_state = Column(JSON, nullable=False, default=dict)
    confidence = Column(Float, nullable=False, default=0.0)
    confidence_label = Column(String(24), nullable=False, default="Low")
    analysis_notes = Column(Text, nullable=True)
    ai_source = Column(String(48), nullable=False, default="local_visual_estimator")
    summary = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)

    photos = relationship("AssessmentPhoto", back_populates="assessment", cascade="all, delete-orphan")


class AssessmentPhoto(Base):
    """Private on-disk photo reference. Files are stored outside the public upload mount."""

    __tablename__ = "assessment_photos"

    id = Column(Integer, primary_key=True)
    assessment_id = Column(Integer, ForeignKey("body_assessments.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    slot = Column(String(16), nullable=False)  # front | side | back | face
    filename = Column(String(255), nullable=False)
    content_type = Column(String(64), nullable=False)
    size_bytes = Column(Integer, nullable=False, default=0)
    width = Column(Integer, nullable=True)
    height = Column(Integer, nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)

    assessment = relationship("BodyAssessment", back_populates="photos")


class TargetPhysique(Base):
    """The user's independently stored dream-physique choice."""

    __tablename__ = "target_physiques"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    goal_type = Column(String(40), nullable=False, default="athletic")
    label = Column(String(120), nullable=False, default="Athletic physique")
    description = Column(Text, nullable=True)
    reference_filename = Column(String(255), nullable=True)
    reference_content_type = Column(String(64), nullable=True)
    target_state = Column(JSON, nullable=False, default=dict)
    plan = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)


class GameEvolutionState(Base):
    """Simulated progression layer. Never used as evidence of real physical change."""

    __tablename__ = "game_evolution_states"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    xp = Column(Integer, nullable=False, default=0)
    rank = Column(String(24), nullable=False, default="bronze")
    simulated_progress = Column(Float, nullable=False, default=0.0)
    outfit = Column(String(40), nullable=False, default="studio_onyx")
    last_synced_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)


class XpEvent(Base):
    """Server-generated XP ledger. Unique event keys keep awards idempotent."""

    __tablename__ = "xp_events"
    __table_args__ = (UniqueConstraint("user_id", "event_key", name="uq_xp_user_event"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    event_key = Column(String(120), nullable=False)
    category = Column(String(32), nullable=False)
    xp = Column(Integer, nullable=False, default=0)
    reason = Column(String(255), nullable=False, default="")
    evidence = Column(JSON, nullable=False, default=dict)
    date = Column(Date, nullable=False, index=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)


class AchievementAward(Base):
    __tablename__ = "achievement_awards"
    __table_args__ = (UniqueConstraint("user_id", "key", name="uq_achievement_user_key"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    key = Column(String(64), nullable=False)
    label = Column(String(120), nullable=False)
    description = Column(String(255), nullable=False, default="")
    icon = Column(String(32), nullable=False, default="award")
    earned_at = Column(DateTime, nullable=False, default=utcnow)
    evidence = Column(JSON, nullable=False, default=dict)


class RecoveryLog(Base):
    __tablename__ = "recovery_logs"
    __table_args__ = (UniqueConstraint("user_id", "date", name="uq_recovery_user_date"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(Date, nullable=False, index=True)
    sleep_hours = Column(Float, nullable=True)
    rest_day = Column(Boolean, nullable=False, default=False)
    mobility_min = Column(Integer, nullable=False, default=0)
    note = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)


class NutritionPreference(Base):
    __tablename__ = "nutrition_preferences"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    diet_style = Column(String(32), nullable=False, default="balanced")
    meals_per_day = Column(Integer, nullable=False, default=3)
    allergies = Column(Text, nullable=True)
    disliked_foods = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)
