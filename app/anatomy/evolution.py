"""Game-style 3D avatar evolution engine.

Every number is derived automatically from the user's profile and tracked
records (completed workouts, meal logs, hydration, steps and weigh-ins).
Bronze -> Silver -> Gold -> Platinum -> Diamond tiers unlock visible upgrades
to the 3D figure. Nothing here is manually tuned by the user.
"""

from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.activity.models import ActivityDay
from app.nutrition.models import FoodLog, WaterLog
from app.profiles.models import Profile, WeightLog
from app.profiles.service import (
    calculate_composition,
    calculate_targets,
    get_or_create_profile,
    resolve_age,
)
from app.users.models import User
from app.workouts.models import Workout

WINDOW_DAYS = 30

TIERS: list[dict] = [
    {
        "id": "bronze", "label": "Bronze", "min_xp": 0, "color": "#C98A5B",
        "motto": "Foundation", "summary": "Habits are forming. Keep showing up.",
        "muscle_boost": 0.0, "fat_boost": 0.0,
    },
    {
        "id": "silver", "label": "Silver", "min_xp": 250, "color": "#BFC8D4",
        "motto": "Momentum", "summary": "Your routine is taking shape.",
        "muscle_boost": 1.2, "fat_boost": 0.8,
    },
    {
        "id": "gold", "label": "Gold", "min_xp": 600, "color": "#E3BB4F",
        "motto": "Discipline", "summary": "Training and nutrition are clicking together.",
        "muscle_boost": 2.4, "fat_boost": 1.7,
    },
    {
        "id": "platinum", "label": "Platinum", "min_xp": 1050, "color": "#9ADDE3",
        "motto": "Mastery", "summary": "A visibly stronger, leaner 3D physique.",
        "muscle_boost": 3.6, "fat_boost": 2.6,
    },
    {
        "id": "diamond", "label": "Diamond", "min_xp": 1550, "color": "#B7A6FF",
        "motto": "Legacy", "summary": "Elite consistency. Your model is at its peak form.",
        "muscle_boost": 4.8, "fat_boost": 3.5,
    },
]

GOAL_LABELS = {
    "muscle_gain": "Muscle Gain",
    "fat_loss": "Fat Loss",
    "healthy_tracking": "Healthy Fitness Tracking",
}

# Starting body structures. Used both for the 3D starting figure and to award a
# small head start to people who already train (so they never start at the goal).
BODY_STARTS: dict[str, dict] = {
    "lean": {
        "label": "Lean", "tagline": "Low fat, lighter frame", "icon": "activity",
        "summary": "A lighter frame with little mass to spare. Building strength and adding healthy size is the fastest way to reshape your model.",
        "head_start_xp": 0,
    },
    "average": {
        "label": "Average", "tagline": "Untrained baseline", "icon": "user",
        "summary": "A balanced everyday frame with room to add muscle and tighten up. Consistency will visibly change your shape.",
        "head_start_xp": 50,
    },
    "soft": {
        "label": "Soft", "tagline": "Higher body fat", "icon": "scale",
        "summary": "Extra softness sits around the waist and chest. Fat loss with muscle retention gives the most dramatic transformation.",
        "head_start_xp": 0,
    },
    "muscular": {
        "label": "Muscular", "tagline": "Already training", "icon": "dumbbell",
        "summary": "You already carry a strength base. Your evolution refines that foundation toward your peak athletic form.",
        "head_start_xp": 250,
    },
}

# Goal reference paths shown as the Diamond target form.
BODY_PATHS: dict[str, dict] = {
    "lean_bulk": {
        "label": "Lean to Bulk", "short": "Lean to Bulk", "icon": "trendingUp",
        "primary_goal": "muscle_gain", "goal_label": "Muscular bulk",
        "tagline": "Add size and strength to a lighter frame",
        "summary": "A controlled calorie surplus with progressive lifting adds visible muscle across shoulders, chest and arms.",
        "outcomes": ["Higher daily calories and protein", "Shoulders, chest and arms gain size", "Model becomes broader and stronger"],
    },
    "cut_muscular": {
        "label": "Bulk to Muscular", "short": "Bulk to Muscular", "icon": "flame",
        "primary_goal": "fat_loss", "goal_label": "Lean and defined",
        "tagline": "Strip body fat and reveal the muscle underneath",
        "summary": "A steady calorie deficit with high protein burns fat while protecting muscle, revealing a leaner, defined frame.",
        "outcomes": ["Moderate calorie deficit", "Body fat drops and the waist narrows", "Model becomes leaner and more defined"],
    },
    "recomp": {
        "label": "Recomposition", "short": "Recompose", "icon": "refresh",
        "primary_goal": "healthy_tracking", "goal_label": "Toned and balanced",
        "tagline": "Swap fat for muscle at a steady weight",
        "summary": "Eat near maintenance, train consistently and let your body slowly trade fat for lean muscle.",
        "outcomes": ["Calories around maintenance", "Muscle rises while fat falls", "Model tightens and tones up"],
    },
    "stay_fit": {
        "label": "Fitness Tracking", "short": "Stay Fit", "icon": "heart",
        "primary_goal": "healthy_tracking", "goal_label": "Healthy and athletic",
        "tagline": "Track, maintain and keep your athletic edge",
        "summary": "Focus on movement, balanced nutrition and consistency to hold a healthy, fit physique at its best.",
        "outcomes": ["Balanced maintenance nutrition", "Daily movement and training consistency", "Model stays lean, athletic and energised"],
    },
}

