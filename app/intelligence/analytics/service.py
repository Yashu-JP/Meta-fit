from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from statistics import mean

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.activity.models import ActivityDay, ActivitySession
from app.activity.service import activity_analytics
from app.intelligence.fitness_engine.engine import dashboard
from app.nutrition.services.nutrition_service import nutrition_history
from app.profiles.models import WeightLog
from app.profiles.service import calculate_targets, get_or_create_profile
from app.users.models import User
from app.workouts.models import Workout
from app.workouts.service import effective_status, serialize_workout, workout_analytics, workout_volume, workouts_in_range

PERIOD_CONFIG = {
    "daily": {"days": 14, "label": "Daily report", "window_label": "Last 14 days"},
    "weekly": {"days": 70, "label": "Weekly report", "window_label": "Last 10 weeks"},
    "monthly": {"days": 180, "label": "Monthly report", "window_label": "Last 6 months"},
}


def _month_start(d: date) -> date:
    return d.replace(day=1)


def _shift_month(d: date, delta: int) -> date:
    year = d.year + (d.month - 1 + delta) // 12
    month = (d.month - 1 + delta) % 12 + 1
    return date(year, month, 1)


def _safe_mean(values: list[float]) -> float | None:
    clean = [float(v) for v in values if v is not None]
    return round(mean(clean), 1) if clean else None


def _pct_change(current: float | None, previous: float | None) -> float | None:
    if current is None or previous in (None, 0):
        return None
    return round((current - previous) / previous * 100, 1)


def _build_buckets(period: str, today: date, window_start: date) -> list[dict]:
    buckets: list[dict] = []
    if period == "daily":
        for i in range((today - window_start).days + 1):
            d = window_start + timedelta(days=i)
            buckets.append({"key": d.isoformat(), "label": d.strftime("%d %b"), "short_label": d.strftime("%a"), "start": d, "end": d})
    elif period == "weekly":
        cursor = today - timedelta(days=today.weekday())
        cursor -= timedelta(weeks=9)
        for _ in range(10):
            buckets.append({"key": cursor.isoformat(), "label": cursor.strftime("%d %b"), "short_label": cursor.strftime("%d %b"), "start": cursor, "end": cursor + timedelta(days=6)})
            cursor += timedelta(weeks=1)
    else:
        cursor = _shift_month(_month_start(today), -5)
        for _ in range(6):
            month_end = _shift_month(cursor, 1) - timedelta(days=1)
            buckets.append({"key": cursor.strftime("%Y-%m"), "label": cursor.strftime("%b %y"), "short_label": cursor.strftime("%b"), "start": cursor, "end": month_end})
            cursor = _shift_month(cursor, 1)
    return buckets


