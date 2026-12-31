from __future__ import annotations

import re
import uuid
from datetime import date, datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.orchestration.gateway import analyze_body_images
from app.config import settings
from app.core.database import get_db
from app.core.exceptions import MetaFitError, NotFoundError, ValidationError
from app.core.security import get_current_user
from app.profiles.models import Profile, WeightLog
from app.profiles.service import (
    calculate_composition,
    calculate_targets,
    estimate_measurements_cm,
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
ALLOWED_BUILDS = {"skinny", "slim", "athletic", "bodybuilder", "heavier"}
ALLOWED_EXPERIENCE = {"beginner", "intermediate", "advanced"}
ALLOWED_TIMES = {"early_morning", "morning", "afternoon", "evening", "flexible"}
ALLOWED_BODY_STARTS = {"lean", "average", "soft", "muscular"}
ALLOWED_BODY_PATHS = {"lean_bulk", "cut_muscular", "recomp", "stay_fit"}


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
    muscle_mass_pct: float | None = None
    body_build: str | None = None
    body_start: str | None = None
    body_path: str | None = None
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
    muscle_mass_pct: float | None = None
    body_build: str | None = None
    body_start: str | None = None
    body_path: str | None = None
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
    if payload.get("muscle_mass_pct") is not None:
        try:
            mm = float(payload["muscle_mass_pct"])
            if not (18 <= mm <= 60):
                errors["muscle_mass_pct"] = "Muscle mass percentage must be between 18 and 60."
        except (TypeError, ValueError):
            errors["muscle_mass_pct"] = "Enter a muscle mass percentage between 18 and 60."
    if payload.get("body_build") is not None and payload["body_build"] not in ALLOWED_BUILDS:
        errors["body_build"] = "Choose a valid body build preset."
    if payload.get("body_start") is not None and payload["body_start"] not in ALLOWED_BODY_STARTS:
        errors["body_start"] = "Choose a valid starting body type."
    if payload.get("body_path") is not None and payload["body_path"] not in ALLOWED_BODY_PATHS:
        errors["body_path"] = "Choose a valid transformation path."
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
    if data.get("muscle_mass_pct") is not None:
        profile.muscle_mass_pct = round(float(data["muscle_mass_pct"]), 1)
    if data.get("body_build") in ALLOWED_BUILDS:
        profile.body_build = data["body_build"]
    if data.get("body_start") in ALLOWED_BODY_STARTS:
        profile.body_start = data["body_start"]
    if data.get("body_path") in ALLOWED_BODY_PATHS:
        profile.body_path = data["body_path"]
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
        elif field == "muscle_mass_pct":
            profile.muscle_mass_pct = round(float(value), 1) if value is not None else None
        elif field == "body_build":
            profile.body_build = value if value in ALLOWED_BUILDS else None
        elif field == "body_start":
            profile.body_start = value if value in ALLOWED_BODY_STARTS else None
        elif field == "body_path":
            profile.body_path = value if value in ALLOWED_BODY_PATHS else None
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


@router.post("/analyze-body")
async def analyze_body_photos(
    front: UploadFile | None = File(None),
    side: UploadFile | None = File(None),
    back: UploadFile | None = File(None),
    extra: UploadFile | None = File(None),
    height_cm: float | None = Form(None),
    weight_kg: float | None = Form(None),
    age: int | None = Form(None),
    gender: str | None = Form(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Analyze 1–4 360° body photos via Gemini Vision to initialize the user's 3D virtual anatomy & composition."""
    allowed = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
    max_bytes = settings.max_upload_mb * 1024 * 1024
    slots = [("front view", front), ("side profile view", side), ("back view", back), ("additional angle", extra)]
    images: list[tuple[bytes, str, str]] = []
    primary_raw: bytes | None = None
    primary_ext = "jpg"

    for label, upload in slots:
        if upload is None or not upload.filename:
            continue
        ct = (upload.content_type or "image/jpeg").lower()
        if ct not in allowed:
            raise MetaFitError(415, "unsupported_media", "Upload JPG, PNG or WEBP photos for 360° body analysis.")
        raw = await upload.read()
        if not raw:
            continue
        if len(raw) > max_bytes:
            raise MetaFitError(413, "file_too_large", f"Each photo must be smaller than {settings.max_upload_mb} MB.")
        images.append((raw, ct, label))
        if primary_raw is None:
            primary_raw = raw
            primary_ext = allowed[ct]

    if not images:
        raise ValidationError("Upload at least one body photo (front, side, or back) to analyze.")

    # Save primary photo for reference / profile display
    profile = get_or_create_profile(db, user)
    folder = settings.upload_dir / "body"
    folder.mkdir(parents=True, exist_ok=True)
    if primary_raw is not None:
        filename = f"body-{user.id}-{uuid.uuid4().hex[:10]}.{primary_ext}"
        (folder / filename).write_bytes(primary_raw)
        old_body = profile.body_photo_url
        profile.body_photo_url = f"/uploads/body/{filename}"
        if old_body and old_body.startswith("/uploads/body/"):
            old_path = settings.upload_dir / old_body.removeprefix("/uploads/")
            try:
                if old_path.exists() and old_path.resolve().is_relative_to(folder.resolve()):
                    old_path.unlink()
            except OSError:
                pass
        db.commit()

    hints = {
        "height_cm": height_cm or profile.height_cm,
        "weight_kg": weight_kg or profile.current_weight_kg,
        "age": age or profile.age,
        "gender": gender or profile.gender,
    }
    vision = await analyze_body_images(images, hints=hints)

    def _num(val, lo, hi, nd=1):
        try:
            n = float(val)
            return round(max(lo, min(hi, n)), nd) if lo <= n <= hi else None
        except (TypeError, ValueError):
            return None

    if vision and vision.get("person_detected", True) is False:
        return {
            "person_detected": False,
            "source": "gemini_vision",
            "provider": vision.get("provider") or "Gemini Vision",
            "body_photo_url": profile.body_photo_url,
            "views_analyzed": [lbl for _, _, lbl in images],
            "confidence": 0.0,
            "notes": vision.get("notes") or "No person clearly detected. Please upload a clearer full-body photo or enter details manually.",
        }

    if vision:
        sex = str(vision.get("sex_estimate") or hints.get("gender") or "").lower()
        sex = sex if sex in {"male", "female"} else (hints.get("gender") if hints.get("gender") in {"male", "female"} else None)
        est_h = _num(vision.get("estimated_height_cm"), 135, 220, 1)
        est_w = _num(vision.get("estimated_weight_kg"), 35, 200, 1)
        est_age = _num(vision.get("estimated_age"), 13, 95, 0)
        bf = _num(vision.get("body_fat_pct"), 4, 55, 1)
        mm = _num(vision.get("muscle_mass_pct"), 18, 58, 1)
        raw_build = str(vision.get("build") or "").strip().lower()
        build = raw_build if raw_build in ALLOWED_BUILDS else "athletic"
        raw_meas = vision.get("measurements_cm") if isinstance(vision.get("measurements_cm"), dict) else {}
        meas = {}
        for k, (lo, hi) in [("neck", (24, 55)), ("shoulders", (80, 155)), ("chest", (65, 150)), ("waist", (50, 150)), ("hips", (70, 160)), ("bicep", (18, 60)), ("thigh", (35, 90)), ("calf", (24, 55))]:
            v = _num(raw_meas.get(k), lo, hi, 1)
            if v is not None:
                meas[k] = v
        final_h = float(hints.get("height_cm") or est_h or (165 if sex == "female" else 175))
        final_w = float(hints.get("weight_kg") or est_w or (60 if sex == "female" else 74))
        fallback_meas = estimate_measurements_cm(final_h, final_w, bf, mm, sex or "male") or {}
        merged_meas = {**fallback_meas, **meas}
        if merged_meas.get("waist") and merged_meas.get("hips"):
            merged_meas["waist_to_hip"] = round(merged_meas["waist"] / merged_meas["hips"], 2)
        return {
            "person_detected": True,
            "source": "gemini_vision",
            "provider": vision.get("provider") or "Gemini Vision",
            "body_photo_url": profile.body_photo_url,
            "views_analyzed": [lbl for _, _, lbl in images],
            "sex_estimate": sex,
            "estimated_age": int(est_age) if est_age is not None else None,
            "estimated_height_cm": est_h,
            "estimated_weight_kg": est_w,
            "body_fat_pct": bf,
            "muscle_mass_pct": mm,
            "build": build,
            "measurements_cm": merged_meas,
            "confidence": _num(vision.get("confidence"), 0.0, 1.0, 2) or 0.65,
            "notes": str(vision.get("notes") or "Visual estimate from your uploaded 360° photo(s). Adjust any slider manually if needed.").strip(),
        }

    # Graceful formula fallback when Gemini Vision is unreachable/unconfigured
    comp = calculate_composition(profile)
    return {
        "person_detected": True,
        "source": "formula_fallback",
        "provider": "Deterministic anthropometric estimator",
        "body_photo_url": profile.body_photo_url,
        "views_analyzed": [lbl for _, _, lbl in images],
        "sex_estimate": hints.get("gender") if hints.get("gender") in {"male", "female"} else None,
        "estimated_age": int(hints["age"]) if hints.get("age") else None,
        "estimated_height_cm": hints.get("height_cm"),
        "estimated_weight_kg": hints.get("weight_kg"),
        "body_fat_pct": comp.get("body_fat_pct"),
        "muscle_mass_pct": comp.get("muscle_mass_pct"),
        "build": comp.get("build") or "athletic",
        "measurements_cm": comp.get("estimated_measurements_cm") or {},
        "confidence": 0.45,
        "notes": "Photo saved, but live vision analysis was unavailable. Showing formula estimates from your details — adjust any value manually below.",
    }