# How far each tier moves the 3D figure from the starting form toward the goal reference.
# Bronze is exactly the starting form; Diamond is the goal reference.
EVOLUTION_FACTORS = {"bronze": 0.0, "silver": 0.28, "gold": 0.52, "platinum": 0.78, "diamond": 1.0}
STAGE_STEP = 0.06
NEXT_FACTOR = {"bronze": "silver", "silver": "gold", "gold": "platinum", "platinum": "diamond", "diamond": None}


def _current_factor(tier_id: str, stage: int) -> float:
    base = EVOLUTION_FACTORS.get(tier_id, 0.0)
    nxt = NEXT_FACTOR.get(tier_id)
    cap = EVOLUTION_FACTORS[nxt] - 0.02 if nxt else 1.0
    return _clamp(base + (max(1, stage) - 1) * STAGE_STEP, base, min(1.0, cap))

START_MODS = {
    # body fat offset, muscle offset, build override, weight multiplier
    "lean": (-2.5, -3.5, "skinny", 0.95),
    "average": (0.5, -1.0, None, 1.0),
    "soft": (4.5, -2.0, "heavier", 1.0),
    "muscular": (-2.0, 4.5, "bodybuilder", 1.02),
}


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _resolve_body_start(profile: Profile, comp: dict) -> str:
    if profile.body_start in BODY_STARTS:
        return profile.body_start
    bmi = float(comp.get("bmi") or 0)
    bf = comp.get("body_fat_pct")
    sex = comp.get("sex_basis") or "neutral"
    build = comp.get("build") or "athletic"
    bf_high = {"male": 24.0, "female": 31.0}.get(sex, 27.5)
    if build == "bodybuilder" or (profile.workout_experience == "advanced" and bmi >= 22):
        return "muscular"
    if build == "heavier" or (bf is not None and float(bf) >= bf_high) or bmi >= 27:
        return "soft"
    if build in {"skinny", "slim"} or bmi < 21.5:
        return "lean"
    return "average"


def _recommended_path(profile: Profile, body_start: str) -> str:
    goal = (profile.primary_goal or "healthy_tracking").lower()
    if body_start == "muscular":
        return "recomp" if goal == "fat_loss" else "stay_fit"
    if body_start == "soft":
        return "cut_muscular" if goal in {"fat_loss", "muscle_gain"} else "recomp"
    if body_start == "lean":
        return "lean_bulk" if goal == "muscle_gain" else "recomp"
    if goal == "muscle_gain":
        return "lean_bulk"
    if goal == "fat_loss":
        return "cut_muscular"
    return "recomp"


def _resolve_body_path(profile: Profile, body_start: str) -> str:
    if profile.body_path in BODY_PATHS:
        return profile.body_path
    return _recommended_path(profile, body_start)


def _head_start_xp(profile: Profile, body_start: str) -> tuple[int, str]:
    base = BODY_STARTS[body_start]["head_start_xp"]
    exp_bonus = {"beginner": 0, "intermediate": 100, "advanced": 250}.get(profile.workout_experience or "beginner", 0)
    act_bonus = {"very_active": 50, "athlete": 100}.get(profile.activity_level or "", 0)
    freq_bonus = 50 if (profile.training_frequency or 0) >= 5 else 0
    total = min(600, base + exp_bonus + act_bonus + freq_bonus)
    exp_label = {"beginner": "beginner", "intermediate": "intermediate", "advanced": "advanced"}.get(
        profile.workout_experience or "beginner", "beginner"
    )
    detail = f"{BODY_STARTS[body_start]['label']} starting body · {exp_label} training background"
    return total, detail