def analytics_overview(db: Session, user: User, period: str = "weekly") -> dict:
    if period not in PERIOD_CONFIG:
        period = "weekly"
    cfg = PERIOD_CONFIG[period]
    today = date.today()
    profile = get_or_create_profile(db, user)
    targets = calculate_targets(profile)
    window_days = cfg["days"]
    window_start = today - timedelta(days=window_days - 1)

    dash = dashboard(db, user)
    nut = nutrition_history(db, user, window_days)
    act = activity_analytics(db, user, window_days)
    wk = workout_analytics(db, user, max(90, window_days))

    all_weights = list(db.scalars(select(WeightLog).where(WeightLog.user_id == user.id).order_by(WeightLog.date.asc())).all())
    window_weights = [w for w in all_weights if window_start <= w.date <= today]
    weight_by_date = {w.date: w.weight_kg for w in all_weights}

    # Raw workout rows in the window (including future days of the current week excluded by date<=today).
    raw_workouts = workouts_in_range(db, user.id, window_start, today)
    workouts_by_date: dict[date, list[Workout]] = defaultdict(list)
    for w in raw_workouts:
        workouts_by_date[w.date].append(w)

    nut_by_date = {date.fromisoformat(row["date"]): row for row in nut["series"]}
    act_by_date = {date.fromisoformat(row["date"]): row for row in act["series"]}

    buckets_meta = _build_buckets(period, today, window_start)
    series: list[dict] = []
    for bucket in buckets_meta:
        start, end = bucket["start"], min(bucket["end"], today)
        elapsed_dates = []
        cursor = start
        while cursor <= end:
            elapsed_dates.append(cursor)
            cursor += timedelta(days=1)

        cal_rows = [nut_by_date[d] for d in elapsed_dates if d in nut_by_date and nut_by_date[d]["logged"]]
        act_rows = [act_by_date[d] for d in elapsed_dates if d in act_by_date]
        tracked_act_rows = [r for r in act_rows if (r["steps"] or 0) > 0 or (r["distance_km"] or 0) > 0 or (r["active_minutes"] or 0) > 0 or (r["calories_burned"] or 0) > 0]

        w_rows = [w for d in elapsed_dates for w in workouts_by_date.get(d, [])]
        scheduled = [w for w in w_rows if effective_status(w, today) != "rest"]
        completed = [w for w in scheduled if w.status == "completed"]
        volume = sum(workout_volume(w) for w in completed)

        weight_values = [weight_by_date[d] for d in elapsed_dates if d in weight_by_date]
        avg_calories = round(mean(r["calories"] for r in cal_rows)) if cal_rows else None
        item = {
            "key": bucket["key"],
            "label": bucket["label"],
            "short_label": bucket["short_label"],
            "start": start.isoformat(),
            "end": end.isoformat(),
            "weight_kg": round(mean(weight_values), 1) if weight_values else None,
            "calories_in": avg_calories,
            "calories_burned": round(mean(r["calories_burned"] for r in act_rows)) if tracked_act_rows else None,
            "calorie_target": targets["calorie_target"],
            "maintenance_calories": targets["maintenance_calories"],
            "protein_g": round(mean(r["protein_g"] for r in cal_rows), 1) if cal_rows else None,
            "carbs_g": round(mean(r["carbs_g"] for r in cal_rows), 1) if cal_rows else None,
            "fat_g": round(mean(r["fat_g"] for r in cal_rows), 1) if cal_rows else None,
            "protein_target_g": targets["protein_target_g"],
            "macro_calorie_target": targets["calorie_target"],
            "steps": round(mean(r["steps"] for r in tracked_act_rows)) if tracked_act_rows else None,
            "step_goal": targets["step_goal"],
            "distance_km": round(sum(r["distance_km"] for r in act_rows), 2),
            "active_minutes": round(mean(r["active_minutes"] for r in tracked_act_rows)) if tracked_act_rows else None,
            "workout_volume_kg": round(volume),
            "workouts_completed": len(completed),
            "workouts_scheduled": len(scheduled),
            "workout_consistency_pct": round(len(completed) / len(scheduled) * 100) if scheduled else None,
            "logged_days": len(cal_rows),
            "tracked_activity_days": len(tracked_act_rows),
            "elapsed_days": len(elapsed_dates),
        }
        series.append(item)

    # ---------- Aggregate window metrics ----------
    logged_rows = [r for r in nut["series"] if r["logged"]]
    avg_calories = round(mean(r["calories"] for r in logged_rows)) if logged_rows else None
    avg_protein = round(mean(r["protein_g"] for r in logged_rows), 1) if logged_rows else None
    avg_carbs = round(mean(r["carbs_g"] for r in logged_rows), 1) if logged_rows else None
    avg_fat = round(mean(r["fat_g"] for r in logged_rows), 1) if logged_rows else None
    within_target = sum(1 for r in logged_rows if targets["calorie_target"] and abs(r["calories"] - targets["calorie_target"]) <= targets["calorie_target"] * 0.1)
    calorie_adherence = round(within_target / len(logged_rows) * 100) if logged_rows else None
    protein_hit_days = sum(1 for r in logged_rows if r["protein_hit"])

    tracked_activity = [d for d in act["series"] if (d["steps"] or 0) > 0 or (d["distance_km"] or 0) > 0 or (d["active_minutes"] or 0) > 0 or (d["calories_burned"] or 0) > 0]
    avg_steps = round(mean(d["steps"] for d in tracked_activity)) if tracked_activity else None
    goal_days = sum(1 for d in tracked_activity if d["steps"] >= targets["step_goal"])
    step_adherence = round(goal_days / len(tracked_activity) * 100) if tracked_activity else None
    total_distance = round(sum(d["distance_km"] for d in act["series"]), 2)
    total_active_min = sum(d["active_minutes"] for d in act["series"])

    scheduled_all = [w for w in raw_workouts if effective_status(w, today) != "rest"]
    completed_all = [w for w in scheduled_all if w.status == "completed"]
    total_volume = round(sum(workout_volume(w) for w in completed_all))
    consistency = round(len(completed_all) / len(scheduled_all) * 100) if scheduled_all else None

    # Distance change: second half vs first half of tracked period
    midpoint = window_start + timedelta(days=window_days // 2)
    first_half_dist = sum(d["distance_km"] for d in act["series"] if date.fromisoformat(d["date"]) < midpoint)
    second_half_dist = sum(d["distance_km"] for d in act["series"] if date.fromisoformat(d["date"]) >= midpoint)
    first_half_days = (midpoint - window_start).days or 1
    second_half_days = max((today - midpoint).days + 1, 1)
    distance_change = _pct_change(second_half_dist / second_half_days, first_half_dist / first_half_days) if first_half_dist else None

    # ---------- Weight ----------
    current_weight = all_weights[-1].weight_kg if all_weights else profile.current_weight_kg
    baseline_weight = all_weights[0].weight_kg if all_weights else current_weight
    target_weight = profile.target_weight_kg
    period_weight_change = round(window_weights[-1].weight_kg - window_weights[0].weight_kg, 1) if len(window_weights) >= 2 else None
    overall_weight_change = round(all_weights[-1].weight_kg - all_weights[0].weight_kg, 1) if len(all_weights) >= 2 else None
    weight_progress_pct = None
    if baseline_weight is not None and current_weight is not None and target_weight is not None and abs(baseline_weight - target_weight) > 0.05:
        weight_progress_pct = round(max(0.0, min(1.0, 1 - abs(current_weight - target_weight) / abs(baseline_weight - target_weight))) * 100)
    weight_points = [{"date": w.date.isoformat(), "label": w.date.strftime("%d %b"), "weight_kg": w.weight_kg} for w in window_weights]
    if not weight_points and current_weight is not None:
        weight_points = [{"date": today.isoformat(), "label": today.strftime("%d %b"), "weight_kg": current_weight}]

    # ---------- Data quality / highlights ----------
    tracked_dates = {r["date"] for r in logged_rows} | {d["date"] for d in tracked_activity} | {w.date.isoformat() for w in completed_all}
    tracked_days = len(tracked_dates)
    level = "good" if tracked_days >= 14 else "limited" if tracked_days >= 3 else "insufficient"
    has_food = bool(logged_rows)
    has_activity = bool(tracked_activity or act["has_sessions"])
    has_workouts = bool(completed_all or raw_workouts)
    has_weight = len(window_weights) >= 2
    has_data = bool(tracked_days)

    highlights: list[str] = []
    if len(window_weights) >= 2:
        delta = round(window_weights[-1].weight_kg - window_weights[0].weight_kg, 1)
        highlights.append(f"Body weight moved {delta:+.1f} kg across {len(window_weights)} weigh-ins in this window ({window_weights[0].weight_kg:.1f} → {window_weights[-1].weight_kg:.1f} kg).")
    elif current_weight is not None:
        highlights.append(f"Current weight is {current_weight:.1f} kg; log at least two weigh-ins in this window to establish a trend.")
    if logged_rows:
        delta = avg_calories - targets["calorie_target"]
        highlights.append(f"Average intake on {len(logged_rows)} logged day(s) is {avg_calories} kcal, {abs(delta):.0f} kcal {'above' if delta > 0 else 'below'} the {targets['calorie_target']:.0f} kcal target; {calorie_adherence:.0f}% of logged days sit within ±10%.")
        highlights.append(f"Protein averages {avg_protein:.0f} g against a {targets['protein_target_g']:.0f} g target and reaches target on {protein_hit_days} of {len(logged_rows)} logged day(s).")
    else:
        highlights.append("No meals are logged in this window, so nutrition trends are waiting for data.")
    if tracked_activity:
        highlights.append(f"Average movement is {avg_steps:,} steps/day across {len(tracked_activity)} tracked day(s); the step goal is met on {goal_days} day(s).")
    else:
        highlights.append("No step or activity data is recorded in this window.")
    if scheduled_all:
        highlights.append(f"{len(completed_all)} of {len(scheduled_all)} scheduled workouts completed ({consistency}%); logged training volume is {total_volume:,.0f} kg.")
    else:
        highlights.append("No workouts are scheduled in this window, so training consistency is not yet measurable.")
    highlights.append(f"Endurance trend: {act['endurance']['trend']} — {act['endurance']['detail']}")

    report = {
        "title": cfg["label"],
        "period": period,
        "window_label": cfg["window_label"],
        "start": window_start.isoformat(),
        "end": today.isoformat(),
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "highlights": highlights,
        "data_quality": {"level": level, "tracked_days": tracked_days, "note": "Sample preview data" if user.is_demo else ("Based on logged data" if tracked_days else "No tracked data yet")},
        "disclaimer": "Analytics use stored records and clearly labelled estimates. They are coaching insights, not medical measurements.",
    }

    return {
        "period": period,
        "period_label": cfg["label"],
        "window_label": cfg["window_label"],
        "range_days": window_days,
        "start": window_start.isoformat(),
        "end": today.isoformat(),
        "generated_at": report["generated_at"],
        "targets": targets,
        "goal": {"primary": profile.primary_goal, "label": targets["goal_label"], "is_demo": bool(user.is_demo)},
        "fitness_progress": dash["fitness_progress"],
        "summary": {
            "weight": {
                "current": round(current_weight, 1) if current_weight is not None else None,
                "target": target_weight,
                "baseline": round(baseline_weight, 1) if baseline_weight is not None else None,
                "period_change": period_weight_change,
                "overall_change": overall_weight_change,
                "progress_pct": weight_progress_pct,
                "weigh_ins_period": len(window_weights),
            },
            "calories": {
                "avg_intake": avg_calories,
                "target": targets["calorie_target"],
                "delta": round(avg_calories - targets["calorie_target"]) if avg_calories is not None else None,
                "adherence_pct": calorie_adherence,
                "logged_days": len(logged_rows),
                "avg_burned": round(mean(d["calories_burned"] for d in tracked_activity)) if tracked_activity else None,
                "maintenance": targets["maintenance_calories"],
            },
            "macros": {"protein_g": avg_protein, "carbs_g": avg_carbs, "fat_g": avg_fat, "protein_target_g": targets["protein_target_g"], "carb_target_g": targets["carb_target_g"], "fat_target_g": targets["fat_target_g"], "protein_hit_days": protein_hit_days, "logged_days": len(logged_rows)},
            "workouts": {"completed": len(completed_all), "scheduled": len(scheduled_all), "consistency_pct": consistency, "volume_kg": total_volume, "week_completed": dash["weekly"]["week_sessions"], "week_target": dash["weekly"]["week_target"]},
            "steps": {"avg": avg_steps, "goal": targets["step_goal"], "goal_days": goal_days, "tracked_days": len(tracked_activity), "adherence_pct": step_adherence, "change_pct": act.get("step_change_pct")},
            "distance": {"total_km": total_distance, "change_pct": distance_change, "sessions": act["athletic"]["session_count"], "session_distance_km": act["athletic"]["session_distance_km"]},
            "active_minutes": {"total": total_active_min, "avg_per_tracked_day": round(total_active_min / len(tracked_activity)) if tracked_activity else None},
            "endurance": {"trend": act["endurance"]["trend"], "avg_speed_kmh": act["athletic"]["avg_speed_kmh"], "avg_pace": act["athletic"]["avg_pace"], "confidence": act["endurance"]["confidence"], "change_pct": act["endurance"]["change_pct"]},
        },
        "series": series,
        "weight_points": weight_points,
        "flags": {"has_data": has_data, "has_food": has_food, "has_activity": has_activity, "has_workouts": has_workouts, "has_weight": has_weight, "has_endurance": act["has_sessions"]},
        "report": report,
        "data_quality": report["data_quality"],
    }


def daily_report(db: Session, user: User) -> dict:
    data = dashboard(db, user)
    act = activity_analytics(db, user, 7)
    wk_rows = workout_analytics(db, user, 28)
    t = data["today"]
    targets = data["targets"]
    lines = [
        f"Energy: {round(t['nutrition']['calories'])} kcal logged vs {targets['calorie_target']:.0f} kcal target; {t['calories_burned']} kcal estimated active burn.",
        f"Protein: {t['nutrition']['protein_g']:.0f} g of {targets['protein_target_g']:.0f} g; hydration {t['nutrition']['water_ml']} ml of {targets['water_goal_ml']} ml.",
        f"Movement: {t['activity']['steps']:,} of {targets['step_goal']:,} steps ({t['activity']['distance_km']:.2f} km, {t['activity']['active_minutes']} active minutes).",
        f"Training: {t['workouts']['completed']} of {t['workouts']['planned']} scheduled session(s) complete" + (" — scheduled rest day." if t["workouts"]["rest_day"] else "."),
        f"Recovery: {wk_rows['recovery']['status']} · {act['recovery']['status']}.",
    ]
    return {"date": data["date"], "title": "Daily report", "lines": lines, "dashboard": data, "generated_at": datetime.now().isoformat(timespec="seconds")}
