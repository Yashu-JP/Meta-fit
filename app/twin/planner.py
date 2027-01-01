"""Workout generation and routine review for the Twin.

The generator is deterministic and transparent: it uses the user's assessment,
goal, experience, equipment, time, availability, recovery and real history.
The review endpoint is advisory only — it never changes a workout by itself.
"""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.exercises.data import EXERCISES
from app.profiles.service import get_or_create_profile, resolve_age
from app.twin.models import BodyAssessment, RecoveryLog, TargetPhysique
from app.users.models import User
from app.workouts.models import Workout

EQUIPMENT_OPTIONS = [
    {"id": "bodyweight", "label": "Bodyweight"},
    {"id": "dumbbells", "label": "Dumbbells"},
    {"id": "barbell", "label": "Barbell & rack"},
    {"id": "cable", "label": "Cable / rope"},
    {"id": "machines", "label": "Gym machines"},
    {"id": "bands", "label": "Resistance bands"},
    {"id": "kettlebell", "label": "Kettlebell"},
    {"id": "pullup_bar", "label": "Pull-up bar"},
    {"id": "cardio", "label": "Cardio equipment / outdoors"},
]

_EQUIPMENT_KEYWORDS = {
    "bodyweight": ("bodyweight", "none (outdoors)", "running shoes", "mat", "wall", "step", "anchor"),
    "dumbbells": ("dumbbell", "kettlebell"),
    "barbell": ("barbell", "bench"),
    "cable": ("cable",),
    "machines": ("machine",),
    "bands": ("band",),
    "kettlebell": ("kettlebell",),
    "pullup_bar": ("pull-up bar", "pull up bar", "row bar"),
    "cardio": ("outdoors", "running", "jump rope", "rowing"),
}

DAY_FOCUS = {
    "Full Body A": {"label": "Full Body A", "categories": ["quads", "chest", "back", "shoulders", "core", "hamstrings"]},
    "Full Body B": {"label": "Full Body B", "categories": ["hamstrings", "back", "chest", "glutes", "shoulders", "core"]},
    "Full Body C": {"label": "Full Body C", "categories": ["full_body", "chest", "quads", "back", "arms", "core"]},
    "Push": {"label": "Push", "categories": ["chest", "shoulders", "triceps", "chest", "shoulders"]},
    "Pull": {"label": "Pull", "categories": ["back", "back", "biceps", "shoulders", "forearms"]},
    "Legs": {"label": "Legs", "categories": ["quads", "hamstrings", "glutes", "calves", "quads"]},
    "Upper A": {"label": "Upper A", "categories": ["chest", "back", "shoulders", "biceps", "triceps"]},
    "Lower A": {"label": "Lower A", "categories": ["quads", "hamstrings", "glutes", "calves", "core"]},
    "Upper B": {"label": "Upper B", "categories": ["back", "chest", "shoulders", "triceps", "biceps"]},
    "Lower B": {"label": "Lower B", "categories": ["hamstrings", "glutes", "quads", "calves", "core"]},
}

GOAL_SPLIT = {
    "fat_loss": {
        "rep_bias": (10, 15),
        "rest_sec": 60,
        "sets_per_exercise": 3,
        "cardio_finisher": True,
        "cardio_min": 12,
        "note": "Keep rest short-to-moderate and finish with easy cardio to support energy balance without overreaching.",
    },
    "muscle_gain": {
        "rep_bias": (8, 12),
        "rest_sec": 90,
        "sets_per_exercise": 3,
        "cardio_finisher": False,
        "cardio_min": 0,
        "note": "Prioritise progressive overload on compounds and keep most sets 1-3 reps shy of failure.",
    },
    "healthy_tracking": {
        "rep_bias": (8, 12),
        "rest_sec": 75,
        "sets_per_exercise": 3,
        "cardio_finisher": True,
        "cardio_min": 8,
        "note": "Balance strength work with easy movement, mobility and at least one full rest day.",
    },
}

