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


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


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
    xp = xp_data["xp"]

    tier_index, tier, next_tier, ceiling = _tier_for_xp(xp)
    floor = tier["min_xp"]
    span = max(1, ceiling - floor)
    progress = _clamp((xp - floor) / span, 0.0, 1.0)
    stage = min(3, 1 + int(progress * 3))
    rank = tier_index * 3 + stage

    # ---- Evolved 3D avatar parameters ----
    goal = (profile.primary_goal or "healthy_tracking").lower()
    goal_mult = {"muscle_gain": 1.25, "fat_loss": 1.05}.get(goal, 0.9)

    base_bf = comp.get("body_fat_pct")
    base_mm = comp.get("muscle_mass_pct")
    if base_bf is None:
        base_bf = 24.0 if comp.get("sex_basis") == "female" else 18.0
    if base_mm is None:
        base_mm = 33.0 if comp.get("sex_basis") == "female" else 42.0

    muscle_boost = round(tier["muscle_boost"] * goal_mult, 1)
    fat_boost = round(tier["fat_boost"] * goal_mult, 1)
    evolved_bf = round(_clamp(float(base_bf) - fat_boost, 6.0, 55.0), 1)
    evolved_mm = round(_clamp(float(base_mm) + muscle_boost, 18.0, 60.0), 1)

    base_build = comp.get("build") or "athletic"
    evolved_build = base_build
    if tier_index >= 1 and base_build in {"skinny", "slim"}:
        evolved_build = "athletic"
    if tier_index >= 2 and base_build == "heavier":
        evolved_build = "athletic"
    if tier_index >= 3 and goal == "muscle_gain":
        evolved_build = "bodybuilder"

    height_cm = _round(profile.height_cm or comp.get("height_cm") or (165 if comp.get("sex_basis") == "female" else 175))
    weight_kg = _round(profile.current_weight_kg or xp_data["weight_current"] or comp.get("weight_kg") or (60 if comp.get("sex_basis") == "female" else 74))
    age = resolve_age(profile) or 28
    sex_basis = comp.get("sex_basis") or "neutral"
    if sex_basis not in {"male", "female"}:
        sex_basis = "neutral"

    avatar = {
        "gender": profile.gender or "prefer_not_to_say",
        "sex": sex_basis,
        "height_cm": height_cm,
        "weight_kg": weight_kg,
        "age": age,
        "body_fat_pct": evolved_bf,
        "muscle_mass_pct": evolved_mm,
        "muscle_mass_kg": _round(weight_kg * evolved_mm / 100.0),
        "fat_mass_kg": _round(weight_kg * evolved_bf / 100.0),
        "build": evolved_build,
        "goal": goal,
        "tier": tier["id"],
        "tier_index": tier_index,
        "stage": stage,
        "rank": rank,
        "base": {
            "body_fat_pct": _round(base_bf),
            "muscle_mass_pct": _round(base_mm),
            "muscle_mass_kg": _round(weight_kg * float(base_mm) / 100.0),
            "fat_mass_kg": _round(weight_kg * float(base_bf) / 100.0),
            "build": base_build,
        },
        "upgrades": {
            "muscle_gain_pct": round(evolved_mm - float(base_mm), 1),
            "fat_loss_pct": round(float(base_bf) - evolved_bf, 1),
            "muscle_gain_kg": _round(weight_kg * (evolved_mm - float(base_mm)) / 100.0),
            "fat_loss_kg": _round(weight_kg * (float(base_bf) - evolved_bf) / 100.0),
            "tier_boost": {
                "muscle": tier["muscle_boost"],
                "fat": tier["fat_boost"],
            },
        },
    }

    recent = sorted(xp_data["completed_workouts"], key=lambda w: (w.date, w.id or 0), reverse=True)[:6]
    recent_workouts = [
        {"id": w.id, "name": w.name, "focus": w.focus, "date": w.date.isoformat(), "duration_min": w.duration_min}
        for w in recent
    ]

    tiers_payload = [
        {
            "id": t["id"], "label": t["label"], "min_xp": t["min_xp"], "color": t["color"],
            "motto": t["motto"], "summary": t["summary"],
            "muscle_boost": t["muscle_boost"], "fat_boost": t["fat_boost"],
            "reached": xp >= t["min_xp"], "current": i == tier_index,
        }
        for i, t in enumerate(TIERS)
    ]

    return {
        "xp": xp,
        "window_days": WINDOW_DAYS,
        "tier": {
            "id": tier["id"], "label": tier["label"], "index": tier_index,
            "motto": tier["motto"], "summary": tier["summary"], "color": tier["color"],
            "stage": stage, "rank": rank, "floor": floor, "ceiling": ceiling,
            "xp_into_tier": xp - floor, "xp_span": span,
            "progress_pct": round(progress * 100),
        },
        "next_tier": ({
            "id": next_tier["id"], "label": next_tier["label"], "min_xp": next_tier["min_xp"],
            "xp_needed": max(0, next_tier["min_xp"] - xp),
            "color": next_tier["color"], "summary": next_tier["summary"],
        } if next_tier else None),
        "tiers": tiers_payload,
        "avatar": avatar,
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
        },
        "goal": goal,
        "goal_label": GOAL_LABELS.get(goal, "Healthy Fitness Tracking"),
        "next_steps": _next_steps(xp_data, tier, next_tier, xp, ceiling),
        "milestones": _milestones(xp_data, tier_index),
        "recent_workouts": recent_workouts,
        "disclaimer": "Evolution XP and 3D physique changes are gamified estimates based on your tracked records, not medical measurements.",
    }
