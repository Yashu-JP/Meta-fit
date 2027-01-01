"""Server-side fitness progression engine.

XP is derived ONLY from validated records already stored on the server
(completed workouts, logged meals/water, activity days, recovery check-ins,
real assessments and a selected target physique). The ledger is idempotent:
event keys are deterministic, so replaying sync never double-counts XP.

Safety rules:
- No XP for future-dated or empty workouts.
- Exercise volume rewards are capped; excessive single-session set counts earn
  no volume bonus.
- Nutrition adherence is only awarded when intake is inside a safe band around
  target (never for starvation-level intake) and protein is adequate.
- Ranks reflect consistency, not a single body type.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.activity.models import ActivityDay
from app.nutrition.models import FoodLog, WaterLog
from app.profiles.service import calculate_targets, get_or_create_profile
from app.twin.models import (
    AchievementAward,
    GameEvolutionState,
    RecoveryLog,
    TargetPhysique,
    XpEvent,
)
from app.users.models import User
from app.workouts.models import Workout

RANKS: list[dict] = [
    {
        "id": "bronze", "label": "BRONZE", "title": "Foundation", "min_xp": 0, "color": "#C98A5B",
        "summary": "Showing up is the foundation. Every logged day builds your base.",
    },
    {
        "id": "silver", "label": "SILVER", "title": "Consistency", "min_xp": 250, "color": "#BFC8D4",
        "summary": "Consistency is compounding. Your habits are becoming reliable.",
    },
    {
        "id": "gold", "label": "GOLD", "title": "Development", "min_xp": 600, "color": "#E3BB4F",
        "summary": "Real development: training, nutrition and recovery working together.",
    },
    {
        "id": "platinum", "label": "PLATINUM", "title": "Advanced", "min_xp": 1050, "color": "#9ADDE3",
        "summary": "Advanced progression built from sustained, well-rounded effort.",
    },
    {
        "id": "diamond", "label": "DIAMOND", "title": "Major achievement", "min_xp": 1550, "color": "#B7A6FF",
        "summary": "A major achievement earned through long-term, balanced consistency.",
    },
]

RANK_BASE_FACTORS = [0.0, 0.28, 0.52, 0.78, 1.0]
XP_MAX = RANKS[-1]["min_xp"]

CATEGORY_LABELS = {
    "training": "Workouts",
    "sets": "Completed sets",
    "consistency": "Weekly consistency",
    "nutrition": "Nutrition logging",
    "adherence": "Nutrition adherence",
    "hydration": "Hydration",
    "activity": "Daily movement",
    "recovery": "Recovery",
    "assessment": "Body assessments",
    "onboarding": "Twin setup",
}

ACHIEVEMENT_DEFS: list[tuple[str, str, str, str]] = [
    ("first_twin_photo", "First Scan", "Completed your first guided body assessment", "camera"),
    ("first_target", "North Star", "Selected your dream physique direction", "target"),
    ("first_workout", "First Session", "Completed your first workout", "dumbbell"),
    ("five_workouts", "High Five", "Completed 5 workouts", "dumbbell"),
    ("ten_workouts", "Ten Strong", "Completed 10 workouts", "award"),
    ("twenty_workouts", "Iron Habit", "Completed 20 workouts", "trophy"),
    ("first_plan", "Plan Architect", "Generated an AI workout plan", "sparkles"),
    ("seven_logged_days", "Fuel Tracker", "Logged meals on 7 different days", "utensils"),
    ("seven_hydrated_days", "Hydration Hero", "Reached your water goal on 7 days", "droplet"),
    ("five_recovery_days", "Recovery Pro", "Logged 5 recovery or rest check-ins", "leaf"),
    ("first_reassessment", "Progress Check", "Completed a real-body reassessment", "scan"),
    ("rank_silver", "Silver — Consistency", "Reached the Silver rank", "shield"),
    ("rank_gold", "Gold — Development", "Reached the Gold rank", "award"),
    ("rank_platinum", "Platinum — Advanced", "Reached the Platinum rank", "trophy"),
    ("rank_diamond", "Diamond — Major achievement", "Reached the Diamond rank", "sparkles"),
]


def rank_for_xp(xp: int) -> dict:
    xp = max(0, int(xp))
    index = 0
    for i, rank in enumerate(RANKS):
        if xp >= rank["min_xp"]:
            index = i
    rank = RANKS[index]
    next_rank = RANKS[index + 1] if index + 1 < len(RANKS) else None
    ceiling = next_rank["min_xp"] if next_rank else rank["min_xp"] + 650
    span = max(1, ceiling - rank["min_xp"])
    into = max(0, xp - rank["min_xp"])
    progress = max(0.0, min(1.0, into / span))
    stage = 1 if index == 4 else min(3, 1 + int(progress * 3))
    rank_number = index * 3 + stage
    if index >= 4:
        factor = 1.0
    else:
        base = RANK_BASE_FACTORS[index]
        next_base = RANK_BASE_FACTORS[index + 1]
        # Evolution factor progresses inside the tier without jumping straight to the next tier.
        factor = base + progress * max(0.0, next_base - base - 0.04)
    return {
        "xp": xp,
        "rank": {
            "id": rank["id"],
            "label": rank["label"],
            "title": rank["title"],
            "motto": rank["title"],
            "min_xp": rank["min_xp"],
            "color": rank["color"],
            "summary": rank["summary"],
            "index": index,
            "stage": stage,
            "rank_number": rank_number,
            "floor": rank["min_xp"],
            "ceiling": ceiling,
            "xp_into_rank": into,
            "xp_span": span,
            "progress_pct": round(progress * 100),
            "simulated_progress": round(max(0.0, min(1.0, factor)), 4),
        },
        "next_rank": ({
            "id": next_rank["id"],
            "label": next_rank["label"],
            "title": next_rank["title"],
            "min_xp": next_rank["min_xp"],
            "xp_needed": max(0, next_rank["min_xp"] - xp),
            "color": next_rank["color"],
        } if next_rank else None),
        "ranks": RANKS,
    }


def _safe_float(value, fallback=0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return fallback


def _week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _desired_events(db: Session, user: User, profile, targets: dict, today: date) -> dict[str, dict]:
    events: dict[str, dict] = {}

    def put(key: str, category: str, xp: int, reason: str, day: date, evidence: dict | None = None) -> None:
        if xp <= 0:
            return
        if day > today:
            return
        events[key] = {
            "event_key": key,
            "category": category,
            "xp": int(xp),
            "reason": reason[:250],
            "date": min(day, today),
            "evidence": evidence or {},
        }

    # ---------------- Workouts ----------------
    workouts = list(db.scalars(select(Workout).where(Workout.user_id == user.id).order_by(Workout.date.asc(), Workout.id.asc())).all())
    valid_completed: list[Workout] = []
    for w in workouts:
        if w.status != "completed":
            continue
        if (w.focus or "").strip().lower() == "rest":
            continue
        if w.date > today:
            continue
        if not w.exercises:
            continue
        if w.completed_at is None or w.completed_at.date() > today:
            continue
        if w.duration_min is None or w.duration_min < 5:
            continue
        total_sets = sum(max(0, int(ex.sets or 0)) for ex in w.exercises)
        if total_sets < 1:
            continue
        valid_completed.append(w)
        put(
            f"workout:{w.id}:complete", "training", 30,
            f"Completed workout: {w.name}", w.date,
            {"workout_id": w.id, "focus": w.focus, "duration_min": w.duration_min},
        )
        # Volume/set reward is capped. Very high single-session set counts (>45) earn no volume bonus.
        if total_sets <= 45:
            set_xp = int(round(min(total_sets, 20) * 1.5))
            put(
                f"workout:{w.id}:sets", "sets", set_xp,
                f"{total_sets} planned set{'s' if total_sets != 1 else ''} completed", w.date,
                {"workout_id": w.id, "total_sets": total_sets, "bonus_cap_applied": total_sets > 20},
            )

    # Weekly consistency: each calendar week earns based on real completed sessions.
    weekly_target = max(1, min(7, int(targets.get("weekly_workout_target") or profile.training_frequency or 4)))
    by_week: dict[date, list[Workout]] = defaultdict(list)
    for w in valid_completed:
        by_week[_week_start(w.date)].append(w)
    for week_start, rows in sorted(by_week.items()):
        count = len(rows)
        xp = min(count, weekly_target) * 6
        put(
            f"consistency:{week_start.isoformat()}", "consistency", xp,
            f"Week of {week_start.strftime('%d %b')}: {count} of {weekly_target} sessions completed",
            min(today, week_start + timedelta(days=6)),
            {"sessions": count, "weekly_target": weekly_target},
        )

    # ---------------- Nutrition & hydration ----------------
    food_logs = list(db.scalars(select(FoodLog).where(FoodLog.user_id == user.id, FoodLog.date <= today)).all())
    foods_by_day: dict[date, list[FoodLog]] = defaultdict(list)
    for log in food_logs:
        foods_by_day[log.date].append(log)
    cal_target = _safe_float(targets.get("calorie_target"))
    protein_target = _safe_float(targets.get("protein_target_g"))
    for day, logs in sorted(foods_by_day.items()):
        calories = sum(_safe_float(l.calories) for l in logs)
        protein = sum(_safe_float(l.protein_g) for l in logs)
        put(
            f"nutrition:{day.isoformat()}:log", "nutrition", 5,
            f"Meals logged on {day.strftime('%d %b')}", day,
            {"meals": len(logs), "calories": round(calories)},
        )
        # Adherence bonus only for a safe, protein-adequate day — never starvation or extreme surplus.
        if cal_target > 0 and protein_target > 0:
            safe_low = max(1100.0, cal_target * 0.75)
            safe_high = cal_target * 1.15
            if safe_low <= calories <= safe_high and protein >= protein_target * 0.75:
                put(
                    f"nutrition:{day.isoformat()}:adherence", "adherence", 15,
                    f"Balanced nutrition day on {day.strftime('%d %b')}", day,
                    {"calories": round(calories), "calorie_target": round(cal_target), "protein_g": round(protein)},
                )

    water_logs = list(db.scalars(select(WaterLog).where(WaterLog.user_id == user.id, WaterLog.date <= today)).all())
    water_by_day: dict[date, int] = defaultdict(int)
    for w in water_logs:
        water_by_day[w.date] += int(w.amount_ml or 0)
    water_goal = max(500, int(targets.get("water_goal_ml") or 2500))
    hydrated_days = 0
    for day, ml in sorted(water_by_day.items()):
        if water_goal * 0.8 <= ml <= water_goal * 2.5:
            hydrated_days += 1
            put(
                f"hydration:{day.isoformat()}", "hydration", 5,
                f"Hydration goal reached on {day.strftime('%d %b')}", day,
                {"water_ml": ml, "water_goal_ml": water_goal},
            )

    # ---------------- Daily movement ----------------
    step_goal = max(1000, int(targets.get("step_goal") or 8000))
    activity_rows = list(db.scalars(select(ActivityDay).where(ActivityDay.user_id == user.id, ActivityDay.date <= today)).all())
    for row in activity_rows:
        if (row.steps or 0) >= step_goal:
            put(
                f"steps:{row.date.isoformat()}", "activity", 5,
                f"Step goal reached on {row.date.strftime('%d %b')}", row.date,
                {"steps": row.steps, "step_goal": step_goal},
            )

    # ---------------- Recovery check-ins ----------------
    recovery_rows = list(db.scalars(select(RecoveryLog).where(RecoveryLog.user_id == user.id, RecoveryLog.date <= today)).all())
    recovery_days = 0
    for row in recovery_rows:
        sleep_ok = (row.sleep_hours or 0) >= 7
        mobility_ok = (row.mobility_min or 0) >= 10
        if row.rest_day or sleep_ok or mobility_ok:
            recovery_days += 1
            put(
                f"recovery:{row.date.isoformat()}", "recovery", 10,
                f"Recovery check-in on {row.date.strftime('%d %b')}", row.date,
                {"rest_day": bool(row.rest_day), "sleep_hours": row.sleep_hours, "mobility_min": row.mobility_min},
            )

    # ---------------- Real body assessments ----------------
    from app.twin.models import BodyAssessment

    assessments = list(db.scalars(select(BodyAssessment).where(BodyAssessment.user_id == user.id).order_by(BodyAssessment.created_at.asc())).all())
    for assessment in assessments:
        if assessment.created_at and assessment.created_at.date() > today:
            continue
        xp = 20 if assessment.kind == "reassessment" else 10
        put(
            f"assessment:{assessment.id}", "assessment", xp,
            "Periodic real-body reassessment" if assessment.kind == "reassessment" else "Starting body assessment",
            assessment.date,
            {"assessment_id": assessment.id, "kind": assessment.kind, "confidence": assessment.confidence},
        )

    target = db.scalar(select(TargetPhysique).where(TargetPhysique.user_id == user.id))
    if target is not None:
        put(
            "target:selected", "onboarding", 10, f"Dream physique selected: {target.label}",
            target.created_at.date() if target.created_at else today,
            {"goal_type": target.goal_type},
        )

    # Attach context used for achievements.
    events["__context__"] = {
        "completed_workouts": len(valid_completed),
        "assessments": len(assessments),
        "reassessments": sum(1 for a in assessments if a.kind == "reassessment"),
        "logged_days": len(foods_by_day),
        "hydrated_days": hydrated_days,
        "recovery_days": recovery_days,
        "has_target": target is not None,
        "has_ai_plan": any("[twin-ai-plan]" in (w.notes or "") for w in workouts),
    }
    return events


def _sync_ledger(db: Session, user_id: int, desired: dict[str, dict]) -> dict[str, XpEvent]:
    existing = {e.event_key: e for e in db.scalars(select(XpEvent).where(XpEvent.user_id == user_id)).all()}
    # Remove ledger rows whose supporting record no longer exists or is no longer valid.
    for key, row in list(existing.items()):
        if key not in desired:
            db.delete(row)
            existing.pop(key, None)
    for key, item in desired.items():
        row = existing.get(key)
        if row is None:
            row = XpEvent(
                user_id=user_id,
                event_key=key,
                category=item["category"],
                xp=item["xp"],
                reason=item["reason"],
                evidence=item["evidence"],
                date=item["date"],
            )
            db.add(row)
            existing[key] = row
        else:
            row.category = item["category"]
            row.xp = item["xp"]
            row.reason = item["reason"]
            row.evidence = item["evidence"]
            row.date = item["date"]
    db.flush()
    return existing


def _sync_achievements(db: Session, user_id: int, ctx: dict, rank_index: int) -> list[AchievementAward]:
    earned_keys: set[str] = set()
    if ctx.get("assessments", 0) >= 1:
        earned_keys.add("first_twin_photo")
    if ctx.get("has_target"):
        earned_keys.add("first_target")
    if ctx.get("completed_workouts", 0) >= 1:
        earned_keys.add("first_workout")
    if ctx.get("completed_workouts", 0) >= 5:
        earned_keys.add("five_workouts")
    if ctx.get("completed_workouts", 0) >= 10:
        earned_keys.add("ten_workouts")
    if ctx.get("completed_workouts", 0) >= 20:
        earned_keys.add("twenty_workouts")
    if ctx.get("has_ai_plan"):
        earned_keys.add("first_plan")
    if ctx.get("logged_days", 0) >= 7:
        earned_keys.add("seven_logged_days")
    if ctx.get("hydrated_days", 0) >= 7:
        earned_keys.add("seven_hydrated_days")
    if ctx.get("recovery_days", 0) >= 5:
        earned_keys.add("five_recovery_days")
    if ctx.get("reassessments", 0) >= 1:
        earned_keys.add("first_reassessment")
    if rank_index >= 1:
        earned_keys.add("rank_silver")
    if rank_index >= 2:
        earned_keys.add("rank_gold")
    if rank_index >= 3:
        earned_keys.add("rank_platinum")
    if rank_index >= 4:
        earned_keys.add("rank_diamond")

    existing = {a.key: a for a in db.scalars(select(AchievementAward).where(AchievementAward.user_id == user_id)).all()}
    defs = {key: (label, desc, icon) for key, label, desc, icon in ACHIEVEMENT_DEFS}
    for key in earned_keys:
        if key in existing:
            continue
        label, desc, icon = defs[key]
        row = AchievementAward(user_id=user_id, key=key, label=label, description=desc, icon=icon, evidence={"auto": True})
        db.add(row)
        existing[key] = row
    db.flush()
    return list(existing.values())


def sync_progression(db: Session, user: User, today: date | None = None, commit: bool = False) -> dict:
    today = today or date.today()
    profile = get_or_create_profile(db, user)
    targets = calculate_targets(profile)
    desired = _desired_events(db, user, profile, targets, today)
    ctx = desired.pop("__context__", {})
    ledger = _sync_ledger(db, user.id, desired)

    total_xp = int(sum(e.xp for e in ledger.values()))
    rank_info = rank_for_xp(total_xp)
    rank = rank_info["rank"]
    achievements = _sync_achievements(db, user.id, ctx, rank["index"])

    state = db.scalar(select(GameEvolutionState).where(GameEvolutionState.user_id == user.id))
    if state is None:
        state = GameEvolutionState(user_id=user.id, outfit="studio_onyx")
        db.add(state)
        db.flush()
    state.xp = total_xp
    state.rank = rank["id"]
    state.simulated_progress = rank["simulated_progress"]
    state.last_synced_at = datetime.utcnow()
    db.flush()

    # Category breakdown (also used by the dashboard).
    cat_totals: dict[str, int] = defaultdict(int)
    for e in ledger.values():
        cat_totals[e.category] += int(e.xp)
    breakdown = [
        {"key": key, "label": CATEGORY_LABELS.get(key, key.replace("_", " ").title()), "xp": cat_totals.get(key, 0)}
        for key in CATEGORY_LABELS
    ]

    def achievement_payload(a: AchievementAward) -> dict:
        return {
            "key": a.key, "label": a.label, "description": a.description, "icon": a.icon,
            "earned": True, "earned_at": a.earned_at.isoformat() if a.earned_at else None,
        }

    earned_map = {a.key: a for a in achievements}
    achievements_payload = [
        achievement_payload(earned_map[key]) if key in earned_map else {
            "key": key, "label": label, "description": desc, "icon": icon, "earned": False, "earned_at": None,
        }
        for key, label, desc, icon in ACHIEVEMENT_DEFS
    ]
    recent = sorted(ledger.values(), key=lambda e: (e.date, e.id or 0), reverse=True)[:25]

    if commit:
        db.commit()

    return {
        "xp": total_xp,
        "rank": rank,
        "next_rank": rank_info["next_rank"],
        "ranks": RANKS,
        "simulated_progress": rank["simulated_progress"],
        "breakdown": breakdown,
        "achievements": achievements_payload,
        "earned_count": sum(1 for a in achievements_payload if a["earned"]),
        "recent_events": [
            {
                "key": e.event_key, "category": e.category, "label": CATEGORY_LABELS.get(e.category, e.category),
                "xp": e.xp, "reason": e.reason, "date": e.date.isoformat(),
            }
            for e in recent
        ],
        "safety_note": "XP only comes from server-validated records. Unsafe volume and starvation-level intake do not earn bonuses.",
    }
