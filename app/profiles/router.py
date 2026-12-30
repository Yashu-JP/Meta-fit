from __future__ import annotations

import re
import uuid
from datetime import date, datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.core.database import get_db
from app.core.exceptions import MetaFitError, NotFoundError, ValidationError
from app.core.security import get_current_user
from app.profiles.models import Profile, WeightLog
from app.profiles.service import (
    calculate_targets,
    get_or_create_profile,
    protein_target_for,
    serialize_profile,
    upsert_weight_log,
)
from app.users.models import User

router = APIRouter(prefix="/profile", tags=["profile"])

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
ALLOWED_UNITS = {"metric", "imperial"}
ALLOWED_GOALS = {"muscle_gain", "fat_loss", "healthy_tracking"}
ALLOWED_ACTIVITY = {"sedentary", "lightly_active", "moderately_active", "very_active", "athlete"}
ALLOWED_EXPERIENCE = {"beginner", "intermediate", "advanced"}
ALLOWED_TIMES = {"early_morning", "morning", "afternoon", "evening", "flexible"}


class OnboardingPayload(BaseModel):
    full_name: str = ""
    email: str = ""
    mobile: str | None = None
    occupation: str | None = None
    date_of_birth: str | None = None
    age: int | None = None
    gender: str | None = None
    height_cm: float | None = None
    current_weight_kg: float | None = None
    target_weight_kg: float | None = None
    body_fat_pct: float | None = None
    units: str = "metric"
    calorie_intake: float | None = None
    maintenance_calories: float | None = None
    calorie_target: float | None = None
    activity_level: str | None = None
    workout_experience: str | None = None
    training_frequency: int | None = None
    preferred_workout_time: str | None = None
    primary_goal: str | None = None
    step_goal: int | None = None
    water_goal_ml: int | None = None


class ProfileUpdate(BaseModel):
    full_name: str | None = None
    email: str | None = None
    mobile: str | None = None
    occupation: str | None = None
    date_of_birth: str | None = None
    age: int | None = None
    gender: str | None = None
    height_cm: float | None = None
    current_weight_kg: float | None = None
    target_weight_kg: float | None = None
    body_fat_pct: float | None = None
    units: str | None = None
    calorie_intake: float | None = None
    maintenance_calories: float | None = None
    calorie_target: float | None = None
    activity_level: str | None = None
    workout_experience: str | None = None
    training_frequency: int | None = None
    preferred_workout_time: str | None = None
    primary_goal: str | None = None
    step_goal: int | None = None
    water_goal_ml: int | None = None
    protein_target_g: float | None = None
    weekly_workout_target: int | None = None


class WeightPayload(BaseModel):
    weight_kg: float = Field(gt=20, lt=400)
    date: str | None = None
    note: str | None = None


def _validate_range(errors: dict, field: str, value, low: float, high: float, label: str) -> None:
    if value is None:
        errors[field] = f"{label} is required."
    elif not (low <= float(value) <= high):
        errors[field] = f"{label} must be between {low:g} and {high:g}."


