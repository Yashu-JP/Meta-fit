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


def _body_build_label(bmi: float | None, body_fat_pct: float | None, ffmi: float | None, sex_key: str) -> str:
    if bmi is None:
        return "athletic"
    if bmi < 18.8:
        return "skinny"
    if ffmi is not None and ((sex_key == "male" and ffmi >= 22.0) or (sex_key == "female" and ffmi >= 17.5)):
        return "bodybuilder"
    if body_fat_pct is not None:
        if sex_key == "male":
            if body_fat_pct >= 26.0 and bmi >= 27.0:
                return "heavier"
            if body_fat_pct <= 16.0 and bmi >= 22.0:
                return "athletic"
            if body_fat_pct <= 15.0:
                return "slim"
        else:
            if body_fat_pct >= 34.0 and bmi >= 27.0:
                return "heavier"
            if body_fat_pct <= 24.0 and bmi >= 20.5:
                return "athletic"
            if body_fat_pct <= 22.0:
                return "slim"
    if bmi >= 28.5:
        return "heavier"
    if bmi < 21.5:
        return "slim"
    return "athletic"


def estimate_measurements_cm(
    height_cm: float | None,
    weight_kg: float | None,
    body_fat_pct: float | None,
    muscle_mass_pct: float | None,
    sex_key: str,
) -> dict | None:
    """Anthropometric circumference estimates (cm) derived from height, weight, BF% and muscle%.

    Clearly labelled as estimates for the 3D virtual anatomy tape guides; not clinical tape scans.
    """
    if not height_cm or not weight_kg:
        return None
    h = float(height_cm)
    w = float(weight_kg)
    is_female = sex_key == "female"
    bf = float(body_fat_pct) if body_fat_pct is not None else (25.0 if is_female else 18.0)
    mm = float(muscle_mass_pct) if muscle_mass_pct is not None else (33.0 if is_female else 42.0)

    bmi = w / ((h / 100.0) ** 2)
    h_scale = h / (165.0 if is_female else 177.0)
    fat_delta = bf - (24.0 if is_female else 17.0)
    mus_delta = mm - (33.0 if is_female else 42.0)
    mass_scale = max(0.84, min(1.32, (bmi / (22.0 if is_female else 23.5)) ** 0.42))

    if is_female:
        neck = (31.5 + fat_delta * 0.14 + mus_delta * 0.08) * (h_scale ** 0.35)
        shoulders = (98.0 + mus_delta * 0.55 + fat_delta * 0.25) * h_scale * (mass_scale ** 0.45)
        chest = (88.0 + fat_delta * 0.58 + mus_delta * 0.42) * h_scale * (mass_scale ** 0.4)
        waist = (70.0 + fat_delta * 0.95 - mus_delta * 0.15) * h_scale * (mass_scale ** 0.45)
        hips = (96.0 + fat_delta * 0.85 + mus_delta * 0.35) * h_scale * (mass_scale ** 0.42)
        bicep = (27.5 + mus_delta * 0.42 + fat_delta * 0.22) * (h_scale ** 0.45)
        thigh = (55.5 + fat_delta * 0.52 + mus_delta * 0.48) * h_scale * (mass_scale ** 0.4)
        calf = (35.0 + mus_delta * 0.24 + fat_delta * 0.16) * (h_scale ** 0.45)
    else:
        neck = (37.5 + fat_delta * 0.18 + mus_delta * 0.14) * (h_scale ** 0.35)
        shoulders = (114.0 + mus_delta * 0.82 + fat_delta * 0.28) * h_scale * (mass_scale ** 0.45)
        chest = (98.0 + mus_delta * 0.72 + fat_delta * 0.52) * h_scale * (mass_scale ** 0.42)
        waist = (82.0 + fat_delta * 1.12 - mus_delta * 0.16) * h_scale * (mass_scale ** 0.45)
        hips = (95.5 + fat_delta * 0.68 + mus_delta * 0.32) * h_scale * (mass_scale ** 0.38)
        bicep = (33.5 + mus_delta * 0.62 + fat_delta * 0.20) * (h_scale ** 0.45)
        thigh = (56.5 + mus_delta * 0.56 + fat_delta * 0.44) * h_scale * (mass_scale ** 0.42)
        calf = (36.8 + mus_delta * 0.28 + fat_delta * 0.16) * (h_scale ** 0.45)

    r1 = lambda v: round(max(10.0, v), 1)
    waist_r = r1(waist)
    hips_r = r1(hips)
    return {
        "neck": r1(neck),
        "shoulders": r1(shoulders),
        "chest": r1(chest),
        "waist": waist_r,
        "hips": hips_r,
        "bicep": r1(bicep),
        "thigh": r1(thigh),
        "calf": r1(calf),
        "waist_to_hip": round(waist_r / hips_r, 2) if hips_r > 0 else None,
        "source": "estimated",
    }


