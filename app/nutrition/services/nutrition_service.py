from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.nutrition.calculations.calculator import MEAL_TYPES, normalize_meal_type
from app.nutrition.models import FoodLog, WaterLog
from app.nutrition.repositories.food_repository import (
    get_food_log,
    list_food_logs,
    list_food_logs_for_day,
    list_water_logs,
)
from app.profiles.service import calculate_targets, get_or_create_profile
from app.users.models import User

MEAL_ORDER = ["breakfast", "morning_snack", "lunch", "evening_snack", "dinner"]
FIBER_TARGET_G = 30.0


def _round1(value: float) -> float:
    return round(float(value or 0), 1)


def serialize_food_log(log: FoodLog) -> dict:
    return {
        "id": log.id,
        "date": log.date.isoformat(),
        "meal_type": log.meal_type,
        "meal_type_label": MEAL_TYPES.get(log.meal_type, log.meal_type),
        "name": log.name,
        "weight_g": log.weight_g,
        "servings": log.servings,
        "calories": log.calories,
        "protein_g": log.protein_g,
        "carbs_g": log.carbs_g,
        "fat_g": log.fat_g,
        "fiber_g": log.fiber_g,
        "sugar_g": log.sugar_g,
        "sodium_mg": log.sodium_mg,
        "potassium_mg": log.potassium_mg,
        "calcium_mg": log.calcium_mg,
        "iron_mg": log.iron_mg,
        "vitamins": log.vitamins or [],
        "micronutrients": log.micronutrients or [],
        "ingredients": log.ingredients or [],
        "confidence": log.confidence,
        "confidence_label": "High" if log.confidence >= 0.8 else "Moderate" if log.confidence >= 0.55 else "Low",
        "source": log.source,
        "image_url": log.image_url,
        "notes": log.notes,
        "created_at": log.created_at.isoformat() if log.created_at else None,
    }


def _zero_totals() -> dict:
    return {
        "calories": 0.0, "protein_g": 0.0, "carbs_g": 0.0, "fat_g": 0.0, "fiber_g": 0.0, "sugar_g": 0.0,
        "sodium_mg": 0.0, "potassium_mg": 0.0, "calcium_mg": 0.0, "iron_mg": 0.0, "water_ml": 0,
    }


def macro_distribution(totals: dict) -> list[dict]:
    p = totals["protein_g"] * 4
    c = totals["carbs_g"] * 4
    f = totals["fat_g"] * 9
    total = p + c + f
    data = [("protein", "Protein", totals["protein_g"], p), ("carbs", "Carbohydrates", totals["carbs_g"], c), ("fat", "Fat", totals["fat_g"], f)]
    return [
        {"key": key, "label": label, "grams": _round1(grams), "calories": round(cal), "percent": round((cal / total * 100) if total else 0, 1)}
        for key, label, grams, cal in data
    ]


def _nutrition_observations(totals: dict, targets: dict, log_count: int) -> list[dict]:
    observations: list[dict] = []
    cal_target = targets.get("calorie_target") or 0
    protein_target = targets.get("protein_target_g") or 0
    water_goal = targets.get("water_goal_ml") or 2500
    if log_count == 0:
        return [{
            "kind": "neutral",
            "title": "No meals logged yet",
            "text": "Log your first meal to generate a nutrition observation for this day.",
            "confidence": 1.0,
        }]
    if cal_target:
        pct = totals["calories"] / cal_target * 100
        if pct > 110:
            observations.append({"kind": "attention", "title": "Calorie target exceeded", "text": f"You are {totals['calories'] - cal_target:.0f} kcal above your {cal_target:.0f} kcal target. Consider a lighter, protein-led next meal.", "confidence": 0.9})
        elif pct >= 88:
            observations.append({"kind": "positive", "title": "Calorie balance on target", "text": f"You have used {pct:.0f}% of your daily calorie target with {max(cal_target - totals['calories'], 0):.0f} kcal remaining.", "confidence": 0.9})
    if protein_target:
        ppct = totals["protein_g"] / protein_target * 100
        if ppct < 75:
            remaining = max(protein_target - totals["protein_g"], 0)
            observations.append({"kind": "attention", "title": "Protein is below pace", "text": f"You have logged {totals['protein_g']:.0f} g of a {protein_target:.0f} g protein target. About {remaining:.0f} g remains — lean dairy, tofu, fish, lentils or a shake can close the gap.", "confidence": 0.85})
        elif ppct <= 115:
            observations.append({"kind": "positive", "title": "Protein target in range", "text": f"Protein intake is {totals['protein_g']:.0f} g against a {protein_target:.0f} g target ({ppct:.0f}%).", "confidence": 0.9})
    if totals["fiber_g"] < FIBER_TARGET_G * 0.5 and totals["calories"] > 400:
        observations.append({"kind": "neutral", "title": "Fibre is trailing", "text": f"Fibre is at {totals['fiber_g']:.0f} g. Whole grains, legumes, fruit or vegetables would move you toward the {FIBER_TARGET_G:.0f} g reference.", "confidence": 0.75})
    if totals["water_ml"] < water_goal * 0.5:
        observations.append({"kind": "attention", "title": "Hydration needs attention", "text": f"You have logged {totals['water_ml']} ml of a {water_goal} ml hydration goal.", "confidence": 0.9})
    if not observations:
        observations.append({"kind": "neutral", "title": "Nutrition is taking shape", "text": "Keep logging meals and hydration to sharpen your daily observation.", "confidence": 0.7})
    return observations