GOAL_CATEGORY_BIAS = {
    "fat_to_lean": {"quads": 1.2, "back": 1.2, "chest": 1.1, "shoulders": 1.0, "glutes": 1.1, "core": 1.2},
    "lean_to_muscular": {"shoulders": 1.4, "back": 1.35, "chest": 1.3, "biceps": 1.1, "triceps": 1.1},
    "lean_defined": {"shoulders": 1.2, "back": 1.2, "core": 1.25, "quads": 1.1, "glutes": 1.1},
    "athletic": {"full_body": 1.3, "quads": 1.15, "back": 1.15, "core": 1.15, "cardio": 1.1},
    "muscle_development": {"chest": 1.3, "back": 1.3, "shoulders": 1.3, "quads": 1.2, "hamstrings": 1.2, "biceps": 1.1, "triceps": 1.1},
    "body_recomposition": {"full_body": 1.2, "back": 1.2, "quads": 1.15, "chest": 1.1, "core": 1.1},
    "strength_oriented": {"full_body": 1.4, "quads": 1.3, "hamstrings": 1.2, "back": 1.3, "chest": 1.2, "shoulders": 1.1},
}


def _round1(v: float) -> float:
    return round(float(v), 1)


def exercise_equipment_tags(ex: dict) -> set[str]:
    equip = (ex.get("equipment") or "").lower()
    tags = set()
    for tag, words in _EQUIPMENT_KEYWORDS.items():
        if any(w in equip for w in words):
            tags.add(tag)
    if "bench" in equip and "dumbbells" in equip:
        tags.add("dumbbells")
    if "bench" in equip and "barbell" in equip:
        tags.add("barbell")
    if "rope" in equip or "cable" in equip:
        tags.add("cable")
    if not tags:
        tags.add("bodyweight")
    return tags


def normalize_equipment(values: list[str] | None, profile) -> list[str]:
    if not values or "full_gym" in values:
        if not values:
            return ["bodyweight", "dumbbells", "barbell", "cable", "machines", "bands", "kettlebell", "pullup_bar", "cardio"]
        return ["bodyweight", "dumbbells", "barbell", "cable", "machines", "bands", "kettlebell", "pullup_bar", "cardio"]
    valid = {o["id"] for o in EQUIPMENT_OPTIONS}
    cleaned = [v for v in values if v in valid]
    if "bodyweight" not in cleaned:
        cleaned.append("bodyweight")
    return cleaned


def _difficulty_num(level: str) -> int:
    return {"Beginner": 1, "Intermediate": 2, "Advanced": 3}.get(level, 1)


def _parse_first_int(text: str, fallback: int = 10) -> int:
    m = re.search(r"\d+", str(text or ""))
    return int(m.group()) if m else fallback


def estimate_recovery_flag(db: Session, user_id: int, today: date) -> dict:
    start = today - timedelta(days=6)
    rows = list(db.scalars(select(RecoveryLog).where(RecoveryLog.user_id == user_id, RecoveryLog.date >= start, RecoveryLog.date <= today)).all())
    sleeps = [r.sleep_hours for r in rows if r.sleep_hours is not None]
    rest_days = sum(1 for r in rows if r.rest_day)
    poor = False
    avg_sleep = round(sum(sleeps) / len(sleeps), 1) if sleeps else None
    if avg_sleep is not None and avg_sleep < 6.0:
        poor = True
    if rows and rest_days == 0 and len(rows) >= 5:
        poor = True
    return {
        "checked_in": len(rows),
        "avg_sleep_hours": avg_sleep,
        "rest_days": rest_days,
        "needs_extra_recovery": poor,
        "note": "Poor recovery signals detected — volume was reduced conservatively." if poor else "Recovery signals are within a normal training range.",
    }