def _apply_common(profile: Profile, payload: dict) -> dict:
    errors: dict[str, str] = {}
    if "full_name" in payload:
        name = (payload.get("full_name") or "").strip()
        if len(name) < 2:
            errors["full_name"] = "Enter your full name (at least 2 characters)."
    if "email" in payload:
        email = (payload.get("email") or "").strip().lower()
        if not EMAIL_RE.match(email):
            errors["email"] = "Enter a valid email address."
    if payload.get("units") is not None and payload["units"] not in ALLOWED_UNITS:
        errors["units"] = "Units must be metric or imperial."

    for field, label, low, high in [
        ("height_cm", "Height", 100, 250),
        ("current_weight_kg", "Current weight", 30, 350),
        ("target_weight_kg", "Target weight", 30, 350),
    ]:
        if field in payload and payload.get(field) is not None:
            _validate_range(errors, field, payload.get(field), low, high, label)

    if payload.get("age") is not None and not (13 <= int(payload["age"]) <= 100):
        errors["age"] = "Age must be between 13 and 100."
    if payload.get("body_fat_pct") is not None:
        try:
            bf = float(payload["body_fat_pct"])
            if not (3 <= bf <= 70):
                errors["body_fat_pct"] = "Body fat percentage must be between 3 and 70."
        except (TypeError, ValueError):
            errors["body_fat_pct"] = "Enter a body fat percentage between 3 and 70."
    if payload.get("date_of_birth"):
        try:
            dob = datetime.strptime(payload["date_of_birth"], "%Y-%m-%d").date()
            if dob >= date.today():
                errors["date_of_birth"] = "Date of birth must be in the past."
            elif dob.year < 1900:
                errors["date_of_birth"] = "Enter a realistic date of birth."
        except ValueError:
            errors["date_of_birth"] = "Use YYYY-MM-DD format."

    for field, label, low, high in [
        ("calorie_intake", "Current calorie intake", 500, 10000),
        ("maintenance_calories", "Maintenance calories", 700, 10000),
        ("calorie_target", "Daily calorie target", 700, 8000),
    ]:
        if field in payload and payload.get(field) is not None:
            _validate_range(errors, field, payload.get(field), low, high, label)

    enums = [
        ("activity_level", ALLOWED_ACTIVITY, "Select a valid activity level."),
        ("workout_experience", ALLOWED_EXPERIENCE, "Select a valid workout experience."),
        ("preferred_workout_time", ALLOWED_TIMES, "Select a preferred workout time."),
        ("primary_goal", ALLOWED_GOALS, "Select one of the three fitness goals."),
    ]
    for field, allowed, message in enums:
        if field in payload and payload.get(field) is not None and payload[field] not in allowed:
            errors[field] = message
    if "training_frequency" in payload and payload.get("training_frequency") is not None:
        if not (1 <= int(payload["training_frequency"]) <= 7):
            errors["training_frequency"] = "Training frequency must be between 1 and 7 days per week."
    if "step_goal" in payload and payload.get("step_goal") is not None and not (1000 <= int(payload["step_goal"]) <= 50000):
        errors["step_goal"] = "Step goal must be between 1,000 and 50,000."
    if "water_goal_ml" in payload and payload.get("water_goal_ml") is not None and not (500 <= int(payload["water_goal_ml"]) <= 8000):
        errors["water_goal_ml"] = "Water goal must be between 500 ml and 8,000 ml."
    return errors


