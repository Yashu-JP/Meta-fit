from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.exceptions import NotFoundError, ValidationError
from app.core.security import get_current_user
from app.users.models import User
from app.workouts import service as svc
from app.workouts.models import Workout

router = APIRouter(prefix="/workouts", tags=["workouts"])


class ExerciseIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    muscle_group: str = Field(default="Full Body", max_length=80)
    sets: int = Field(default=3, ge=1, le=20)
    reps: int = Field(default=10, ge=1, le=200)
    weight_kg: float = Field(default=0, ge=0, le=1000)
    rest_sec: int = Field(default=60, ge=0, le=900)
    duration_min: int = Field(default=0, ge=0, le=300)
    completed: bool = False


class WorkoutIn(BaseModel):
    date: str
    name: str = Field(min_length=2, max_length=160)
    focus: str = Field(default="Full Body", min_length=2, max_length=80)
    duration_min: int = Field(default=45, ge=5, le=600)
    status: str = "planned"
    notes: str | None = None
    exercises: list[ExerciseIn] = []


class WorkoutUpdate(BaseModel):
    date: str | None = None
    name: str | None = Field(default=None, min_length=2, max_length=160)
    focus: str | None = Field(default=None, min_length=2, max_length=80)
    duration_min: int | None = Field(default=None, ge=5, le=600)
    status: str | None = None
    notes: str | None = None
    exercises: list[ExerciseIn] | None = None


class CompletePayload(BaseModel):
    duration_min: int | None = Field(default=None, ge=5, le=600)


class ExercisePatch(BaseModel):
    completed: bool | None = None
    weight_kg: float | None = Field(default=None, ge=0, le=1000)
    reps: int | None = Field(default=None, ge=1, le=200)
    sets: int | None = Field(default=None, ge=1, le=20)
    rest_sec: int | None = Field(default=None, ge=0, le=900)


def _check_date(value: str | None) -> date | None:
    if value is None:
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        raise ValidationError("Use YYYY-MM-DD for workout dates.")


def _validate_workout(status: str, focus: str, exercises: list | None) -> None:
    if status not in {"planned", "completed", "rest"}:
        raise ValidationError("Workout status must be planned, completed or rest.")
    if focus.strip().lower() != "rest" and status != "rest" and exercises is not None and len(exercises) == 0:
        raise ValidationError("Add at least one exercise, or mark the day as a rest day.")


@router.get("/calendar")
def calendar(
    year: int | None = Query(default=None, ge=2000, le=2100),
    month: int | None = Query(default=None, ge=1, le=12),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    today = date.today()
    return svc.calendar_month(db, user.id, year or today.year, month or today.month)


@router.get("/analytics")
def analytics(days: int = Query(default=90, ge=28, le=365), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return svc.workout_analytics(db, user, days)


@router.get("")
def list_workouts(
    day: str | None = Query(default=None, alias="date"),
    start: str | None = None,
    end: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if day:
        rows = svc.workout_day(db, user.id, _check_date(day))
    else:
        start_date = _check_date(start) or (date.today() - timedelta(days=7))
        end_date = _check_date(end) or (date.today() + timedelta(days=7))
        if end_date < start_date:
            raise ValidationError("End date must be on or after start date.")
        if (end_date - start_date).days > 366:
            raise ValidationError("Date range cannot exceed 366 days.")
        rows = svc.workouts_in_range(db, user.id, start_date, end_date)
    return {"items": [svc.serialize_workout(w) for w in rows], "count": len(rows)}


@router.post("")
def create(payload: WorkoutIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _check_date(payload.date)
    _validate_workout(payload.status, payload.focus, [e.model_dump() for e in payload.exercises])
    data = payload.model_dump()
    if data["focus"].strip().lower() == "rest":
        data["status"] = "rest"
        data["exercises"] = []
    workout = svc.create_workout(db, user, data)
    return svc.serialize_workout(workout)


@router.get("/{workout_id}")
def get_one(workout_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    workout = svc._owned_workout(db, user.id, workout_id)
    if not workout:
        raise NotFoundError("Workout not found.")
    return svc.serialize_workout(workout)


@router.put("/{workout_id}")
def update(workout_id: int, payload: WorkoutUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    workout = svc._owned_workout(db, user.id, workout_id)
    if not workout:
        raise NotFoundError("Workout not found.")
    data = payload.model_dump(exclude_unset=True)
    if "date" in data and data["date"]:
        _check_date(data["date"])
    future_status = data.get("status") or workout.status
    future_focus = data.get("focus") or workout.focus
    if data.get("exercises") is not None:
        _validate_workout(future_status, future_focus, data["exercises"])
    elif future_focus.strip().lower() != "rest" and future_status != "rest" and len(workout.exercises) == 0:
        raise ValidationError("Add at least one exercise, or mark the day as a rest day.")
    if future_focus.strip().lower() == "rest":
        data["status"] = "rest"
        data["exercises"] = []
    updated = svc.update_workout(db, workout, data)
    return svc.serialize_workout(updated)


@router.delete("/{workout_id}")
def delete(workout_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    workout = svc._owned_workout(db, user.id, workout_id)
    if not workout:
        raise NotFoundError("Workout not found.")
    svc.delete_workout(db, workout)
    return {"ok": True}


@router.post("/{workout_id}/complete")
def complete(workout_id: int, payload: CompletePayload | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    workout = svc._owned_workout(db, user.id, workout_id)
    if not workout:
        raise NotFoundError("Workout not found.")
    if workout.focus.strip().lower() == "rest":
        raise ValidationError("Rest days cannot be marked as completed workouts.")
    updated = svc.complete_workout(db, workout, payload.duration_min if payload else None)
    return svc.serialize_workout(updated)


@router.patch("/{workout_id}/exercises/{exercise_id}")
def patch_exercise(
    workout_id: int,
    exercise_id: int,
    payload: ExercisePatch,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    workout = db.get(Workout, workout_id)
    if not workout or workout.user_id != user.id:
        raise NotFoundError("Workout not found.")
    exercise = next((ex for ex in workout.exercises if ex.id == exercise_id), None)
    if not exercise:
        raise NotFoundError("Exercise not found in this workout.")
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        if value is not None:
            setattr(exercise, key, value)
    if workout.focus.strip().lower() != "rest" and workout.exercises:
        all_done = all(ex.completed for ex in workout.exercises)
        if all_done and workout.status != "completed":
            workout.status = "completed"
            workout.completed_at = datetime.now()
        elif not all_done and workout.status == "completed":
            workout.status = "planned"
            workout.completed_at = None
    db.commit()
    db.refresh(workout)
    return svc.serialize_workout(workout)
