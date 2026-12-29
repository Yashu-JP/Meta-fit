from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.activity.models import ActivityDay, ActivitySession
from app.profiles.service import get_or_create_profile
from app.users.models import User

WALK_STRIDE_KM = 0.000762
STEP_KCAL = 0.04


def parse_day(value: str | date | None) -> date:
    if isinstance(value, date):
        return value
    if not value:
        return date.today()
    return datetime.strptime(value, "%Y-%m-%d").date()


def get_or_create_day(db: Session, user: User, day: date) -> ActivityDay:
    profile = get_or_create_profile(db, user)
    row = db.scalar(select(ActivityDay).where(ActivityDay.user_id == user.id, ActivityDay.date == day))
    if not row:
        row = ActivityDay(user_id=user.id, date=day, step_goal=profile.step_goal or 8000, source="manual")
        db.add(row)
        db.flush()
    elif row.step_goal != (profile.step_goal or 8000):
        row.step_goal = profile.step_goal or 8000
    return row


def serialize_day(row: ActivityDay | None, step_goal: int, day: date | None = None) -> dict:
    day = day or (row.date if row else date.today())
    goal = (row.step_goal if row and row.step_goal else step_goal) or 8000
    steps = row.steps if row else 0
    distance = round(row.distance_km, 2) if row else 0.0
    active = row.active_minutes if row else 0
    calories = round(row.calories_burned) if row else 0
    return {
        "date": day.isoformat(),
        "steps": steps,
        "step_goal": goal,
        "remaining_steps": max(goal - steps, 0),
        "step_percent": round(min(steps / goal * 100, 999), 1) if goal else 0,
        "distance_km": distance,
        "calories_burned": calories,
        "active_minutes": active,
        "walking_minutes": row.walking_minutes if row else 0,
        "resting_hr": row.resting_hr if row else None,
        "exercise_hr": row.exercise_hr if row else None,
        "vo2max": row.vo2max if row else None,
        "sedentary_minutes": row.sedentary_minutes if row else 0,
        "source": row.source if row else "none",
        "has_data": bool(row and (row.steps > 0 or row.distance_km > 0 or row.active_minutes > 0 or row.calories_burned > 0)),
    }


def serialize_session(session: ActivitySession) -> dict:
    duration_min = round(session.duration_sec / 60, 1)
    return {
        "id": session.id,
        "mode": session.mode,
        "mode_label": "Running" if session.mode == "running" else "Walking",
        "date": session.started_at.date().isoformat(),
        "started_at": session.started_at.isoformat(),
        "ended_at": session.ended_at.isoformat(),
        "duration_sec": session.duration_sec,
        "duration_min": duration_min,
        "distance_km": round(session.distance_km, 3),
        "avg_speed_kmh": round(session.avg_speed_kmh, 2),
        "max_speed_kmh": round(session.max_speed_kmh, 2) if session.max_speed_kmh else 0,
        "avg_pace_sec_km": round(session.avg_pace_sec_km),
        "steps": session.steps,
        "stride_length_m": round(session.stride_length_m, 2) if session.stride_length_m else 0,
        "elevation_gain_m": round(session.elevation_gain_m, 1) if session.elevation_gain_m else 0,
        "calories": round(session.calories),
        "route": session.route or [],
        "avg_hr": session.avg_hr,
        "max_hr": session.max_hr,
        "source": session.source,
        "created_at": session.created_at.isoformat() if session.created_at else None,
    }


def _recalculate_manual_day(day: ActivityDay, steps: int, distance_km: float | None, walking_minutes: int | None, active_minutes: int | None) -> None:
    day.steps = max(int(steps), 0)
    day.distance_km = round(float(distance_km) if distance_km is not None else day.steps * WALK_STRIDE_KM, 3)
    day.walking_minutes = int(walking_minutes) if walking_minutes is not None else round(day.steps / 105)
    day.active_minutes = int(active_minutes) if active_minutes is not None else max(day.walking_minutes, 0)
    step_calories = round(day.steps * STEP_KCAL)
    day.calories_burned = max(day.calories_burned, step_calories)