def _pick_exercises(
    categories: list[str],
    allowed_equipment: set[str],
    max_difficulty: int,
    sets_bias: int,
    rep_range: tuple[int, int],
    rest_sec: int,
    count: int,
    used: set[str],
    bias: dict,
    seed: int,
) -> list[dict]:
    pool = []
    for ex in EXERCISES:
        if _difficulty_num(ex.get("difficulty", "Beginner")) > max_difficulty:
            continue
        tags = exercise_equipment_tags(ex)
        if not (tags & allowed_equipment):
            continue
        pool.append(ex)
    chosen: list[dict] = []
    chosen_ids: set[str] = set()

    def rank_for(cat: str):
        scored = []
        for idx, ex in enumerate(pool):
            if ex["category"] == cat:
                base = ex.get("sets", 3) * 2 + (1 if ex.get("difficulty") == "Intermediate" else 0)
                scored.append((base, (idx + seed * 7) % len(pool), ex))
        scored.sort(key=lambda t: (-t[0], t[1]))
        return [t[2] for t in scored]

    ordered_cats = sorted(categories, key=lambda c: (-bias.get(c, 1.0), categories.index(c)))
    for cat in ordered_cats:
        if len(chosen) >= count:
            break
        candidates = rank_for(cat)
        picked = None
        # Prefer exercises not used on earlier days, but never block a muscle group
        # just because its best movement appeared in another session this week.
        for ex in candidates:
            if ex["id"] not in used and ex["id"] not in chosen_ids:
                picked = ex
                break
        if picked is None:
            for ex in candidates:
                if ex["id"] not in chosen_ids:
                    picked = ex
                    break
        if picked is None:
            continue
        chosen_ids.add(picked["id"])
        used.add(picked["id"])
        sets = max(2, min(5, int(round((picked.get("sets", 3) or 3) * sets_bias / 3))))
        reps = _parse_first_int(picked.get("reps"), 10)
        reps = max(rep_range[0], min(rep_range[1], reps))
        chosen.append({
            "name": picked["name"],
            "muscle_group": (picked.get("target_muscle") or picked["category"].title()),
            "category": picked["category"],
            "sets": sets,
            "reps": reps,
            "weight_kg": 0.0,
            "rest_sec": rest_sec,
            "duration_min": 0,
            "completed": False,
            "exercise_id": picked["id"],
            "equipment": picked.get("equipment"),
            "cue": picked.get("cue"),
        })

    # If the focus categories ran out, top up with a second variation from the
    # highest-priority categories so every session has a complete exercise list.
    for cat in ordered_cats:
        if len(chosen) >= count:
            break
        candidates = rank_for(cat)
        picked = None
        for ex in candidates:
            if ex["id"] not in chosen_ids:
                picked = ex
                break
        if picked is None:
            continue
        chosen_ids.add(picked["id"])
        sets = max(2, min(5, int(round((picked.get("sets", 3) or 3) * sets_bias / 3))))
        reps = _parse_first_int(picked.get("reps"), 10)
        reps = max(rep_range[0], min(rep_range[1], reps))
        chosen.append({
            "name": picked["name"],
            "muscle_group": (picked.get("target_muscle") or picked["category"].title()),
            "category": picked["category"],
            "sets": sets,
            "reps": reps,
            "weight_kg": 0.0,
            "rest_sec": rest_sec,
            "duration_min": 0,
            "completed": False,
            "exercise_id": picked["id"],
            "equipment": picked.get("equipment"),
            "cue": picked.get("cue"),
        })
    return chosen