@router.get("")
def get_profile(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = get_or_create_profile(db, user)
    db.commit()
    return serialize_profile(profile, user)


@router.put("/onboarding")
def complete_onboarding(payload: OnboardingPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    data = payload.model_dump()
    errors = _apply_common(profile := get_or_create_profile(db, user), data)

    required = {
        "full_name": "Full name is required.",
        "email": "Email is required.",
        "height_cm": "Height is required.",
        "current_weight_kg": "Current weight is required.",
        "target_weight_kg": "Target weight is required.",
        "calorie_intake": "Current calorie intake is required.",
        "maintenance_calories": "Maintenance calories are required.",
        "calorie_target": "Daily calorie target is required.",
        "activity_level": "Activity level is required.",
        "workout_experience": "Workout experience is required.",
        "training_frequency": "Training frequency is required.",
        "preferred_workout_time": "Preferred workout time is required.",
        "primary_goal": "Choose a primary fitness goal.",
    }
    for field, message in required.items():
        if data.get(field) in (None, ""):
            errors.setdefault(field, message)
    if data.get("age") is None and not data.get("date_of_birth"):
        errors["age"] = "Enter your age or date of birth."

    if errors:
        raise ValidationError("Please review the highlighted profile fields.", {"fields": errors})

    for field in [
        "full_name", "email", "mobile", "occupation", "gender", "height_cm", "current_weight_kg",
        "target_weight_kg", "units", "calorie_intake", "maintenance_calories", "calorie_target",
        "activity_level", "workout_experience", "training_frequency", "preferred_workout_time", "primary_goal",
    ]:
        if data.get(field) is not None:
            setattr(profile, field, data[field].strip() if isinstance(data[field], str) else data[field])
    profile.email = (data["email"] or "").strip().lower()
    if data.get("mobile") is not None:
        profile.mobile = data["mobile"].strip() or None
    if data.get("occupation") is not None:
        profile.occupation = data["occupation"].strip() or None
    if data.get("gender") is not None:
        profile.gender = data["gender"].strip() or None
    if data.get("date_of_birth"):
        profile.date_of_birth = datetime.strptime(data["date_of_birth"], "%Y-%m-%d").date()
    if data.get("age") is not None:
        profile.age = int(data["age"])
    if data.get("body_fat_pct") is not None:
        profile.body_fat_pct = round(float(data["body_fat_pct"]), 1)
    profile.step_goal = int(data.get("step_goal") or 8000)
    profile.water_goal_ml = int(data.get("water_goal_ml") or 2500)
    profile.weekly_workout_target = int(data.get("training_frequency") or 4)
    profile.protein_target_g = protein_target_for(profile)

    user.name = profile.full_name
    user.email = profile.email
    user.onboarding_complete = True
    upsert_weight_log(db, user.id, date.today(), profile.current_weight_kg, "Starting weight from onboarding")
    db.commit()
    db.refresh(profile)
    return serialize_profile(profile, user)


@router.patch("")
def update_profile(payload: ProfileUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = get_or_create_profile(db, user)
    data = payload.model_dump(exclude_unset=True)
    errors = _apply_common(profile, data)
    if errors:
        raise ValidationError("Please review the highlighted profile fields.", {"fields": errors})

    weight_fields = {"current_weight_kg", "target_weight_kg"}
    old_weight = profile.current_weight_kg
    for field, value in data.items():
        if field in {"date_of_birth"}:
            profile.date_of_birth = datetime.strptime(value, "%Y-%m-%d").date() if value else None
        elif field == "body_fat_pct":
            profile.body_fat_pct = round(float(value), 1) if value is not None else None
        elif field in {"mobile", "occupation", "gender"}:
            setattr(profile, field, (value or "").strip() or None)
        elif field in {"full_name", "email"}:
            setattr(profile, field, value.strip())
        else:
            setattr(profile, field, value)

    if profile.email:
        profile.email = profile.email.lower()
    if "primary_goal" in data and data["primary_goal"]:
        profile.protein_target_g = protein_target_for(profile)
    if "training_frequency" in data and "weekly_workout_target" not in data and data["training_frequency"]:
        profile.weekly_workout_target = int(data["training_frequency"])
    if data.get("full_name"):
        user.name = profile.full_name
    if data.get("email"):
        user.email = profile.email
    if data.get("current_weight_kg") and data["current_weight_kg"] != old_weight:
        upsert_weight_log(db, user.id, date.today(), data["current_weight_kg"], "Updated from profile")
    db.commit()
    db.refresh(profile)
    return serialize_profile(profile, user)


@router.post("/weight")
def log_weight(payload: WeightPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = get_or_create_profile(db, user)
    try:
        day = datetime.strptime(payload.date, "%Y-%m-%d").date() if payload.date else date.today()
    except ValueError:
        raise ValidationError("Use YYYY-MM-DD for the weigh-in date.")
    if day > date.today():
        raise ValidationError("Weigh-ins cannot be logged for future dates.")
    profile.current_weight_kg = round(payload.weight_kg, 1)
    upsert_weight_log(db, user.id, day, payload.weight_kg, payload.note)
    db.commit()
    return {"message": "Weight logged", "weight_kg": profile.current_weight_kg, "date": day.isoformat(), "targets": calculate_targets(profile)}


@router.get("/weights")
def weight_history(days: int = 90, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    days = max(7, min(days, 365))
    rows = db.scalars(select(WeightLog).where(WeightLog.user_id == user.id).order_by(WeightLog.date.asc())).all()
    return {"items": [{"date": r.date.isoformat(), "weight_kg": r.weight_kg, "note": r.note} for r in rows[-days:]]}


@router.post("/avatar")
async def upload_avatar(file: UploadFile = File(...), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    content_type = (file.content_type or "").lower()
    extensions = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}
    if content_type not in extensions:
        raise MetaFitError(415, "unsupported_media", "Upload a JPG, PNG, WEBP or GIF image.")
    raw = await file.read()
    if len(raw) > settings.max_upload_mb * 1024 * 1024:
        raise MetaFitError(413, "file_too_large", f"Image must be smaller than {settings.max_upload_mb} MB.")
    if not raw:
        raise ValidationError("The uploaded image is empty.")

    folder = settings.upload_dir / "avatars"
    folder.mkdir(parents=True, exist_ok=True)
    ext = extensions[content_type]
    filename = f"user-{user.id}-{uuid.uuid4().hex[:10]}.{ext}"
    path = folder / filename
    path.write_bytes(raw)

    old = user.avatar_url
    user.avatar_url = f"/uploads/avatars/{filename}"
    db.commit()
    if old and old.startswith("/uploads/avatars/"):
        old_path = settings.upload_dir / old.removeprefix("/uploads/")
        try:
            if old_path.exists() and old_path.resolve().is_relative_to(folder.resolve()):
                old_path.unlink()
        except OSError:
            pass
    return {"avatar_url": user.avatar_url}
