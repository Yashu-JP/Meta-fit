from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.activity.models import ActivityDay
from app.activity.service import serialize_day
from app.nutrition.models import FoodLog, WaterLog
from app.nutrition.services.nutrition_service import macro_distribution
from app.profiles.models import WeightLog
from app.profiles.service import calculate_composition, calculate_targets, get_or_create_profile
from app.users.models import User, UserSettings
from app.workouts import service as workout_svc

GOAL_LABELS = {"muscle_gain": "Muscle Gain", "fat_loss": "Fat Loss", "healthy_tracking": "Healthy Fitness Tracking"}


def _sum_food(logs: list[FoodLog]) -> dict:
    totals = {"calories": 0.0, "protein_g": 0.0, "carbs_g": 0.0, "fat_g": 0.0, "fiber_g": 0.0, "sugar_g": 0.0}
    for log in logs:
        totals["calories"] += log.calories
        totals["protein_g"] += log.protein_g
        totals["carbs_g"] += log.carbs_g
        totals["fat_g"] += log.fat_g
        totals["fiber_g"] += log.fiber_g
        totals["sugar_g"] += log.sugar_g
    return {k: round(v, 1) for k, v in totals.items()}


def _score_ratio(value: float, target: float, cap: float = 110.0) -> float | None:
    if not target:
        return None
    return round(min(value / target * 100, cap), 1)


def _build_components(
    *,
    targets: dict,
    avg_calories: float | None,
    avg_protein: float,
    avg_steps: float,
    week_sessions: int,
    week_target: int,
    weight_start: float | None,
    weight_current: float | None,
    weight_target: float | None,
    logged_days: int,
    workout_days: int,
) -> dict:
    components: list[dict] = []
    cal_target = targets.get("calorie_target") or 0

    if logged_days and avg_calories is not None and cal_target:
        deviation = abs(avg_calories - cal_target) / cal_target
        score = max(0.0, min(100.0, 100 - deviation * 180))
        components.append({
            "key": "nutrition", "label": "Nutrition balance", "score": round(score), "weight": 0.25,
            "value": f"{avg_calories:.0f} kcal avg", "detail": f"Target {cal_target:.0f} kcal · {abs(avg_calories - cal_target):.0f} kcal average deviation",
        })
    else:
        components.append({"key": "nutrition", "label": "Nutrition balance", "score": None, "weight": 0.25, "value": "No data", "detail": "Log meals to activate this signal"})

    protein_target = targets.get("protein_target_g") or 0
    if logged_days and protein_target:
        score = min(avg_protein / protein_target * 100, 105)
        components.append({
            "key": "protein", "label": "Protein sufficiency", "score": round(min(score, 100)), "weight": 0.15,
            "value": f"{avg_protein:.0f} / {protein_target:.0f} g", "detail": f"{min(score, 100):.0f}% of daily protein target on average",
        })

    step_goal = targets.get("step_goal") or 0
    if avg_steps > 0 and step_goal:
        score = min(avg_steps / step_goal * 100, 110)
        components.append({
            "key": "activity", "label": "Daily movement", "score": round(min(score, 100)), "weight": 0.25,
            "value": f"{avg_steps:,.0f} steps", "detail": f"{score:.0f}% of the {step_goal:,} step goal (7-day average)",
        })
    else:
        components.append({"key": "activity", "label": "Daily movement", "score": None, "weight": 0.25, "value": "No data", "detail": "Log steps or complete a GPS session"})

    if week_target:
        score = min(week_sessions / week_target * 100, 110)
        components.append({
            "key": "training", "label": "Training consistency", "score": round(min(score, 100)), "weight": 0.25,
            "value": f"{week_sessions} / {week_target} sessions", "detail": f"{week_sessions} completed this calendar week · {score:.0f}% of weekly target",
        })
    else:
        components.append({"key": "training", "label": "Training consistency", "score": None, "weight": 0.25, "value": "No target", "detail": "Set a weekly workout target"})

    if weight_start is not None and weight_current is not None and weight_target is not None and abs(weight_start - weight_target) > 0.05:
        total_needed = abs(weight_start - weight_target)
        remaining = abs(weight_current - weight_target)
        progress = max(0.0, min(1.0, 1 - remaining / total_needed))
        score = round(progress * 100)
        components.append({
            "key": "body", "label": "Body-weight progress", "score": score, "weight": 0.10,
            "value": f"{progress * 100:.0f}% toward target", "detail": f"{weight_current:.1f} kg now → {weight_target:.1f} kg target (baseline {weight_start:.1f} kg)",
        })

    active = [c for c in components if c.get("score") is not None]
    total_weight = sum(c.get("weight", 0.25) for c in active)
    overall = round(sum(c["score"] * c.get("weight", 0.25) for c in active) / total_weight) if total_weight else 0
    if not active:
        label = "Building baseline"
    elif overall >= 80:
        label = "Thriving"
    elif overall >= 62:
        label = "On track"
    elif overall >= 42:
        label = "Gaining rhythm"
    else:
        label = "Needs attention"
    return {
        "overall": overall,
        "label": label,
        "components": components,
        "signals_available": len(active),
        "disclaimer": "Coaching index based on adherence signals — not a clinical or medical score.",
    }


