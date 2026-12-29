from __future__ import annotations

from datetime import date, datetime, timedelta
from statistics import mean

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.activity.service import activity_analytics
from app.ai.orchestration.gateway import provider_status
from app.config import settings
from app.intelligence.fitness_engine.engine import dashboard
from app.nutrition.services.nutrition_service import nutrition_history
from app.profiles.models import WeightLog
from app.users.models import User
from app.workouts.service import workout_analytics

CATEGORY_LABELS = {
    "daily_fitness": "Daily fitness",
    "nutrition": "Nutrition",
    "workout": "Workout performance",
    "athletic": "Athletic performance",
    "goal": "Goal progression",
    "weekly_report": "Weekly report",
    "monthly_report": "Monthly report",
    "imbalance": "Training balance",
    "recommendation": "Recommendations",
    "recovery": "Recovery",
    "prediction": "Goal forecast",
}

SUGGESTED_QUESTIONS = [
    "How is my fitness progress this week?",
    "Am I consuming enough protein?",
    "Which muscle groups have I trained most frequently?",
    "How consistent is my workout routine?",
    "How has my walking endurance changed?",
    "Am I maintaining my calorie target?",
    "What should I focus on tomorrow?",
]


def _confidence_label(value: float) -> str:
    if value >= 0.8:
        return "High"
    if value >= 0.6:
        return "Moderate"
    return "Low"


def _quality_for(days: int) -> str:
    if days >= 14:
        return "good"
    if days >= 3:
        return "limited"
    return "insufficient"


def _obs(
    obs_id: str,
    category: str,
    title: str,
    observation: str,
    data: list[str],
    analysis: str,
    recommendation: str,
    confidence: float,
    data_quality: str,
    tone: str = "neutral",
    *,
    available: bool = True,
    route: str | None = None,
) -> dict:
    confidence = round(max(0.0, min(confidence, 0.98)), 2)
    return {
        "id": obs_id,
        "category": category,
        "category_label": CATEGORY_LABELS.get(category, category),
        "title": title,
        "observation": observation,
        "supporting_data": data,
        "analysis": analysis,
        "recommendation": recommendation,
        "confidence": confidence,
        "confidence_label": _confidence_label(confidence),
        "data_quality": data_quality,
        "tone": tone,
        "available": available,
        "route": route,
    }