def log_steps(db: Session, user: User, day: date, payload: dict) -> ActivityDay:
    row = get_or_create_day(db, user, day)
    mode = payload.get("mode") or "set"
    steps = int(payload.get("steps") or 0)
    if mode == "add":
        _recalculate_manual_day(
            row,
            row.steps + steps,
            (row.distance_km + float(payload["distance_km"])) if payload.get("distance_km") is not None else None,
            (row.walking_minutes + int(payload["walking_minutes"])) if payload.get("walking_minutes") is not None else None,
            (row.active_minutes + int(payload["active_minutes"])) if payload.get("active_minutes") is not None else None,
        )
    else:
        _recalculate_manual_day(
            row,
            steps,
            payload.get("distance_km"),
            payload.get("walking_minutes"),
            payload.get("active_minutes"),
        )
    row.source = "manual"
    db.commit()
    db.refresh(row)
    return row


def _sessions_in_range(db: Session, user_id: int, start: date, end: date) -> list[ActivitySession]:
    start_dt = datetime.combine(start, datetime.min.time())
    end_dt = datetime.combine(end + timedelta(days=1), datetime.min.time())
    return list(
        db.scalars(
            select(ActivitySession)
            .where(ActivitySession.user_id == user_id, ActivitySession.started_at >= start_dt, ActivitySession.started_at < end_dt)
            .order_by(ActivitySession.started_at.desc())
        ).all()
    )


def _days_in_range(db: Session, user_id: int, start: date, end: date) -> list[ActivityDay]:
    return list(
        db.scalars(
            select(ActivityDay).where(ActivityDay.user_id == user_id, ActivityDay.date >= start, ActivityDay.date <= end).order_by(ActivityDay.date.asc())
        ).all()
    )


def create_session(db: Session, user: User, payload: dict) -> ActivitySession:
    profile = get_or_create_profile(db, user)
    started_at: datetime = payload["started_at"]
    ended_at: datetime = payload["ended_at"]
    if started_at.tzinfo is not None:
        started_at = started_at.astimezone().replace(tzinfo=None)
    if ended_at.tzinfo is not None:
        ended_at = ended_at.astimezone().replace(tzinfo=None)
    if ended_at <= started_at:
        ended_at = started_at + timedelta(seconds=max(int(payload.get("duration_sec") or 1), 1))

    duration_sec = max(int(payload.get("duration_sec") or round((ended_at - started_at).total_seconds())), 1)
    distance_km = max(float(payload.get("distance_km") or 0), 0.0)
    mode = payload.get("mode") or "walking"
    avg_speed = round(distance_km / (duration_sec / 3600), 2) if distance_km and duration_sec else 0.0
    avg_pace = round(duration_sec / distance_km) if distance_km > 0 else 0
    steps = max(int(payload.get("steps") or 0), 0)
    stride_length = round(distance_km * 1000 / steps, 2) if steps > 0 and distance_km > 0 else 0.0
    weight = profile.current_weight_kg or 70.0
    if payload.get("calories") is not None:
        calories = float(payload["calories"])
    else:
        factor = 1.0 if mode == "running" else 0.75
        calories = round(distance_km * weight * factor, 1)
    route = payload.get("route") or []

    session = ActivitySession(
        user_id=user.id,
        mode=mode,
        started_at=started_at,
        ended_at=ended_at,
        duration_sec=duration_sec,
        distance_km=round(distance_km, 3),
        avg_speed_kmh=avg_speed,
        max_speed_kmh=round(float(payload.get("max_speed_kmh") or avg_speed), 2),
        avg_pace_sec_km=avg_pace,
        steps=steps,
        stride_length_m=stride_length,
        elevation_gain_m=round(float(payload.get("elevation_gain_m") or 0), 1),
        calories=calories,
        route=route,
        avg_hr=payload.get("avg_hr"),
        max_hr=payload.get("max_hr"),
        source=payload.get("source") or "gps",
    )
    db.add(session)
    db.flush()

    day = get_or_create_day(db, user, started_at.date())
    day.steps += steps
    day.distance_km = round(day.distance_km + distance_km, 3)
    day.active_minutes += round(duration_sec / 60)
    if mode == "walking":
        day.walking_minutes += round(duration_sec / 60)
    day.calories_burned = round(day.calories_burned + calories, 1)
    if day.source in ("manual", "none") or not day.source:
        day.source = "device"
    db.commit()
    db.refresh(session)
    return session


