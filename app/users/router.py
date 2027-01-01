from __future__ import annotations

import json
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.activity.models import ActivityDay, ActivitySession
from app.authentication.service import public_user
from app.config import settings
from app.core.database import get_db
from app.core.exceptions import MetaFitError, ValidationError
from app.core.security import get_current_user
from app.nutrition.models import FoodLog, WaterLog
from app.profiles.models import Profile, WeightLog
from app.profiles.service import get_or_create_profile, serialize_profile
from app.twin import service as twin_service
from app.twin.models import (
    AchievementAward,
    BodyAssessment,
    GameEvolutionState,
    NutritionPreference,
    RecoveryLog,
    TargetPhysique,
    XpEvent,
)
from app.users.models import User, UserSettings
from app.workouts.models import Workout, WorkoutExercise

router = APIRouter(prefix="/settings", tags=["settings"])

NOTIFICATION_KEYS = {"protein_reminder", "workout_reminder", "hydration_reminder", "weekly_report", "ai_observations", "recovery_alert"}
PRIVACY_KEYS = {"location_permission", "personalization", "research_opt_in"}
APPEARANCE_KEYS = {"reduce_motion", "compact_mode"}

DEVICE_CATALOG = [
    {"id": "google_fit", "name": "Google Fit / Health Connect", "description": "Steps, active minutes, heart rate and sleep from Android or Wear OS.", "env": ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], "configured": lambda: bool(settings.google_client_id and settings.google_client_secret), "platform": "Android / Wear OS"},
    {"id": "fitbit", "name": "Fitbit", "description": "Activity, resting heart rate, exercise heart rate and sleep stages via Fitbit Web API.", "env": ["FITBIT_CLIENT_ID", "FITBIT_CLIENT_SECRET"], "configured": lambda: bool(settings.fitbit_client_id and settings.fitbit_client_secret), "platform": "iOS / Android / Web"},
    {"id": "garmin", "name": "Garmin Connect", "description": "Steps, VO₂ max, training load and heart-rate streams via Garmin Health API.", "env": ["GARMIN_CLIENT_ID", "GARMIN_CLIENT_SECRET"], "configured": lambda: bool(settings.garmin_client_id and settings.garmin_client_secret), "platform": "iOS / Android / Web"},
    {"id": "apple_health", "name": "Apple Health", "description": "HealthKit bridge available when Meta-fit is wrapped as a native iOS app.", "env": ["HEALTHKIT_BRIDGE"], "configured": lambda: False, "platform": "iOS native bridge"},
]


class SettingsUpdate(BaseModel):
    notifications: dict[str, bool] | None = None
    privacy: dict[str, bool] | None = None
    appearance: dict[str, bool] | None = None


class AccountDeletePayload(BaseModel):
    confirm: str = ""


def _get_settings(db: Session, user: User) -> UserSettings:
    row = db.scalar(select(UserSettings).where(UserSettings.user_id == user.id))
    if not row:
        row = UserSettings(user_id=user.id)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _merge_known(current: dict, incoming: dict, allowed: set[str], label: str) -> dict:
    unknown = set(incoming.keys()) - allowed
    if unknown:
        raise ValidationError(f"Unknown {label} setting(s): {', '.join(sorted(unknown))}.")
    merged = dict(current or {})
    for key, value in incoming.items():
        merged[key] = bool(value)
    return merged


def _serialize_settings(row: UserSettings, user: User) -> dict:
    statuses = row.devices or {}
    devices = []
    for item in DEVICE_CATALOG:
        configured = item["configured"]()
        devices.append({
            "id": item["id"],
            "name": item["name"],
            "description": item["description"],
            "platform": item["platform"],
            "env": item["env"],
            "configured": configured,
            "status": statuses.get(item["id"], "not_connected"),
            "status_label": "Not connected",
            "integration_state": "Credentials present · adapter not enabled" if configured else "Integration ready · credentials required",
        })
    return {
        "notifications": row.notifications or {},
        "privacy": row.privacy or {},
        "appearance": row.appearance or {},
        "devices": devices,
        "integrations": {
            "google_oauth": settings.google_oauth_configured,
            "ai_provider": settings.ai_provider,
            "ai_refinement": settings.ai_provider_configured,
            "maps": settings.maps_configured,
            "device_sync": False,
        },
        "account": {**public_user(user), "created_at": user.created_at.isoformat() if user.created_at else None},
    }