def _weight_forecast(weight_logs: list[WeightLog], target_weight: float | None, goal: str | None, today: date) -> dict:
    """Linear forecast that only activates with sufficient longitudinal data."""
    required_logs, required_days = 8, 21
    if len(weight_logs) < required_logs or not target_weight:
        span = (weight_logs[-1].date - weight_logs[0].date).days if len(weight_logs) >= 2 else 0
        return {
            "id": "prediction",
            "category": "prediction",
            "category_label": CATEGORY_LABELS["prediction"],
            "title": "Goal forecast is not available yet",
            "observation": f"A forecast needs at least {required_logs} weigh-ins across {required_days} days. You have {len(weight_logs)} weigh-in(s) spanning {span} day(s).",
            "supporting_data": [f"Weigh-ins: {len(weight_logs)} / {required_logs}", f"History span: {span} / {required_days} days"],
            "analysis": "Meta-fit does not project goal dates from sparse data because short-term water shifts can look like fat or muscle change.",
            "recommendation": "Log your weight 2–3 mornings per week under similar conditions to unlock a trend forecast.",
            "confidence": 0.0,
            "confidence_label": "Not available",
            "data_quality": "insufficient",
            "tone": "neutral",
            "available": False,
            "route": "#/app/settings",
            "forecast": None,
        }

    first_day = weight_logs[0].date
    xs = [(w.date - first_day).days for w in weight_logs]
    ys = [w.weight_kg for w in weight_logs]
    n = len(xs)
    mean_x, mean_y = mean(xs), mean(ys)
    denominator = sum((x - mean_x) ** 2 for x in xs)
    slope_per_day = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys)) / denominator if denominator else 0.0
    intercept = mean_y - slope_per_day * mean_x
    ss_tot = sum((y - mean_y) ** 2 for y in ys)
    ss_res = sum((y - (intercept + slope_per_day * x)) ** 2 for x, y in zip(xs, ys))
    r_squared = 1 - ss_res / ss_tot if ss_tot else 1.0
    slope_per_week = slope_per_day * 7
    latest = weight_logs[-1].weight_kg
    span = (weight_logs[-1].date - first_day).days

    confidence = 0.42 + 0.38 * max(0.0, min(r_squared, 1.0)) + 0.1 * min(1.0, (n - required_logs + 1) / 8)
    confidence = round(min(confidence, 0.9), 2)
    data = [
        f"Latest weight: {latest:.1f} kg",
        f"Trend: {slope_per_week:+.2f} kg/week (linear fit, {n} weigh-ins over {span} days)",
        f"Target: {target_weight:.1f} kg",
        f"Trend fit R²: {r_squared:.2f}",
    ]

    direction = "down" if slope_per_week < -0.05 else "up" if slope_per_week > 0.05 else "stable"
    forecast = {"slope_kg_per_week": round(slope_per_week, 2), "r_squared": round(r_squared, 2), "direction": direction, "weigh_ins": n, "span_days": span}
    if abs(latest - target_weight) <= 0.2:
        return {
            "id": "prediction", "category": "prediction", "category_label": CATEGORY_LABELS["prediction"],
            "title": "Target weight reached — focus shifts to maintenance",
            "observation": f"Your latest weight ({latest:.1f} kg) is within 0.2 kg of your {target_weight:.1f} kg target.",
            "supporting_data": data,
            "analysis": f"Recent trend is {direction} at roughly {abs(slope_per_week):.2f} kg per week. The scale now matters less than keeping strength, nutrition quality and energy stable.",
            "recommendation": "Set a maintenance-range target and review waist, performance and how you feel alongside weekly average weight.",
            "confidence": confidence, "confidence_label": _confidence_label(confidence), "data_quality": "good", "tone": "positive", "available": True, "route": "#/app/analytics", "forecast": forecast,
        }

    moving_toward = (target_weight < latest and slope_per_day < -0.004) or (target_weight > latest and slope_per_day > 0.004)
    if not moving_toward or abs(slope_per_day) < 0.002:
        return {
            "id": "prediction", "category": "prediction", "category_label": CATEGORY_LABELS["prediction"],
            "title": "Current trend is not moving toward your target",
            "observation": f"Weight trend is {direction} ({slope_per_week:+.2f} kg/week) while your target is {target_weight:.1f} kg from {latest:.1f} kg.",
            "supporting_data": data,
            "analysis": "Based on recent weigh-ins, the current calorie balance is approximately maintaining weight rather than closing the gap. A target date would be misleading until the trend turns toward the goal.",
            "recommendation": "Review calorie target and weekly weigh-in consistency with your goal before changing intake by more than 200–300 kcal per day.",
            "confidence": confidence, "confidence_label": _confidence_label(confidence), "data_quality": "good", "tone": "attention", "available": True, "route": "#/app/settings", "forecast": {**forecast, "estimated_target_date": None},
        }

    days_to_target = (target_weight - latest) / slope_per_day
    if days_to_target <= 0 or days_to_target > 365:
        return {
            "id": "prediction", "category": "prediction", "category_label": CATEGORY_LABELS["prediction"],
            "title": "Target is outside a reliable 12-month window",
            "observation": f"At the current pace ({slope_per_week:+.2f} kg/week), your {target_weight:.1f} kg target is more than a year away.",
            "supporting_data": data,
            "analysis": "Long-range linear extrapolation is fragile because energy needs change as body mass changes.",
            "recommendation": "Use a nearer milestone (for example 2–3 kg away) and reassess every four weeks.",
            "confidence": confidence, "confidence_label": _confidence_label(confidence), "data_quality": "good", "tone": "neutral", "available": True, "route": "#/app/analytics", "forecast": {**forecast, "estimated_target_date": None},
        }

    target_date = (weight_logs[-1].date + timedelta(days=round(days_to_target))).isoformat()
    weeks = days_to_target / 7
    return {
        "id": "prediction", "category": "prediction", "category_label": CATEGORY_LABELS["prediction"],
        "title": f"On pace for {target_weight:.1f} kg around {date.fromisoformat(target_date).strftime('%d %b %Y')}",
        "observation": f"Linear extrapolation of {n} weigh-ins over {span} days suggests about {abs(target_weight - latest):.1f} kg remaining at {abs(slope_per_week):.2f} kg per week.",
        "supporting_data": data + [f"Estimated window: ~{weeks:.0f} weeks (illustrative, not a guarantee)"],
        "analysis": "This is a statistical projection from historical body-weight data, not a medical prediction. Water, glycogen and training load can move the scale week to week; the trend matters more than any single reading.",
        "recommendation": "Keep protein high, resistance train 2–4 times weekly and judge progress on a 7-day average rather than daily fluctuations.",
        "confidence": confidence, "confidence_label": _confidence_label(confidence), "data_quality": "good", "tone": "positive", "available": True, "route": "#/app/analytics",
        "forecast": {**forecast, "estimated_target_date": target_date, "weeks_to_target": round(weeks, 1)},
    }


