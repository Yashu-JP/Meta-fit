from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.profiles.models import Profile, WeightLog
from app.users.models import User


GOAL_LABELS = {
    "muscle_gain": "Muscle Gain",
    "fat_loss": "Fat Loss",
    "healthy_tracking": "Healthy Fitness Tracking",
}


def get_or_create_profile(db: Session, user: User) -> Profile:
    profile = db.scalar(select(Profile).where(Profile.user_id == user.id))
    if profile is None:
        profile = Profile(
            user_id=user.id,
            full_name=user.name or "",
            email=user.email,
            units="metric",
            step_goal=8000,
            water_goal_ml=2500,
        )
        db.add(profile)
        db.flush()
    return profile


def resolve_age(profile: Profile) -> int | None:
    if profile.date_of_birth:
        today = date.today()
        dob = profile.date_of_birth
        return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
    return profile.age


def protein_target_for(profile: Profile) -> float:
    weight = profile.current_weight_kg or 70.0
    goal = profile.primary_goal or "healthy_tracking"
    multiplier = {"muscle_gain": 1.8, "fat_loss": 1.8, "healthy_tracking": 1.4}.get(goal, 1.4)
    return round(weight * multiplier, 0)


def calculate_targets(profile: Profile) -> dict:
    """Deterministic nutrition targets derived from the user's profile.

    These are coaching estimates (Mifflin-St Jeor style BMR + goal-based protein),
    not clinical prescriptions.
    """
    weight = profile.current_weight_kg
    height = profile.height_cm
    age = resolve_age(profile)
    calories = float(profile.calorie_target or 0)

    protein_g = profile.protein_target_g or protein_target_for(profile)
    protein_g = float(protein_g or 0)
    fat_from_protein = protein_g * 4
    fat_g = max(round((calories * 0.25) / 9), 0) if calories else 0
    carbs_g = max(round((calories - fat_from_protein - fat_g * 9) / 4), 0) if calories else 0

    bmr = None
    if weight and height and age:
        gender_offset = {"male": 5, "female": -161}.get((profile.gender or "").lower(), -78)
        bmr = round(10 * weight + 6.25 * height - 5 * age + gender_offset)

    bmi = None
    if weight and height:
        bmi = round(weight / ((height / 100) ** 2), 1)

    weekly_target = profile.weekly_workout_target or profile.training_frequency or 4
    return {
        "calorie_target": round(calories),
        "maintenance_calories": round(profile.maintenance_calories or 0),
        "protein_target_g": round(protein_g),
        "carb_target_g": carbs_g,
        "fat_target_g": fat_g,
        "step_goal": profile.step_goal or 8000,
        "water_goal_ml": profile.water_goal_ml or 2500,
        "weekly_workout_target": weekly_target,
        "bmr_estimate": bmr,
        "bmi": bmi,
        "goal": profile.primary_goal,
        "goal_label": GOAL_LABELS.get(profile.primary_goal or "", "Not set"),
    }


def _bmi_category(bmi: float | None) -> str | None:
    if bmi is None:
        return None
    if bmi < 18.5:
        return "Underweight"
    if bmi < 25:
        return "Healthy range"
    if bmi < 30:
        return "Overweight"
    return "Obesity range"


def _body_fat_category(pct: float | None, sex_key: str) -> str | None:
    if pct is None:
        return None
    # Ranges follow widely used ACE body-fat categories (not a medical diagnosis).
    bands = {
        "male": [(6, "Essential / very low"), (14, "Athletic"), (18, "Fit"), (25, "Average"), (999, "Above average")],
        "female": [(14, "Essential / very low"), (21, "Athletic"), (25, "Fit"), (32, "Average"), (999, "Above average")],
    }.get(sex_key, [(8, "Low"), (20, "Healthy"), (28, "Average"), (999, "Above average")])
    for upper, label in bands:
        if pct <= upper:
            return label
    return "Above average"


