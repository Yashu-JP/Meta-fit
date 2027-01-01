"""Digital Twin service layer: actual body state, target physique, game state, overview."""

from __future__ import annotations

import copy
import shutil
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.core.exceptions import NotFoundError, ValidationError
from app.nutrition.services import nutrition_service
from app.profiles.service import (
    calculate_composition,
    calculate_targets,
    get_or_create_profile,
    resolve_age,
    upsert_weight_log,
)
from app.twin import goals
from app.twin import nutrition_plan as nut_plan
from app.twin import progression
from app.twin.assessment import (
    ALLOWED_IMAGE_TYPES,
    DISCLAIMER as PHOTO_DISCLAIMER,
    MAX_PHOTO_BYTES,
    PHOTO_LABELS,
    analyse_assessment,
    validate_image,
)
from app.twin.models import (
    AchievementAward,
    AssessmentPhoto,
    BodyAssessment,
    GameEvolutionState,
    NutritionPreference,
    RecoveryLog,
    TargetPhysique,
    XpEvent,
)
from app.users.models import User
from app.workouts import service as workout_svc
from app.workouts.models import Workout

ASSESSMENT_KINDS = {"initial", "reassessment"}
REASSESSMENT_INTERVAL_DAYS = 28
PHOTO_SLOTS = ("front", "side", "back", "face")


# ---------------------------------------------------------------------------
# File storage helpers (private, never under the public /uploads mount)
# ---------------------------------------------------------------------------

def _user_photo_dir(user_id: int) -> Path:
    path = settings.twin_photo_dir / str(user_id)
    path.mkdir(parents=True, exist_ok=True)
    return path


def _safe_photo_path(user_id: int, filename: str) -> Path:
    base = _user_photo_dir(user_id).resolve()
    candidate = (base / Path(filename).name).resolve()
    if base not in candidate.parents and candidate != base:
        raise NotFoundError("Photo not found.")
    return candidate


def _save_private_photo(user_id: int, raw: bytes, content_type: str, prefix: str = "assess") -> tuple[str, str]:
    ext = ALLOWED_IMAGE_TYPES.get(content_type)
    if not ext:
        raise ValidationError("Upload JPG, PNG or WEBP photos.")
    filename = f"{prefix}_{uuid.uuid4().hex}.{ext}"
    path = _safe_photo_path(user_id, filename)
    path.write_bytes(raw)
    return filename, filename.rsplit(".", 1)[-1]


def _delete_file_quiet(path: Path) -> None:
    try:
        if path.exists():
            path.unlink()
    except OSError:
        pass


# ---------------------------------------------------------------------------
# Serialization
# ---------------------------------------------------------------------------

def _photo_url(assessment_id: int, slot: str) -> str:
    return f"/api/v1/twin/assessments/{assessment_id}/photos/{slot}"


def serialize_photo(photo: AssessmentPhoto) -> dict:
    return {
        "slot": photo.slot,
        "label": PHOTO_LABELS.get(photo.slot, photo.slot.title()),
        "content_type": photo.content_type,
        "size_bytes": photo.size_bytes,
        "width": photo.width,
        "height": photo.height,
        "url": _photo_url(photo.assessment_id, photo.slot),
        "private": True,
        "created_at": photo.created_at.isoformat() if photo.created_at else None,
    }


def serialize_assessment(assessment: BodyAssessment, include_photos: bool = True) -> dict:
    photos_by_slot = {p.slot: p for p in (assessment.photos or [])}
    slots = {}
    if include_photos:
        for slot in PHOTO_SLOTS:
            if slot in photos_by_slot:
                slots[slot] = serialize_photo(photos_by_slot[slot])
    return {
        "id": assessment.id,
        "kind": assessment.kind,
        "date": assessment.date.isoformat() if assessment.date else None,
        "created_at": assessment.created_at.isoformat() if assessment.created_at else None,
        "consent_given": bool(assessment.consent_given),
        "consent_version": assessment.consent_version,
        "source": assessment.source,
        "confidence": assessment.confidence,
        "confidence_label": assessment.confidence_label,
        "analysis_notes": assessment.analysis_notes,
        "summary": assessment.summary,
        "ai_source": assessment.ai_source,
        "inputs": {
            "height_cm": assessment.height_cm,
            "weight_kg": assessment.weight_kg,
            "age": assessment.age,
            "gender": assessment.gender,
        },
        "measurements": assessment.measurements or {},
        "composition": assessment.composition or {},
        "posture": assessment.posture or {},
        "visible_muscle": assessment.visible_muscle or {},
        "proportions": assessment.proportions or {},
        "twin_state": assessment.twin_state or {},
        "photo_slots": slots,
        "photo_quality": assessment.photo_quality or {},
        "disclaimer": PHOTO_DISCLAIMER,
        "estimate": True,
    }