def daily_summary(db: Session, user: User, day: date) -> dict:
    profile = get_or_create_profile(db, user)
    targets_raw = calculate_targets(profile)
    logs = list_food_logs_for_day(db, user.id, day)
    waters = list(db.scalars(select(WaterLog).where(WaterLog.user_id == user.id, WaterLog.date == day).order_by(WaterLog.created_at.asc())).all())

    totals = _zero_totals()
    grouped: dict[str, list[dict]] = {key: [] for key in MEAL_ORDER}
    for log in logs:
        totals["calories"] += log.calories
        totals["protein_g"] += log.protein_g
        totals["carbs_g"] += log.carbs_g
        totals["fat_g"] += log.fat_g
        totals["fiber_g"] += log.fiber_g
        totals["sugar_g"] += log.sugar_g
        totals["sodium_mg"] += log.sodium_mg
        totals["potassium_mg"] += log.potassium_mg
        totals["calcium_mg"] += log.calcium_mg
        totals["iron_mg"] += log.iron_mg
        grouped.setdefault(log.meal_type, []).append(serialize_food_log(log))
    totals["water_ml"] = sum(w.amount_ml for w in waters)
    for key in ("calories", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "sodium_mg", "potassium_mg", "calcium_mg", "iron_mg"):
        totals[key] = _round1(totals[key])

    targets = {
        "calorie_target": targets_raw["calorie_target"],
        "maintenance_calories": targets_raw["maintenance_calories"],
        "protein_target_g": targets_raw["protein_target_g"],
        "carb_target_g": targets_raw["carb_target_g"],
        "fat_target_g": targets_raw["fat_target_g"],
        "fiber_target_g": FIBER_TARGET_G,
        "water_goal_ml": targets_raw["water_goal_ml"],
        "step_goal": targets_raw["step_goal"],
    }

    def pct(value: float, target: float) -> float:
        return round((value / target * 100) if target else 0, 1)

    percent = {
        "calories": pct(totals["calories"], targets["calorie_target"]),
        "protein": pct(totals["protein_g"], targets["protein_target_g"]),
        "carbs": pct(totals["carbs_g"], targets["carb_target_g"]),
        "fat": pct(totals["fat_g"], targets["fat_target_g"]),
        "fiber": pct(totals["fiber_g"], targets["fiber_target_g"]),
        "water": pct(totals["water_ml"], targets["water_goal_ml"]),
    }
    remaining = {
        "calories": round(targets["calorie_target"] - totals["calories"]),
        "protein_g": round(targets["protein_target_g"] - totals["protein_g"], 1),
        "carbs_g": round(targets["carb_target_g"] - totals["carbs_g"], 1),
        "fat_g": round(targets["fat_target_g"] - totals["fat_g"], 1),
        "water_ml": max(targets["water_goal_ml"] - totals["water_ml"], 0),
    }

    return {
        "date": day.isoformat(),
        "targets": targets,
        "totals": totals,
        "remaining": remaining,
        "percent": percent,
        "macro_distribution": macro_distribution(totals),
        "meals": [
            {"key": key, "label": MEAL_TYPES[key], "items": grouped.get(key, []), "calories": _round1(sum(i["calories"] for i in grouped.get(key, [])))}
            for key in MEAL_ORDER
        ],
        "water_logs": [{"id": w.id, "amount_ml": w.amount_ml, "created_at": w.created_at.isoformat() if w.created_at else None} for w in waters],
        "log_count": len(logs),
        "has_data": bool(logs or waters),
        "observations": _nutrition_observations(totals, targets, len(logs)),
    }