def generate_workout_plan(db: Session, user: User, payload: dict, today: date | None = None) -> dict:
    today = today or date.today()
    profile = get_or_create_profile(db, user)
    target = db.scalar(select(TargetPhysique).where(TargetPhysique.user_id == user.id))
    assessment = db.scalar(
        select(BodyAssessment).where(BodyAssessment.user_id == user.id).order_by(BodyAssessment.created_at.desc(), BodyAssessment.id.desc())
    )

    days_per_week = int(payload.get("days_per_week") or profile.training_frequency or 4)
    days_per_week = max(2, min(6, days_per_week))
    session_minutes = int(payload.get("session_minutes") or 45)
    session_minutes = max(20, min(75, session_minutes))
    equipment = normalize_equipment(payload.get("equipment"), profile)
    allowed = set(equipment)
    experience = (payload.get("experience") or profile.workout_experience or "beginner").lower()
    if experience not in {"beginner", "intermediate", "advanced"}:
        experience = "beginner"
    max_difficulty = {"beginner": 1, "intermediate": 2, "advanced": 3}[experience]

    goal_id = payload.get("goal") or (target.goal_type if target else None)
    if goal_id not in GOAL_CATEGORY_BIAS:
        primary = (profile.primary_goal or "healthy_tracking").lower()
        goal_id = {
            "fat_loss": "fat_to_lean",
            "muscle_gain": "lean_to_muscular",
            "healthy_tracking": "body_recomposition",
        }.get(primary, "body_recomposition")
    primary = {"fat_to_lean": "fat_loss", "lean_defined": "fat_loss", "lean_to_muscular": "muscle_gain",
               "muscle_development": "muscle_gain", "strength_oriented": "muscle_gain"}.get(goal_id, "healthy_tracking")
    goal_cfg = dict(GOAL_SPLIT[primary])
    rep_range = tuple(payload.get("rep_range") or goal_cfg["rep_bias"])
    if primary == "muscle_gain" and goal_id == "strength_oriented":
        rep_range = (4, 6)
        goal_cfg["rest_sec"] = 120
        goal_cfg["note"] = "Strength focus: heavier compounds, lower reps and long rests. Leave 2 reps in reserve."

    # History + recovery awareness.
    start_hist = today - timedelta(days=28)
    completed_recent = list(
        db.scalars(select(Workout).where(Workout.user_id == user.id, Workout.status == "completed", Workout.date >= start_hist)).all()
    )
    avg_duration = round(sum(w.duration_min or 45 for w in completed_recent) / len(completed_recent)) if completed_recent else None
    recovery = estimate_recovery_flag(db, user.id, today)
    fatigue_penalty = 1 if (recovery["needs_extra_recovery"] or len(completed_recent) > days_per_week * 4 + 6) else 0
    if fatigue_penalty:
        days_per_week = max(2, days_per_week - 1)

    if experience == "beginner":
        split_map = {
            2: ["Full Body A", "Full Body B"],
            3: ["Full Body A", "Full Body B", "Full Body C"],
            4: ["Upper A", "Lower A", "Upper B", "Lower B"],
            5: ["Full Body A", "Upper A", "Lower A", "Upper B", "Lower B"],
            6: ["Upper A", "Lower A", "Upper B", "Lower B", "Full Body A", "Full Body C"],
        }
    else:
        split_map = {
            2: ["Full Body A", "Full Body B"],
            3: ["Push", "Pull", "Legs"],
            4: ["Upper A", "Lower A", "Upper B", "Lower B"],
            5: ["Push", "Pull", "Legs", "Upper A", "Lower A"],
            6: ["Push", "Pull", "Legs", "Push", "Pull", "Legs"],
        }
    day_focuses = split_map[days_per_week]
    bias = GOAL_CATEGORY_BIAS.get(goal_id, {})

    # Choose training days spread across the week.
    weekday_names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    training_weekdays = {
        2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5],
    }[days_per_week]
    preferred_time = profile.preferred_workout_time or "flexible"
    used: set[str] = set()
    days: list[dict] = []
    for i, wd in enumerate(training_weekdays):
        focus_key = day_focuses[i]
        spec = DAY_FOCUS[focus_key]
        cats = list(spec["categories"])
        if cats == ["full_body", "chest", "quads", "back", "arms", "core"]:
            cats = ["full_body", "chest", "quads", "back", "shoulders", "core"]
        if "arms" in cats:
            cats[cats.index("arms")] = "biceps"
            cats.append("triceps")
        # Session length drives exercise count: ~7-8 min per exercise including rests.
        target_count = max(3, min(6 if primary != "strength_oriented" else 5, round(session_minutes / 8)))
        sets_bias = goal_cfg["sets_per_exercise"] - fatigue_penalty
        if session_minutes >= 60:
            target_count = min(6, target_count + 1)
        exercises = _pick_exercises(
            cats, allowed, max_difficulty, sets_bias, rep_range, goal_cfg["rest_sec"],
            target_count, used, bias, seed=i + 1,
        )
        # Keep weekly volume safe: total sets per session ≤ 22.
        while sum(e["sets"] for e in exercises) > 22 and exercises:
            max_ex = max(exercises, key=lambda e: e["sets"])
            if max_ex["sets"] <= 2:
                break
            max_ex["sets"] -= 1
        if not exercises:
            # Bodyweight fallback always available.
            exercises = _pick_exercises(
                ["full_body", "core", "quads"], {"bodyweight"}, 1, 2, rep_range, 60, 3, used, {}, seed=i + 5
            )
        estimated_minutes = min(
            session_minutes,
            max(15, sum(e["sets"] * (1.1 + e["rest_sec"] / 60.0) for e in exercises) + (goal_cfg["cardio_min"] if goal_cfg["cardio_finisher"] else 0)),
        )
        notes = (
            f"[twin-ai-plan] Generated by Meta-fit Twin Coach from goal '{goal_id}', {experience} experience, "
            f"{days_per_week} days/week, {session_minutes} min sessions, equipment: {', '.join(equipment)}. "
            f"{goal_cfg['note']} Recovery: {recovery['note']}"
        )
        if goal_cfg["cardio_finisher"] and goal_cfg["cardio_min"]:
            notes += f" Finish with {goal_cfg['cardio_min']} min easy cardio if energy allows."
        total_sets = sum(e["sets"] for e in exercises)
        days.append({
            "weekday_index": wd,
            "weekday": weekday_names[wd],
            "focus": spec["label"] if spec["label"] != "Full Body C" else "Full Body",
            "name": f"{spec['label']} · {goal_id.replace('_', ' ').title()}",
            "duration_min": int(round(estimated_minutes)),
            "estimated_sets": total_sets,
            "preferred_time": preferred_time,
            "exercises": exercises,
            "notes": notes,
            "rest_day": False,
        })

    # Build a 7-day preview starting from today's weekday, with rest days between sessions.
    start_wd = today.weekday()
    training_by_offset = {}
    for d in days:
        offset = (d["weekday_index"] - start_wd) % 7
        training_by_offset[offset] = d
    week_preview = []
    for offset in range(7):
        day_date = today + timedelta(days=offset)
        if offset in training_by_offset:
            d = training_by_offset[offset]
            week_preview.append({
                "date": day_date.isoformat(),
                "weekday": weekday_names[day_date.weekday()],
                "rest_day": False,
                "focus": d["focus"],
                "name": d["name"],
                "duration_min": d["duration_min"],
                "estimated_sets": d["estimated_sets"],
                "exercise_count": len(d["exercises"]),
            })
        else:
            week_preview.append({
                "date": day_date.isoformat(),
                "weekday": weekday_names[day_date.weekday()],
                "rest_day": True,
                "focus": "Rest & mobility",
                "name": "Recovery day",
                "duration_min": 15,
                "estimated_sets": 0,
                "exercise_count": 0,
            })

    context = {
        "goal_type": goal_id,
        "goal_summary": (target.label if target else goal_id.replace("_", " ").title()),
        "primary_goal": primary,
        "experience": experience,
        "days_per_week": days_per_week,
        "session_minutes": session_minutes,
        "equipment": equipment,
        "preferred_time": preferred_time,
        "assessment_used": assessment.id if assessment else None,
        "assessment_confidence": assessment.confidence if assessment else None,
        "history": {
            "completed_last_28_days": len(completed_recent),
            "avg_session_minutes": avg_duration,
        },
        "recovery": recovery,
        "safety_note": (
            "Every session is capped at 22 working sets and at least one rest day per week is protected. "
            "Photos and estimates are not medical advice — adjust with a qualified professional if you have injuries or conditions."
        ),
    }
    return {
        "plan": {
            "goal": goal_cfg,
            "rep_range": list(rep_range),
            "days": days,
            "week_preview": week_preview,
        },
        "context": context,
        "unverified_note": "Volume and difficulty are suggestions only and are not counted as completed until you actually finish each session.",
    }