def _start_figure(profile: Profile, comp: dict, body_start: str, xp_data: dict) -> dict:
    sex = comp.get("sex_basis") or "neutral"
    if sex not in {"male", "female"}:
        sex = "neutral"
    height = float(profile.height_cm or comp.get("height_cm") or (165 if sex == "female" else 175))
    weight = float(
        profile.current_weight_kg or xp_data.get("weight_current") or comp.get("weight_kg")
        or (60 if sex == "female" else 74)
    )
    base_bf = comp.get("body_fat_pct")
    base_mm = comp.get("muscle_mass_pct")
    if base_bf is None:
        base_bf = 24.0 if sex == "female" else (20.0 if sex == "neutral" else 18.0)
    if base_mm is None:
        base_mm = 33.0 if sex == "female" else (38.0 if sex == "neutral" else 42.0)
    bf_off, mm_off, build_override, w_mult = START_MODS[body_start]
    start_bf = round(_clamp(float(base_bf) + bf_off, 5.0, 55.0), 1)
    start_mm = round(_clamp(float(base_mm) + mm_off, 18.0, 60.0), 1)
    start_weight = round(max(35.0, weight * w_mult), 1)
    build = build_override or comp.get("build") or "athletic"
    return {
        "sex": sex, "gender": profile.gender or "prefer_not_to_say",
        "height_cm": round(height, 1), "weight_kg": start_weight,
        "age": resolve_age(profile) or 28,
        "body_fat_pct": start_bf, "muscle_mass_pct": start_mm, "build": build,
    }


def _goal_figure(profile: Profile, start: dict, body_path: str) -> dict:
    sex = start["sex"]
    ranges = {
        "male": {"bf_low": 10.0, "bf_mid": 14.0, "bf_high": 20.0, "mm_ceiling": 53.0},
        "female": {"bf_low": 18.0, "bf_mid": 23.0, "bf_high": 28.0, "mm_ceiling": 44.0},
        "neutral": {"bf_low": 14.0, "bf_mid": 18.5, "bf_high": 24.0, "mm_ceiling": 48.0},
    }[sex]
    start_bf = start["body_fat_pct"]
    start_mm = start["muscle_mass_pct"]
    start_w = start["weight_kg"]
    target = profile.target_weight_kg

    if body_path == "lean_bulk":
        goal_bf = _clamp(start_bf + 1.5, ranges["bf_low"] + 1.0, ranges["bf_high"])
        goal_mm = min(ranges["mm_ceiling"], max(start_mm + 9.0, start_mm * 1.16))
        goal_w = max(start_w * 1.08, target if (target and target > start_w) else 0.0)
        goal_build = "bodybuilder"
    elif body_path == "cut_muscular":
        goal_bf = _clamp(min(start_bf - 7.0, ranges["bf_high"] - 3.0), ranges["bf_low"], ranges["bf_high"])
        goal_mm = min(ranges["mm_ceiling"] - 2.0, start_mm + 5.0)
        goal_w = target if (target and target < start_w) else start_w * 0.94
        goal_build = "bodybuilder" if goal_mm >= ranges["mm_ceiling"] - 8.0 else "athletic"
    elif body_path == "recomp":
        goal_bf = _clamp(min(start_bf - 4.5, ranges["bf_high"] - 2.0), ranges["bf_low"] + 1.0, ranges["bf_high"])
        goal_mm = min(ranges["mm_ceiling"] - 3.0, start_mm + 5.5)
        goal_w = target if target else start_w
        goal_build = "athletic"
    else:  # stay_fit
        goal_bf = _clamp(min(start_bf - 2.5, ranges["bf_mid"] + 1.0), ranges["bf_low"] + 1.0, ranges["bf_high"])
        goal_mm = min(ranges["mm_ceiling"] - 4.0, start_mm + 3.0)
        goal_w = target if target else start_w
        goal_build = "athletic"

    # The goal reference must always be a visible step forward from the starting form.
    goal_mm = min(ranges["mm_ceiling"], max(goal_mm, start_mm + 2.5))
    if body_path != "lean_bulk":
        goal_bf = min(goal_bf, max(ranges["bf_low"], start_bf - 2.0))
    goal_bf = round(_clamp(goal_bf, 5.0, 55.0), 1)
    goal_mm = round(_clamp(goal_mm, 18.0, 60.0), 1)
    goal_w = round(_clamp(goal_w, 35.0, 350.0), 1)
    return {
        "sex": sex, "gender": start["gender"], "height_cm": start["height_cm"],
        "weight_kg": goal_w, "age": start["age"],
        "body_fat_pct": goal_bf, "muscle_mass_pct": goal_mm, "build": goal_build,
    }