def _goal_projection(weight: float | None, height: float | None, body_fat_pct: float | None, muscle_mass_pct: float | None, goal: str | None, sex_key: str, target_weight: float | None) -> dict | None:
    if not weight or not height:
        return None
    g = goal or "healthy_tracking"
    cur_bf = body_fat_pct if body_fat_pct is not None else (19.0 if sex_key == "male" else 27.0)
    cur_mm = muscle_mass_pct if muscle_mass_pct is not None else (41.0 if sex_key == "male" else 33.0)
    if g == "fat_loss":
        goal_w = round(target_weight if target_weight and target_weight < weight else max(45.0, weight * 0.90), 1)
        goal_bf = round(max(10.0 if sex_key == "male" else 18.0, cur_bf - (5.5 if sex_key == "male" else 5.0)), 1)
        goal_mm = round(min(50.0 if sex_key == "male" else 42.0, cur_mm + 2.2), 1)
        label = "Leaner target"
    elif g == "muscle_gain":
        goal_w = round(target_weight if target_weight and target_weight > weight else weight * 1.06, 1)
        goal_bf = round(min(20.0 if sex_key == "male" else 28.0, max(12.0 if sex_key == "male" else 20.0, cur_bf)), 1)
        goal_mm = round(min(52.0 if sex_key == "male" else 43.0, cur_mm + 4.0), 1)
        label = "Muscular target"
    else:
        goal_w = round(target_weight if target_weight else weight, 1)
        ideal_mid = 15.0 if sex_key == "male" else 23.0
        goal_bf = round(ideal_mid if abs(cur_bf - ideal_mid) > 3 else cur_bf, 1)
        goal_mm = round(min(48.0 if sex_key == "male" else 40.0, cur_mm + 2.0), 1)
        label = "Athletic balance"
    return {
        "goal": g,
        "label": label,
        "weight_kg": goal_w,
        "body_fat_pct": goal_bf,
        "muscle_mass_pct": goal_mm,
        "muscle_mass_kg": round(goal_w * goal_mm / 100.0, 1),
        "fat_mass_kg": round(goal_w * goal_bf / 100.0, 1),
        "delta_weight_kg": round(goal_w - weight, 1),
        "delta_bf_pct": round(goal_bf - cur_bf, 1),
        "delta_muscle_pct": round(goal_mm - cur_mm, 1),
        "estimated_measurements_cm": estimate_measurements_cm(height, goal_w, goal_bf, goal_mm, sex_key),
    }


