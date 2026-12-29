from __future__ import annotations

from sqlalchemy import Boolean, Column, Date, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

from app.core.database import Base
from app.users.models import utcnow


class Workout(Base):
    __tablename__ = "workouts"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(Date, nullable=False, index=True)
    name = Column(String(160), nullable=False)
    focus = Column(String(80), nullable=False, default="Full Body")
    duration_min = Column(Integer, nullable=False, default=45)
    status = Column(String(20), nullable=False, default="planned")  # planned | completed | rest
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    updated_at = Column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)
    completed_at = Column(DateTime, nullable=True)

    exercises = relationship(
        "WorkoutExercise",
        back_populates="workout",
        cascade="all, delete-orphan",
        order_by="WorkoutExercise.order_index",
        lazy="selectin",
    )


class WorkoutExercise(Base):
    __tablename__ = "workout_exercises"

    id = Column(Integer, primary_key=True)
    workout_id = Column(Integer, ForeignKey("workouts.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    muscle_group = Column(String(80), nullable=False, default="Full Body")
    sets = Column(Integer, nullable=False, default=3)
    reps = Column(Integer, nullable=False, default=10)
    weight_kg = Column(Float, nullable=False, default=0.0)
    rest_sec = Column(Integer, nullable=False, default=60)
    duration_min = Column(Integer, nullable=False, default=0)
    completed = Column(Boolean, nullable=False, default=False)
    order_index = Column(Integer, nullable=False, default=0)

    workout = relationship("Workout", back_populates="exercises")
