from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from statistics import mean

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.profiles.service import get_or_create_profile
from app.users.models import User
from app.workouts.models import Workout, WorkoutExercise

MUSCLE_GROUP_TO_ANATOMY = {
    "chest": ["pec_major", "pec_minor", "serratus_anterior"],
    "pectoralis major": ["pec_major", "pec_minor"],
    "back": ["lats", "rhomboids", "trapezius"],
    "middle back": ["rhomboids", "trapezius"],
    "upper back": ["trapezius", "rhomboids"],
    "lats": ["lats"],
    "latissimus dorsi": ["lats"],
    "rhomboids": ["rhomboids"],
    "traps": ["trapezius"],
    "trapezius": ["trapezius"],
    "shoulders": ["ant_deltoid", "lat_deltoid", "post_deltoid"],
    "deltoids": ["ant_deltoid", "lat_deltoid", "post_deltoid"],
    "rear delts": ["post_deltoid"],
    "biceps": ["biceps"],
    "biceps brachii": ["biceps"],
    "triceps": ["triceps"],
    "triceps brachii": ["triceps"],
    "forearms": ["forearms"],
    "core": ["rectus_abdominis", "obliques", "transverse_abdominis"],
    "abs": ["rectus_abdominis"],
    "obliques": ["obliques"],
    "quadriceps": ["quads"],
    "quads": ["quads"],
    "hamstrings": ["hamstrings"],
    "glutes": ["glute_max", "glute_med", "glute_min"],
    "gluteus maximus": ["glute_max"],
    "gluteus medius": ["glute_med", "glute_min"],
    "calves": ["gastrocnemius", "soleus"],
    "gastrocnemius": ["gastrocnemius"],
    "soleus": ["soleus"],
    "neck": ["neck"],
    "posterior chain": ["glute_max", "hamstrings", "lats"],
    "full body": ["glute_max", "quads", "pec_major", "lats", "ant_deltoid", "rectus_abdominis"],
    "cardio": ["quads", "gastrocnemius", "soleus", "hamstrings"],
    "mobility": ["hamstrings", "glute_med", "obliques"],
}


def resolve_anatomy_ids(group: str) -> list[str]:
    key = (group or "").strip().lower()
    if key in MUSCLE_GROUP_TO_ANATOMY:
        return list(MUSCLE_GROUP_TO_ANATOMY[key])
    hits: list[str] = []
    keyword_map = [
        ("pec", "pec_major"), ("chest", "pec_major"), ("serratus", "serratus_anterior"),
        ("latissimus", "lats"), ("lat ", "lats"), ("lats", "lats"), ("rhomboid", "rhomboids"),
        ("trap", "trapezius"), ("rear delt", "post_deltoid"), ("lateral delt", "lat_deltoid"),
        ("anterior", "ant_deltoid"), ("delt", "ant_deltoid"), ("shoulder", "lat_deltoid"),
        ("bicep", "biceps"), ("tricep", "triceps"), ("forearm", "forearms"), ("wrist", "forearms"), ("grip", "forearms"),
        ("rectus", "rectus_abdominis"), ("abdom", "rectus_abdominis"), ("oblique", "obliques"),
        ("deep core", "transverse_abdominis"), ("core", "rectus_abdominis"),
        ("quad", "quads"), ("hamstring", "hamstrings"), ("adductor", "adductors"),
        ("gluteus max", "glute_max"), ("gluteus med", "glute_med"), ("glute", "glute_max"),
        ("gastroc", "gastrocnemius"), ("soleus", "soleus"), ("calf", "gastrocnemius"), ("calves", "gastrocnemius"),
        ("ankle", "tibialis"), ("tibial", "tibialis"), ("neck", "neck"),
        ("aerobic", "quads"), ("cardio", "gastrocnemius"), ("posterior", "hamstrings"),
        ("spinal", "obliques"), ("hip", "glute_med"), ("full body", "pec_major"),
    ]
    for needle, aid in keyword_map:
        if needle in key and aid not in hits:
            hits.append(aid)
    return hits


def parse_date(value: str | date | None, fallback: date | None = None) -> date:
    if isinstance(value, date):
        return value
    if not value:
        return fallback or date.today()
    return datetime.strptime(value, "%Y-%m-%d").date()


