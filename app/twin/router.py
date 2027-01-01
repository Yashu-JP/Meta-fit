"""Digital Twin API: assessments, dream physique, game progression, plans and recovery."""

from __future__ import annotations

import json
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.exceptions import NotFoundError, ValidationError
from app.core.security import get_current_user
from app.profiles.service import get_or_create_profile
from app.twin import goals, nutrition_plan, planner, service
from app.twin.assessment import DISCLAIMER, PHOTO_SLOTS, validate_image
from app.twin.models import NutritionPreference, TargetPhysique
from app.users.models import User

router = APIRouter(prefix="/twin", tags=["twin"])


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------

class TargetPayload(BaseModel):
    goal_type: str
    description: str | None = None


class OutfitPayload(BaseModel):
    outfit: str


class RecoveryPayload(BaseModel):
    sleep_hours: float | None = None
    rest_day: bool = False
    mobility_min: int = 0
    note: str | None = None
    date: str | None = None


class NutritionPreferencePayload(BaseModel):
    diet_style: str | None = None
    meals_per_day: int | None = None
    allergies: str | None = None
    disliked_foods: str | None = None
    notes: str | None = None


class GenerateWorkoutPayload(BaseModel):
    days_per_week: int | None = None
    session_minutes: int | None = None
    equipment: list[str] | None = None
    experience: str | None = None
    goal: str | None = None
    reps: list[int] | None = None
    save: bool = False


class ReviewExercise(BaseModel):
    name: str | None = None
    muscle_group: str | None = None
    category: str | None = None
    sets: int | None = 0
    reps: int | None = 0
    weight_kg: float | None = 0
    rest_sec: int | None = 60
    duration_min: int | None = 0


class ReviewPayload(BaseModel):
    name: str | None = "Workout"
    focus: str | None = "Full Body"
    duration_min: int | None = 45
    exercises: list[ReviewExercise] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Overview + catalogue
# ---------------------------------------------------------------------------