def calculate_composition(profile: Profile) -> dict:
    """Body composition view derived from height, weight, age, sex and optional measured body fat.

    If the user has not entered a measured body-fat percentage, the Deurenberg
    BMI-based estimate is returned and clearly labelled as an estimate.
    Also estimates skeletal muscle mass %, lean mass, fat mass, FFMI, water %,
    build classification and a goal body projection for the 3D virtual avatar.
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
    elif bmi:
        # Neutral fallback estimate so users without full demographics still get a realistic 3D figure
        estimated = round(max(6.0, min(55.0, 1.20 * bmi + 0.23 * (age or 28) - 10.8 * 0.5 - 5.4)), 1)

    pct = round(float(measured), 1) if measured is not None else estimated
    source = "measured" if measured is not None else ("estimated" if estimated is not None else "unavailable")
    fat_mass = round(weight * pct / 100, 1) if weight and pct is not None else None
    lean_mass = round(weight - fat_mass, 1) if weight and fat_mass is not None else None
    ideal_range = {"male": [10, 20], "female": [18, 28]}.get(sex_key, [14, 24])

    # Skeletal muscle mass estimate (standard anthropometric ratio from lean body mass + slight age adjustment)
    # Typical adults: skeletal muscle is ~52-58% of LBM (male) / ~47-53% of LBM (female), tapering modestly with age.
    muscle_mass_kg = None
    muscle_mass_pct = None
    bone_mass_kg = None
    water_pct = None
    if lean_mass and weight:
        age_val = age or 28
        base_ratio = 0.56 if sex_key == "male" else (0.50 if sex_key == "female" else 0.53)
        age_adj = max(-0.06, min(0.02, (30 - age_val) * 0.0014))
        ratio = base_ratio + age_adj
        if profile.muscle_mass_pct is not None:
            muscle_mass_pct = round(max(18.0, min(60.0, float(profile.muscle_mass_pct))), 1)
            muscle_mass_kg = round(weight * muscle_mass_pct / 100.0, 1)
        else:
            muscle_mass_kg = round(lean_mass * ratio, 1)
            muscle_mass_pct = round((muscle_mass_kg / weight) * 100, 1)
        bone_mass_kg = round(lean_mass * 0.15, 1)
        # Body water ~73% of lean mass
        water_pct = round(max(38.0, min(70.0, (lean_mass * 0.73 / weight) * 100)), 1)

    # Fat-Free Mass Index (normalized to height)
    ffmi = None
    if lean_mass and height:
        h_m = height / 100.0
        ffmi = round(lean_mass / (h_m ** 2), 1)

    # BMR: Katch-McArdle when lean mass is known, otherwise Mifflin-St Jeor.
    bmr = None
    if lean_mass:
        bmr = round(370 + 21.6 * lean_mass)
    elif weight and height and age:
        offset = {"male": 5, "female": -161}.get(sex_key, -78)
        bmr = round(10 * weight + 6.25 * height - 5 * age + offset)

    build = profile.body_build if profile.body_build in {"skinny", "slim", "athletic", "bodybuilder", "heavier"} else _body_build_label(bmi, pct, ffmi, sex_key)
    ideal_muscle_range = {"male": [36, 48], "female": [28, 39]}.get(sex_key, [32, 44])
    measurements = estimate_measurements_cm(height, weight, pct, muscle_mass_pct, sex_key)
    projection = _goal_projection(weight, height, pct, muscle_mass_pct, profile.primary_goal, sex_key, profile.target_weight_kg)

    return {
        "bmi": bmi,
        "bmi_category": _bmi_category(bmi),
        "body_fat_pct": pct,
        "estimated_body_fat_pct": estimated,
        "body_fat_source": source,
        "body_fat_estimated": measured is None and estimated is not None,
        "body_fat_category": _body_fat_category(pct, sex_key),
        "body_fat_ideal_range": ideal_range,
        "fat_mass_kg": fat_mass,
        "lean_mass_kg": lean_mass,
        "muscle_mass_kg": muscle_mass_kg,
        "muscle_mass_pct": muscle_mass_pct,
        "ideal_muscle_range": ideal_muscle_range,
        "bone_mass_kg": bone_mass_kg,
        "body_water_pct": water_pct,
        "ffmi": ffmi,
        "build": build,
        "estimated_measurements_cm": measurements,
        "goal_projection": projection,
        "bmr_estimate": bmr,
        "sex_basis": sex_key,
        "weight_kg": round(weight, 1) if weight else None,
        "height_cm": round(height, 1) if height else None,
        "note": "Measured from the body-fat percentage you entered; muscle mass & tape metrics estimated from lean body mass." if source == "measured" else (
            "Body fat, muscle mass & measurements automatically estimated from your height, weight, age & sex (Deurenberg + lean-mass model). Use the tape estimator or enter a measured % anytime." if source == "estimated" else "Add height, weight, age and sex to compute your body fat, muscle mass and 3D figure."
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
        "muscle_mass_pct": profile.muscle_mass_pct,
        "body_build": profile.body_build,
        "body_start": profile.body_start,
        "body_path": profile.body_path,
        "body_photo_url": profile.body_photo_url,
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