def _figure_at(start: dict, goal: dict, t: float, body_path: str) -> dict:
    t = _clamp(t, 0.0, 1.0)
    bf = round(_clamp(_lerp(start["body_fat_pct"], goal["body_fat_pct"], t), 5.0, 55.0), 1)
    mm = round(_clamp(_lerp(start["muscle_mass_pct"], goal["muscle_mass_pct"], t), 18.0, 60.0), 1)
    weight = round(_clamp(_lerp(start["weight_kg"], goal["weight_kg"], t), 35.0, 350.0), 1)
    if t <= 0.02:
        build = start["build"]
    elif t >= 0.72:
        build = goal["build"]
    elif start["build"] == "heavier" and t < 0.42:
        build = "heavier"
    elif start["build"] == "skinny" and t < 0.42:
        build = "slim"
    else:
        build = "athletic"
    if body_path not in {"lean_bulk", "cut_muscular"} and t >= 0.72:
        build = "athletic"
    return {
        "gender": start["gender"], "sex": start["sex"],
        "height_cm": start["height_cm"], "weight_kg": weight, "age": start["age"],
        "body_fat_pct": bf, "muscle_mass_pct": mm,
        "muscle_mass_kg": _round(weight * mm / 100.0),
        "fat_mass_kg": _round(weight * bf / 100.0),
        "build": build,
        "factor": round(t, 2),
    }


def _round(value, digits: int = 1):
    return round(float(value), digits) if value is not None else None


def _tier_for_xp(xp: int) -> tuple[int, dict, dict | None, int]:
    index = 0
    for i, tier in enumerate(TIERS):
        if xp >= tier["min_xp"]:
            index = i
    tier = TIERS[index]
    next_tier = TIERS[index + 1] if index + 1 < len(TIERS) else None
    ceiling = next_tier["min_xp"] if next_tier else tier["min_xp"] + 700
    return index, tier, next_tier, ceiling