def save_generated_plan(db: Session, user: User, generated: dict, start_date: date | None = None) -> list[Workout]:
    """Persist generated sessions as planned workouts. Never marks them completed."""
    from app.workouts import service as workout_svc

    start_date = start_date or date.today()
    start_wd = start_date.weekday()
    created: list[Workout] = []
    saved_names: set[str] = set()
    for day in generated["plan"]["days"]:
        name = day["name"]
        if name in saved_names:
            name = f"{name} {'B' if name in saved_names else ''}".strip()
        saved_names.add(name)
        offset = (day["weekday_index"] - start_wd) % 7
        workout_date = start_date + timedelta(days=offset)
        payload = {
            "date": workout_date,
            "name": name,
            "focus": day["focus"],
            "duration_min": day["duration_min"],
            "status": "planned",
            "notes": day["notes"],
            "exercises": [
                {
                    "name": e["name"],
                    "muscle_group": e["muscle_group"],
                    "sets": e["sets"],
                    "reps": e["reps"],
                    "weight_kg": e["weight_kg"],
                    "rest_sec": e["rest_sec"],
                    "duration_min": e.get("duration_min", 0),
                    "completed": False,
                }
                for e in day["exercises"]
            ],
        }
        created.append(workout_svc.create_workout(db, user, dict(payload)))
    return created