def _assessments_asc(db: Session, user_id: int) -> list[BodyAssessment]:
    return list(
        db.scalars(
            select(BodyAssessment)
            .where(BodyAssessment.user_id == user_id)
            .order_by(BodyAssessment.date.asc(), BodyAssessment.id.asc())
        ).all()
    )


def _figure_snapshot(assessment: BodyAssessment, profile) -> dict:
    fig = goals.actual_figure_from_assessment(assessment, profile)
    return {
        "gender": fig["gender"],
        "sex": fig["sex"],
        "height_cm": fig["height_cm"],
        "weight_kg": fig["weight_kg"],
        "age": fig["age"],
        "body_fat_pct": fig["body_fat_pct"],
        "muscle_mass_pct": fig["muscle_mass_pct"],
        "muscle_mass_kg": round(fig["weight_kg"] * fig["muscle_mass_pct"] / 100.0, 1),
        "fat_mass_kg": round(fig["weight_kg"] * fig["body_fat_pct"] / 100.0, 1),
        "build": fig["build"],
    }


def _numeric(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _diff_list(current_assessment: BodyAssessment | None, previous_assessment: BodyAssessment | None, current_fig: dict, previous_fig: dict | None) -> list[dict]:
    if not current_assessment or not previous_assessment or not previous_fig:
        return []
    changes: list[dict] = [
        {
            "key": "weight_kg", "label": "Weight", "unit": "kg",
            "current": round(float(current_fig["weight_kg"]), 1),
            "previous": round(float(previous_fig["weight_kg"]), 1),
            "delta": round(float(current_fig["weight_kg"]) - float(previous_fig["weight_kg"]), 1),
        },
        {
            "key": "body_fat_pct", "label": "Body fat (estimate)", "unit": "%",
            "current": round(float(current_fig["body_fat_pct"]), 1),
            "previous": round(float(previous_fig["body_fat_pct"]), 1),
            "delta": round(float(current_fig["body_fat_pct"]) - float(previous_fig["body_fat_pct"]), 1),
        },
        {
            "key": "muscle_mass_pct", "label": "Muscle mass (estimate)", "unit": "%",
            "current": round(float(current_fig["muscle_mass_pct"]), 1),
            "previous": round(float(previous_fig["muscle_mass_pct"]), 1),
            "delta": round(float(current_fig["muscle_mass_pct"]) - float(previous_fig["muscle_mass_pct"]), 1),
        },
    ]
    cur_m = current_assessment.measurements or {}
    prev_m = previous_assessment.measurements or {}
    for key, label in (("waist", "Waist"), ("hips", "Hips"), ("chest", "Chest"), ("shoulders", "Shoulders")):
        c, p = _numeric(cur_m.get(key)), _numeric(prev_m.get(key))
        if c is not None and p is not None:
            changes.append({
                "key": key, "label": label, "unit": "cm",
                "current": round(c, 1), "previous": round(p, 1), "delta": round(c - p, 1),
            })
    return changes


def _baseline_diff(current_assessment: BodyAssessment | None, baseline_assessment: BodyAssessment | None, current_fig: dict, baseline_fig: dict | None) -> list[dict]:
    return _diff_list(current_assessment, baseline_assessment, current_fig, baseline_fig)


def actual_body_state_payload(db: Session, user: User) -> dict:
    profile = get_or_create_profile(db, user)
    assessments = _assessments_asc(db, user.id)
    latest = assessments[-1] if assessments else None
    if latest is not None:
        figure = _figure_snapshot(latest, profile)
        previous = assessments[-2] if len(assessments) > 1 else None
        previous_fig = _figure_snapshot(previous, profile) if previous else None
        baseline = assessments[0]
        baseline_fig = _figure_snapshot(baseline, profile)
        comp = latest.composition or {}
        measurements = latest.measurements or {}
        status = "assessed"
        source = latest.source or "photo_estimate"
        assessment_id = latest.id
        captured = latest.date.isoformat() if latest.date else None
        confidence = latest.confidence
        confidence_label = latest.confidence_label
        days_since = (date.today() - latest.date).days if latest.date else None
        reassessment_due = bool(days_since is not None and days_since >= REASSESSMENT_INTERVAL_DAYS)
        data = {
            "status": status,
            "assessment_id": assessment_id,
            "kind": latest.kind,
            "captured_at": captured,
            "source": source,
            "confidence": confidence,
            "confidence_label": confidence_label,
            "figure": figure,
            "composition": comp,
            "measurements": measurements,
            "posture": latest.posture or {},
            "visible_muscle": latest.visible_muscle or {},
            "proportions": latest.proportions or {},
            "photos": [serialize_photo(p) for p in (latest.photos or [])],
            "changes_since_previous": _diff_list(latest, previous, figure, previous_fig),
            "changes_since_baseline": _baseline_diff(latest, baseline, figure, baseline_fig),
            "baseline": {
                "assessment_id": baseline.id,
                "date": baseline.date.isoformat() if baseline.date else None,
                "figure": baseline_fig,
                "label": "Your original baseline",
            } if baseline is not None else None,
            "previous": {
                "assessment_id": previous.id,
                "date": previous.date.isoformat() if previous.date else None,
                "figure": previous_fig,
            } if previous is not None else None,
            "assessments_count": len(assessments),
            "days_since_latest": days_since,
            "reassessment_due": reassessment_due,
            "reassessment_interval_days": REASSESSMENT_INTERVAL_DAYS,
            "label": "Actual body state · visual estimate",
            "disclaimer": PHOTO_DISCLAIMER,
            "estimate": True,
            "evidence_note": "Only a new photo/measurement assessment can update this actual body state. XP, workouts and the simulated twin never change it.",
        }
        if latest.analysis_notes:
            data["analysis_notes"] = latest.analysis_notes
        if latest.summary:
            data["summary"] = latest.summary
        return data

    # No assessment yet: profile-derived placeholder baseline, explicitly labelled.
    comp = calculate_composition(profile)
    figure = goals.actual_figure_from_profile(profile)
    figure_full = {
        **figure,
        "muscle_mass_kg": round(figure["weight_kg"] * figure["muscle_mass_pct"] / 100.0, 1),
        "fat_mass_kg": round(figure["weight_kg"] * figure["body_fat_pct"] / 100.0, 1),
    }
    return {
        "status": "profile_baseline",
        "assessment_id": None,
        "kind": None,
        "captured_at": None,
        "source": "profile_estimate",
        "confidence": 0.0,
        "confidence_label": "Baseline only",
        "figure": figure_full,
        "composition": {
            "bmi": comp.get("bmi"),
            "bmi_category": comp.get("bmi_category"),
            "body_fat_pct": comp.get("body_fat_pct"),
            "body_fat_source": comp.get("body_fat_source"),
            "muscle_mass_pct": comp.get("muscle_mass_pct"),
            "body_fat_range": None,
            "muscle_mass_range": None,
            "disclaimer": PHOTO_DISCLAIMER,
            "estimate": True,
        },
        "measurements": {**(comp.get("estimated_measurements_cm") or {}), "estimate": True},
        "posture": {},
        "visible_muscle": {},
        "proportions": {},
        "photos": [],
        "changes_since_previous": [],
        "changes_since_baseline": [],
        "baseline": None,
        "previous": None,
        "assessments_count": 0,
        "days_since_latest": None,
        "reassessment_due": False,
        "reassessment_interval_days": REASSESSMENT_INTERVAL_DAYS,
        "label": "Profile baseline · no photo assessment yet",
        "disclaimer": PHOTO_DISCLAIMER,
        "estimate": True,
        "evidence_note": "This placeholder comes from your profile details. Complete a guided photo assessment to set your real baseline; values will remain estimates.",
    }


# ---------------------------------------------------------------------------
# Target physique
# ---------------------------------------------------------------------------

def get_or_create_target(db: Session, user_id: int) -> TargetPhysique | None:
    return db.scalar(select(TargetPhysique).where(TargetPhysique.user_id == user_id))


def set_target_physique(db: Session, user: User, goal_type: str, description: str | None = None) -> TargetPhysique:
    if goal_type not in goals.GOALS_BY_ID:
        raise ValidationError("Choose one of the available dream-physique directions.")
    goal = goals.GOALS_BY_ID[goal_type]
    description = (description or "").strip()[:800]
    if goal_type == "custom" and len(description) < 3:
        raise ValidationError("Describe your custom goal in a few words (or pick a listed direction).")
    profile = get_or_create_profile(db, user)
    actual = actual_body_state_payload(db, user)
    target_state = goals.target_figure(actual["figure"], goal_type, description if goal_type == "custom" else None)
    plan = dict(goal["plan"])
    target = get_or_create_target(db, user.id)
    if target is None:
        target = TargetPhysique(user_id=user.id)
        db.add(target)
    target.goal_type = goal_type
    target.label = goal["label"] if goal_type != "custom" else "Custom direction"
    target.description = description or goal["summary"]
    target.target_state = {
        **target_state,
        "goal_type": goal_type,
        "goal_label": target.label,
        "rationale": goal["summary"],
        "outcomes": goal["outcomes"],
    }
    target.plan = {
        **plan,
        "summary": goal["summary"],
        "outcomes": goal["outcomes"],
        "tagline": goal["tagline"],
        "safety_note": "Targets are coaching estimates for your simulation and planning only. They are never a medical prescription or a guarantee.",
    }
    target.updated_at = datetime.utcnow()
    # Keep existing profile goals in sync so workouts/nutrition benefit from the choice.
    profile.primary_goal = goal["primary_goal"]
    profile.body_path = goal["body_path"]
    if (profile.body_start or "") not in {"lean", "average", "soft", "muscular"}:
        build = actual["figure"].get("build")
        profile.body_start = {
            "heavier": "soft", "bodybuilder": "muscular", "skinny": "lean", "slim": "lean",
        }.get(build, "average")
    db.flush()
    return target


def serialize_target(db: Session, user: User, target: TargetPhysique | None, actual: dict) -> dict:
    options = goals.goal_options_with_targets(actual["figure"], (target.description if target and target.goal_type == "custom" else None))
    if target is None:
        return {
            "selected": False,
            "goal_type": None,
            "label": "No dream physique selected yet",
            "description": None,
            "target_state": None,
            "plan": None,
            "reference_photo": {"present": False, "url": None},
            "options": options,
            "empty_state": "Pick the direction you are working toward. You can change it any time — it never edits your actual body state.",
            "simulation_disclaimer": goals.SIMULATION_DISCLAIMER,
        }
    # Recompute the reference figure against the current actual body so it never drifts from evidence.
    target_state = goals.target_figure(actual["figure"], target.goal_type, target.description if target.goal_type == "custom" else None)
    if target.goal_type == "custom":
        # Keep the original matched target once it exists for custom goals unless it is missing.
        stored = target.target_state or {}
        if stored.get("goal_type") == "custom" and stored.get("body_fat_pct") is not None:
            target_state = {
                "gender": stored.get("gender", actual["figure"].get("gender")),
                "sex": stored.get("sex", actual["figure"].get("sex", "neutral")),
                "height_cm": stored.get("height_cm", actual["figure"].get("height_cm")),
                "weight_kg": stored.get("weight_kg"),
                "age": stored.get("age", actual["figure"].get("age")),
                "body_fat_pct": stored.get("body_fat_pct"),
                "muscle_mass_pct": stored.get("muscle_mass_pct"),
                "muscle_mass_kg": stored.get("muscle_mass_kg"),
                "fat_mass_kg": stored.get("fat_mass_kg"),
                "build": stored.get("build", "athletic"),
            }
    goal = goals.GOALS_BY_ID.get(target.goal_type, goals.GOALS_BY_ID["custom"])
    return {
        "selected": True,
        "goal_type": target.goal_type,
        "label": target.label,
        "description": target.description,
        "matched_goal": (target.target_state or {}).get("matched_goal") or goal["id"],
        "target_state": {
            **target_state,
            "goal_type": target.goal_type,
            "goal_label": target.label,
            "rationale": goal["summary"],
            "outcomes": goal["outcomes"],
        },
        "plan": target.plan or {
            **goal["plan"], "summary": goal["summary"], "outcomes": goal["outcomes"], "tagline": goal["tagline"],
            "safety_note": "Targets are coaching estimates for your simulation and planning only.",
        },
        "reference_photo": {
            "present": bool(target.reference_filename),
            "content_type": target.reference_content_type,
            "url": f"/api/v1/twin/target/reference?v={target.updated_at.timestamp() if target.updated_at else 0}" if target.reference_filename else None,
            "private": True,
        },
        "options": options,
        "updated_at": target.updated_at.isoformat() if target.updated_at else None,
        "simulation_disclaimer": goals.SIMULATION_DISCLAIMER,
    }


def save_target_reference(db: Session, user: User, raw: bytes, content_type: str) -> TargetPhysique:
    target = get_or_create_target(db, user.id)
    if target is None:
        raise ValidationError("Choose a dream physique before adding a reference photo.")
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise ValidationError("Upload a JPG, PNG or WEBP reference photo.")
    if not raw:
        raise ValidationError("The reference photo is empty.")
    if len(raw) > MAX_PHOTO_BYTES:
        raise ValidationError("The reference photo must be smaller than 8 MB.")
    width, height = validate_image(raw, content_type)
    if target.reference_filename:
        _delete_file_quiet(_safe_photo_path(user.id, target.reference_filename))
    filename, _ext = _save_private_photo(user.id, raw, content_type, prefix="target_ref")
    target.reference_filename = filename
    target.reference_content_type = content_type
    target.updated_at = datetime.utcnow()
    db.flush()
    return target


def delete_target_reference(db: Session, user: User) -> None:
    target = get_or_create_target(db, user.id)
    if target and target.reference_filename:
        _delete_file_quiet(_safe_photo_path(user.id, target.reference_filename))
        target.reference_filename = None
        target.reference_content_type = None
        target.updated_at = datetime.utcnow()
        db.flush()


# ---------------------------------------------------------------------------
# Assessments
# ---------------------------------------------------------------------------

def create_assessment(
    db: Session,
    user: User,
    *,
    kind: str,
    consent: bool,
    photos: dict[str, tuple[bytes, str, str]],
    height_cm: float | None = None,
    weight_kg: float | None = None,
    age: int | None = None,
    gender: str | None = None,
    measured: dict | None = None,
    note: str | None = None,
    day: date | None = None,
) -> BodyAssessment:
    kind = (kind or "initial").strip().lower()
    if kind not in ASSESSMENT_KINDS:
        raise ValidationError("Assessment type must be initial or reassessment.")
    if not consent:
        raise ValidationError("Explicit consent is required before analysing and storing assessment photos.")
    body_slots = {k: v for k, v in photos.items() if k in {"front", "side", "back"} and v and v[0]}
    all_slots = {k: v for k, v in photos.items() if k in PHOTO_SLOTS and v and v[0]}
    if not all_slots:
        if kind == "initial" or not measured:
            raise ValidationError("Add at least one clear photo (front, side or back) for this assessment.")
    if kind == "initial" and not body_slots:
        raise ValidationError("A front, side or back body photo is required for the initial assessment (face photo alone is not enough).")
    if kind == "reassessment" and not body_slots and not measured:
        raise ValidationError("Reassessments need at least one new body photo or updated tape measurements.")

    # Validate every uploaded image before writing anything to disk.
    validated_sizes: dict[str, tuple[int, int, str]] = {}
    for slot, (raw, content_type, filename) in all_slots.items():
        try:
            width, height = validate_image(raw, content_type)
        except ValueError as exc:
            raise ValidationError(f"{PHOTO_LABELS.get(slot, slot.title())}: {exc}")
        if len(raw) > MAX_PHOTO_BYTES:
            raise ValidationError(f"{PHOTO_LABELS.get(slot, slot.title())}: photo must be smaller than 8 MB.")
        validated_sizes[slot] = (width, height, content_type)

    profile = get_or_create_profile(db, user)
    temp_profile = copy.copy(profile)
    if height_cm is not None:
        if not (120 <= float(height_cm) <= 230):
            raise ValidationError("Height must be between 120 and 230 cm.")
        temp_profile.height_cm = float(height_cm)
    if weight_kg is not None:
        if not (30 <= float(weight_kg) <= 350):
            raise ValidationError("Weight must be between 30 and 350 kg.")
        temp_profile.current_weight_kg = float(weight_kg)
    if age is not None:
        if not (13 <= int(age) <= 110):
            raise ValidationError("Age must be between 13 and 110.")
        temp_profile.age = int(age)
        temp_profile.date_of_birth = None
    if gender:
        if gender.lower() not in {"male", "female", "non_binary", "other", "prefer_not_to_say"}:
            raise ValidationError("Choose a valid gender option.")
        temp_profile.gender = gender.lower()

    measured_clean: dict = {}
    if measured:
        if isinstance(measured, dict):
            for key, val in measured.items():
                if key == "basis" and isinstance(val, dict):
                    measured_clean["basis"] = val
                elif val not in (None, ""):
                    measured_clean[key] = val

    result = analyse_assessment(
        temp_profile,
        {slot: (raw, ctype, fname) for slot, (raw, ctype, fname) in all_slots.items()},
        measured_input=measured_clean,
        weight_override_kg=float(weight_kg) if weight_kg is not None else None,
        kind=kind,
    )

    assessment_day = day or date.today()
    if assessment_day > date.today():
        raise ValidationError("Assessments cannot be dated in the future.")
    assessment = BodyAssessment(
        user_id=user.id,
        kind=kind,
        date=assessment_day,
        consent_given=True,
        consent_version="v1",
        source="photo_estimate" if all_slots else "measurements_self_reported",
        height_cm=float(temp_profile.height_cm) if temp_profile.height_cm else None,
        weight_kg=float(result["twin_state"]["weight_kg"]) if result["twin_state"].get("weight_kg") else None,
        age=int(result["twin_state"]["age"]) if result["twin_state"].get("age") else None,
        gender=temp_profile.gender or "prefer_not_to_say",
        measurements=result["measurements"],
        composition=result["composition"],
        posture=result["posture"],
        visible_muscle=result["visible_muscle"],
        proportions=result["proportions"],
        photo_slots={slot: {"label": PHOTO_LABELS.get(slot, slot.title()), "width": validated_sizes[slot][0], "height": validated_sizes[slot][1]} for slot in all_slots},
        photo_quality=result.get("photo_quality") or {},
        twin_state=result["twin_state"],
        confidence=result["confidence"],
        confidence_label=result["confidence_label"],
        analysis_notes=(result["analysis_notes"] + (f" User note: {note.strip()[:500]}" if note and note.strip() else "")),
        ai_source=result["ai_source"],
        summary=result["summary"],
    )
    db.add(assessment)
    db.flush()

    # Persist private photo files only after the analysis succeeded.
    for slot, (raw, content_type, _filename) in all_slots.items():
        stored_name, _ext = _save_private_photo(user.id, raw, content_type, prefix=f"a{assessment.id}_{slot}")
        width, height, ctype = validated_sizes[slot]
        db.add(AssessmentPhoto(
            assessment_id=assessment.id,
            user_id=user.id,
            slot=slot,
            filename=stored_name,
            content_type=ctype,
            size_bytes=len(raw),
            width=width,
            height=height,
        ))

    # Real measurement updates feed the shared profile/weight ledger.
    if weight_kg is not None:
        profile.current_weight_kg = float(weight_kg)
        upsert_weight_log(db, user.id, assessment_day, float(weight_kg), f"Twin assessment #{assessment.id}")
    if height_cm is not None:
        profile.height_cm = float(height_cm)
    if age is not None and not profile.date_of_birth:
        profile.age = int(age)
    if gender and gender.lower() in {"male", "female", "non_binary", "other", "prefer_not_to_say"}:
        profile.gender = gender.lower()
    db.flush()
    db.refresh(assessment)
    return assessment


def get_owned_assessment(db: Session, user_id: int, assessment_id: int) -> BodyAssessment:
    assessment = db.scalar(
        select(BodyAssessment).where(BodyAssessment.id == assessment_id, BodyAssessment.user_id == user_id)
    )
    if not assessment:
        raise NotFoundError("Assessment not found.")
    return assessment


def get_owned_photo(db: Session, user_id: int, assessment_id: int, slot: str) -> tuple[AssessmentPhoto, Path]:
    assessment = get_owned_assessment(db, user_id, assessment_id)
    photo = next((p for p in assessment.photos if p.slot == slot), None)
    if not photo:
        raise NotFoundError("Photo not found.")
    path = _safe_photo_path(user_id, photo.filename)
    if not path.exists():
        raise NotFoundError("Photo file is no longer available.")
    return photo, path


def delete_assessment(db: Session, user: User, assessment_id: int) -> dict:
    assessment = get_owned_assessment(db, user.id, assessment_id)
    removed_photos = 0
    for photo in list(assessment.photos or []):
        path = _safe_photo_path(user.id, photo.filename)
        if path.exists():
            _delete_file_quiet(path)
            removed_photos += 1
        db.delete(photo)
    db.delete(assessment)
    db.commit()
    return {"ok": True, "removed_photos": removed_photos, "message": "Assessment and its private photos were deleted."}


# ---------------------------------------------------------------------------
# Game state, outfits, recovery
# ---------------------------------------------------------------------------

def get_game_state(db: Session, user: User) -> GameEvolutionState:
    state = db.scalar(select(GameEvolutionState).where(GameEvolutionState.user_id == user.id))
    if state is None:
        state = GameEvolutionState(user_id=user.id, outfit="studio_onyx")
        db.add(state)
        db.flush()
    return state


def set_outfit(db: Session, user: User, outfit_id: str) -> dict:
    if outfit_id not in goals.OUTFITS_BY_ID:
        raise ValidationError("Choose an available outfit.")
    state = get_game_state(db, user)
    state.outfit = outfit_id
    state.updated_at = datetime.utcnow()
    db.commit()
    return {"outfit": goals.OUTFITS_BY_ID[outfit_id], "outfits": goals.OUTFITS}


def log_recovery(db: Session, user: User, *, sleep_hours: float | None, rest_day: bool, mobility_min: int, note: str | None, day: date | None = None) -> RecoveryLog:
    day = day or date.today()
    if day > date.today():
        raise ValidationError("Recovery check-ins cannot be dated in the future.")
    if sleep_hours is not None and not (0 <= float(sleep_hours) <= 24):
        raise ValidationError("Sleep hours must be between 0 and 24.")
    if mobility_min < 0 or mobility_min > 300:
        raise ValidationError("Mobility minutes must be between 0 and 300.")
    if not rest_day and sleep_hours is None and mobility_min < 10:
        raise ValidationError("Add sleep hours, mobility minutes or mark it as a rest day to log recovery.")
    row = db.scalar(select(RecoveryLog).where(RecoveryLog.user_id == user.id, RecoveryLog.date == day))
    if row is None:
        row = RecoveryLog(user_id=user.id, date=day)
        db.add(row)
    row.sleep_hours = round(float(sleep_hours), 1) if sleep_hours is not None else None
    row.rest_day = bool(rest_day)
    row.mobility_min = int(mobility_min or 0)
    row.note = (note or "").strip()[:400] or None
    db.commit()
    db.refresh(row)
    return row


def serialize_recovery(row: RecoveryLog | None) -> dict | None:
    if row is None:
        return None
    return {
        "date": row.date.isoformat(),
        "sleep_hours": row.sleep_hours,
        "rest_day": bool(row.rest_day),
        "mobility_min": row.mobility_min,
        "note": row.note,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


# ---------------------------------------------------------------------------
# Overview
# ---------------------------------------------------------------------------

def build_overview(db: Session, user: User, today: date | None = None) -> dict:
    today = today or date.today()
    profile = get_or_create_profile(db, user)
    actual = actual_body_state_payload(db, user)

    # Progress ledger (server-derived, idempotent, commit so state persists).
    prog = progression.sync_progression(db, user, today, commit=False)
    state = get_game_state(db, user)
    db.commit()

    # Target + simulated layers.
    target_row = get_or_create_target(db, user.id)
    target_payload = serialize_target(db, user, target_row, actual)
    actual_fig = actual["figure"]
    if target_payload["selected"]:
        goal_fig = target_payload["target_state"]
        goal_label = target_payload["label"]
    else:
        # Show a safe "recomposition" preview until the user picks.
        goal_fig = goals.target_figure(actual_fig, "body_recomposition")
        goal_fig = {**goal_fig, "goal_label": "Suggested balance (not selected)"}
        goal_label = "Suggested balance (choose a dream physique to personalise)"
    progress_factor = float(prog["rank"].get("simulated_progress") or 0.0)
    simulated_fig = goals.figure_at(actual_fig, goal_fig, progress_factor)
    outfit = goals.OUTFITS_BY_ID.get(state.outfit, goals.OUTFITS[0])

    # Daily training view.
    todays = workout_svc.workout_day(db, user.id, today)
    upcoming_rows = list(
        db.scalars(
            select(Workout)
            .where(Workout.user_id == user.id, Workout.date >= today)
            .order_by(Workout.date.asc(), Workout.id.asc())
            .limit(12)
        ).all()
    )
    upcoming = [workout_svc.serialize_workout(w, today) for w in upcoming_rows]
    today_serialized = [workout_svc.serialize_workout(w, today) for w in todays]
    active_today = [w for w in today_serialized if w["status"] != "rest"]
    next_session = next((w for w in upcoming if w["date"] > today.isoformat() and w["status"] == "planned"), None)
    daily_workout = active_today[0] if active_today else (next_session or None)

    # Nutrition + adherence + recommended meals.
    nutrition = nut_plan.build_nutrition_plan(db, user, today)
    recommended = nutrition["recommended_today"]
    nutrition_summary = {
        "today": nutrition["adherence"]["today"],
        "week": nutrition["adherence"]["week"],
        "suggested": nutrition["suggested"],
        "preference": nutrition["preference"],
        "diet_styles": nutrition["diet_styles"],
        "today_day_type": nutrition["today_day_type"],
        "recommended": recommended,
        "training_meals": nutrition["meal_plans"]["training"],
        "rest_meals": nutrition["meal_plans"]["rest"],
        "coupling_note": nutrition["coupling_note"],
        "adherence_note": nutrition["adherence"]["note"],
        "assessment_context": nutrition["assessment_context"],
    }

    recovery_row = db.scalar(
        select(RecoveryLog).where(RecoveryLog.user_id == user.id, RecoveryLog.date == today)
    )
    recovery_payload = {
        "today": serialize_recovery(recovery_row),
        "context": progression.planner_recovery_context(db, user.id, today) if hasattr(progression, "planner_recovery_context") else None,
    }
    # Put recovery context in via the planner helper to avoid circular imports.
    from app.twin.planner import estimate_recovery_flag

    recovery_payload["context"] = estimate_recovery_flag(db, user.id, today)

    # Milestones / achievements.
    earned = [a for a in prog["achievements"] if a["earned"]]
    upcoming_achievements = [a for a in prog["achievements"] if not a["earned"]][:6]

    assessments_asc = _assessments_asc(db, user.id)
    history = [
        {
            "id": a.id,
            "kind": a.kind,
            "date": a.date.isoformat() if a.date else None,
            "confidence_label": a.confidence_label,
            "confidence": a.confidence,
            "weight_kg": (a.twin_state or {}).get("weight_kg"),
            "body_fat_pct": (a.composition or {}).get("body_fat_pct"),
            "muscle_mass_pct": (a.composition or {}).get("muscle_mass_pct"),
            "photo_count": len(a.photos or []),
            "summary": a.summary,
        }
        for a in reversed(assessments_asc)
    ]

    simulated_disclaimer = goals.SIMULATION_DISCLAIMER
    comparison = {
        "actual": {
            "label": "Actual body state",
            "sub_label": actual["label"],
            "figure": actual_fig,
            "source": actual["source"],
            "comfort_note": actual["disclaimer"],
            "status": actual["status"],
        },
        "simulated": {
            "label": "Simulated evolution",
            "sub_label": "Game projection — not proof of real change",
            "figure": simulated_fig,
            "progress_pct": round(progress_factor * 100),
            "based_on_rank": prog["rank"]["label"],
            "goal_label": goal_label,
            "disclaimer": simulated_disclaimer,
        },
        "goal": {
            "label": "Dream physique reference",
            "sub_label": "Simulation target — estimate only",
            "figure": goal_fig,
            "selected": target_payload["selected"],
            "goal_type": target_payload["goal_type"],
        },
        "delta": {
            "weight_kg": round(float(simulated_fig["weight_kg"]) - float(actual_fig["weight_kg"]), 1),
            "body_fat_pct": round(float(simulated_fig["body_fat_pct"]) - float(actual_fig["body_fat_pct"]), 1),
            "muscle_mass_pct": round(float(simulated_fig["muscle_mass_pct"]) - float(actual_fig["muscle_mass_pct"]), 1),
        },
        "note": "Actual values come only from assessments and measurements. The simulated twin is a motivational game visualisation driven by your XP rank.",
        "simulation_disclaimer": simulated_disclaimer,
        "estimate_disclaimer": PHOTO_DISCLAIMER,
    }

    # Active-day streak derived only from the server XP ledger (never client supplied).
    event_dates = set(
        db.scalars(select(XpEvent.date).where(XpEvent.user_id == user.id, XpEvent.date <= today)).all()
    )
    streak_days = 0
    cursor = today if today in event_dates else today - timedelta(days=1)
    while cursor in event_dates:
        streak_days += 1
        cursor -= timedelta(days=1)

    game_evolution = {
        "xp": prog["xp"],
        "streak_days": streak_days,
        "rank": prog["rank"],
        "next_rank": prog["next_rank"],
        "ranks": prog["ranks"],
        "simulated_progress": prog["simulated_progress"],
        "breakdown": prog["breakdown"],
        "recent_events": prog["recent_events"],
        "outfit": outfit,
        "outfits": goals.OUTFITS,
        "simulated_figure": simulated_fig,
        "simulation_disclaimer": simulated_disclaimer,
        "safety_note": prog["safety_note"],
        "ranked_note": "Ranks reflect validated consistency and habits — never a single body type.",
    }

    return {
        "generated_at": datetime.utcnow().isoformat(),
        "today": today.isoformat(),
        "actual_body_state": actual,
        "target_physique": target_payload,
        "game_evolution_state": game_evolution,
        "comparison": comparison,
        "daily": {
            "workout": daily_workout,
            "workouts_today": today_serialized,
            "upcoming": upcoming[:5],
            "workout_completed_today": any(w["status"] == "completed" for w in today_serialized),
            "rest_day_today": bool(today_serialized) and all(w["status"] == "rest" for w in today_serialized),
        },
        "daily_workout": daily_workout,
        "nutrition": nutrition_summary,
        "recovery": recovery_payload,
        "milestones": {
            "achievements": prog["achievements"],
            "earned": earned,
            "earned_count": prog["earned_count"],
            "total": len(prog["achievements"]),
            "upcoming": upcoming_achievements,
        },
        "assessments": history,
        "onboarding": {
            "has_assessment": actual["status"] == "assessed",
            "has_target": target_payload["selected"],
            "has_outfit": True,
            "twin_setup_complete": actual["status"] == "assessed" and target_payload["selected"],
        },
        "reassessment_due": bool(actual.get("reassessment_due")),
        "disclaimers": {
            "estimate": PHOTO_DISCLAIMER,
            "simulation": simulated_disclaimer,
            "not_medical": "Meta-fit provides coaching estimates and motivational visualisations, not medical diagnosis or treatment.",
        },
    }


def delete_all_private_files(user_id: int) -> None:
    """Remove every private assessment/reference photo for an account (used on account deletion)."""
    base = settings.twin_photo_dir / str(user_id)
    shutil.rmtree(base, ignore_errors=True)


def delete_all_twin_rows(db: Session, user_id: int) -> None:
    """Explicit cleanup used by account deletion (FK cascade also covers new deployments)."""
    from sqlalchemy import delete

    db.execute(delete(AssessmentPhoto).where(AssessmentPhoto.user_id == user_id))
    db.execute(delete(BodyAssessment).where(BodyAssessment.user_id == user_id))
    db.execute(delete(TargetPhysique).where(TargetPhysique.user_id == user_id))
    db.execute(delete(GameEvolutionState).where(GameEvolutionState.user_id == user_id))
    db.execute(delete(XpEvent).where(XpEvent.user_id == user_id))
    db.execute(delete(AchievementAward).where(AchievementAward.user_id == user_id))
    db.execute(delete(RecoveryLog).where(RecoveryLog.user_id == user_id))
    db.execute(delete(NutritionPreference).where(NutritionPreference.user_id == user_id))
    delete_all_private_files(user_id)