@router.get("/overview")
def overview(
    day: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    today = date.today()
    if day:
        try:
            today = date.fromisoformat(day)
        except ValueError:
            today = date.today()
    return service.build_overview(db, user, today)


@router.get("/meta")
def twin_meta():
    """Public catalogue of choices, ranks and disclaimers (safe, no personal data)."""
    return {
        "goals": [
            {
                "id": g["id"], "label": g["label"], "tagline": g["tagline"], "summary": g["summary"],
                "outcomes": g["outcomes"], "plan": g["plan"], "icon": g.get("icon"),
            }
            for g in goals.GOAL_GOALS
        ],
        "outfits": goals.OUTFITS,
        "ranks": [
            {"id": r["id"], "label": r["label"], "min_xp": r["min_xp"], "color": r.get("color"), "description": r.get("description")}
            for r in __import__("app.twin.progression", fromlist=["RANKS"]).RANKS
        ],
        "diet_styles": nutrition_plan.DIET_STYLES,
        "equipment": planner.EQUIPMENT_OPTIONS,
        "photo_slots": [
            {"slot": s, "label": {"front": "Front view", "side": "Side view", "back": "Back view", "face": "Face photo"}[s]}
            for s in PHOTO_SLOTS
        ],
        "disclaimers": {
            "estimate": DISCLAIMER,
            "simulation": goals.SIMULATION_DISCLAIMER,
            "not_medical": "Meta-fit provides coaching estimates and motivational visualisations, not medical diagnosis or treatment.",
        },
        "reassessment_interval_days": service.REASSESSMENT_INTERVAL_DAYS,
    }


# ---------------------------------------------------------------------------
# Assessments (private photos)
# ---------------------------------------------------------------------------

@router.get("/assessments")
def list_assessments(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = service._assessments_asc(db, user.id)
    return {
        "items": [service.serialize_assessment(a) for a in reversed(rows)],
        "count": len(rows),
        "reassessment_interval_days": service.REASSESSMENT_INTERVAL_DAYS,
        "disclaimer": DISCLAIMER,
    }


@router.post("/assessments")
async def create_assessment(
    kind: str = Form("initial"),
    consent: bool = Form(False),
    height_cm: float | None = Form(None),
    weight_kg: float | None = Form(None),
    age: int | None = Form(None),
    gender: str | None = Form(None),
    measured: str | None = Form(None),
    note: str | None = Form(None),
    assessment_date: str | None = Form(None),
    front: UploadFile | None = File(None),
    side: UploadFile | None = File(None),
    back: UploadFile | None = File(None),
    face: UploadFile | None = File(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    files = {"front": front, "side": side, "back": back, "face": face}
    photos: dict[str, tuple[bytes, str, str]] = {}
    for slot, upload in files.items():
        if upload is None:
            continue
        raw = await upload.read()
        if raw:
            photos[slot] = (raw, (upload.content_type or "application/octet-stream").split(";")[0].strip().lower(), upload.filename or slot)

    measured_data: dict | None = None
    if measured and measured.strip():
        try:
            parsed = json.loads(measured)
        except json.JSONDecodeError:
            raise ValidationError("Tape measurements must be sent as valid JSON.")
        if isinstance(parsed, dict):
            measured_data = parsed

    day = None
    if assessment_date:
        try:
            day = date.fromisoformat(assessment_date)
        except ValueError:
            raise ValidationError("Assessment date must be a valid date.")

    assessment = service.create_assessment(
        db, user,
        kind=kind, consent=consent, photos=photos,
        height_cm=height_cm, weight_kg=weight_kg, age=age, gender=gender,
        measured=measured_data, note=note, day=day,
    )
    db.commit()
    db.refresh(assessment)
    result = service.serialize_assessment(assessment)
    # Attach the freshly-computed comparison preview.
    actual = service.actual_body_state_payload(db, user)
    result["changes_since_baseline"] = actual.get("changes_since_baseline", [])
    result["changes_since_previous"] = actual.get("changes_since_previous", [])
    return result


@router.get("/assessments/{assessment_id}")
def get_assessment(assessment_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    assessment = service.get_owned_assessment(db, user.id, assessment_id)
    return service.serialize_assessment(assessment)


@router.get("/assessments/{assessment_id}/photos/{slot}")
def get_assessment_photo(
    assessment_id: int, slot: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    photo, path = service.get_owned_photo(db, user.id, assessment_id, slot)
    return FileResponse(
        path,
        media_type=photo.content_type,
        headers={"Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff"},
    )


@router.delete("/assessments/{assessment_id}")
def delete_assessment(assessment_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.delete_assessment(db, user, assessment_id)


# ---------------------------------------------------------------------------
# Target physique
# ---------------------------------------------------------------------------

@router.put("/target")
def update_target(payload: TargetPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    service.set_target_physique(db, user, payload.goal_type, payload.description)
    db.commit()
    actual = service.actual_body_state_payload(db, user)
    target = service.get_or_create_target(db, user.id)
    return service.serialize_target(db, user, target, actual)


@router.post("/target/reference")
async def upload_target_reference(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    raw = await file.read()
    ctype = (file.content_type or "").split(";")[0].strip().lower()
    if ctype not in service.ALLOWED_IMAGE_TYPES:
        raise ValidationError("Upload a JPG, PNG or WEBP reference photo.")
    try:
        service.save_target_reference(db, user, raw, ctype)
    except ValueError as exc:
        raise ValidationError(str(exc))
    db.commit()
    actual = service.actual_body_state_payload(db, user)
    target = service.get_or_create_target(db, user.id)
    return service.serialize_target(db, user, target, actual)


@router.get("/target/reference")
def get_target_reference(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    target = service.get_or_create_target(db, user.id)
    if not target or not target.reference_filename:
        raise NotFoundError("No reference photo uploaded.")
    path = service._safe_photo_path(user.id, target.reference_filename)
    if not path.exists():
        raise NotFoundError("Reference photo is no longer available.")
    return FileResponse(
        path,
        media_type=target.reference_content_type or "image/jpeg",
        headers={"Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff"},
    )


@router.delete("/target/reference")
def remove_target_reference(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    service.delete_target_reference(db, user)
    db.commit()
    actual = service.actual_body_state_payload(db, user)
    target = service.get_or_create_target(db, user.id)
    return service.serialize_target(db, user, target, actual)


# ---------------------------------------------------------------------------
# Outfit + recovery
# ---------------------------------------------------------------------------

@router.put("/outfit")
def update_outfit(payload: OutfitPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.set_outfit(db, user, payload.outfit)


@router.post("/recovery")
def log_recovery(payload: RecoveryPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    day = None
    if payload.date:
        try:
            day = date.fromisoformat(payload.date)
        except ValueError:
            raise ValidationError("Recovery date must be a valid date.")
    row = service.log_recovery(
        db, user, sleep_hours=payload.sleep_hours, rest_day=payload.rest_day,
        mobility_min=payload.mobility_min, note=payload.note, day=day,
    )
    db.commit()
    today = day or date.today()
    return {
        "recovery": service.serialize_recovery(row),
        "context": planner.estimate_recovery_flag(db, user.id, today),
    }


# ---------------------------------------------------------------------------
# Nutrition preferences + plan
# ---------------------------------------------------------------------------

@router.get("/nutrition")
def get_nutrition_plan(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    plan = nutrition_plan.build_nutrition_plan(db, user)
    db.commit()
    return plan


@router.put("/nutrition/preferences")
def update_nutrition_preferences(
    payload: NutritionPreferencePayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pref = nutrition_plan.get_or_create_preference(db, user)
    if payload.diet_style is not None:
        style = payload.diet_style.strip().lower()
        if style not in nutrition_plan.DIET_IDS:
            raise ValidationError("Choose an available diet style.")
        pref.diet_style = style
    if payload.meals_per_day is not None:
        if not (2 <= int(payload.meals_per_day) <= 6):
            raise ValidationError("Meals per day must be between 2 and 6.")
        pref.meals_per_day = int(payload.meals_per_day)
    if payload.allergies is not None:
        pref.allergies = payload.allergies.strip()[:400]
    if payload.disliked_foods is not None:
        pref.disliked_foods = payload.disliked_foods.strip()[:400]
    if payload.notes is not None:
        pref.notes = payload.notes.strip()[:400]
    db.commit()
    return nutrition_plan.build_nutrition_plan(db, user)


# ---------------------------------------------------------------------------
# Workout generation + review
# ---------------------------------------------------------------------------

@router.post("/workouts/generate")
def generate_workouts(
    payload: GenerateWorkoutPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    req: dict[str, Any] = {}
    if payload.days_per_week is not None:
        req["days_per_week"] = payload.days_per_week
    if payload.session_minutes is not None:
        req["session_minutes"] = payload.session_minutes
    if payload.equipment is not None:
        req["equipment"] = payload.equipment
    if payload.experience is not None:
        req["experience"] = payload.experience
    if payload.goal is not None:
        req["goal"] = payload.goal
    if payload.reps is not None:
        req["rep_range"] = tuple(payload.reps)

    generated = planner.generate_workout_plan(db, user, req)
    saved = []
    if payload.save:
        created = planner.save_generated_plan(db, user, generated)
        db.commit()
        for w in created:
            db.refresh(w)
            saved.append({"id": w.id, "name": w.name, "date": w.date.isoformat(), "status": w.status})
    generated["saved"] = saved
    generated["saved_count"] = len(saved)
    return generated


@router.post("/workouts/review")
def review_manual_workout(
    payload: ReviewPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = get_or_create_profile(db, user)
    return planner.review_workout(payload.model_dump(), profile)