def _current_streak(active_dates: set[date], today: date) -> int:
    cursor = today if today in active_dates else today - timedelta(days=1)
    streak = 0
    while cursor in active_dates:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def compute_xp(db: Session, user: User, profile: Profile, targets: dict, today: date) -> dict:
    start = today - timedelta(days=WINDOW_DAYS - 1)

    workouts = list(db.scalars(select(Workout).where(Workout.user_id == user.id)).all())
    completed_all = [w for w in workouts if w.status == "completed"]
    completed_30 = [w for w in completed_all if start <= w.date <= today]
    last7_start = today - timedelta(days=6)
    completed_7 = [w for w in completed_all if last7_start <= w.date <= today]

    food_logs = list(db.scalars(select(FoodLog).where(FoodLog.user_id == user.id)).all())
    food_30 = [f for f in food_logs if start <= f.date <= today]
    food_days_30: dict[date, list[FoodLog]] = {}
    for log in food_30:
        food_days_30.setdefault(log.date, []).append(log)
    logged_days_30 = len(food_days_30)
    logged_days_all = len({f.date for f in food_logs})

    activity = list(db.scalars(select(ActivityDay).where(ActivityDay.user_id == user.id)).all())
    activity_30 = [a for a in activity if start <= a.date <= today]
    steps_30 = sum(max(0, a.steps or 0) for a in activity_30)
    avg_steps_30 = steps_30 / WINDOW_DAYS
    activity_days_30 = sum(1 for a in activity_30 if (a.steps or 0) > 0)

    water_dates = {w.date for w in db.scalars(select(WaterLog).where(WaterLog.user_id == user.id, WaterLog.date >= start, WaterLog.date <= today)).all()}
    weights_all = list(db.scalars(select(WeightLog).where(WeightLog.user_id == user.id).order_by(WeightLog.date.asc())).all())

    # --- XP components (total max = 2100) ---
    training_xp = min(len(completed_30) * 45, 900)
    weekly_target = max(1, int(targets.get("weekly_workout_target") or 4))
    consistency_xp = min(round(len(completed_7) / weekly_target * 150), 150)

    logging_xp = min(logged_days_30 * 10, 300)
    cal_target = float(targets.get("calorie_target") or 0)
    nutrition_balance_xp = 0.0
    avg_calories = None
    if logged_days_30 >= 3 and cal_target > 0:
        avg_calories = sum(l.calories for l in food_30) / logged_days_30
        deviation = abs(avg_calories - cal_target) / cal_target
        ratio = max(0.0, 1 - deviation * 2.5)
        nutrition_balance_xp = round(ratio * 200)

    protein_target = float(targets.get("protein_target_g") or 0)
    avg_protein = None
    protein_xp = 0.0
    if logged_days_30 >= 1 and protein_target > 0:
        avg_protein = sum(l.protein_g for l in food_30) / logged_days_30
        protein_xp = round(min(avg_protein / protein_target, 1.0) * 150)

    step_goal = max(1, int(targets.get("step_goal") or 8000))
    activity_xp = round(min(avg_steps_30 / step_goal, 1.0) * 250)

    active_dates: set[date] = {w.date for w in completed_all}
    active_dates |= {f.date for f in food_logs}
    active_dates |= {a.date for a in activity if (a.steps or 0) > 0}
    active_dates |= water_dates
    streak = _current_streak(active_dates, today)
    streak_xp = min(streak * 10, 150)

    breakdown = [
        {
            "key": "training", "label": "Workout quests", "xp": int(training_xp), "max": 900,
            "icon": "dumbbell",
            "detail": f"{len(completed_30)} completed session{'s' if len(completed_30) != 1 else ''} in the last {WINDOW_DAYS} days",
            "hint": "Complete planned workouts to earn 45 XP each.",
        },
        {
            "key": "consistency", "label": "Weekly consistency", "xp": int(consistency_xp), "max": 150,
            "icon": "calendar",
            "detail": f"{len(completed_7)} of {weekly_target} sessions completed in the last 7 days",
            "hint": "Hit your weekly training target.",
        },
        {
            "key": "nutrition", "label": "Nutrition balance", "xp": int(nutrition_balance_xp), "max": 200,
            "icon": "apple",
            "detail": (f"{avg_calories:.0f} kcal average vs {cal_target:.0f} kcal target" if avg_calories is not None
                       else "Log meals on at least 3 days to unlock"),
            "hint": "Keep daily intake close to your calorie target.",
        },
        {
            "key": "protein", "label": "Protein sufficiency", "xp": int(protein_xp), "max": 150,
            "icon": "flame",
            "detail": (f"{avg_protein:.0f} g / {protein_target:.0f} g daily target"
                       if avg_protein is not None else "Log a meal to unlock"),
            "hint": "Reach your daily protein target.",
        },
        {
            "key": "activity", "label": "Daily movement", "xp": int(activity_xp), "max": 250,
            "icon": "footsteps",
            "detail": f"{avg_steps_30:,.0f} steps/day average vs {step_goal:,} goal",
            "hint": "Walk closer to your daily step goal.",
        },
        {
            "key": "logging", "label": "Tracking habit", "xp": int(logging_xp), "max": 300,
            "icon": "utensils",
            "detail": f"{logged_days_30} of {WINDOW_DAYS} days logged with meals",
            "hint": "Log meals consistently to build your tracking streak.",
        },
        {
            "key": "streak", "label": "Daily streak", "xp": int(streak_xp), "max": 150,
            "icon": "zap",
            "detail": f"{streak}-day active streak (workout, meal, water or steps)",
            "hint": "Log something every day to keep the streak alive.",
        },
    ]
    total_xp = int(sum(item["xp"] for item in breakdown))

    weight_start = weights_all[0].weight_kg if weights_all else profile.current_weight_kg
    weight_current = weights_all[-1].weight_kg if weights_all else profile.current_weight_kg
    weight_change = (_round(weight_current) - _round(weight_start)) if (weight_start is not None and weight_current is not None) else None

    return {
        "xp": total_xp,
        "breakdown": breakdown,
        "streak": streak,
        "completed_all": len(completed_all),
        "completed_30": len(completed_30),
        "completed_7": len(completed_7),
        "weekly_target": weekly_target,
        "logged_days_30": logged_days_30,
        "logged_days_all": logged_days_all,
        "activity_days_30": activity_days_30,
        "avg_steps_30": round(avg_steps_30),
        "avg_calories": round(avg_calories) if avg_calories is not None else None,
        "avg_protein": round(avg_protein) if avg_protein is not None else None,
        "step_goal": step_goal,
        "calorie_target": round(cal_target) if cal_target else None,
        "protein_target": round(protein_target) if protein_target else None,
        "weight_current": _round(weight_current),
        "weight_change": weight_change,
        "weights_all": weights_all,
        "active_dates": active_dates,
        "completed_workouts": completed_all,
    }