def effective_status(workout: Workout, today: date | None = None) -> str:
    today = today or date.today()
    if workout.status == "rest" or workout.focus.strip().lower() == "rest":
        return "rest"
    if workout.status == "completed":
        return "completed"
    if workout.date < today:
        return "missed"
    return "planned"


def estimate_one_rm(weight_kg: float, reps: int) -> float:
    if not weight_kg or not reps:
        return 0.0
    return round(weight_kg * (1 + reps / 30), 1)


def workout_volume(workout: Workout) -> float:
    return round(sum(max(ex.sets, 0) * max(ex.reps, 0) * max(ex.weight_kg, 0) for ex in workout.exercises), 1)


def serialize_exercise(ex: WorkoutExercise) -> dict:
    return {
        "id": ex.id,
        "name": ex.name,
        "muscle_group": ex.muscle_group,
        "sets": ex.sets,
        "reps": ex.reps,
        "weight_kg": ex.weight_kg,
        "rest_sec": ex.rest_sec,
        "duration_min": ex.duration_min,
        "completed": bool(ex.completed),
        "order_index": ex.order_index,
    }


def serialize_workout(workout: Workout, today: date | None = None) -> dict:
    status = effective_status(workout, today)
    total_sets = sum(ex.sets for ex in workout.exercises)
    completed_count = sum(1 for ex in workout.exercises if ex.completed)
    return {
        "id": workout.id,
        "date": workout.date.isoformat(),
        "name": workout.name,
        "focus": workout.focus,
        "duration_min": workout.duration_min,
        "status": status,
        "status_label": {"planned": "Planned", "completed": "Completed", "missed": "Missed", "rest": "Rest day"}[status],
        "notes": workout.notes,
        "exercises": [serialize_exercise(ex) for ex in workout.exercises],
        "exercise_count": len(workout.exercises),
        "completed_exercises": completed_count,
        "total_sets": total_sets,
        "volume_kg": workout_volume(workout),
        "created_at": workout.created_at.isoformat() if workout.created_at else None,
        "completed_at": workout.completed_at.isoformat() if workout.completed_at else None,
    }


def _owned_workout(db: Session, user_id: int, workout_id: int) -> Workout | None:
    return db.scalar(select(Workout).where(Workout.id == workout_id, Workout.user_id == user_id))


def create_workout(db: Session, user: User, payload: dict) -> Workout:
    exercises = payload.pop("exercises", [])
    status = payload.get("status") or "planned"
    focus = payload.get("focus") or "Full Body"
    if focus.strip().lower() == "rest":
        status = "rest"
    workout = Workout(
        user_id=user.id,
        date=parse_date(payload.get("date")),
        name=payload["name"].strip(),
        focus=focus.strip(),
        duration_min=int(payload.get("duration_min") or 45),
        status=status,
        notes=(payload.get("notes") or "").strip() or None,
    )
    if status == "completed":
        workout.completed_at = datetime.now()
    db.add(workout)
    db.flush()
    for index, ex in enumerate(exercises):
        workout.exercises.append(
            WorkoutExercise(
                name=ex["name"].strip(),
                muscle_group=ex.get("muscle_group") or "Full Body",
                sets=int(ex.get("sets") or 3),
                reps=int(ex.get("reps") or 10),
                weight_kg=float(ex.get("weight_kg") or 0),
                rest_sec=int(ex.get("rest_sec") if ex.get("rest_sec") is not None else 60),
                duration_min=int(ex.get("duration_min") or 0),
                completed=bool(ex.get("completed") or status == "completed"),
                order_index=index,
            )
        )
    db.commit()
    db.refresh(workout)
    return workout