def build_ai_overview(dash: dict) -> dict:
    """Pure dashboard overview used by the Home command centre panel."""
    t = dash["today"]
    n, a, w = t["nutrition"], t["activity"], t["workouts"]
    targets = dash["targets"]
    wp = dash["weekly"]
    level = dash["data_quality"]["level"]
    confidence = {"good": 0.88, "limited": 0.64, "insufficient": 0.42}[level]

    if n["has_data"]:
        daily = f"{round(n['calories'])} kcal logged ({n['calorie_percent']:.0f}% of target) with {n['protein_g']:.0f} g protein ({n['protein_percent']:.0f}% of target)."
        nutri = (
            f"Calories are {abs(n['calorie_remaining']):.0f} kcal {'over' if n['calorie_remaining'] < 0 else 'below'} target. "
            + (f"Protein is on pace." if n["protein_percent"] >= 85 else f"Protein needs about {max(n['protein_remaining_g'], 0):.0f} g more.")
        )
    else:
        daily = "Nothing has been logged yet today — no meals, steps or workouts."
        nutri = f"No meals logged yet. Your target is {targets['calorie_target']:.0f} kcal with {targets['protein_target_g']:.0f} g protein."

    if w["has_data"]:
        workout = "Rest day scheduled — recovery is part of the plan." if w["rest_day"] else f"{w['completed']} of {w['planned']} session(s) completed" + (f" ({w['completion_pct']:.0f}%)." if w["completion_pct"] is not None else ".")
    else:
        workout = "No workout scheduled or logged for today."
    activity = (
        f"{a['steps']:,} steps ({a['step_percent']:.0f}% of goal) · {a['distance_km']:.2f} km · {a['active_minutes']} active min."
        if a["has_data"] else f"No movement logged yet today. Step goal: {targets['step_goal']:,}."
    )
    goal = f"Weekly training {wp['week_sessions']}/{wp['week_target']} sessions · coaching index {dash['fitness_progress']['overall']}/100 ({dash['fitness_progress']['label']})."

    attention: list[str] = []
    if n["has_data"] and targets["protein_target_g"] and n["protein_percent"] < 75:
        attention.append(f"Protein is {max(n['protein_remaining_g'], 0):.0f} g short of target.")
    if n["has_data"] and n["water_percent"] < 60:
        attention.append(f"Hydration is {n['water_ml']} ml of {targets['water_goal_ml']} ml.")
    if a["has_data"] and a["step_percent"] < 50:
        attention.append(f"Steps are {a['step_percent']:.0f}% of goal — a short walk closes the gap.")
    if w["planned"] and not w["completed"]:
        attention.append(f"{w['planned']} scheduled workout(s) still open today.")
    if not (n["has_data"] or a["has_data"] or w["has_data"]):
        attention.append("Log your first meal, step count or workout to activate today's analysis.")
    if not attention:
        attention.append("No urgent flags — keep the basics consistent.")

    items = [
        {"key": "daily", "label": "Daily fitness", "text": daily, "tone": "neutral"},
        {"key": "nutrition", "label": "Nutritional progress", "text": nutri, "tone": "positive" if n["has_data"] and n["protein_percent"] >= 80 else "attention" if n["has_data"] else "neutral"},
        {"key": "workout", "label": "Workout performance", "text": workout, "tone": "positive" if w["completion_pct"] == 100 else "attention" if w["planned"] and not w["completed"] else "neutral"},
        {"key": "activity", "label": "Activity performance", "text": activity, "tone": "positive" if a["has_data"] and a["step_percent"] >= 80 else "neutral"},
        {"key": "goal", "label": "Goal completion", "text": goal, "tone": "positive" if wp["week_sessions"] >= wp["week_target"] else "neutral"},
    ]
    headline = (
        "Today's baseline is still open." if not (n["has_data"] or a["has_data"] or w["has_data"])
        else "Today is tracking on plan." if (n["has_data"] and n["protein_percent"] >= 75 and a["step_percent"] >= 50) or (w["completion_pct"] == 100)
        else "Today needs a small course-correction."
    )
    return {
        "headline": headline,
        "items": items,
        "attention": attention[:3],
        "confidence": confidence,
        "confidence_label": _confidence_label(confidence),
        "data_quality": level,
        "engine": provider_status()["label"],
    }