def _milestones(xp_data: dict, tier_index: int) -> list[dict]:
    all_dates = sorted(xp_data["active_dates"])
    best_streak = 0
    run = 0
    prev = None
    for d in all_dates:
        if prev is not None and d == prev + timedelta(days=1):
            run += 1
        else:
            run = 1
        best_streak = max(best_streak, run)
        prev = d

    defs = [
        ("first_session", "First Session", "Complete your first workout", "dumbbell", xp_data["completed_all"] >= 1),
        ("five_sessions", "High Five", "Complete 5 workouts", "dumbbell", xp_data["completed_all"] >= 5),
        ("twenty_sessions", "Iron Habit", "Complete 20 workouts", "award", xp_data["completed_all"] >= 20),
        ("fifty_sessions", "Century Club", "Complete 50 workouts", "trophy", xp_data["completed_all"] >= 50),
        ("week_streak", "Seven Day Flame", "Reach a 7-day active streak", "zap", max(best_streak, xp_data["streak"]) >= 7),
        ("month_streak", "Unbreakable", "Reach a 30-day active streak", "flame", max(best_streak, xp_data["streak"]) >= 30),
        ("meal_logger", "Meal Tracker", "Log meals on 10 different days", "utensils", xp_data["logged_days_all"] >= 10),
        ("protein_pro", "Protein Pro", "Average your protein target for the month", "apple", bool(xp_data["avg_protein"] and xp_data["protein_target"] and xp_data["avg_protein"] >= xp_data["protein_target"])),
        ("step_master", "Step Master", "Average your daily step goal", "footsteps", bool(xp_data["avg_steps_30"] and xp_data["avg_steps_30"] >= xp_data["step_goal"])),
        ("silver", "Silver Rank", "Reach the Silver tier", "shield", tier_index >= 1),
        ("gold", "Gold Rank", "Reach the Gold tier", "award", tier_index >= 2),
        ("platinum", "Platinum Rank", "Reach the Platinum tier", "trophy", tier_index >= 3),
        ("diamond", "Diamond Legacy", "Reach the Diamond tier", "sparkles", tier_index >= 4),
    ]
    return [
        {"id": key, "label": label, "description": desc, "icon": icon, "earned": bool(earned)}
        for key, label, desc, icon, earned in defs
    ]


def _next_steps(xp_data: dict, tier: dict, next_tier: dict | None, xp: int, tier_ceiling: int) -> list[dict]:
    steps: list[dict] = []
    if next_tier:
        gap = max(0, next_tier["min_xp"] - xp)
        steps.append({
            "key": "tier", "icon": "target", "title": f"{gap} XP to {next_tier['label']}",
            "detail": "Stay consistent across training, meals and daily steps to evolve your 3D model.",
            "href": "#/app/workouts", "cta": "Open planner",
        })
    else:
        steps.append({
            "key": "tier", "icon": "trophy", "title": "Defend your Diamond legacy",
            "detail": f"Keep {max(0, tier_ceiling - xp)}+ XP rolling in the last 30 days to hold peak form.",
            "href": "#/app/workouts", "cta": "Keep going",
        })

    by_key = {item["key"]: item for item in xp_data["breakdown"]}
    candidates = [
        ("training", "Complete more workout quests", "#/app/workouts", "Open workouts"),
        ("consistency", "Hit your weekly training target", "#/app/workouts", "Plan sessions"),
        ("nutrition", "Bring intake closer to target", "#/app/nutrition", "Log meals"),
        ("protein", "Raise your daily protein", "#/app/nutrition", "Open nutrition"),
        ("activity", "Add steps to your day", "#/app/activity", "Track movement"),
    ]
    for key, title, href, cta in candidates:
        item = by_key.get(key)
        if not item or item["xp"] >= item["max"] * 0.85:
            continue
        steps.append({
            "key": key, "icon": item["icon"], "title": title,
            "detail": item["hint"] + f" (+{item['max'] - item['xp']} XP available)",
            "href": href, "cta": cta,
        })
        if len(steps) >= 3:
            break
    return steps