def update_workout(db: Session, workout: Workout, payload: dict) -> Workout:
    exercises = payload.pop("exercises", None)
    if "date" in payload and payload["date"]:
        workout.date = parse_date(payload["date"])
    if "name" in payload and payload["name"]:
        workout.name = payload["name"].strip()
    if "focus" in payload and payload["focus"]:
        workout.focus = payload["focus"].strip()
    if "duration_min" in payload and payload["duration_min"] is not None:
        workout.duration_min = int(payload["duration_min"])
    if "notes" in payload:
        workout.notes = (payload.get("notes") or "").strip() or None
    if workout.focus.lower() == "rest":
        workout.status = "rest"
        workout.completed_at = None
    elif "status" in payload and payload["status"]:
        workout.status = payload["status"]
        if workout.status == "completed" and not workout.completed_at:
            workout.completed_at = datetime.now()
        elif workout.status != "completed":
            workout.completed_at = None
    if exercises is not None:
        workout.exercises.clear()
        db.flush()
        for index, ex in enumerate(exercises):
            workout.exercises.append(
                WorkoutExercise(
                    name=ex["name"].strip(),
                    muscle_group=ex.get("muscle_group") or "Full Body",
                    sets=int(ex.get("sets") or 3),
                    reps=int(ex.get("reps") or 10),
                    weight_kg=float(ex.get("weight_kg") or 0),
                    rest_sec=int(ex.get("rest_sec") if ex.get("rest_sec") is not None else 60),
                    duration_min=int(ex.get("duration_min") or 0),
                    completed=bool(ex.get("completed") or workout.status == "completed"),
                    order_index=index,
                )
            )
    db.commit()
    db.refresh(workout)
    return workout


def complete_workout(db: Session, workout: Workout, duration_min: int | None = None) -> Workout:
    if workout.focus.lower() == "rest":
        return workout
    workout.status = "completed"
    workout.completed_at = datetime.now()
    if duration_min:
        workout.duration_min = int(duration_min)
    for ex in workout.exercises:
        ex.completed = True
    db.commit()
    db.refresh(workout)
    return workout


def delete_workout(db: Session, workout: Workout) -> None:
    db.delete(workout)
    db.commit()


def workout_day(db: Session, user_id: int, day: date) -> list[Workout]:
    return list(
        db.scalars(
            select(Workout).where(Workout.user_id == user_id, Workout.date == day).order_by(Workout.created_at.asc(), Workout.id.asc())
        ).all()
    )


def workouts_in_range(db: Session, user_id: int, start: date, end: date) -> list[Workout]:
    return list(
        db.scalars(
            select(Workout).where(Workout.user_id == user_id, Workout.date >= start, Workout.date <= end).order_by(Workout.date.asc(), Workout.id.asc())
        ).all()
    )


def _week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def calendar_month(db: Session, user_id: int, year: int, month: int) -> dict:
    first = date(year, month, 1)
    next_month = date(year + (month == 12), (month % 12) + 1, 1)
    last = next_month - timedelta(days=1)
    rows = workouts_in_range(db, user_id, first, last)
    by_day: dict[str, list[dict]] = defaultdict(list)
    statuses_by_day: dict[str, list[str]] = defaultdict(list)
    today = date.today()
    for w in rows:
        status = effective_status(w, today)
        statuses_by_day[w.date.isoformat()].append(status)
        by_day[w.date.isoformat()].append({
            "id": w.id,
            "name": w.name,
            "focus": w.focus,
            "duration_min": w.duration_min,
            "status": status,
            "status_label": {"planned": "Planned", "completed": "Completed", "missed": "Missed", "rest": "Rest day"}[status],
            "exercise_count": len(w.exercises),
            "completed_exercises": sum(1 for ex in w.exercises if ex.completed),
        })

    days = []
    cursor = first
    while cursor <= last:
        key = cursor.isoformat()
        entries = by_day.get(key, [])
        statuses = statuses_by_day.get(key, [])
        if not statuses:
            day_status = "none"
        elif all(s == "rest" for s in statuses):
            day_status = "rest"
        elif any(s == "missed" for s in statuses):
            day_status = "missed"
        elif all(s == "completed" for s in statuses if s != "rest"):
            day_status = "completed"
        elif any(s == "completed" for s in statuses):
            day_status = "partial"
        else:
            day_status = "planned"
        days.append({"date": key, "day": cursor.day, "in_month": True, "day_status": day_status, "workouts": entries})
        cursor += timedelta(days=1)

    summary = {
        "completed": sum(1 for s in statuses_by_day.values() for x in s if x == "completed"),
        "planned": sum(1 for s in statuses_by_day.values() for x in s if x == "planned"),
        "missed": sum(1 for s in statuses_by_day.values() for x in s if x == "missed"),
        "rest": sum(1 for s in statuses_by_day.values() for x in s if x == "rest"),
    }
    return {"year": year, "month": month, "first_weekday": first.weekday(), "days": days, "summary": summary}