def build_intelligence(db: Session, user: User) -> dict:
    """Collect every intelligence signal from the user's real stored records."""
    dash = dashboard(db, user)
    wk = workout_analytics(db, user, 90)
    act = activity_analytics(db, user, 30)
    nut = nutrition_history(db, user, 30)
    today = date.today()
    targets = dash["targets"]
    today_data = dash["today"]
    nutrition_today = today_data["nutrition"]
    activity_today = today_data["activity"]
    workouts_today = today_data["workouts"]
    dq = dash["data_quality"]
    base_conf = {"good": 0.86, "limited": 0.62, "insufficient": 0.3}[dq["level"]]
    tracked_days = dq["days_tracked"]
    observations: list[dict] = []

    # A. Daily fitness observation
    if not (nutrition_today["has_data"] or activity_today["has_data"] or workouts_today["has_data"]):
        observations.append(_obs(
            "daily", "daily_fitness", "Today's baseline is still empty",
            "No meals, steps or workouts have been logged for today yet.",
            [f"Calories logged: 0 / {targets['calorie_target']:.0f} kcal", f"Steps: 0 / {targets['step_goal']:,}", "Workouts completed: 0"],
            "There is not enough information to judge today's fitness status. That is simply a missing-data state, not a negative signal.",
            "Log breakfast or lunch, record your current step count and note any planned workout. Three small inputs unlock today's full briefing.",
            0.95, "limited", "neutral", route="#/app/home",
        ))
    else:
        parts = []
        data = [
            f"Calories: {round(nutrition_today['calories'])} / {targets['calorie_target']:.0f} kcal",
            f"Protein: {nutrition_today['protein_g']:.0f} / {targets['protein_target_g']:.0f} g",
            f"Steps: {activity_today['steps']:,} / {targets['step_goal']:,}",
        ]
        if workouts_today["planned"]:
            data.append(f"Workouts: {workouts_today['completed']} of {workouts_today['planned']} complete")
        if workouts_today["rest_day"]:
            data.append("Today is scheduled as a rest day")
        if nutrition_today["has_data"]:
            parts.append(f"{round(nutrition_today['calories'])} kcal logged ({nutrition_today['calorie_percent']:.0f}% of target)")
        if activity_today["has_data"]:
            parts.append(f"{activity_today['steps']:,} steps ({activity_today['step_percent']:.0f}% of goal)")
        if workouts_today["has_data"]:
            parts.append(f"{workouts_today['completed']}/{workouts_today['planned']} workouts completed" if workouts_today["planned"] else "a rest day is scheduled")
        tone = "positive" if (nutrition_today["calorie_percent"] >= 60 and activity_today["step_percent"] >= 50) or (workouts_today["completion_pct"] or 0) >= 100 else "attention"
        if activity_today["step_percent"] < 50 and nutrition_today["has_data"]:
            rec = "Close the movement gap with a 15–20 minute walk and keep the next meal protein-led."
        elif nutrition_today["has_data"] and nutrition_today["protein_percent"] < 70:
            rec = "Anchor your next meal around 25–35 g of protein to bring the daily total closer to target."
        elif workouts_today["planned"] and not workouts_today["completed"]:
            rec = "Complete your scheduled session or reschedule it deliberately — a short version still counts."
        else:
            rec = "Protect the rhythm: finish hydration, log dinner and prepare tomorrow's first meal and session."
        observations.append(_obs(
            "daily", "daily_fitness", "Today's fitness snapshot",
            "; ".join(parts) + ".", data,
            f"The day is {nutrition_today['calorie_percent']:.0f}% through the calorie target and {activity_today['step_percent']:.0f}% through the step goal. Today's training completion is "
            + (f"{workouts_today['completion_pct']:.0f}%." if workouts_today["completion_pct"] is not None else "not applicable."),
            rec, 0.9, "limited" if tracked_days < 14 else "good", tone, route="#/app/home",
        ))

    # B. Nutritional observation
    logged_days = nut["protein"]["total_days"]
    protein = nut["protein"]
    if logged_days == 0:
        observations.append(_obs(
            "nutrition", "nutrition", "Nutrition trend needs meal logs",
            "No meals have been logged in the last 30 days, so intake and protein sufficiency cannot be assessed.",
            ["Logged days: 0 / 30", f"Protein target: {protein['target_g']:.0f} g/day"],
            "Intake estimates need at least three logged days before trends are meaningful.",
            "Log meals for three consecutive days — including portion weights where possible — to unlock calorie and protein analysis.",
            0.95, "insufficient", "neutral", route="#/app/nutrition",
        ))
    else:
        avg_cal = round(sum(r["calories"] for r in nut["series"] if r["logged"]) / logged_days)
        gap = protein["target_g"] - protein["avg_g"]
        protein_hit_rate = round(protein["target_days"] / logged_days * 100)
        if gap > protein["target_g"] * 0.15:
            n_title = "Protein intake is below target"
            n_obs = f"Average protein is {protein['avg_g']:.0f} g against a {protein['target_g']:.0f} g daily target across {logged_days} logged days."
            n_rec = f"Add roughly {gap:.0f} g of protein per day: for example a protein-rich breakfast, 150–200 g of Greek yogurt or paneer, or a 25–30 g whey shake."
            n_tone = "attention"
        else:
            n_title = "Protein intake is supporting your goal"
            n_obs = f"Average protein is {protein['avg_g']:.0f} g against a {protein['target_g']:.0f} g target across {logged_days} logged days."
            n_rec = "Keep spreading protein across 3–4 meals so each meal delivers roughly 25–40 g."
            n_tone = "positive"
        cal_delta = avg_cal - targets["calorie_target"]
        observations.append(_obs(
            "nutrition", "nutrition", n_title, n_obs,
            [f"Average intake: {avg_cal} kcal/day vs {targets['calorie_target']:.0f} kcal target ({cal_delta:+.0f})", f"Protein target hit on {protein['target_days']} of {logged_days} logged days ({protein_hit_rate}%)", f"Average fibre: {round(sum(r['fiber_g'] for r in nut['series'] if r['logged']) / logged_days)} g"],
            f"Calorie intake is tracking {abs(cal_delta):.0f} kcal {'above' if cal_delta > 0 else 'below'} target. Protein consistency ({protein_hit_rate}% of logged days) matters more than any single day's number, "
            + ("and the current gap is large enough to blunt recovery and lean-mass retention." if gap > protein["target_g"] * 0.15 else "and the current level is well aligned with your goal."),
            n_rec, base_conf, "good" if logged_days >= 14 else "limited", n_tone, route="#/app/nutrition",
        ))

    # C. Workout performance analysis
    ws = wk["summary"]
    if ws["total_sessions"] == 0:
        observations.append(_obs(
            "workout", "workout", "No completed workouts in the last 90 days",
            "The training log is empty, so strength, volume and consistency trends cannot be evaluated.",
            [f"Weekly target: {ws['week_target']} sessions", f"Planned this week: {ws['week_planned']}"],
            "Without completed sessions there is no training signal to analyse.",
            "Schedule two short full-body sessions this week (25–35 minutes) to establish a baseline before optimising volume.",
            0.95, "insufficient", "neutral", route="#/app/workouts",
        ))
    else:
        ratio = ws["week_sessions"] / ws["week_target"] * 100 if ws["week_target"] else 0
        observations.append(_obs(
            "workout", "workout", "Workout performance is " + ("ahead of plan" if ratio >= 100 else "building toward plan" if ratio >= 50 else "behind weekly plan"),
            f"{ws['week_sessions']} of {ws['week_target']} weekly sessions completed, with {ws['total_sessions']} sessions and {ws['total_volume_kg']:,.0f} kg of logged volume in the last 90 days.",
            [f"30-day consistency: {ws['monthly_consistency_pct']}% ({ws['last_30_completed']} of {ws['last_30_scheduled']} scheduled sessions)", f"Total volume: {ws['total_volume_kg']:,.0f} kg · {ws['total_reps']:,} reps", f"Average session: {ws['avg_duration_min']:.0f} min · {ws['pr_count']} tracked personal records"],
            "Logged volume counts sets × reps × weight and excludes bodyweight-only exercises, so it is best read as a trend rather than an absolute measure of work.",
            "Add one small overload (a rep, a little load or a cleaner tempo) to your main lift next session; do not add volume to every muscle group at once.",
            base_conf, dq["level"], "positive" if ratio >= 80 else "neutral", route="#/app/workouts",
        ))

    # D. Athletic performance analysis
    at = act["totals"]
    ath = act["athletic"]
    endurance = act["endurance"]
    if not act["has_data"]:
        observations.append(_obs(
            "athletic", "athletic", "Athletic baseline is not available yet",
            "No steps or walking/running sessions are recorded in the last 30 days.",
            ["Steps logged: 0", f"Step goal: {targets['step_goal']:,}", "Tracked sessions: 0"],
            "Endurance, pace and cardiovascular trends require activity data.",
            "Log your current step count today and start a short tracked walk to establish a baseline.",
            0.95, "insufficient", "neutral", route="#/app/activity",
        ))
    else:
        observations.append(_obs(
            "athletic", "athletic", f"Endurance trend: {endurance['trend'].lower()}",
            f"You average {at['avg_daily_steps']:,} steps per day with {at['distance_km']:.1f} km covered across {at['active_days']} active days in the last 30 days.",
            [f"Step goal reached on {at['goal_days']} of 30 days ({at['goal_adherence_pct']}%)", f"Tracked sessions: {ath['session_count']} · {ath['session_distance_km']:.1f} km · avg pace {ath['avg_pace']} /km" if ath["session_count"] else "No GPS or manual walk/run sessions recorded", f"Current step streak: {at['current_step_streak']} day(s)"],
            endurance["detail"],
            "Keep one longer easy walk or run each week and avoid increasing weekly distance by more than about 10% at a time.",
            base_conf if ath["session_count"] else 0.62, "good" if (tracked_days >= 14 and ath["session_count"] >= 2) else "limited", "positive" if at["goal_adherence_pct"] >= 60 else "neutral", route="#/app/activity",
        ))

    # E. Goal progression
    fp = dash["fitness_progress"]
    weight = today_data["weight"]
    goal_data = [f"Primary goal: {dash['profile']['goal_label']}", f"Coaching index: {fp['overall']}/100 · {fp['label']} ({fp['signals_available']} active signal(s))"]
    if weight["current_kg"] and weight["target_kg"]:
        goal_data.append(f"Weight: {weight['current_kg']:.1f} kg → target {weight['target_kg']:.1f} kg")
        goal_data.append(f"7-day weight change: {weight['change_7d']:+.1f} kg" if weight["change_7d"] is not None else "7-day weight change: not enough weigh-ins")
    observations.append(_obs(
        "goal", "goal", f"Goal progression: {dash['profile']['goal_label']}",
        f"Your composite adherence index is {fp['overall']}/100 ({fp['label']}) across {fp['signals_available']} available signal(s).",
        goal_data,
        "The index blends calorie balance, protein sufficiency, daily movement, training consistency and body-weight direction. Missing signals are excluded rather than counted as zero.",
        "The weakest active signal is the highest-leverage place to focus next: " + (min([c for c in fp["components"] if c.get("score") is not None], key=lambda c: c["score"])["label"].lower() if fp["signals_available"] else "log meals and activity to activate the index") + ".",
        round(base_conf + 0.04, 2) if fp["signals_available"] >= 3 else 0.55, dq["level"], "positive" if fp["overall"] >= 62 else "neutral", route="#/app/analytics",
    ))

    # F. Weekly & monthly reports
    cal_week_days = [r for r in nut["series"] if date.fromisoformat(r["date"]) >= today - timedelta(days=today.weekday())]
    cal_logged = [r for r in cal_week_days if r["logged"]]
    week_avg_cal = round(sum(r["calories"] for r in cal_logged) / len(cal_logged)) if cal_logged else None
    week_act_steps = [r for r in act["series"] if date.fromisoformat(r["date"]) >= today - timedelta(days=today.weekday())]
    week_avg_steps = round(sum(r["steps"] for r in week_act_steps) / max(len(week_act_steps), 1))
    if not cal_logged and ws["week_planned"] == 0 and week_avg_steps == 0:
        observations.append(_obs("weekly_report", "weekly_report", "Weekly report is waiting for data", "There are no meals, sessions or steps logged in the current week yet.", ["Logged days this week: 0", "Workouts this week: 0"], "A weekly report needs at least a few days of inputs.", "Log your first full day and check back — the report updates automatically.", 0.9, "insufficient", "neutral", route="#/app/analytics"))
    else:
        observations.append(_obs(
            "weekly_report", "weekly_report", "This week at a glance",
            f"{ws['week_sessions']} of {ws['week_target']} planned sessions done; {len(cal_logged)} day(s) of meals logged; about {week_avg_steps:,} steps/day this week.",
            [f"Workout completion: {ws['week_sessions']}/{ws['week_target']} sessions", f"Calorie average: {week_avg_cal if week_avg_cal is not None else 'not logged'} kcal on logged days", f"Steps/day this week: {week_avg_steps:,} vs goal {targets['step_goal']:,}"],
            "The week is judged on repeatable basics: enough sessions, enough protein and consistent movement. One off day does not erase a good week.",
            "Choose one unfinished basic and schedule it in your calendar before the week ends.",
            base_conf, dq["level"], "positive" if ws["week_sessions"] >= ws["week_target"] and week_avg_steps >= targets["step_goal"] * 0.8 else "neutral", route="#/app/analytics",
        ))

    active_30 = at["active_days"]
    observations.append(_obs(
        "monthly_report", "monthly_report", "30-day performance review",
        f"In the last 30 days you trained {ws['last_30_completed']} time(s), covered {at['distance_km']:.1f} km and logged meals on {logged_days} day(s).",
        [f"Training consistency: {ws['monthly_consistency_pct']}%", f"Average steps: {at['avg_daily_steps']:,}/day · goal adherence {at['goal_adherence_pct']}%", f"Average intake on logged days: {round(sum(r['calories'] for r in nut['series'] if r['logged']) / logged_days) if logged_days else 0} kcal" if logged_days else "Nutrition: insufficient meal logs"],
        "Month-over-month direction matters more than isolated days. The indicators above separate training behaviour from nutrition and movement so one weak area does not hide progress elsewhere.",
        "Repeat the strongest habit and reduce the weakest one to a minimum viable version (one walk, one protein-rich meal, or one short session).",
        base_conf, dq["level"], "neutral", route="#/app/analytics",
    ))

    # G. Potential training imbalances
    freq = wk["muscle_frequency"]
    if len(freq) < 2:
        observations.append(_obs(
            "imbalance", "imbalance", "Training-balance analysis needs more sessions",
            "At least two muscle groups with completed strength work are needed to compare training distribution.",
            [f"Muscle groups trained in the last 30 days: {len(freq)}"],
            "A push/pull or upper/lower comparison is not meaningful with this little data.",
            "Complete two or three varied full-body sessions so the balance check has enough information to work with.",
            0.9, "insufficient", "neutral", route="#/app/workouts",
        ))
    else:
        sets_by_group = {f["group"].lower(): f["sets"] for f in freq}
        push = sum(sets_by_group.get(g, 0) for g in ("chest", "shoulders", "triceps"))
        pull = sum(sets_by_group.get(g, 0) for g in ("back", "biceps"))
        upper = sum(sets_by_group.get(g, 0) for g in ("chest", "back", "shoulders", "biceps", "triceps", "forearms", "neck"))
        lower = sum(sets_by_group.get(g, 0) for g in ("quadriceps", "quads", "hamstrings", "glutes", "calves"))
        core = sets_by_group.get("core", 0)
        total = max(sum(sets_by_group.values()), 1)
        flags = []
        if push and pull and (push / pull > 1.5 or pull / push > 1.5):
            flags.append("push volume is " + (f"{push / pull:.1f}× pull volume" if push > pull else f"behind pull volume ({push / pull:.1f}×)"))
        if upper and lower and (upper / lower > 1.6 or lower / upper > 1.6):
            flags.append("upper-body sets are " + (f"{upper / lower:.1f}× lower-body sets" if upper > lower else f"behind lower-body sets ({upper / lower:.1f}×)"))
        if core == 0:
            flags.append("no direct core sets are logged")
        if not flags and (not push or not pull):
            flags.append("push or pull groups are missing from the log")
        top = freq[0]
        top_share = round(top["sets"] / total * 100)
        if flags:
            title = "Training balance needs a small correction"
            analysis = "Distribution flags: " + "; ".join(flags) + ". These are volume observations from logged sets, not injury predictions."
            rec = "Rebalance over the next 1–2 weeks by adding 2–4 sets to the under-trained area rather than removing volume elsewhere."
            tone = "attention"
        else:
            title = "Training distribution looks balanced"
            analysis = "Push and pull volume, and upper and lower-body volume, sit within a reasonable ratio. No major distribution flag was triggered."
            rec = "Keep the current split and progress load or reps gradually."
            tone = "positive"
        observations.append(_obs(
            "imbalance", "imbalance", title,
            f"{top['group']} received the most volume ({top['sets']} sets, {top_share}% of logged sets) in the last 30 days across {len(freq)} trained groups.",
            [f"Push sets: {push} · Pull sets: {pull}", f"Upper-body sets: {upper} · Lower-body sets: {lower} · Core sets: {core}", "Muscle distribution: " + ", ".join(f"{f['group']} {f['sets']}" for f in freq[:5])],
            analysis, rec, 0.82 if len(freq) >= 4 else 0.64, "good" if len(freq) >= 4 else "limited", tone, route="#/app/anatomy",
        ))

    # H. Recommendations for improvement
    recs: list[tuple[str, str]] = []
    if logged_days and protein["target_g"] - protein["avg_g"] > protein["target_g"] * 0.1:
        recs.append((f"Close the protein gap (~{protein['target_g'] - protein['avg_g']:.0f} g/day)", "Add one palm-sized protein source to breakfast and one to lunch or dinner."))
    if at["avg_daily_steps"] < targets["step_goal"] * 0.8:
        recs.append((f"Add about {max(targets['step_goal'] - at['avg_daily_steps'], 500):,.0f} steps/day", "A 15-minute post-meal walk covers roughly 1,500–2,000 steps and supports recovery."))
    if ws["week_sessions"] < ws["week_target"]:
        recs.append((f"Complete {ws['week_target'] - ws['week_sessions']} more session(s) this week", "Put the next session on your calendar and use a 25-minute minimum version if time is tight."))
    if len(freq) >= 2 and push and pull and push / pull > 1.5:
        recs.append(("Add horizontal or vertical pulling", "2–4 extra sets of rows or pulldowns per week restores push/pull balance."))
    if today_data["nutrition"]["water_percent"] < 70 and (logged_days or at["active_days"]):
        recs.append(("Spread hydration across the day", f"Keep a bottle nearby and aim for about {targets['water_goal_ml']} ml by evening."))
    if not recs:
        recs.append(("Keep the basics boring and consistent", "Repeat this week's protein, step and training rhythm; progress one variable at a time."))
        recs.append(("Bank recovery", "Aim for a consistent sleep window and at least one easy day each week."))
    observations.append(_obs(
        "recommendation", "recommendation", "Your highest-leverage next moves",
        f"{len(recs)} practical action(s) stand out from your data this period.",
        [f"{i + 1}. {r[0]} — {r[1]}" for i, r in enumerate(recs[:3])],
        "Recommendations are ordered by expected impact on the goals already set in your profile, using only signals you have logged.",
        recs[0][1], min(base_conf + 0.02, 0.94), dq["level"], "positive", route="#/app/workouts",
    ))

    # I. Recovery observations
    rec = wk["recovery"]
    activity_rec = act["recovery"]
    recovering = [m for m in rec["muscles"] if m["status"] == "Needs rest"]
    recovery_data = [f"Recovery status: {rec['status']}", f"Muscle groups needing rest: {', '.join(m['muscle_group'] for m in recovering) if recovering else 'none'}", f"Rest days scheduled: {len(rec['rest_days_scheduled'])}"]
    if act["heart"]["resting_hr_available"]:
        recovery_data.append(f"Resting HR: {act['heart']['resting_hr_avg']} bpm" + (f" ({act['heart']['resting_hr_delta']:+.1f} vs earlier baseline)" if act["heart"]["resting_hr_delta"] is not None else ""))
    else:
        recovery_data.append("Resting heart rate: no device data")
    recovery_data.append("Sleep: not connected")
    if not rec["muscles"] and not act["has_data"]:
        observations.append(_obs("recovery", "recovery", "Recovery signals are not available yet", "No completed training or connected-device recovery data exists so far.", recovery_data, "Recovery status cannot be estimated without training history or heart-rate/sleep inputs.", "Complete your first workouts normally and add a sleep or heart-rate capable device when available.", 0.9, "insufficient", "neutral", route="#/app/workouts"))
    else:
        observations.append(_obs(
            "recovery", "recovery", "Recovery status: " + rec["status"].lower(),
            rec["observation"],
            recovery_data,
            activity_rec["observation"] + " Sleep tracking is a placeholder until a compatible device is connected; Meta-fit does not invent sleep hours.",
            "If any group still feels sore or performance dips, keep that session lighter or take the scheduled rest day." if recovering else "Keep one easy day in the next 48 hours and stay hydrated to protect the next quality session.",
            base_conf if rec["muscles"] else 0.58, dq["level"], "attention" if recovering or rec["status"] == "Low" else "positive", route="#/app/workouts",
        ))

    # J. Goal achievement prediction (guarded)
    weight_logs = list(db.scalars(select(WeightLog).where(WeightLog.user_id == user.id).order_by(WeightLog.date.asc())).all())
    observations.append(_weight_forecast(weight_logs, dash["today"]["weight"]["target_kg"], dash["profile"]["primary_goal"], today))

    # ---------- Brief ----------
    daily = observations[0]
    n = observations[1]
    w = observations[2]
    if not (nutrition_today["has_data"] or activity_today["has_data"] or workouts_today["has_data"]):
        headline = "Your intelligence baseline starts with today's first log."
        summary = "No meals, steps or workouts are logged yet, so Meta-fit is holding back analysis rather than guessing. Once you log a few inputs, this brief updates automatically."
    else:
        headline = f"You're {dash['fitness_progress']['label'].lower()} — {n['title'].lower()} and {w['title'].lower()}."
        summary = (
            f"Today: {round(nutrition_today['calories'])} kcal in, {activity_today['steps']:,} steps and "
            + (f"{workouts_today['completed']}/{workouts_today['planned']} workouts done. " if workouts_today["planned"] else "no workout scheduled. ")
            + f"Over 30 days your adherence index is {fp['overall']}/100. Priority: {observations[7]['recommendation'].split('—')[0].strip()}."
        )
    brief_conf = round(min(0.94, base_conf + (0.05 if fp["signals_available"] >= 4 else 0)), 2)
    status = provider_status()
    return {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "engine": "Meta-fit rules engine" + (f" + {status['label']}" if status["configured"] else ""),
        "provider": status,
        "data_quality": {
            "level": dq["level"],
            "label": {"good": "Strong data coverage", "limited": "Limited data", "insufficient": "Insufficient data"}[dq["level"]],
            "days_tracked": tracked_days,
            "note": dq["note"],
            "confidence": brief_conf,
            "confidence_label": _confidence_label(brief_conf),
        },
        "brief": {"headline": headline, "summary": summary, "confidence": brief_conf, "confidence_label": _confidence_label(brief_conf)},
        "metrics": {
            "index": fp["overall"],
            "index_label": fp["label"],
            "calorie_intake_avg": round(sum(r["calories"] for r in nut["series"] if r["logged"]) / logged_days) if logged_days else None,
            "calorie_target": targets["calorie_target"],
            "protein_avg_g": protein["avg_g"],
            "protein_target_g": protein["target_g"],
            "avg_steps": at["avg_daily_steps"],
            "step_goal": targets["step_goal"],
            "week_sessions": ws["week_sessions"],
            "week_target": ws["week_target"],
            "monthly_consistency_pct": ws["monthly_consistency_pct"],
            "endurance_trend": endurance["trend"],
            "overall_goal": dash["profile"]["goal_label"],
        },
        "observations": observations,
        "suggested_questions": SUGGESTED_QUESTIONS,
        "disclaimer": "Meta-fit provides fitness coaching observations, not medical diagnoses. Estimates are labelled and confidence reflects data coverage and match quality.",
    }