def delete_session(db: Session, session: ActivitySession) -> None:
    day = db.scalar(select(ActivityDay).where(ActivityDay.user_id == session.user_id, ActivityDay.date == session.started_at.date()))
    if day:
        day.steps = max(day.steps - session.steps, 0)
        day.distance_km = round(max(day.distance_km - session.distance_km, 0), 3)
        day.active_minutes = max(day.active_minutes - round(session.duration_sec / 60), 0)
        if session.mode == "walking":
            day.walking_minutes = max(day.walking_minutes - round(session.duration_sec / 60), 0)
        day.calories_burned = round(max(day.calories_burned - session.calories, 0), 1)
    db.delete(session)
    db.commit()


def _pace_display(seconds: float) -> str:
    if not seconds:
        return "—"
    return f"{int(seconds // 60)}:{int(seconds % 60):02d}"


def _percent_change(current: float, previous: float) -> float | None:
    if previous in (0, None) or current is None:
        return None
    return round((current - previous) / previous * 100, 1)


def activity_summary(db: Session, user: User, day: date) -> dict:
    profile = get_or_create_profile(db, user)
    step_goal = profile.step_goal or 8000
    row = db.scalar(select(ActivityDay).where(ActivityDay.user_id == user.id, ActivityDay.date == day))
    result = serialize_day(row, step_goal, day)
    week_start = day - timedelta(days=day.weekday())
    week_days = _days_in_range(db, user.id, week_start, week_start + timedelta(days=6))
    result["week"] = {
        "steps": sum(d.steps for d in week_days),
        "distance_km": round(sum(d.distance_km for d in week_days), 2),
        "active_minutes": sum(d.active_minutes for d in week_days),
        "calories_burned": round(sum(d.calories_burned for d in week_days)),
    }
    return result