# ---------------------------------------------------------------------------
# Manual routine review (advisory only)
# ---------------------------------------------------------------------------

PUSH_CATS = {"chest", "shoulders", "triceps"}
PULL_CATS = {"back", "biceps"}
LEG_CATS = {"quads", "hamstrings", "glutes", "calves"}
CORE_CATS = {"core", "full_body", "cardio", "mobility"}


def review_workout(payload: dict, profile=None) -> dict:
    name = (payload.get("name") or "Workout").strip()
    focus = (payload.get("focus") or "Full Body").strip()
    duration = int(payload.get("duration_min") or 45)
    exercises = payload.get("exercises") or []

    warnings: list[dict] = []
    strengths: list[dict] = []
    suggestions: list[dict] = []

    if not exercises:
        warnings.append({"severity": "high", "title": "No exercises yet", "detail": "Add at least one exercise so the session has a clear plan."})
    total_sets = sum(max(0, int(e.get("sets") or 0)) for e in exercises)
    est_minutes = sum(
        max(0, int(e.get("sets") or 0)) * (1.1 + max(0, int(e.get("rest_sec") or 60)) / 60.0)
        for e in exercises
    )
    est_minutes = int(round(est_minutes))

    # --- Safety checks first ---
    if total_sets > 30:
        warnings.append({
            "severity": "high", "title": "Very high single-session volume",
            "detail": f"{total_sets} working sets is above the safe planning range (usually 12-24). Split this across sessions to protect recovery.",
        })
    elif total_sets > 24:
        warnings.append({
            "severity": "medium", "title": "High session volume",
            "detail": f"{total_sets} working sets is on the high side. Consider trimming accessory sets or splitting the session.",
        })
    elif 10 <= total_sets <= 24:
        strengths.append({"title": "Sensible session volume", "detail": f"{total_sets} working sets sits in a productive, recoverable range."})

    for idx, ex in enumerate(exercises, start=1):
        ex_name = ex.get("name") or f"Exercise {idx}"
        sets = int(ex.get("sets") or 0)
        reps = int(ex.get("reps") or 0)
        rest = int(ex.get("rest_sec") or 0)
        weight = float(ex.get("weight_kg") or 0)
        if sets > 6:
            warnings.append({"severity": "medium", "title": f"{ex_name}: many sets", "detail": f"{sets} sets on one exercise adds fatigue quickly; 3-5 working sets is usually enough per session."})
        if reps > 30 and ex_name.lower() not in {"burpee", "farmer's carry"}:
            suggestions.append({"title": f"{ex_name}: very high reps", "detail": "Unless this is a conditioning drill, add load or reduce reps to keep it productive."})
        if rest < 30 and sets >= 3:
            suggestions.append({"title": f"{ex_name}: short rest", "detail": f"{rest}s rest may reduce quality on later sets. 60-120s suits most strength work."})
        if weight > 500:
            warnings.append({"severity": "medium", "title": f"{ex_name}: check the weight", "detail": f"{weight} kg is unusually high for a working weight. Confirm the unit and safety."})
        if weight < 0:
            warnings.append({"severity": "high", "title": f"{ex_name}: negative weight", "detail": "Weight cannot be negative."})

    # Duplicate exercise concentration
    names = [((e.get("name") or "").strip().lower()) for e in exercises]
    dupes = {n for n in names if n and names.count(n) > 1}
    for n in dupes:
        suggestions.append({"title": f"Duplicate exercise: {n.title()}", "detail": "Repeating the exact movement is usually less useful than a variation or accessory."})

    # Duration vs volume mismatch
    if est_minutes and abs(est_minutes - duration) > max(15, duration * 0.4):
        suggestions.append({
            "title": "Duration estimate doesn't match the set plan",
            "detail": f"Your sets and rests add up to roughly {est_minutes} minutes, but the session is set to {duration} minutes. Adjust sets, rest or duration to match reality.",
        })

    # Muscle-group balance
    cat_sets: dict[str, int] = defaultdict(int)
    for e in exercises:
        cat = (e.get("category") or e.get("muscle_group") or "full_body").lower()
        cat_sets[cat] += max(0, int(e.get("sets") or 0))
    push = sum(v for k, v in cat_sets.items() if any(p in k for p in PUSH_CATS))
    pull = sum(v for k, v in cat_sets.items() if any(p in k for p in PULL_CATS) or "pull" in k or "lat" in k or "biceps" in k)
    legs = sum(v for k, v in cat_sets.items() if any(p in k for p in LEG_CATS) or "quad" in k or "hamstring" in k or "glute" in k or "calf" in k)
    core = sum(v for k, v in cat_sets.items() if any(p in k for p in CORE_CATS) or "core" in k or "ab" in k)
    ratio = round(push / pull, 2) if pull else (None if push == 0 else 9.99)
    if push >= 4 and pull >= 4:
        if ratio is not None and (ratio > 2.0 or ratio < 0.5):
            warnings.append({
                "severity": "medium", "title": "Push/pull imbalance",
                "detail": f"Pressing sets are {ratio}x pulling sets. Aim closer to 1:1 (roughly 1.5:1 is also acceptable) to support shoulder health.",
            })
            suggestions.append({"title": "Balance pulling work", "detail": "Add rows, pulldowns or face pulls so pull volume is at least half of push volume."})
        else:
            strengths.append({"title": "Balanced push/pull ratio", "detail": f"Push:pull is about {ratio}:1 — a healthy balance."})
    elif push or pull:
        if push and not pull and focus.lower() not in {"push", "chest", "shoulders", "arms"}:
            warnings.append({"severity": "medium", "title": "No pulling in this session", "detail": "Add a row or pulldown to balance pressing volume, especially on upper/full-body days."})
            suggestions.append({"title": "Add a pulling movement", "detail": "Seated cable row, lat pulldown or bent-over row keeps shoulders balanced."})
        elif pull and not push and focus.lower() not in {"pull", "back", "arms"}:
            suggestions.append({"title": "Consider a pressing movement", "detail": "Add a push-up, press or fly to round out upper-body balance."})

    # Focus alignment
    focus_l = focus.lower()
    if focus_l == "push" and any(cat_sets.get(c, 0) for c in ("back", "biceps")):
        suggestions.append({"title": "Focus mismatch", "detail": "This is labelled Push but includes pull/back work. Rename it Upper Body or move those sets to a Pull day."})
    if focus_l == "pull" and any(cat_sets.get(c, 0) for c in ("chest", "triceps")):
        suggestions.append({"title": "Focus mismatch", "detail": "This is labelled Pull but includes pressing work. Rename it Upper Body or move those sets to a Push day."})
    if focus_l in {"legs", "lower body"} and (push + pull) > legs and (push + pull) > 0:
        warnings.append({"severity": "low", "title": "Leg day has more upper-body work", "detail": "Most sets target the upper body. Check whether this was meant to be a lower-body session."})
    if grab := cat_sets.get("full_body", 0):
        if grab > 0 and len(exercises) >= 3:
            strengths.append({"title": "Compound focus", "detail": "Including full-body or compound movements trains several areas efficiently."})

    # Warm-up / duration
    if duration < 20:
        warnings.append({"severity": "low", "title": "Very short session", "detail": "Under 20 minutes leaves little room for a warm-up. Add 5 minutes of easy movement and mobility."})
    if not any("warm" in str(e.get("name", "")).lower() or "stretch" in str(e.get("name", "")).lower() or "mobility" in str(e.get("name", "")).lower() for e in exercises) and total_sets >= 10:
        suggestions.append({"title": "Add a 5-minute warm-up", "detail": "Easy cardio plus a couple of light warm-up sets on the first compound reduces injury risk."})

    if not exercises:
        score = 20
    else:
        score = 100
        for w in warnings:
            score -= {"high": 22, "medium": 12, "low": 5}.get(w["severity"], 5)
        score -= min(12, len(suggestions) * 3)
        score = max(25, min(98, score))

    grade = "Excellent" if score >= 88 else "Solid" if score >= 74 else "Needs attention" if score >= 55 else "High risk"
    summary = (
        f"'{name}' covers {len(exercises)} exercise{'s' if len(exercises) != 1 else ''}, {total_sets} working sets "
        f"and roughly {est_minutes} minutes of work."
    )
    if warnings:
        summary += f" Review {len(warnings)} safety or balance flag{'s' if len(warnings) != 1 else ''} before training."
    else:
        summary += " No safety or balance flags were found."
    muscle_distribution = [
        {"group": k.replace("_", " ").title(), "sets": v, "share": round(v / total_sets * 100) if total_sets else 0}
        for k, v in sorted(cat_sets.items(), key=lambda kv: -kv[1])
    ]
    return {
        "score": score,
        "grade": grade,
        "summary": summary,
        "warnings": warnings,
        "strengths": strengths,
        "suggestions": suggestions,
        "estimated": {
            "total_sets": total_sets,
            "est_minutes": est_minutes,
            "exercise_count": len(exercises),
            "push_sets": push,
            "pull_sets": pull,
            "leg_sets": legs,
            "core_cardio_sets": core,
            "push_pull_ratio": ratio,
            "muscle_distribution": muscle_distribution,
        },
        "advisory_only": True,
        "reviewer": "Meta-fit Coaching Rules Engine (advisory)",
        "notice": "This review is advisory. Your workout stays exactly as you wrote it until you choose to edit it.",
    }