def _select_observations(message: str, observations: list[dict]) -> tuple[str, list[dict]]:
    text = message.lower()
    by_id = {o["id"]: o for o in observations}

    def has(*words: str) -> bool:
        return any(word in text for word in words)

    if has("protein"):
        return "protein", [by_id["nutrition"], by_id["goal"]]
    if has("muscle group", "muscle groups", "trained most", "muscle balance", "imbalance", "which muscle", "overtrain"):
        return "muscle_balance", [by_id["imbalance"], by_id["workout"]]
    if has("consisten", "routine", "how often", "adherence"):
        return "consistency", [by_id["workout"], by_id["weekly_report"]]
    if has("walking endurance", "endurance", "pace", "running", "walk", "steps", "vo2", "heart rate", "cardio", "distance"):
        return "endurance", [by_id["athletic"], by_id["recovery"]]
    if has("calorie target", "calories", "maintaining", "calorie", "intake", "diet", "eat"):
        return "calories", [by_id["nutrition"], by_id["goal"]]
    if has("tomorrow", "focus", "what should i", "next step", "recommend", "improve", "advice"):
        return "next_focus", [by_id["recommendation"], by_id["daily"], by_id["recovery"]]
    if has("recovery", "recover", "sore", "sleep", "rest", "fatigue", "tired"):
        return "recovery", [by_id["recovery"], by_id["workout"]]
    if has("predict", "forecast", "when will", "goal weight", "reach my goal", "achieve"):
        return "forecast", [by_id["prediction"], by_id["goal"]]
    if has("month", "monthly", "30 day", "30-day"):
        return "monthly", [by_id["monthly_report"], by_id["goal"]]
    if has("week", "weekly", "progress", "doing", "summary", "how am i", "overview", "report"):
        return "weekly_progress", [by_id["weekly_report"], by_id["daily"], by_id["goal"]]
    if has("goal", "target weight", "weight"):
        return "goal", [by_id["goal"], by_id["prediction"]]
    if has("today", "daily", "now"):
        return "daily", [by_id["daily"], by_id["recommendation"]]
    return "weekly_progress", [by_id["weekly_report"], by_id["recommendation"], by_id["goal"]]