@router.get("")
def get_settings(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _serialize_settings(_get_settings(db, user), user)


@router.put("")
def update_settings(payload: SettingsUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = _get_settings(db, user)
    if payload.notifications is not None:
        row.notifications = _merge_known(row.notifications or {}, payload.notifications, NOTIFICATION_KEYS, "notification")
    if payload.privacy is not None:
        row.privacy = _merge_known(row.privacy or {}, payload.privacy, PRIVACY_KEYS, "privacy")
    if payload.appearance is not None:
        row.appearance = _merge_known(row.appearance or {}, payload.appearance, APPEARANCE_KEYS, "appearance")
    db.commit()
    db.refresh(row)
    return _serialize_settings(row, user)


@router.post("/devices/{device_id}/connect")
def connect_device(device_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    device = next((d for d in DEVICE_CATALOG if d["id"] == device_id), None)
    if not device:
        raise MetaFitError(404, "device_not_found", "Unknown device provider.")
    if device_id == "apple_health":
        raise MetaFitError(501, "native_bridge_required", "Apple Health requires the native HealthKit bridge, which is not part of the web build.", {"env": device["env"]})
    raise MetaFitError(
        501,
        "device_adapter_not_enabled",
        f"{device['name']} OAuth sync is an integration point in this build. Add the server credentials and enable the provider adapter before connecting real device data.",
        {"env": device["env"], "configured": device["configured"]()},
    )


@router.get("/export")
def export_data(response: Response, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = get_or_create_profile(db, user)
    row = _get_settings(db, user)
    workouts = list(db.scalars(select(Workout).where(Workout.user_id == user.id).order_by(Workout.date.asc())).all())
    payload: dict[str, Any] = {
        "exported_at": date.today().isoformat(),
        "app": {"name": settings.app_name, "version": settings.app_version},
        "notice": "Personal Meta-fit data export",
        "account": {**public_user(user), "created_at": user.created_at.isoformat() if user.created_at else None},
        "profile": serialize_profile(profile, user),
        "settings": {"notifications": row.notifications, "privacy": row.privacy, "appearance": row.appearance},
        "weight_logs": [{"date": w.date.isoformat(), "weight_kg": w.weight_kg, "note": w.note} for w in db.scalars(select(WeightLog).where(WeightLog.user_id == user.id).order_by(WeightLog.date.asc())).all()],
        "food_logs": [
            {
                "date": f.date.isoformat(), "meal_type": f.meal_type, "name": f.name, "weight_g": f.weight_g, "servings": f.servings,
                "calories": f.calories, "protein_g": f.protein_g, "carbs_g": f.carbs_g, "fat_g": f.fat_g, "fiber_g": f.fiber_g,
                "sugar_g": f.sugar_g, "sodium_mg": f.sodium_mg, "potassium_mg": f.potassium_mg, "calcium_mg": f.calcium_mg, "iron_mg": f.iron_mg,
                "vitamins": f.vitamins, "micronutrients": f.micronutrients, "ingredients": f.ingredients, "confidence": f.confidence, "source": f.source,
            }
            for f in db.scalars(select(FoodLog).where(FoodLog.user_id == user.id).order_by(FoodLog.date.asc(), FoodLog.id.asc())).all()
        ],
        "water_logs": [{"date": w.date.isoformat(), "amount_ml": w.amount_ml} for w in db.scalars(select(WaterLog).where(WaterLog.user_id == user.id).order_by(WaterLog.id.asc())).all()],
        "workouts": [
            {
                "date": w.date.isoformat(), "name": w.name, "focus": w.focus, "duration_min": w.duration_min, "status": w.status, "notes": w.notes,
                "exercises": [
                    {"name": ex.name, "muscle_group": ex.muscle_group, "sets": ex.sets, "reps": ex.reps, "weight_kg": ex.weight_kg, "rest_sec": ex.rest_sec, "completed": ex.completed}
                    for ex in w.exercises
                ],
            }
            for w in workouts
        ],
        "activity_days": [
            {
                "date": d.date.isoformat(), "steps": d.steps, "step_goal": d.step_goal, "distance_km": d.distance_km, "active_minutes": d.active_minutes,
                "walking_minutes": d.walking_minutes, "resting_hr": d.resting_hr, "exercise_hr": d.exercise_hr, "vo2max": d.vo2max,
                "calories_burned": d.calories_burned, "sedentary_minutes": d.sedentary_minutes, "source": d.source,
            }
            for d in db.scalars(select(ActivityDay).where(ActivityDay.user_id == user.id).order_by(ActivityDay.date.asc())).all()
        ],
        "activity_sessions": [
            {
                "mode": s.mode, "started_at": s.started_at.isoformat(), "ended_at": s.ended_at.isoformat(), "duration_sec": s.duration_sec,
                "distance_km": s.distance_km, "avg_speed_kmh": s.avg_speed_kmh, "max_speed_kmh": s.max_speed_kmh, "steps": s.steps,
                "calories": s.calories, "route": s.route, "avg_hr": s.avg_hr, "max_hr": s.max_hr, "source": s.source,
            }
            for s in db.scalars(select(ActivitySession).where(ActivitySession.user_id == user.id).order_by(ActivitySession.started_at.asc())).all()
        ],
        "twin": {
            "notice": "Twin estimates and simulations are coaching visualisations, not medical measurements. Photos themselves are not embedded in this JSON export but are deleted with your account.",
            "assessments": [
                {
                    "kind": a.kind, "date": a.date.isoformat(), "source": a.source, "consent_given": a.consent_given,
                    "confidence": a.confidence, "confidence_label": a.confidence_label, "measurements": a.measurements,
                    "composition": a.composition, "posture": a.posture, "visible_muscle": a.visible_muscle,
                    "proportions": a.proportions, "twin_state": a.twin_state, "summary": a.summary,
                    "analysis_notes": a.analysis_notes, "photo_slots": a.photo_slots,
                }
                for a in db.scalars(select(BodyAssessment).where(BodyAssessment.user_id == user.id).order_by(BodyAssessment.date.asc())).all()
            ],
            "target_physique": [
                {
                    "goal_type": t.goal_type, "label": t.label, "description": t.description, "target_state": t.target_state,
                    "plan": t.plan, "has_reference_photo": bool(t.reference_filename),
                    "updated_at": t.updated_at.isoformat() if t.updated_at else None,
                }
                for t in db.scalars(select(TargetPhysique).where(TargetPhysique.user_id == user.id)).all()
            ],
            "game_evolution_state": [
                {
                    "xp": g.xp, "rank": g.rank, "simulated_progress": g.simulated_progress, "outfit": g.outfit,
                    "last_synced_at": g.last_synced_at.isoformat() if g.last_synced_at else None,
                }
                for g in db.scalars(select(GameEvolutionState).where(GameEvolutionState.user_id == user.id)).all()
            ],
            "xp_events": [
                {"event_key": e.event_key, "category": e.category, "xp": e.xp, "reason": e.reason, "date": e.date.isoformat()}
                for e in db.scalars(select(XpEvent).where(XpEvent.user_id == user.id).order_by(XpEvent.date.asc())).all()
            ],
            "achievements": [
                {"key": a.key, "label": a.label, "description": a.description, "earned_at": a.earned_at.isoformat() if a.earned_at else None}
                for a in db.scalars(select(AchievementAward).where(AchievementAward.user_id == user.id).order_by(AchievementAward.earned_at.asc())).all()
            ],
            "recovery_logs": [
                {"date": r.date.isoformat(), "sleep_hours": r.sleep_hours, "rest_day": r.rest_day, "mobility_min": r.mobility_min, "note": r.note}
                for r in db.scalars(select(RecoveryLog).where(RecoveryLog.user_id == user.id).order_by(RecoveryLog.date.asc())).all()
            ],
            "nutrition_preferences": [
                {
                    "diet_style": p.diet_style, "meals_per_day": p.meals_per_day, "allergies": p.allergies,
                    "disliked_foods": p.disliked_foods, "notes": p.notes,
                }
                for p in db.scalars(select(NutritionPreference).where(NutritionPreference.user_id == user.id)).all()
            ],
        },
    }
    filename = f"metafit-export-{date.today().isoformat()}.json"
    response.headers["Content-Disposition"] = f'attachment; filename="{filename}"'
    return JSONResponse(content=jsonable_encoder(payload), headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.delete("/account")
def delete_account(payload: AccountDeletePayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.confirm.strip().upper() != "DELETE":
        raise ValidationError('Type DELETE to confirm permanent account deletion.')
    workout_ids = list(db.scalars(select(Workout.id).where(Workout.user_id == user.id)).all())
    if workout_ids:
        db.execute(delete(WorkoutExercise).where(WorkoutExercise.workout_id.in_(workout_ids)))
    db.execute(delete(Workout).where(Workout.user_id == user.id))
    db.execute(delete(FoodLog).where(FoodLog.user_id == user.id))
    db.execute(delete(WaterLog).where(WaterLog.user_id == user.id))
    db.execute(delete(WeightLog).where(WeightLog.user_id == user.id))
    db.execute(delete(ActivitySession).where(ActivitySession.user_id == user.id))
    db.execute(delete(ActivityDay).where(ActivityDay.user_id == user.id))
    # Digital Twin private photos + records must be permanently removed with the account.
    twin_service.delete_all_twin_rows(db, user.id)
    db.execute(delete(Profile).where(Profile.user_id == user.id))
    db.execute(delete(UserSettings).where(UserSettings.user_id == user.id))
    db.execute(delete(User).where(User.id == user.id))
    db.commit()
    return {"ok": True, "message": "Account and personal records permanently deleted."}