def dashboard(db: Session, user: User, day: date | None = None) -> dict:
    day = day or date.today()
    profile = get_or_create_profile(db, user)
    targets = calculate_targets(profile)
    composition = calculate_composition(profile)
    settings = db.scalar(select(UserSettings).where(UserSettings.user_id == user.id))
    notif_prefs = (settings.notifications if settings and settings.notifications else {}) or {}

    # ---------- Today's data ----------
    day_logs = list(db.scalars(select(FoodLog).where(FoodLog.user_id == user.id, FoodLog.date == day)).all())
    nutrition_today = _sum_food(day_logs)
    waters_today = db.scalars(select(WaterLog).where(WaterLog.user_id == user.id, WaterLog.date == day)).all()
    water_today = sum(w.amount_ml for w in waters_today)

    activity_row = db.scalar(select(ActivityDay).where(ActivityDay.user_id == user.id, ActivityDay.date == day))
    activity = serialize_day(activity_row, targets["step_goal"], day)
    day_workouts = workout_svc.workout_day(db, user.id, day)
    serialized_day_workouts = [workout_svc.serialize_workout(w, day) for w in day_workouts]
    training_items = [w for w in serialized_day_workouts if w["status"] != "rest"]
    completed_today = [w for w in training_items if w["status"] == "completed"]
    workout_completion_pct = round(len(completed_today) / len(training_items) * 100) if training_items else None

    weight_logs_all = list(db.scalars(select(WeightLog).where(WeightLog.user_id == user.id).order_by(WeightLog.date.asc())).all())
    latest_weight = weight_logs_all[-1] if weight_logs_all else None
    current_weight = profile.current_weight_kg or (latest_weight.weight_kg if latest_weight else None)
    weight_7d_ago = None
    cutoff = day - timedelta(days=7)
    prior = [w for w in weight_logs_all if w.date <= cutoff]
    if prior:
        weight_7d_ago = prior[-1].weight_kg
    elif len(weight_logs_all) >= 2:
        weight_7d_ago = weight_logs_all[0].weight_kg
    weight_change_7d = round(current_weight - weight_7d_ago, 1) if current_weight is not None and weight_7d_ago is not None else None

    # ---------- Weekly series (7 days ending on `day`) ----------
    week_dates = [day - timedelta(days=6 - i) for i in range(7)]
    range_start = week_dates[0]
    logs_range = list(db.scalars(select(FoodLog).where(FoodLog.user_id == user.id, FoodLog.date >= range_start, FoodLog.date <= day)).all())
    waters_range = list(db.scalars(select(WaterLog).where(WaterLog.user_id == user.id, WaterLog.date >= range_start, WaterLog.date <= day)).all())
    activity_range = list(db.scalars(select(ActivityDay).where(ActivityDay.user_id == user.id, ActivityDay.date >= range_start, ActivityDay.date <= day)).all())
    workouts_range = workout_svc.workouts_in_range(db, user.id, min(range_start, day - timedelta(days=day.weekday())), day)
    weights_range = [w for w in weight_logs_all if range_start <= w.date <= day]

    logs_by_date: dict[date, list[FoodLog]] = defaultdict(list)
    for log in logs_range:
        logs_by_date[log.date].append(log)
    waters_by_date: dict[date, int] = defaultdict(int)
    for w in waters_range:
        waters_by_date[w.date] += w.amount_ml
    act_by_date = {a.date: a for a in activity_range}
    workouts_by_date: dict[date, list] = defaultdict(list)
    for w in workouts_range:
        workouts_by_date[w.date].append(w)
    weights_by_date = {w.date: w.weight_kg for w in weights_range}

    series = []
    for d in week_dates:
        totals = _sum_food(logs_by_date.get(d, []))
        act = serialize_day(act_by_date.get(d), targets["step_goal"], d)
        w_rows = workouts_by_date.get(d, [])
        training_rows = [w for w in w_rows if workout_svc.effective_status(w, day) != "rest"]
        completed = [w for w in training_rows if w.status == "completed"]
        series.append({
            "date": d.isoformat(),
            "label": d.strftime("%a"),
            "short_date": d.strftime("%d %b"),
            "calories_in": totals["calories"],
            "calories_burned": act["calories_burned"],
            "protein_g": totals["protein_g"],
            "carbs_g": totals["carbs_g"],
            "fat_g": totals["fat_g"],
            "water_ml": waters_by_date.get(d, 0),
            "steps": act["steps"],
            "active_minutes": act["active_minutes"],
            "distance_km": act["distance_km"],
            "logged_meal": bool(logs_by_date.get(d)),
            "weight_kg": weights_by_date.get(d),
            "workouts_planned": len(training_rows),
            "workouts_completed": len(completed),
            "rest_day": bool(w_rows) and not training_rows,
            "has_activity": act["has_data"],
        })

    last7 = series
    logged_days_7 = [s for s in last7 if s["logged_meal"]]
    activity_days_7 = [s for s in last7 if s["has_activity"]]
    avg_calories = round(sum(s["calories_in"] for s in logged_days_7) / len(logged_days_7)) if logged_days_7 else None
    avg_protein = round(sum(s["protein_g"] for s in logged_days_7) / len(logged_days_7), 1) if logged_days_7 else 0.0
    avg_steps = round(sum(s["steps"] for s in activity_days_7) / 7) if activity_days_7 else 0

    # Calendar-week training (Mon–Sun) containing today
    week_start = day - timedelta(days=day.weekday())
    week_end = week_start + timedelta(days=6)
    cal_week_workouts = workout_svc.workouts_in_range(db, user.id, week_start, week_end)
    week_sessions = sum(1 for w in cal_week_workouts if workout_svc.effective_status(w, day) == "completed")
    week_target = targets["weekly_workout_target"]

    # 30-day summary for the progress index
    thirty_start = day - timedelta(days=29)
    thirty_logs = list(db.scalars(select(FoodLog).where(FoodLog.user_id == user.id, FoodLog.date >= thirty_start, FoodLog.date <= day)).all())
    thirty_act = list(db.scalars(select(ActivityDay).where(ActivityDay.user_id == user.id, ActivityDay.date >= thirty_start, ActivityDay.date <= day)).all())
    thirty_logs_by_day: dict[date, list[FoodLog]] = defaultdict(list)
    for log in thirty_logs:
        thirty_logs_by_day[log.date].append(log)
    tracked_food_days = len(thirty_logs_by_day)
    avg_cal_30 = round(sum(l.calories for l in thirty_logs) / tracked_food_days) if tracked_food_days else None
    avg_protein_30 = round(sum(l.protein_g for l in thirty_logs) / tracked_food_days, 1) if tracked_food_days else 0.0
    act_days_30 = [a for a in thirty_act if a.steps > 0]
    avg_steps_30 = round(sum(a.steps for a in thirty_act) / 30) if act_days_30 else 0
    thirty_workouts = workout_svc.workouts_in_range(db, user.id, thirty_start, day)
    sessions_30 = sum(1 for w in thirty_workouts if w.status == "completed")
    avg_sessions_week = sessions_30 / max(len({(w.date - timedelta(days=w.date.weekday())) for w in thirty_workouts if workout_svc.effective_status(w, day) != "rest"}), 1)

    weight_baseline = weight_logs_all[0].weight_kg if weight_logs_all else current_weight
    fitness_progress = _build_components(
        targets=targets,
        avg_calories=avg_cal_30,
        avg_protein=avg_protein_30,
        avg_steps=avg_steps_30,
        week_sessions=week_sessions,
        week_target=week_target,
        weight_start=weight_baseline,
        weight_current=current_weight,
        weight_target=profile.target_weight_kg,
        logged_days=tracked_food_days,
        workout_days=sum(1 for w in thirty_workouts if w.status == "completed"),
    )

    # Today's calorie balance values
    calories_in_today = round(nutrition_today["calories"])
    activity_burn = activity["calories_burned"]
    completed_workout_burn = sum(
        round((w["duration_min"] or 0) * 6.0) for w in serialized_day_workouts if w["status"] == "completed"
    )
    calories_burned_today = activity_burn if activity["has_data"] else completed_workout_burn
    burn_source = "activity_tracking" if activity["has_data"] else ("workout_estimate" if completed_workout_burn else "none")

    def pct(value: float, target: float) -> float:
        return round(value / target * 100, 1) if target else 0.0

    macro_dist = macro_distribution(nutrition_today)

    # ---------- Data quality ----------
    tracked_dates = {log.date for log in thirty_logs} | {a.date for a in thirty_act if a.steps > 0} | {w.date for w in thirty_workouts if w.status == "completed"}
    days_tracked = len(tracked_dates)
    quality_level = "good" if days_tracked >= 14 else "limited" if days_tracked >= 3 else "insufficient"

    today_out = {
        "date": day.isoformat(),
        "nutrition": {
            **nutrition_today,
            "water_ml": water_today,
            "calorie_target": targets["calorie_target"],
            "protein_target_g": targets["protein_target_g"],
            "carb_target_g": targets["carb_target_g"],
            "fat_target_g": targets["fat_target_g"],
            "water_goal_ml": targets["water_goal_ml"],
            "calorie_remaining": round(targets["calorie_target"] - nutrition_today["calories"]),
            "protein_remaining_g": round(targets["protein_target_g"] - nutrition_today["protein_g"], 1),
            "protein_percent": pct(nutrition_today["protein_g"], targets["protein_target_g"]),
            "carbs_percent": pct(nutrition_today["carbs_g"], targets["carb_target_g"]),
            "fat_percent": pct(nutrition_today["fat_g"], targets["fat_target_g"]),
            "calorie_percent": pct(nutrition_today["calories"], targets["calorie_target"]),
            "water_percent": pct(water_today, targets["water_goal_ml"]),
            "meal_logs": len(day_logs),
            "has_data": bool(day_logs or water_today),
        },
        "activity": {
            "steps": activity["steps"],
            "step_goal": targets["step_goal"],
            "step_percent": pct(activity["steps"], targets["step_goal"]),
            "remaining_steps": max(targets["step_goal"] - activity["steps"], 0),
            "distance_km": activity["distance_km"],
            "active_minutes": activity["active_minutes"],
            "calories_burned": calories_burned_today,
            "burn_source": burn_source,
            "resting_hr": activity["resting_hr"],
            "has_data": activity["has_data"],
        },
        "workouts": {
            "planned": len(training_items),
            "completed": len(completed_today),
            "completion_pct": workout_completion_pct,
            "rest_day": bool(serialized_day_workouts) and len(training_items) == 0,
            "items": serialized_day_workouts,
            "has_data": bool(serialized_day_workouts),
        },
        "weight": {
            "current_kg": current_weight,
            "target_kg": profile.target_weight_kg,
            "latest_date": latest_weight.date.isoformat() if latest_weight else None,
            "logged_today": any(w.date == day for w in weight_logs_all),
            "change_7d": weight_change_7d,
        },
        "calories_burned": calories_burned_today,
        "calories_in": calories_in_today,
    }

    # ---------- Notifications ----------
    notifications: list[dict] = []
    today_iso = day.isoformat()
    if notif_prefs.get("protein_reminder", True) and day_logs and targets["protein_target_g"] and nutrition_today["protein_g"] < targets["protein_target_g"] * 0.75:
        notifications.append({"id": "protein", "kind": "nutrition", "title": "Protein below pace", "text": f"{nutrition_today['protein_g']:.0f} g logged against a {targets['protein_target_g']:.0f} g target.", "route": "#/app/nutrition", "tone": "attention"})
    if notif_prefs.get("workout_reminder", True) and training_items and not completed_today:
        first = training_items[0]
        notifications.append({"id": "workout", "kind": "training", "title": "Workout scheduled today", "text": f"{first['name']} · {first['duration_min']} min is still open.", "route": "#/app/workouts", "tone": "info"})
    if notif_prefs.get("hydration_reminder", True) and (day_logs or water_today) and water_today < targets["water_goal_ml"] * 0.6:
        notifications.append({"id": "hydration", "kind": "hydration", "title": "Hydration check", "text": f"{water_today} ml logged of a {targets['water_goal_ml']} ml goal.", "route": "#/app/nutrition", "tone": "attention"})
    if notif_prefs.get("workout_reminder", True) and not training_items and not serialized_day_workouts and not activity["has_data"]:
        notifications.append({"id": "inactive", "kind": "training", "title": "No activity logged today", "text": "Log steps, a walk or a workout to start today's picture.", "route": "#/app/activity", "tone": "info"})
    if notif_prefs.get("weekly_report", True) and day.weekday() == 6:
        notifications.append({"id": "weekly_report", "kind": "report", "title": "Weekly report is ready", "text": "Review your consistency, volume and recovery for the week.", "route": "#/app/analytics", "tone": "positive"})
    if not notifications:
        notifications.append({"id": "clear", "kind": "general", "title": "You're all caught up", "text": "No urgent observations for today. Keep building your baseline.", "route": "#/app/insights", "tone": "positive"})
    notifications = notifications[:5]

    return {
        "user": {
            "id": user.id,
            "name": profile.full_name or user.name or "Athlete",
            "email": user.email,
            "avatar_url": user.avatar_url,
            "initials": "".join(part[0] for part in (profile.full_name or user.name or "MF").split()[:2]).upper(),
            "member_since": user.created_at.date().isoformat() if user.created_at else None,
        },
        "date": day.isoformat(),
        "date_label": day.strftime("%A, %d %B %Y"),
        "profile": {
            "primary_goal": profile.primary_goal,
            "goal_label": GOAL_LABELS.get(profile.primary_goal or "", "Not set"),
            "units": profile.units,
            "activity_level": profile.activity_level,
            "preferred_workout_time": profile.preferred_workout_time,
        },
        "targets": targets,
        "composition": composition,
        "today": today_out,
        "weekly": {
            "days": series,
            "avg_calories": avg_calories,
            "avg_protein_g": avg_protein,
            "avg_steps": avg_steps,
            "calorie_target": targets["calorie_target"],
            "protein_target_g": targets["protein_target_g"],
            "step_goal": targets["step_goal"],
            "week_sessions": week_sessions,
            "week_target": week_target,
            "logged_days": len(logged_days_7),
            "activity_days": len(activity_days_7),
        },
        "macro_distribution": macro_dist,
        "calorie_balance": {
            "intake": calories_in_today,
            "burned": calories_burned_today,
            "target": targets["calorie_target"],
            "maintenance": targets["maintenance_calories"],
            "net": round(calories_in_today - calories_burned_today),
            "burn_source": burn_source,
        },
        "fitness_progress": fitness_progress,
        "notifications": notifications,
        "data_quality": {
            "level": quality_level,
            "days_tracked": days_tracked,
            "note": "Based on your logged data" if days_tracked else "No tracked data yet",
        },
    }