def activity_analytics(db: Session, user: User, days: int = 30) -> dict:
    profile = get_or_create_profile(db, user)
    step_goal = profile.step_goal or 8000
    days = max(7, min(days, 180))
    today = date.today()
    start = today - timedelta(days=days - 1)
    day_rows = _days_in_range(db, user.id, start, today)
    sessions = _sessions_in_range(db, user.id, start, today)
    sessions_asc = sorted(sessions, key=lambda s: s.started_at)

    # Full daily series including zero days keeps the chart axis honest; `has_data` flags empty accounts.
    by_date = {d.date: d for d in day_rows}
    series = []
    for offset in range(days):
        d = start + timedelta(days=offset)
        row = by_date.get(d)
        item = serialize_day(row, step_goal, d)
        series.append({
            "date": item["date"],
            "label": d.strftime("%d %b"),
            "short_label": d.strftime("%a"),
            "steps": item["steps"],
            "distance_km": item["distance_km"],
            "walking_minutes": item["walking_minutes"],
            "active_minutes": item["active_minutes"],
            "calories_burned": item["calories_burned"],
            "resting_hr": item["resting_hr"],
            "exercise_hr": item["exercise_hr"],
            "sedentary_minutes": item["sedentary_minutes"],
            "step_goal": step_goal,
        })

    # Weekly aggregation for the last 8 calendar weeks.
    week_start = today - timedelta(days=today.weekday())
    weekly = []
    all_day_rows = _days_in_range(db, user.id, week_start - timedelta(weeks=7), today)
    all_sessions = _sessions_in_range(db, user.id, week_start - timedelta(weeks=7), today)
    for offset in range(7, -1, -1):
        ws = week_start - timedelta(weeks=offset)
        we = ws + timedelta(days=6)
        w_days = [d for d in all_day_rows if ws <= d.date <= we]
        w_sessions = [s for s in all_sessions if ws <= s.started_at.date() <= we]
        walk_sessions = [s for s in w_sessions if s.mode == "walking"]
        run_sessions = [s for s in w_sessions if s.mode == "running"]
        duration_min = round(sum(s.duration_sec for s in w_sessions) / 60)
        load = round(sum((s.duration_sec / 60) * (1.8 if s.mode == "running" else 1.0) for s in w_sessions) + sum(d.steps for d in w_days) / 1000 * 2)
        weekly.append({
            "week_start": ws.isoformat(),
            "label": ws.strftime("%d %b"),
            "steps": sum(d.steps for d in w_days),
            "distance_km": round(sum(d.distance_km for d in w_days), 2),
            "walking_km": round(sum(s.distance_km for s in walk_sessions), 2),
            "running_km": round(sum(s.distance_km for s in run_sessions), 2),
            "active_minutes": sum(d.active_minutes for d in w_days),
            "calories_burned": round(sum(d.calories_burned for d in w_days)),
            "sessions": len(w_sessions),
            "load": load,
            "avg_resting_hr": round(sum(d.resting_hr for d in w_days if d.resting_hr), 1) if any(d.resting_hr for d in w_days) else None,
            "avg_pace_sec_km": round(sum(s.avg_pace_sec_km for s in w_sessions if s.avg_pace_sec_km) / max(len([s for s in w_sessions if s.avg_pace_sec_km]), 1)) if any(s.avg_pace_sec_km for s in w_sessions) else None,
        })

    active_days = [d for d in day_rows if d.steps > 0 or d.active_minutes > 0]
    total_steps = sum(d.steps for d in day_rows)
    total_distance = round(sum(d.distance_km for d in day_rows), 2)
    total_active = sum(d.active_minutes for d in day_rows)
    total_calories = round(sum(d.calories_burned for d in day_rows))

    # Session-level athletic metrics
    distances = [s.distance_km for s in sessions if s.distance_km > 0]
    avg_speed = round(sum(s.avg_speed_kmh for s in sessions if s.avg_speed_kmh) / max(len([s for s in sessions if s.avg_speed_kmh]), 1), 2) if any(s.avg_speed_kmh for s in sessions) else 0
    max_speed = round(max((s.max_speed_kmh for s in sessions), default=0), 2)
    paced = [s for s in sessions if s.avg_pace_sec_km > 0]
    avg_pace = round(sum(s.avg_pace_sec_km for s in paced) / len(paced)) if paced else 0
    best_pace_session = min(paced, key=lambda s: s.avg_pace_sec_km) if paced else None
    total_steps_sessions = sum(s.steps for s in sessions)
    total_dist_sessions = sum(s.distance_km for s in sessions)
    total_session_sec = sum(s.duration_sec for s in sessions)
    steps_per_minute = round(total_steps_sessions / (total_session_sec / 60), 1) if total_session_sec and total_steps_sessions else 0
    stride_length = round(total_dist_sessions * 1000 / total_steps_sessions, 2) if total_steps_sessions and total_dist_sessions else 0
    elevation = round(sum(s.elevation_gain_m for s in sessions), 1)
    walking_sec = sum(s.duration_sec for s in sessions if s.mode == "walking")
    running_sec = sum(s.duration_sec for s in sessions if s.mode == "running")
    rest_sec = 0  # Pauses are not persisted; shown as "Not tracked" rather than invented.
    weekly_distance = round(sum(d.distance_km for d in day_rows if d.date >= week_start), 2)
    month_start = today.replace(day=1)
    monthly_distance = round(sum(d.distance_km for d in day_rows if d.date >= month_start), 2)

    # Walk vs run comparison
    def mode_stats(mode: str) -> dict:
        items = [s for s in sessions if s.mode == mode]
        if not items:
            return {"sessions": 0, "distance_km": 0, "avg_distance_km": 0, "avg_speed_kmh": 0, "avg_pace_sec_km": 0, "duration_min": 0}
        paced_items = [s for s in items if s.avg_pace_sec_km > 0]
        return {
            "sessions": len(items),
            "distance_km": round(sum(s.distance_km for s in items), 2),
            "avg_distance_km": round(sum(s.distance_km for s in items) / len(items), 2),
            "avg_speed_kmh": round(sum(s.avg_speed_kmh for s in items) / len(items), 2),
            "avg_pace_sec_km": round(sum(s.avg_pace_sec_km for s in paced_items) / len(paced_items)) if paced_items else 0,
            "avg_pace": _pace_display(sum(s.avg_pace_sec_km for s in paced_items) / len(paced_items)) if paced_items else "—",
            "duration_min": round(sum(s.duration_sec for s in items) / 60),
        }

    walk = mode_stats("walking")
    run = mode_stats("running")

    # Endurance trend: compare most recent 2 weeks with prior 2 weeks where sessions exist.
    recent_end = today
    recent_start = today - timedelta(days=13)
    prior_end = recent_start - timedelta(days=1)
    prior_start = prior_end - timedelta(days=13)

    def window_speed(ws: date, we: date) -> tuple[float | None, int]:
        items = [s for s in sessions_asc if ws <= s.started_at.date() <= we and s.avg_speed_kmh > 0]
        return (round(sum(s.avg_speed_kmh for s in items) / len(items), 2) if items else None, len(items))

    recent_speed, recent_n = window_speed(recent_start, recent_end)
    prior_speed, prior_n = window_speed(prior_start, prior_end)
    endurance_change = _percent_change(recent_speed, prior_speed) if recent_speed and prior_speed else None
    if recent_speed is None or recent_n < 2 or prior_n < 2 or endurance_change is None:
        endurance_trend = "Building baseline"
        endurance_detail = "Log at least two GPS or manual sessions in consecutive fortnights to establish an endurance trend."
        endurance_confidence = "Low"
    elif endurance_change > 3:
        endurance_trend = "Improving"
        endurance_detail = f"Average moving speed rose {endurance_change:.1f}% versus the previous two weeks across {recent_n} recent sessions."
        endurance_confidence = "Moderate" if recent_n + prior_n < 6 else "High"
    elif endurance_change < -3:
        endurance_trend = "Easing"
        endurance_detail = f"Average moving speed eased {abs(endurance_change):.1f}% versus the previous two weeks. This can reflect intentional easy sessions or extra fatigue."
        endurance_confidence = "Moderate" if recent_n + prior_n < 6 else "High"
    else:
        endurance_trend = "Steady"
        endurance_detail = f"Average moving speed is within 3% of the previous two-week window ({recent_speed:.1f} km/h)."
        endurance_confidence = "Moderate" if recent_n + prior_n < 6 else "High"

    # Heart-rate fields are device-dependent and never invented.
    resting_values = [d.resting_hr for d in day_rows if d.resting_hr]
    exercise_values = [d.exercise_hr for d in day_rows if d.exercise_hr]
    baseline_rows = [d.resting_hr for d in all_day_rows if d.resting_hr and d.date < recent_start]
    avg_resting = round(sum(resting_values) / len(resting_values), 1) if resting_values else None
    avg_exercise = round(sum(exercise_values) / len(exercise_values), 1) if exercise_values else None
    baseline_rhr = round(sum(baseline_rows) / len(baseline_rows), 1) if baseline_rows else None
    rhr_delta = round(avg_resting - baseline_rhr, 1) if avg_resting and baseline_rhr else None
    vo2_rows = [d for d in day_rows if d.vo2max]
    latest_vo2 = vo2_rows[-1] if vo2_rows else None

    # Training load & recovery observations
    load_values = [w["load"] for w in weekly if w["load"] > 0]
    acute = round(sum(w["load"] for w in weekly[-1:]), 0)
    chronic = round(sum(w["load"] for w in weekly[-4:]) / max(len(load_values[-4:]), 1), 0) if load_values else 0
    load_ratio = round(acute / chronic, 2) if chronic else None
    if load_ratio is None:
        load_status, load_detail = "Building baseline", "Complete a few sessions to establish a training-load baseline."
    elif load_ratio > 1.5:
        load_status, load_detail = "Spike detected", f"This week's load is {load_ratio:.1f}× your four-week average. Consider an easier day and prioritise recovery."
    elif load_ratio < 0.7:
        load_status, load_detail = "Deload / detraining window", f"This week's load is {load_ratio:.1f}× your four-week average — appropriate after a hard block, but rebuild gradually."
    else:
        load_status, load_detail = "Balanced", f"This week's load is {load_ratio:.1f}× your four-week average, within a commonly used 0.8–1.3 maintenance band."

    avg_sedentary = round(sum(d.sedentary_minutes for d in day_rows if d.sedentary_minutes) / max(len([d for d in day_rows if d.sedentary_minutes]), 1)) if any(d.sedentary_minutes for d in day_rows) else 0
    high_sedentary_days = sum(1 for d in day_rows if d.sedentary_minutes >= 480)

    # Streak (today backwards while step goal is met)
    step_dates = {d.date: d.steps for d in day_rows}
    streak = 0
    cursor = today
    while step_dates.get(cursor, 0) >= step_goal:
        streak += 1
        cursor -= timedelta(days=1)

    days_with_data = len(active_days)
    goal_days = sum(1 for d in day_rows if d.steps >= step_goal)
    consistency_pct = round(goal_days / days * 100) if days else 0

    personal_bests = []
    if sessions:
        longest = max(sessions, key=lambda s: s.distance_km)
        personal_bests.append({"label": "Longest distance", "value": f"{longest.distance_km:.2f} km", "detail": f"{'Running' if longest.mode == 'running' else 'Walking'} · {longest.started_at.strftime('%d %b')}", "date": longest.started_at.date().isoformat()})
        fastest = max(sessions, key=lambda s: s.avg_speed_kmh)
        personal_bests.append({"label": "Fastest average speed", "value": f"{fastest.avg_speed_kmh:.1f} km/h", "detail": f"{'Running' if fastest.mode == 'running' else 'Walking'} · {fastest.started_at.strftime('%d %b')}", "date": fastest.started_at.date().isoformat()})
        if best_pace_session:
            personal_bests.append({"label": "Best average pace", "value": f"{_pace_display(best_pace_session.avg_pace_sec_km)} /km", "detail": f"{'Running' if best_pace_session.mode == 'running' else 'Walking'} · {best_pace_session.started_at.strftime('%d %b')}", "date": best_pace_session.started_at.date().isoformat()})
        longest_time = max(sessions, key=lambda s: s.duration_sec)
        personal_bests.append({"label": "Longest active session", "value": f"{round(longest_time.duration_sec / 60)} min", "detail": f"{'Running' if longest_time.mode == 'running' else 'Walking'} · {longest_time.started_at.strftime('%d %b')}", "date": longest_time.started_at.date().isoformat()})
    if active_days:
        best_day = max(active_days, key=lambda d: d.steps)
        personal_bests.append({"label": "Most steps in a day", "value": f"{best_day.steps:,}", "detail": best_day.date.strftime("%d %b"), "date": best_day.date.isoformat()})

    # Monthly grouping for reports
    monthly_map: dict[str, dict] = {}
    for item in series:
        key = item["date"][:7]
        bucket = monthly_map.setdefault(key, {"key": key, "label": date.fromisoformat(item["date"]).strftime("%b %Y"), "steps": 0, "distance_km": 0, "active_minutes": 0, "days": 0})
        bucket["steps"] += item["steps"]
        bucket["distance_km"] = round(bucket["distance_km"] + item["distance_km"], 2)
        bucket["active_minutes"] += item["active_minutes"]
        bucket["days"] += 1

    previous_series = series[: max(len(series) // 2, 1)]
    recent_series = series[max(len(series) // 2, 1):]
    prev_avg_steps = round(sum(x["steps"] for x in previous_series) / len(previous_series)) if previous_series else 0
    recent_avg_steps = round(sum(x["steps"] for x in recent_series) / len(recent_series)) if recent_series else 0

    return {
        "range_days": days,
        "has_data": bool(days_with_data or sessions),
        "has_sessions": bool(sessions),
        "today": serialize_day(by_date.get(today), step_goal, today),
        "totals": {
            "steps": total_steps,
            "avg_daily_steps": round(total_steps / days) if days else 0,
            "distance_km": total_distance,
            "active_minutes": total_active,
            "calories_burned": total_calories,
            "active_days": days_with_data,
            "goal_days": goal_days,
            "goal_adherence_pct": consistency_pct,
            "current_step_streak": streak,
            "avg_sedentary_minutes": avg_sedentary,
            "high_sedentary_days": high_sedentary_days,
        },
        "athletic": {
            "avg_speed_kmh": avg_speed,
            "max_speed_kmh": max_speed,
            "avg_pace_sec_km": avg_pace,
            "avg_pace": _pace_display(avg_pace),
            "current_pace_sec_km": None,
            "steps_per_minute": steps_per_minute,
            "stride_length_m": stride_length,
            "elevation_gain_m": elevation,
            "walking_minutes": round(walking_sec / 60),
            "running_minutes": round(running_sec / 60),
            "active_time_minutes": round(total_session_sec / 60),
            "rest_time_minutes": None,
            "weekly_distance_km": weekly_distance,
            "monthly_distance_km": monthly_distance,
            "session_count": len(sessions),
            "session_distance_km": round(total_dist_sessions, 2),
        },
        "heart": {
            "resting_hr_avg": avg_resting,
            "resting_hr_baseline": baseline_rhr,
            "resting_hr_delta": rhr_delta,
            "exercise_hr_avg": avg_exercise,
            "latest_resting_hr": day_rows[-1].resting_hr if any(d.resting_hr for d in day_rows) and day_rows[-1].resting_hr else next((d.resting_hr for d in reversed(day_rows) if d.resting_hr), None),
            "resting_hr_available": bool(resting_values),
            "exercise_hr_available": bool(exercise_values),
            "source_note": "Heart-rate fields populate only from connected devices or verified imports; they are never estimated by Meta-fit.",
        },
        "vo2max": {
            "available": bool(latest_vo2),
            "value": round(latest_vo2.vo2max, 1) if latest_vo2 else None,
            "date": latest_vo2.date.isoformat() if latest_vo2 else None,
            "note": "Device-derived estimate" if latest_vo2 else "No valid device-derived VO₂ max estimate is available. Meta-fit does not infer VO₂ max from GPS alone.",
        },
        "endurance": {
            "trend": endurance_trend,
            "detail": endurance_detail,
            "confidence": endurance_confidence,
            "recent_avg_speed_kmh": recent_speed,
            "previous_avg_speed_kmh": prior_speed,
            "change_pct": endurance_change,
        },
        "walk_vs_run": {"walking": walk, "running": run},
        "training_load": {"acute": acute, "chronic_weekly_avg": chronic, "ratio": load_ratio, "status": load_status, "detail": load_detail, "weekly": [{"label": w["label"], "load": w["load"]} for w in weekly]},
        "recovery": {
            "status": "Device data required" if not (resting_values or exercise_values) else ("Watch recovery" if rhr_delta and rhr_delta >= 5 else "Stable"),
            "observation": (
                f"Average resting heart rate is {rhr_delta:+.1f} bpm versus your earlier baseline; pair this with sleep and soreness before hard sessions."
                if rhr_delta is not None
                else "Connect a heart-rate capable device to add recovery signals. Training load and step consistency remain available without one."
            ),
            "resting_hr_delta": rhr_delta,
            "sedentary_observation": (
                f"You averaged {avg_sedentary} sedentary minutes per tracked day, with {high_sedentary_days} day(s) at or above 8 hours. A 3-minute walk each hour can break up sitting time."
                if avg_sedentary
                else "Sedentary time will appear here when device or manual activity data is available."
            ),
        },
        "walk_vs_run_note": "Pace is shown as minutes per kilometre. Rest time between intervals is not tracked by GPS sessions.",
        "pb_list": personal_bests,
        "series": series,
        "weekly": weekly,
        "monthly": list(monthly_map.values()),
        "sessions": [serialize_session(s) for s in sessions[:30]],
        "step_change_pct": _percent_change(recent_avg_steps, prev_avg_steps),
        "sample_preview": bool(user.is_demo),
    }