def workout_analytics(db: Session, user: User, days: int = 90) -> dict:
    profile = get_or_create_profile(db, user)
    today = date.today()
    window_start = today - timedelta(days=max(days, 28) - 1)
    rows = workouts_in_range(db, user.id, window_start, today + timedelta(days=31))
    all_completed = [w for w in rows if w.status == "completed"]
    completed = [w for w in all_completed if window_start <= w.date <= today]
    today_str = today.isoformat()

    week_start = _week_start(today)
    week_end = week_start + timedelta(days=6)
    this_week = [w for w in rows if week_start <= w.date <= week_end]
    week_completed = [w for w in this_week if w.status == "completed"]
    week_target = profile.weekly_workout_target or profile.training_frequency or 4

    # Consistency = completed training sessions ÷ completed-or-missed sessions (rest days excluded).
    last30_start = today - timedelta(days=29)
    last30 = [w for w in rows if last30_start <= w.date <= today and effective_status(w, today) != "rest"]
    last30_done = sum(1 for w in last30 if w.status == "completed")
    consistency = round(last30_done / len(last30) * 100) if last30 else 0

    total_volume = round(sum(workout_volume(w) for w in completed))
    total_reps = sum(ex.sets * ex.reps for w in completed for ex in w.exercises)
    total_duration = sum(w.duration_min for w in completed)

    # Calendar weeks for charts
    week_buckets: list[dict] = []
    for offset in range(7, -1, -1):
        start = week_start - timedelta(weeks=offset)
        end = start + timedelta(days=6)
        w_rows = [w for w in rows if start <= w.date <= end]
        done = [w for w in w_rows if w.status == "completed"]
        week_buckets.append({
            "week_start": start.isoformat(),
            "label": start.strftime("%d %b"),
            "sessions": len(done),
            "planned": sum(1 for w in w_rows if effective_status(w, today) != "rest"),
            "volume_kg": round(sum(workout_volume(w) for w in done)),
            "duration_min": sum(w.duration_min for w in done),
        })

    # Muscle-group frequency (sets, last 30 days completed)
    completed_30 = [w for w in completed if w.date >= last30_start]
    muscle_sets: dict[str, int] = defaultdict(int)
    muscle_last: dict[str, date] = {}
    for w in completed:
        for ex in w.exercises:
            if w.date >= last30_start:
                muscle_sets[ex.muscle_group] += ex.sets
            prev = muscle_last.get(ex.muscle_group)
            if not prev or w.date > prev:
                muscle_last[ex.muscle_group] = w.date
    max_sets = max(muscle_sets.values()) if muscle_sets else 1
    muscle_frequency = [
        {
            "group": group,
            "sets": sets,
            "percent": round(sets / max_sets * 100),
            "last_trained": muscle_last.get(group).isoformat() if muscle_last.get(group) else None,
            "anatomy_ids": resolve_anatomy_ids(group),
        }
        for group, sets in sorted(muscle_sets.items(), key=lambda kv: kv[1], reverse=True)
    ]

    # Personal records + estimated 1RM
    pr_map: dict[str, dict] = {}
    for w in all_completed:
        for ex in w.exercises:
            if ex.weight_kg <= 0:
                continue
            if ex.name not in pr_map or ex.weight_kg > pr_map[ex.name]["weight_kg"]:
                pr_map[ex.name] = {
                    "exercise": ex.name,
                    "muscle_group": ex.muscle_group,
                    "weight_kg": ex.weight_kg,
                    "reps": ex.reps,
                    "estimated_1rm": estimate_one_rm(ex.weight_kg, ex.reps),
                    "date": w.date.isoformat(),
                }
    prs = sorted(pr_map.values(), key=lambda x: x["weight_kg"], reverse=True)

    # Strength progression for the three most-loaded lifts (by estimated 1RM)
    top_lifts = sorted(pr_map.values(), key=lambda x: x["estimated_1rm"], reverse=True)[:3]
    strength_progression = []
    for lift in top_lifts:
        points = []
        for bucket in week_buckets:
            start = date.fromisoformat(bucket["week_start"])
            end = start + timedelta(days=6)
            best = None
            for w in all_completed:
                if not (start <= w.date <= end):
                    continue
                for ex in w.exercises:
                    if ex.name == lift["exercise"] and ex.weight_kg > 0:
                        est = estimate_one_rm(ex.weight_kg, ex.reps)
                        if best is None or est > best["one_rm"]:
                            best = {"one_rm": est, "weight_kg": ex.weight_kg, "reps": ex.reps}
            if best:
                points.append({"week": bucket["week_start"], "label": bucket["label"], **best})
        if points:
            strength_progression.append({"exercise": lift["exercise"], "points": points})

    # Duration trend (last 10 completed sessions)
    duration_trend = [
        {"date": w.date.isoformat(), "label": w.date.strftime("%d %b"), "duration_min": w.duration_min, "name": w.name}
        for w in sorted(completed, key=lambda x: x.date)[-10:]
    ]

    # Recovery observations
    now = datetime.now()
    recovery = []
    for group, last_day in sorted(muscle_last.items(), key=lambda kv: kv[1], reverse=True):
        hours = max((now - datetime.combine(last_day, datetime.min.time())).total_seconds() / 3600, 0)
        pct = min(100, round(hours / 72 * 100))
        status = "Recovered" if pct >= 90 else "Recovering" if pct >= 40 else "Needs rest"
        recovery.append({
            "muscle_group": group,
            "last_trained": last_day.isoformat(),
            "hours_since": round(hours, 1),
            "recovery_pct": pct,
            "status": status,
            "anatomy_ids": resolve_anatomy_ids(group),
        })
    rest_days = [
        {"date": w.date.isoformat(), "name": w.name}
        for w in rows
        if w.date >= today and w.date <= today + timedelta(days=10) and (w.status == "rest" or w.focus.lower() == "rest")
    ]
    recovering_count = sum(1 for r in recovery if r["status"] == "Needs rest")
    overall_recovery = "Low" if recovering_count >= 3 else "Moderate" if recovering_count >= 1 else "Good" if recovery else "No training load yet"
    recovery_observation = (
        f"{recovering_count} muscle group{'s' if recovering_count != 1 else ''} trained in the last 24–36 hours may still be recovering. "
        "Prioritise sleep, hydration and protein; avoid loading sore groups heavily today."
        if recovering_count
        else "No muscle group is flagged as recently overloaded. Progress gradually and keep at least one easy day each week."
    )

    return {
        "range_days": days,
        "summary": {
            "total_sessions": len(completed),
            "week_sessions": len(week_completed),
            "week_target": week_target,
            "week_planned": sum(1 for w in this_week if effective_status(w, today) != "rest"),
            "weekly_frequency_avg": round(len(completed) / max(len([b for b in week_buckets if b["sessions"] or b["planned"]]), 1), 1),
            "monthly_consistency_pct": consistency,
            "last_30_completed": last30_done,
            "last_30_scheduled": len(last30),
            "total_volume_kg": total_volume,
            "total_reps": total_reps,
            "total_duration_min": total_duration,
            "avg_duration_min": round(total_duration / len(completed), 1) if completed else 0,
            "pr_count": len(prs),
            "completion_rate_pct": round(sum(1 for w in rows if w.date <= today and w.status == "completed") / max(sum(1 for w in rows if w.date <= today and effective_status(w, today) != "rest"), 1) * 100) if completed else 0,
        },
        "weekly_volume": week_buckets,
        "muscle_frequency": muscle_frequency,
        "personal_records": prs[:8],
        "strength_progression": strength_progression,
        "duration_trend": duration_trend,
        "recovery": {
            "status": overall_recovery,
            "muscles": recovery,
            "rest_days_scheduled": rest_days,
            "observation": recovery_observation,
            "sleep": {"available": False, "hours": None, "note": "Connect a sleep-capable device to populate sleep tracking. Manual sleep logs are not enabled yet."},
        },
        "has_data": bool(all_completed or rows),
    }
