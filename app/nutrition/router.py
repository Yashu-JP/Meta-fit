from __future__ import annotations

import uuid
from datetime import date, datetime

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.ai.orchestration.gateway import analyze_food_image
from app.config import settings
from app.core.database import get_db
from app.core.exceptions import MetaFitError, NotFoundError, ValidationError
from app.core.security import get_current_user
from app.nutrition.calculations.calculator import (
    MEAL_TYPE_ALIASES,
    analyze_food,
    food_reference_table,
    normalize_meal_type,
    popular_foods,
)
from app.nutrition.services import nutrition_service as svc
from app.users.models import User

router = APIRouter(prefix="/nutrition", tags=["nutrition"])

ALLOWED_IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/heic": "heic", "image/heif": "heif"}


def parse_day(value: str | None) -> date:
    if not value:
        return date.today()
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        raise ValidationError("Use YYYY-MM-DD for dates.")


class AnalyzePayload(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    weight_g: float = Field(gt=0, le=5000)
    servings: float = Field(default=1.0, gt=0, le=30)
    meal_type: str = "lunch"
    image_url: str | None = None


class MealCreate(BaseModel):
    date: str | None = None
    meal_type: str = "lunch"
    name: str = Field(min_length=1, max_length=180)
    weight_g: float = Field(gt=0, le=5000)
    servings: float = Field(default=1.0, gt=0, le=30)
    calories: float = Field(ge=0, le=20000)
    protein_g: float = Field(default=0, ge=0, le=1000)
    carbs_g: float = Field(default=0, ge=0, le=2000)
    fat_g: float = Field(default=0, ge=0, le=1000)
    fiber_g: float = Field(default=0, ge=0, le=500)
    sugar_g: float = Field(default=0, ge=0, le=1000)
    sodium_mg: float = Field(default=0, ge=0, le=50000)
    potassium_mg: float = Field(default=0, ge=0, le=20000)
    calcium_mg: float = Field(default=0, ge=0, le=10000)
    iron_mg: float = Field(default=0, ge=0, le=300)
    vitamins: list = []
    micronutrients: list = []
    ingredients: list = []
    confidence: float = Field(default=0.6, ge=0, le=1)
    source: str = "database_estimate"
    image_url: str | None = None
    notes: str | None = None


class WaterPayload(BaseModel):
    amount_ml: int = Field(ge=50, le=3000)
    date: str | None = None


def _validate_meal_type(value: str) -> str:
    if value not in MEAL_TYPE_ALIASES:
        raise ValidationError("Meal category must be breakfast, lunch, dinner, morning_snack or evening_snack.")
    return normalize_meal_type(value)


def _save_meal_image(raw: bytes, content_type: str) -> str:
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise MetaFitError(415, "unsupported_media", "Upload a JPG, PNG, WEBP, GIF or HEIC image.")
    if len(raw) > settings.max_upload_mb * 1024 * 1024:
        raise MetaFitError(413, "file_too_large", f"Image must be smaller than {settings.max_upload_mb} MB.")
    if not raw:
        raise ValidationError("The uploaded image is empty.")
    folder = settings.upload_dir / "meals"
    folder.mkdir(parents=True, exist_ok=True)
    filename = f"meal-{uuid.uuid4().hex}.{ALLOWED_IMAGE_TYPES[content_type]}"
    (folder / filename).write_bytes(raw)
    return f"/uploads/meals/{filename}"


@router.get("/day")
def get_day(date_str: str | None = Query(default=None, alias="date"), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return svc.daily_summary(db, user, parse_day(date_str))


@router.post("/analyze")
def analyze(payload: AnalyzePayload, user: User = Depends(get_current_user)):
    _ = user  # authentication required; analysis is stateless until the user logs the meal
    result = analyze_food(payload.name, payload.weight_g, payload.servings, _validate_meal_type(payload.meal_type))
    if payload.image_url:
        result["image_url"] = payload.image_url
    return result


@router.post("/meals")
def create_meal(payload: MealCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    data = payload.model_dump()
    data["meal_type"] = _validate_meal_type(data["meal_type"])
    data["name"] = data["name"].strip()
    if not data["name"]:
        raise ValidationError("Food name is required.")
    day = parse_day(data.pop("date", None))
    if day > date.today():
        raise ValidationError("Meals cannot be logged for future dates.")
    log = svc.add_meal(db, user, data, day, image_url=data.get("image_url"))
    return {"meal": svc.serialize_food_log(log), "day": svc.daily_summary(db, user, day)}


@router.delete("/meals/{log_id}")
def delete_meal(log_id: int, day: str | None = Query(default=None, alias="date"), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    existing = svc.get_food_log(db, user.id, log_id)
    if not existing:
        raise NotFoundError("Meal log not found.")
    target_day = existing.date
    svc.delete_meal(db, user, log_id)
    return {"ok": True, "day": svc.daily_summary(db, user, target_day)}


@router.post("/water")
def log_water(payload: WaterPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    day = parse_day(payload.date)
    if day > date.today():
        raise ValidationError("Water intake cannot be logged for future dates.")
    svc.add_water(db, user, payload.amount_ml, day)
    return svc.daily_summary(db, user, day)


@router.delete("/water/last")
def remove_last_water(day: str | None = Query(default=None, alias="date"), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    target = parse_day(day)
    removed = svc.undo_water(db, user, target)
    return {"removed": removed, "day": svc.daily_summary(db, user, target)}


@router.get("/history")
def history(days: int = Query(default=30, ge=7, le=365), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return svc.nutrition_history(db, user, days)


@router.get("/foods")
def foods(q: str | None = None):
    table = food_reference_table()
    if q:
        needle = q.strip().lower()
        table = [f for f in table if needle in f["name"].lower() or needle in f["category"].lower()]
    return {"items": table, "popular": popular_foods(10)}


@router.post("/scan")
async def scan_food(file: UploadFile = File(...), hint: str | None = Form(default=None), user: User = Depends(get_current_user)):
    raw = await file.read()
    image_url = _save_meal_image(raw, (file.content_type or "").lower())
    vision = await analyze_food_image(raw, (file.content_type or "image/jpeg"), hint)
    if not vision or not vision.get("food_name"):
        return {
            "status": "needs_confirmation",
            "provider_configured": bool(vision),
            "image_url": image_url,
            "message": "Vision analysis is not available on this server yet. Confirm or enter the food name and weight below to run a transparent database estimate.",
            "suggestions": popular_foods(4),
        }
    meal_type = _validate_meal_type(vision.get("meal_type") or "lunch")
    name = str(vision["food_name"])[:160]
    weight = float(vision.get("weight_g") or 150)
    result = analyze_food(name, weight, 1.0, meal_type)
    result["image_url"] = image_url
    result["source"] = "vision_estimate"
    result["confidence"] = round(min(float(vision.get("confidence") or result["confidence"]), 0.9), 2)
    result["confidence_label"] = "High" if result["confidence"] >= 0.8 else "Moderate" if result["confidence"] >= 0.55 else "Low"
    result["estimate_note"] = f"Photo estimate by {vision.get('provider', 'AI vision')} — confirm the portion before saving. " + result["estimate_note"]
    if vision.get("notes"):
        result["notes"] = vision["notes"]
    return {"status": "analyzed", "provider_configured": True, "image_url": image_url, "analysis": result}