def answer_question(db: Session, user: User, message: str, intelligence: dict | None = None) -> dict:
    data = intelligence or build_intelligence(db, user)
    intent, selected = _select_observations(message, data["observations"])
    primary = selected[0]
    supporting = []
    for obs in selected[1:]:
        for item in obs["supporting_data"][:2]:
            if item not in supporting:
                supporting.append(item)
    for item in primary["supporting_data"]:
        if item not in supporting:
            supporting.append(item)
    max_conf = max(o["confidence"] for o in selected if o["available"]) if any(o["available"] for o in selected) else 0.0
    if not primary["available"]:
        max_conf = 0.0
    quality = "insufficient" if max_conf == 0 else ("good" if max_conf >= 0.8 else "limited")
    follow_ups = {
        "protein": ["What should I eat to close the protein gap?", "Am I maintaining my calorie target?", "What should I focus on tomorrow?"],
        "muscle_balance": ["How consistent is my workout routine?", "What should I focus on tomorrow?", "How is my fitness progress this week?"],
        "consistency": ["Which muscle groups have I trained most frequently?", "What should I focus on tomorrow?", "How is my recovery?"],
        "endurance": ["How is my fitness progress this week?", "What should I focus on tomorrow?", "Am I maintaining my calorie target?"],
        "calories": ["Am I consuming enough protein?", "How is my fitness progress this week?", "What should I focus on tomorrow?"],
        "next_focus": ["How is my fitness progress this week?", "Am I consuming enough protein?", "How consistent is my workout routine?"],
        "recovery": ["What should I focus on tomorrow?", "How consistent is my workout routine?", "Which muscle groups have I trained most frequently?"],
        "forecast": ["How is my fitness progress this week?", "Am I maintaining my calorie target?", "What should I focus on tomorrow?"],
        "goal": ["How is my fitness progress this week?", "What should I focus on tomorrow?", "Am I consuming enough protein?"],
        "weekly_progress": ["Am I consuming enough protein?", "How consistent is my workout routine?", "What should I focus on tomorrow?"],
        "monthly": ["How is my fitness progress this week?", "Which muscle groups have I trained most frequently?", "What should I focus on tomorrow?"],
        "daily": ["Am I maintaining my calorie target?", "What should I focus on tomorrow?", "How consistent is my workout routine?"],
    }.get(intent, SUGGESTED_QUESTIONS[:3])
    return {
        "question": message.strip(),
        "intent": intent,
        "intent_label": {
            "protein": "Protein sufficiency", "muscle_balance": "Training balance", "consistency": "Training consistency",
            "endurance": "Endurance & activity", "calories": "Calorie target", "next_focus": "Next-day priorities",
            "recovery": "Recovery", "forecast": "Goal forecast", "goal": "Goal progression", "weekly_progress": "Weekly progress",
            "monthly": "Monthly review", "daily": "Daily snapshot",
        }.get(intent, "Fitness intelligence"),
        "primary": primary,
        "analysis": primary["analysis"],
        "recommendation": primary["recommendation"],
        "supporting_data": supporting[:6],
        "confidence": max_conf,
        "confidence_label": _confidence_label(max_conf) if max_conf else "Not available",
        "data_quality": quality,
        "sources": [o["category_label"] for o in selected],
        "engine": data["engine"],
        "llm_refined": False,
        "follow_ups": follow_ups,
        "disclaimer": "Structured coaching observation from your logged data — not a medical diagnosis.",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
    }


def llm_refinement_prompt(answer: dict) -> str:
    return (
        "Rewrite the ANALYSIS and RECOMMENDATION of this fitness coaching answer in clear, calm, professional language. "
        "Use ONLY the facts provided; do not add numbers, diagnoses, supplements or promises. Keep each section under 60 words. "
        "Return strict JSON with keys analysis and recommendation only.\n\n"
        f"Title: {answer['primary']['title']}\nObservation: {answer['primary']['observation']}\n"
        f"Supporting data: {'; '.join(answer['supporting_data'])}\nAnalysis: {answer['analysis']}\nRecommendation: {answer['recommendation']}"
    )
