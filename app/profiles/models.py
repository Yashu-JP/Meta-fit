from __future__ import annotations

from sqlalchemy import Column, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint

from app.core.database import Base
from app.users.models import utcnow


class Profile(Base):
    __tablename__ = "profiles"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    full_name = Column(String(160), nullable=False, default="")
    email = Column(String(255), nullable=False, default="")
    mobile = Column(String(40), nullable=True)
    occupation = Column(String(120), nullable=True)
    date_of_birth = Column(Date, nullable=True)
    age = Column(Integer, nullable=True)
    gender = Column(String(32), nullable=True)
    height_cm = Column(Float, nullable=True)
    current_weight_kg = Column(Float, nullable=True)
    target_weight_kg = Column(Float, nullable=True)
    body_fat_pct = Column(Float, nullable=True)
    muscle_mass_pct = Column(Float, nullable=True)
    body_build = Column(String(32), nullable=True)
    body_start = Column(String(24), nullable=True)
    body_path = Column(String(24), nullable=True)
    body_photo_url = Column(Text, nullable=True)
    units = Column(String(16), nullable=False, default="metric")

    calorie_intake = Column(Float, nullable=True)
    maintenance_calories = Column(Float, nullable=True)
    calorie_target = Column(Float, nullable=True)
    activity_level = Column(String(40), nullable=True)
    workout_experience = Column(String(40), nullable=True)
    training_frequency = Column(Integer, nullable=True)
    preferred_workout_time = Column(String(32), nullable=True)

    primary_goal = Column(String(40), nullable=True)
    step_goal = Column(Integer, nullable=False, default=8000)
    water_goal_ml = Column(Integer, nullable=False, default=2500)
    protein_target_g = Column(Float, nullable=True)
    weekly_workout_target = Column(Integer, nullable=True)

    created_at = Column(DateTime, nullable=False, default=utcnow)
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)


class WeightLog(Base):
    __tablename__ = "weight_logs"
    __table_args__ = (UniqueConstraint("user_id", "date", name="uq_weight_user_date"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(Date, nullable=False, index=True)
    weight_kg = Column(Float, nullable=False)
    note = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)