def calculate_composition(profile: Profile) -> dict:
    """Body composition view derived from height, weight, age, sex and optional measured body fat.

    If the user has not entered a measured body-fat percentage, the Deurenberg
    BMI-based estimate is returned and clearly labelled as an estimate.
    """
    weight = profile.current_weight_kg
    height = profile.height_cm
    age = resolve_age(profile)
    sex = (profile.gender or "").strip().lower()
    sex_key = sex if sex in ("male", "female") else "neutral"

    bmi = round(weight / ((height / 100) ** 2), 1) if weight and height else None
    measured = profile.body_fat_pct
    estimated = None
    if bmi and age and sex_key in ("male", "female"):
        sex_value = 1 if sex_key == "male" else 0
        deurenberg = 1.20 * bmi + 0.23 * age - 10.8 * sex_value - 5.4
        estimated = round(max(3.0, min(60.0, deurenberg)), 1)

    pct = round(float(measured), 1) if measured is not None else estimated
    source = "measured" if measured is not None else ("estimated" if estimated is not None else "unavailable")
    fat_mass = round(weight * pct / 100, 1) if weight and pct is not None else None
    lean_mass = round(weight - fat_mass, 1) if weight and fat_mass is not None else None
    ideal_range = {"male": [10, 20], "female": [18, 28]}.get(sex_key)

    # BMR: Katch-McArdle when lean mass is known, otherwise Mifflin-St Jeor.
    bmr = None
    if lean_mass:
        bmr = round(370 + 21.6 * lean_mass)
    elif weight and height and age:
        offset = {"male": 5, "female": -161}.get(sex_key, -78)
        bmr = round(10 * weight + 6.25 * height - 5 * age + offset)

    return {
        "bmi": bmi,
        "bmi_category": _bmi_category(bmi),
        "body_fat_pct": pct,
        "body_fat_source": source,
        "body_fat_estimated": measured is None and estimated is not None,
        "body_fat_category": _body_fat_category(pct, sex_key),
        "body_fat_ideal_range": ideal_range,
        "fat_mass_kg": fat_mass,
        "lean_mass_kg": lean_mass,
        "bmr_estimate": bmr,
        "sex_basis": sex_key,
        "weight_kg": round(weight, 1) if weight else None,
        "height_cm": round(height, 1) if height else None,
        "note": "Measured from the body-fat percentage you entered." if source == "measured" else (
            "Estimated from BMI, age and sex (Deurenberg equation). Add a measured body-fat percentage for a more personal figure." if source == "estimated" else "Add height, weight, age, sex or a measured body-fat percentage to see composition."
        ),
    }


def upsert_weight_log(db: Session, user_id: int, day: date, weight_kg: float, note: str | None = None) -> WeightLog:
    log = db.scalar(select(WeightLog).where(WeightLog.user_id == user_id, WeightLog.date == day))
    if log:
        log.weight_kg = round(weight_kg, 1)
        if note is not None:
            log.note = note
    else:
        log = WeightLog(user_id=user_id, date=day, weight_kg=round(weight_kg, 1), note=note)
        db.add(log)
    return log


def serialize_profile(profile: Profile, user: User) -> dict:
    return {
        "id": profile.id,
        "user_id": profile.user_id,
        "full_name": profile.full_name,
        "email": profile.email,
        "mobile": profile.mobile,
        "occupation": profile.occupation,
        "date_of_birth": profile.date_of_birth.isoformat() if profile.date_of_birth else None,
        "age": resolve_age(profile),
        "gender": profile.gender,
        "height_cm": profile.height_cm,
        "current_weight_kg": profile.current_weight_kg,
        "target_weight_kg": profile.target_weight_kg,
        "body_fat_pct": profile.body_fat_pct,
        "units": profile.units,
        "calorie_intake": profile.calorie_intake,
        "maintenance_calories": profile.maintenance_calories,
        "calorie_target": profile.calorie_target,
        "activity_level": profile.activity_level,
        "workout_experience": profile.workout_experience,
        "training_frequency": profile.training_frequency,
        "preferred_workout_time": profile.preferred_workout_time,
        "primary_goal": profile.primary_goal,
        "step_goal": profile.step_goal,
        "water_goal_ml": profile.water_goal_ml,
        "protein_target_g": profile.protein_target_g,
        "weekly_workout_target": profile.weekly_workout_target,
        "targets": calculate_targets(profile),
        "composition": calculate_composition(profile),
        "onboarding_complete": bool(user.onboarding_complete),
        "created_at": profile.created_at.isoformat() if profile.created_at else None,
        "updated_at": profile.updated_at.isoformat() if profile.updated_at else None,
    }