def add_meal(db: Session, user: User, analysis: dict, day: date, image_url: str | None = None) -> FoodLog:
    log = FoodLog(
        user_id=user.id,
        date=day,
        meal_type=normalize_meal_type(analysis.get("meal_type")),
        name=analysis.get("display_name") or analysis.get("recognized_name") or analysis.get("input_name") or "Food",
        weight_g=float(analysis.get("weight_g") or 100),
        servings=float(analysis.get("servings") or 1),
        calories=float(analysis.get("calories") or 0),
        protein_g=float(analysis.get("protein_g") or 0),
        carbs_g=float(analysis.get("carbs_g") or 0),
        fat_g=float(analysis.get("fat_g") or 0),
        fiber_g=float(analysis.get("fiber_g") or 0),
        sugar_g=float(analysis.get("sugar_g") or 0),
        sodium_mg=float(analysis.get("sodium_mg") or 0),
        potassium_mg=float(analysis.get("potassium_mg") or 0),
        calcium_mg=float(analysis.get("calcium_mg") or 0),
        iron_mg=float(analysis.get("iron_mg") or 0),
        vitamins=analysis.get("vitamins") or [],
        micronutrients=analysis.get("micronutrients") or [],
        ingredients=analysis.get("ingredients") or [],
        confidence=float(analysis.get("confidence") or 0.5),
        source=analysis.get("source") or "database_estimate",
        image_url=image_url or analysis.get("image_url"),
        notes=analysis.get("notes"),
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


def delete_meal(db: Session, user: User, log_id: int) -> None:
    log = get_food_log(db, user.id, log_id)
    if log:
        db.delete(log)
        db.commit()


def add_water(db: Session, user: User, amount_ml: int, day: date) -> WaterLog:
    water = WaterLog(user_id=user.id, date=day, amount_ml=amount_ml)
    db.add(water)
    db.commit()
    db.refresh(water)
    return water


def undo_water(db: Session, user: User, day: date) -> bool:
    water = db.scalar(
        select(WaterLog).where(WaterLog.user_id == user.id, WaterLog.date == day).order_by(WaterLog.created_at.desc(), WaterLog.id.desc()).limit(1)
    )
    if not water:
        return False
    db.delete(water)
    db.commit()
    return True


def nutrition_history(db: Session, user: User, days: int = 30) -> dict:
    profile = get_or_create_profile(db, user)
    targets = calculate_targets(profile)
    days = max(7, min(days, 365))
    end = date.today()
    start = end - timedelta(days=days - 1)
    logs = list_food_logs(db, user.id, start, end)
    waters = list_water_logs(db, user.id, start, end)

    by_day: dict[date, list[FoodLog]] = defaultdict(list)
    for log in logs:
        by_day[log.date].append(log)
    water_by_day: dict[date, int] = defaultdict(int)
    for water in waters:
        water_by_day[water.date] += water.amount_ml

    all_dates = sorted(set(by_day.keys()) | set(water_by_day.keys()))
    daily = []
    for day in all_dates:
        day_logs = by_day.get(day, [])
        calories = round(sum(l.calories for l in day_logs))
        protein = _round1(sum(l.protein_g for l in day_logs))
        carbs = _round1(sum(l.carbs_g for l in day_logs))
        fat = _round1(sum(l.fat_g for l in day_logs))
        fiber = _round1(sum(l.fiber_g for l in day_logs))
        daily.append({
            "date": day.isoformat(),
            "label": day.strftime("%d %b"),
            "weekday": day.strftime("%a"),
            "calories": calories,
            "protein_g": protein,
            "carbs_g": carbs,
            "fat_g": fat,
            "fiber_g": fiber,
            "water_ml": water_by_day.get(day, 0),
            "meal_count": len(day_logs),
            "calorie_target": targets["calorie_target"],
            "protein_target_g": targets["protein_target_g"],
            "protein_hit": protein >= targets["protein_target_g"] * 0.9 if targets["protein_target_g"] else False,
            "logged": bool(day_logs),
        })

    weekly_map: dict[str, list[dict]] = defaultdict(list)
    monthly_map: dict[str, list[dict]] = defaultdict(list)
    for row in daily:
        d = date.fromisoformat(row["date"])
        year, week, _ = d.isocalendar()
        weekly_map[f"{year}-W{week:02d}"].append(row)
        monthly_map[d.strftime("%Y-%m")].append(row)

    weekly = []
    for key, rows in sorted(weekly_map.items()):
        logged_rows = [r for r in rows if r["logged"]]
        weekly.append({
            "key": key,
            "label": date.fromisoformat(rows[0]["date"]).strftime("%d %b"),
            "avg_calories": round(sum(r["calories"] for r in logged_rows) / len(logged_rows)) if logged_rows else 0,
            "avg_protein_g": _round1(sum(r["protein_g"] for r in logged_rows) / len(logged_rows)) if logged_rows else 0,
            "total_calories": round(sum(r["calories"] for r in rows)),
            "logged_days": len(logged_rows),
            "avg_water_ml": round(sum(r["water_ml"] for r in rows) / max(len(rows), 1)),
        })

    monthly = []
    for key, rows in sorted(monthly_map.items()):
        logged_rows = [r for r in rows if r["logged"]]
        if not logged_rows:
            continue
        monthly.append({
            "key": key,
            "label": date.fromisoformat(rows[0]["date"]).strftime("%b %Y"),
            "avg_calories": round(sum(r["calories"] for r in logged_rows) / len(logged_rows)),
            "avg_protein_g": _round1(sum(r["protein_g"] for r in logged_rows) / len(logged_rows)),
            "avg_water_ml": round(sum(r["water_ml"] for r in rows) / len(rows)),
            "logged_days": len(logged_rows),
            "protein_target_days": sum(1 for r in logged_rows if r["protein_hit"]),
        })

    food_totals: dict[str, dict] = {}
    for log in logs:
        entry = food_totals.setdefault(log.name, {"name": log.name, "count": 0, "calories": 0.0, "protein_g": 0.0, "carbs_g": 0.0, "fat_g": 0.0})
        entry["count"] += 1
        entry["calories"] += log.calories
        entry["protein_g"] += log.protein_g
        entry["carbs_g"] += log.carbs_g
        entry["fat_g"] += log.fat_g
    top_foods = sorted(
        [
            {
                **v,
                "calories": round(v["calories"] / max(v["count"], 1)),
                "protein_g": _round1(v["protein_g"] / max(v["count"], 1)),
                "carbs_g": _round1(v["carbs_g"] / max(v["count"], 1)),
                "fat_g": _round1(v["fat_g"] / max(v["count"], 1)),
            }
            for v in food_totals.values()
        ],
        key=lambda x: x["count"],
        reverse=True,
    )[:8]

    logged_days = [r for r in daily if r["logged"]]
    protein_days = sum(1 for r in logged_days if r["protein_hit"])
    hydration_days = sum(1 for r in daily if r["water_ml"] >= targets["water_goal_ml"])
    meal_history = [serialize_food_log(log) for log in sorted(logs, key=lambda x: (x.date, x.created_at or x.created_at), reverse=True)[:40]]

    observation = "Log a few days of meals to unlock weekly nutrition intelligence."
    if logged_days:
        avg_cal = round(sum(r["calories"] for r in logged_days) / len(logged_days))
        avg_pro = _round1(sum(r["protein_g"] for r in logged_days) / len(logged_days))
        delta = avg_cal - targets["calorie_target"]
        direction = "above" if delta > 0 else "below"
        observation = (
            f"Across {len(logged_days)} logged day{'s' if len(logged_days) != 1 else ''}, average intake is {avg_cal} kcal "
            f"({abs(delta)} kcal {direction} your {targets['calorie_target']} kcal target) with {avg_pro} g average protein. "
            f"Protein target achieved on {protein_days} of {len(logged_days)} logged days."
        )

    return {
        "days": days,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "targets": targets,
        "series": daily,
        "weekly": weekly,
        "monthly": monthly,
        "meal_history": meal_history,
        "top_foods": top_foods,
        "protein": {
            "target_g": targets["protein_target_g"],
            "avg_g": _round1(sum(r["protein_g"] for r in logged_days) / len(logged_days)) if logged_days else 0,
            "target_days": protein_days,
            "total_days": len(logged_days),
        },
        "hydration": {
            "goal_ml": targets["water_goal_ml"],
            "avg_ml": round(sum(r["water_ml"] for r in daily) / len(daily)) if daily else 0,
            "days_on_target": hydration_days,
            "days_tracked": len(daily),
        },
        "ai_observation": {
            "observation": observation,
            "confidence": 0.85 if len(logged_days) >= 7 else 0.55 if logged_days else 0.2,
            "data_quality": "good" if len(logged_days) >= 7 else "limited" if logged_days else "empty",
        },
        "has_data": bool(logged_days),
    }