def build_evolution(db: Session, user: User, today: date | None = None) -> dict:
    today = today or date.today()
    profile = get_or_create_profile(db, user)
    targets = calculate_targets(profile)
    comp = calculate_composition(profile)
    xp_data = compute_xp(db, user, profile, targets, today)
    earned_xp = xp_data["xp"]

    body_start = _resolve_body_start(profile, comp)
    auto_start = profile.body_start not in BODY_STARTS
    body_path = _resolve_body_path(profile, body_start)
    auto_path = profile.body_path not in BODY_PATHS
    start_meta = BODY_STARTS[body_start]
    path_meta = BODY_PATHS[body_path]

    # ---- Starting-form head start (existing athletes begin above Bronze, never at the goal) ----
    head_start_xp, head_detail = _head_start_xp(profile, body_start)
    xp_data["breakdown"].append({
        "key": "head_start", "label": "Starting form head start", "xp": int(head_start_xp), "max": 600,
        "icon": "award", "detail": head_detail,
        "hint": "Granted from your starting body type, experience and training frequency.",
    })
    xp = int(sum(item["xp"] for item in xp_data["breakdown"]))
    xp_data["xp"] = xp
    xp_data["earned_xp"] = earned_xp
    xp_data["head_start_xp"] = head_start_xp

    tier_index, tier, next_tier, ceiling = _tier_for_xp(xp)
    floor = tier["min_xp"]
    span = max(1, ceiling - floor)
    progress = _clamp((xp - floor) / span, 0.0, 1.0)
    stage = min(3, 1 + int(progress * 3))
    rank = tier_index * 3 + stage
    start_tier_index, start_tier, _, _ = _tier_for_xp(head_start_xp)

    # ---- Starting figure -> Diamond goal reference -> current evolved figure ----
    start_fig = _start_figure(profile, comp, body_start, xp_data)
    goal_fig = _goal_figure(profile, start_fig, body_path)
    current_t = _current_factor(tier["id"], stage)
    current_fig = _figure_at(start_fig, goal_fig, current_t, body_path)
    start_avatar = _figure_at(start_fig, goal_fig, 0.0, body_path)

    goal = (profile.primary_goal or "healthy_tracking").lower()
    goal_label = GOAL_LABELS.get(goal, "Healthy Fitness Tracking")

    upgrades = {
        "muscle_gain_pct": round(current_fig["muscle_mass_pct"] - start_fig["muscle_mass_pct"], 1),
        "fat_loss_pct": round(start_fig["body_fat_pct"] - current_fig["body_fat_pct"], 1),
        "muscle_gain_kg": _round(current_fig["weight_kg"] * (current_fig["muscle_mass_pct"] - start_fig["muscle_mass_pct"]) / 100.0),
        "fat_loss_kg": _round(start_fig["weight_kg"] * start_fig["body_fat_pct"] / 100.0 - current_fig["weight_kg"] * current_fig["body_fat_pct"] / 100.0),
        "weight_change_kg": _round(current_fig["weight_kg"] - start_fig["weight_kg"]),
        "tier_boost": {"muscle": tier["muscle_boost"], "fat": tier["fat_boost"]},
        "goal_muscle_gain_pct": round(goal_fig["muscle_mass_pct"] - start_fig["muscle_mass_pct"], 1),
        "goal_fat_loss_pct": round(start_fig["body_fat_pct"] - goal_fig["body_fat_pct"], 1),
        "goal_weight_change_kg": _round(goal_fig["weight_kg"] - start_fig["weight_kg"]),
    }

    avatar = {
        "gender": profile.gender or "prefer_not_to_say",
        "sex": start_fig["sex"],
        "height_cm": start_fig["height_cm"],
        "weight_kg": current_fig["weight_kg"],
        "age": start_fig["age"],
        "body_fat_pct": current_fig["body_fat_pct"],
        "muscle_mass_pct": current_fig["muscle_mass_pct"],
        "muscle_mass_kg": current_fig["muscle_mass_kg"],
        "fat_mass_kg": current_fig["fat_mass_kg"],
        "build": current_fig["build"],
        "goal": goal,
        "body_start": body_start,
        "body_path": body_path,
        "tier": tier["id"],
        "tier_index": tier_index,
        "stage": stage,
        "rank": rank,
        "base": {
            "body_fat_pct": start_avatar["body_fat_pct"],
            "muscle_mass_pct": start_avatar["muscle_mass_pct"],
            "muscle_mass_kg": start_avatar["muscle_mass_kg"],
            "fat_mass_kg": start_avatar["fat_mass_kg"],
            "weight_kg": start_avatar["weight_kg"],
            "build": start_avatar["build"],
        },
        "goal_avatar": {
            "body_fat_pct": goal_fig["body_fat_pct"],
            "muscle_mass_pct": goal_fig["muscle_mass_pct"],
            "muscle_mass_kg": _round(goal_fig["weight_kg"] * goal_fig["muscle_mass_pct"] / 100.0),
            "fat_mass_kg": _round(goal_fig["weight_kg"] * goal_fig["body_fat_pct"] / 100.0),
            "weight_kg": goal_fig["weight_kg"],
            "build": goal_fig["build"],
        },
        "upgrades": upgrades,
        "goal_progress_pct": round(current_t * 100),
    }

    recent = sorted(xp_data["completed_workouts"], key=lambda w: (w.date, w.id or 0), reverse=True)[:6]
    recent_workouts = [
        {"id": w.id, "name": w.name, "focus": w.focus, "date": w.date.isoformat(), "duration_min": w.duration_min}
        for w in recent
    ]

    tiers_payload = []
    for i, t in enumerate(TIERS):
        t_factor = EVOLUTION_FACTORS[t["id"]]
        t_fig = _figure_at(start_fig, goal_fig, t_factor, body_path)
        tiers_payload.append({
            "id": t["id"], "label": t["label"], "min_xp": t["min_xp"], "color": t["color"],
            "motto": t["motto"], "summary": t["summary"],
            "muscle_boost": t["muscle_boost"], "fat_boost": t["fat_boost"],
            "reached": xp >= t["min_xp"], "current": i == tier_index,
            "avatar": {
                "body_fat_pct": t_fig["body_fat_pct"],
                "muscle_mass_pct": t_fig["muscle_mass_pct"],
                "weight_kg": t_fig["weight_kg"],
                "build": t_fig["build"],
                "muscle_mass_kg": t_fig["muscle_mass_kg"],
                "fat_mass_kg": t_fig["fat_mass_kg"],
            },
        })

    recommended_path = _recommended_path(profile, body_start)

    return {
        "xp": xp,
        "earned_xp": earned_xp,
        "window_days": WINDOW_DAYS,
        "tier": {
            "id": tier["id"], "label": tier["label"], "index": tier_index,
            "motto": tier["motto"], "summary": tier["summary"], "color": tier["color"],
            "stage": stage, "rank": rank, "floor": floor, "ceiling": ceiling,
            "xp_into_tier": xp - floor, "xp_span": span,
            "progress_pct": round(progress * 100),
        },
        "start_tier": {
            "id": start_tier["id"], "label": start_tier["label"], "index": start_tier_index,
            "xp": head_start_xp,
        },
        "next_tier": ({
            "id": next_tier["id"], "label": next_tier["label"], "min_xp": next_tier["min_xp"],
            "xp_needed": max(0, next_tier["min_xp"] - xp),
            "color": next_tier["color"], "summary": next_tier["summary"],
        } if next_tier else None),
        "tiers": tiers_payload,
        "avatar": avatar,
        "body_start": {
            "id": body_start, "label": start_meta["label"], "tagline": start_meta["tagline"],
            "summary": start_meta["summary"], "icon": start_meta["icon"],
            "auto_detected": auto_start,
            "head_start_xp": head_start_xp,
            "options": [
                {"id": k, "label": m["label"], "tagline": m["tagline"], "icon": m["icon"], "detected": k == body_start}
                for k, m in BODY_STARTS.items()
            ],
        },
        "body_path": {
            "id": body_path, "label": path_meta["label"], "short": path_meta["short"], "icon": path_meta["icon"],
            "tagline": path_meta["tagline"], "summary": path_meta["summary"], "outcomes": path_meta["outcomes"],
            "goal_label": path_meta["goal_label"], "primary_goal": path_meta["primary_goal"],
            "auto_detected": auto_path,
            "options": [
                {
                    "id": k, "label": m["label"], "short": m["short"], "icon": m["icon"], "tagline": m["tagline"],
                    "selected": k == body_path, "recommended": k == recommended_path,
                }
                for k, m in BODY_PATHS.items()
            ],
        },
        "transformation": {
            "path_id": body_path, "path_label": path_meta["label"], "goal_label": path_meta["goal_label"],
            "summary": path_meta["summary"], "start_label": start_meta["label"],
            "start_weight_kg": start_avatar["weight_kg"], "goal_weight_kg": goal_fig["weight_kg"],
            "current_weight_kg": current_fig["weight_kg"],
            "goal_avatar": avatar["goal_avatar"], "start_avatar": avatar["base"],
            "delta_bf_pct": upgrades["goal_fat_loss_pct"],
            "delta_muscle_pct": upgrades["goal_muscle_gain_pct"],
            "delta_weight_kg": upgrades["goal_weight_change_kg"],
            "progress_pct": round(current_t * 100),
        },
        "xp_breakdown": xp_data["breakdown"],
        "stats": {
            "current_streak": xp_data["streak"],
            "workouts_30d": xp_data["completed_30"],
            "workouts_7d": xp_data["completed_7"],
            "workouts_total": xp_data["completed_all"],
            "sessions_this_week": xp_data["completed_7"],
            "weekly_target": xp_data["weekly_target"],
            "logged_days_30d": xp_data["logged_days_30"],
            "avg_calories": xp_data["avg_calories"],
            "calorie_target": xp_data["calorie_target"],
            "avg_protein_g": xp_data["avg_protein"],
            "protein_target_g": xp_data["protein_target"],
            "avg_steps": xp_data["avg_steps_30"],
            "step_goal": xp_data["step_goal"],
            "bmi": comp.get("bmi"),
            "weight_change_kg": xp_data["weight_change"],
            "body_fat_source": comp.get("body_fat_source"),
            "head_start_xp": head_start_xp,
            "earned_xp": earned_xp,
        },
        "goal": goal,
        "goal_label": goal_label,
        "next_steps": _next_steps(xp_data, tier, next_tier, xp, ceiling),
        "milestones": _milestones(xp_data, tier_index),
        "recent_workouts": recent_workouts,
        "disclaimer": "Evolution XP and 3D physique changes are gamified estimates based on your tracked records, not medical measurements.",
    }
