"""Nutrition planning and adherence summaries coupled to the Twin's workout plan."""

from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.nutrition.models import FoodLog, WaterLog
from app.profiles.service import calculate_composition, calculate_targets, get_or_create_profile
from app.twin.goals import GOALS_BY_ID
from app.twin.models import BodyAssessment, NutritionPreference, RecoveryLog, TargetPhysique
from app.users.models import User

DIET_STYLES = [
    {"id": "balanced", "label": "Balanced", "note": "No specific restrictions."},
    {"id": "high_protein", "label": "High protein", "note": "Protein-forward meals for training recovery."},
    {"id": "vegetarian", "label": "Vegetarian", "note": "No meat or fish; dairy and eggs may be included."},
    {"id": "vegan", "label": "Vegan", "note": "Plant-based only."},
    {"id": "pescatarian", "label": "Pescatarian", "note": "Vegetarian plus fish and seafood."},
    {"id": "mediterranean", "label": "Mediterranean", "note": "Fish, olive oil, legumes, vegetables and whole grains."},
    {"id": "low_carb", "label": "Lower carb", "note": "Fewer starches and grains, more protein and vegetables."},
    {"id": "dairy_free", "label": "Dairy-free", "note": "No milk, yoghurt, cheese or butter."},
    {"id": "gluten_free", "label": "Gluten-free", "note": "No wheat, barley or rye."},
    {"id": "halal", "label": "Halal", "note": "Halal-compatible protein choices."},
    {"id": "kosher", "label": "Kosher", "note": "No pork or shellfish; includes vegetarian options."},
]
DIET_IDS = {d["id"] for d in DIET_STYLES}

ALLERGEN_KEYWORDS = {
    "dairy": ("dairy", "milk", "lactose", "cheese", "yogurt", "yoghurt", "butter", "paneer", "ghee", "cream", "whey"),
    "gluten": ("gluten", "wheat", "barley", "rye", "bread", "roti", "tortilla", "pasta", "oats", "couscous", "bulgur"),
    "nuts": ("nut", "peanut", "almond", "cashew", "walnut", "pistachio", "hazelnut", "pecan"),
    "eggs": ("egg",),
    "soy": ("soy", "tofu", "edamame", "tempeh"),
    "fish": ("fish", "salmon", "tuna", "cod", "sardine", "mackerel"),
    "shellfish": ("shrimp", "prawn", "shellfish", "crab", "lobster"),
    "sesame": ("sesame", "tahini", "hummus"),
    "sesame_oil": ("sesame",),
}
ALLERGEN_LABELS = {
    "dairy": "Dairy", "gluten": "Gluten", "nuts": "Nuts", "eggs": "Eggs", "soy": "Soy",
    "fish": "Fish", "shellfish": "Shellfish", "sesame": "Sesame",
}

MEAL_LIBRARY: list[dict] = [
    {
        "name": "Greek yogurt, berry and oat bowl", "slots": ["breakfast", "morning_snack"],
        "desc": "Thick yoghurt topped with mixed berries, rolled oats, chia and a spoon of almond butter.",
        "calories": 430, "protein_g": 32, "carbs_g": 48, "fat_g": 12,
        "tags": ["balanced", "high_protein", "vegetarian", "mediterranean"], "allergens": ["dairy", "nuts"],
        "ingredients": ["greek yogurt", "mixed berries", "rolled oats", "chia seeds", "almond butter"], "prep_min": 5,
    },
    {
        "name": "Masala tofu scramble with toast", "slots": ["breakfast"],
        "desc": "Turmeric-spiced tofu with peppers, onion and tomato served with wholegrain toast.",
        "calories": 420, "protein_g": 28, "carbs_g": 40, "fat_g": 16,
        "tags": ["vegan", "vegetarian", "dairy_free", "high_protein", "halal"], "allergens": ["soy", "gluten"],
        "ingredients": ["firm tofu", "bell pepper", "onion", "tomato", "wholegrain bread", "olive oil"], "prep_min": 15,
    },
    {
        "name": "Banana peanut butter overnight oats", "slots": ["breakfast", "morning_snack"],
        "desc": "Oats soaked with oat milk, banana, cinnamon and peanut butter.",
        "calories": 450, "protein_g": 18, "carbs_g": 62, "fat_g": 16,
        "tags": ["vegan", "vegetarian", "dairy_free", "balanced", "halal", "kosher"], "allergens": ["gluten", "nuts"],
        "ingredients": ["rolled oats", "oat milk", "banana", "peanut butter", "cinnamon"], "prep_min": 5,
    },
    {
        "name": "Paneer bhurji with roti and salad", "slots": ["lunch", "dinner"],
        "desc": "Scrambled paneer with tomato, capsicum and spices, served with wholewheat roti and cucumber salad.",
        "calories": 560, "protein_g": 34, "carbs_g": 50, "fat_g": 24,
        "tags": ["vegetarian", "high_protein", "balanced"], "allergens": ["dairy", "gluten"],
        "ingredients": ["paneer", "tomato", "capsicum", "wholewheat roti", "cucumber", "olive oil"], "prep_min": 20,
    },
    {
        "name": "Grilled chicken quinoa bowl", "slots": ["lunch", "dinner"],
        "desc": "Grilled chicken breast over quinoa, roasted vegetables and leafy greens with lemon dressing.",
        "calories": 540, "protein_g": 45, "carbs_g": 48, "fat_g": 16,
        "tags": ["balanced", "high_protein", "gluten_free", "dairy_free", "halal"], "allergens": [],
        "ingredients": ["chicken breast", "quinoa", "broccoli", "carrot", "spinach", "olive oil", "lemon"], "prep_min": 25,
    },
    {
        "name": "Salmon, potato and greens traybake", "slots": ["lunch", "dinner"],
        "desc": "Roasted salmon fillet with baby potatoes, green beans and dill.",
        "calories": 560, "protein_g": 40, "carbs_g": 42, "fat_g": 24,
        "tags": ["balanced", "high_protein", "pescatarian", "mediterranean", "gluten_free", "dairy_free", "halal"], "allergens": ["fish"],
        "ingredients": ["salmon fillet", "baby potatoes", "green beans", "olive oil", "dill", "lemon"], "prep_min": 30,
    },
    {
        "name": "Rajma brown rice bowl", "slots": ["lunch", "dinner"],
        "desc": "Kidney bean curry with brown rice, cucumber salad and a squeeze of lime.",
        "calories": 520, "protein_g": 22, "carbs_g": 82, "fat_g": 10,
        "tags": ["vegan", "vegetarian", "dairy_free", "gluten_free", "balanced", "halal", "kosher"], "allergens": [],
        "ingredients": ["kidney beans", "brown rice", "tomato", "onion", "cucumber", "olive oil"], "prep_min": 25,
    },
    {
        "name": "Dal tadka, rice and sauteed greens", "slots": ["lunch", "dinner"],
        "desc": "Yellow lentils with cumin tempering, steamed rice and garlic spinach.",
        "calories": 480, "protein_g": 20, "carbs_g": 74, "fat_g": 11,
        "tags": ["vegan", "vegetarian", "dairy_free", "gluten_free", "balanced", "halal", "kosher"], "allergens": [],
        "ingredients": ["yellow lentils", "basmati rice", "spinach", "cumin", "garlic", "olive oil"], "prep_min": 25,
    },
    {
        "name": "Chicken and vegetable stir-fry with rice", "slots": ["lunch", "dinner"],
        "desc": "Lean chicken strips with broccoli, peppers and ginger over jasmine rice.",
        "calories": 540, "protein_g": 42, "carbs_g": 58, "fat_g": 14,
        "tags": ["balanced", "high_protein", "dairy_free", "gluten_free", "halal"], "allergens": ["soy"],
        "ingredients": ["chicken breast", "broccoli", "bell pepper", "jasmine rice", "ginger", "low-sodium soy sauce"], "prep_min": 20,
    },
    {
        "name": "Chickpea and roasted veg couscous salad", "slots": ["lunch", "evening_snack"],
        "desc": "Chickpeas, courgette, peppers and herbs tossed with fluffy couscous and lemon.",
        "calories": 430, "protein_g": 17, "carbs_g": 64, "fat_g": 12,
        "tags": ["vegetarian", "vegan", "dairy_free", "mediterranean", "balanced", "halal", "kosher"], "allergens": ["gluten"],
        "ingredients": ["chickpeas", "couscous", "courgette", "bell pepper", "lemon", "olive oil", "parsley"], "prep_min": 20,
    },
    {
        "name": "Tuna and white bean salad", "slots": ["lunch", "evening_snack"],
        "desc": "Tuna, cannellini beans, cherry tomatoes and rocket with olive oil.",
        "calories": 400, "protein_g": 36, "carbs_g": 30, "fat_g": 14,
        "tags": ["high_protein", "pescatarian", "mediterranean", "gluten_free", "dairy_free", "balanced"], "allergens": ["fish"],
        "ingredients": ["tuna", "cannellini beans", "cherry tomatoes", "rocket", "olive oil", "lemon"], "prep_min": 8,
    },
    {
        "name": "Lentil and vegetable soup with bread", "slots": ["lunch", "dinner"],
        "desc": "Hearty green lentil soup with carrots, celery and a slice of wholegrain bread.",
        "calories": 400, "protein_g": 20, "carbs_g": 62, "fat_g": 8,
        "tags": ["vegan", "vegetarian", "dairy_free", "balanced", "halal", "kosher"], "allergens": ["gluten"],
        "ingredients": ["green lentils", "carrot", "celery", "onion", "wholegrain bread", "olive oil"], "prep_min": 30,
    },
    {
        "name": "Grilled chicken salad with avocado", "slots": ["dinner", "lunch"],
        "desc": "Chicken breast over mixed leaves, avocado, cherry tomatoes and pumpkin seeds.",
        "calories": 460, "protein_g": 42, "carbs_g": 18, "fat_g": 24,
        "tags": ["high_protein", "low_carb", "gluten_free", "dairy_free", "balanced", "halal", "mediterranean"], "allergens": [],
        "ingredients": ["chicken breast", "mixed leaves", "avocado", "cherry tomatoes", "pumpkin seeds", "olive oil"], "prep_min": 15,
    },
    {
        "name": "Tofu and vegetable rice bowl", "slots": ["dinner", "lunch"],
        "desc": "Crispy tofu with bok choy, carrots and rice in a ginger-lime dressing.",
        "calories": 480, "protein_g": 24, "carbs_g": 60, "fat_g": 16,
        "tags": ["vegan", "vegetarian", "dairy_free", "balanced", "halal"], "allergens": ["soy", "sesame"],
        "ingredients": ["firm tofu", "bok choy", "carrot", "rice", "ginger", "lime", "sesame oil"], "prep_min": 20,
    },
    {
        "name": "Egg and vegetable omelette with toast", "slots": ["breakfast", "dinner"],
        "desc": "Three-egg omelette with spinach, mushrooms and tomato served with wholegrain toast.",
        "calories": 410, "protein_g": 26, "carbs_g": 34, "fat_g": 18,
        "tags": ["vegetarian", "high_protein", "balanced", "halal", "kosher"], "allergens": ["eggs", "gluten", "dairy"],
        "ingredients": ["eggs", "spinach", "mushrooms", "tomato", "wholegrain bread", "olive oil"], "prep_min": 12,
    },
    {
        "name": "Cottage cheese and fruit plate", "slots": ["morning_snack", "evening_snack", "bedtime_snack"],
        "desc": "Cottage cheese with apple slices, berries and a sprinkle of cinnamon.",
        "calories": 260, "protein_g": 24, "carbs_g": 26, "fat_g": 6,
        "tags": ["high_protein", "vegetarian", "balanced", "gluten_free"], "allergens": ["dairy"],
        "ingredients": ["cottage cheese", "apple", "mixed berries", "cinnamon"], "prep_min": 4,
    },
    {
        "name": "Roasted chickpeas and veggie sticks", "slots": ["evening_snack", "morning_snack", "bedtime_snack"],
        "desc": "Spiced roasted chickpeas with cucumber, carrot and hummus.",
        "calories": 250, "protein_g": 12, "carbs_g": 34, "fat_g": 8,
        "tags": ["vegan", "vegetarian", "dairy_free", "gluten_free", "balanced", "mediterranean", "halal", "kosher"], "allergens": ["sesame"],
        "ingredients": ["chickpeas", "cucumber", "carrot", "hummus", "olive oil", "paprika"], "prep_min": 8,
    },
    {
        "name": "Protein smoothie with oats and banana", "slots": ["morning_snack", "evening_snack", "breakfast"],
        "desc": "Whey or plant protein blended with banana, oats and milk of choice.",
        "calories": 330, "protein_g": 28, "carbs_g": 42, "fat_g": 6,
        "tags": ["high_protein", "vegetarian", "balanced"], "allergens": ["dairy", "gluten"],
        "ingredients": ["protein powder", "banana", "rolled oats", "milk", "cinnamon"], "prep_min": 5,
    },
    {
        "name": "Boiled eggs with fruit", "slots": ["morning_snack", "evening_snack"],
        "desc": "Two boiled eggs with an apple or orange for a simple protein snack.",
        "calories": 260, "protein_g": 15, "carbs_g": 24, "fat_g": 12,
        "tags": ["high_protein", "vegetarian", "gluten_free", "dairy_free", "balanced", "halal", "kosher", "low_carb"], "allergens": ["eggs"],
        "ingredients": ["eggs", "apple"], "prep_min": 8,
    },
    {
        "name": "Leftover chicken or paneer wrap", "slots": ["evening_snack", "lunch"],
        "desc": "Wholegrain wrap with leftover chicken or paneer, crunchy salad and yoghurt dressing.",
        "calories": 420, "protein_g": 32, "carbs_g": 42, "fat_g": 14,
        "tags": ["high_protein", "balanced", "halal"], "allergens": ["gluten", "dairy"],
        "ingredients": ["wholegrain wrap", "chicken breast", "lettuce", "tomato", "yogurt"], "prep_min": 10,
    },
    {
        "name": "Berry tofu smoothie bowl", "slots": ["breakfast", "morning_snack"],
        "desc": "Silken tofu blended with berries and banana, topped with granola and seeds.",
        "calories": 380, "protein_g": 22, "carbs_g": 52, "fat_g": 10,
        "tags": ["vegan", "vegetarian", "dairy_free", "balanced", "halal"], "allergens": ["soy", "gluten", "nuts", "sesame"],
        "ingredients": ["silken tofu", "mixed berries", "banana", "granola", "chia seeds"], "prep_min": 6,
    },
]

SLOT_LABELS = {
    "breakfast": "Breakfast", "morning_snack": "Morning snack", "lunch": "Lunch", "evening_snack": "Evening snack",
    "dinner": "Dinner", "bedtime_snack": "Optional evening snack",
}
SLOT_PLANS = {
    2: [("lunch", 0.45), ("dinner", 0.55)],
    3: [("breakfast", 0.25), ("lunch", 0.35), ("dinner", 0.40)],
    4: [("breakfast", 0.25), ("lunch", 0.33), ("evening_snack", 0.12), ("dinner", 0.30)],
    5: [("breakfast", 0.22), ("morning_snack", 0.10), ("lunch", 0.30), ("evening_snack", 0.10), ("dinner", 0.28)],
    6: [("breakfast", 0.20), ("morning_snack", 0.08), ("lunch", 0.27), ("evening_snack", 0.10), ("dinner", 0.27), ("bedtime_snack", 0.08)],
}


def _r(value: float, digits: int = 0) -> float:
    return round(float(value), digits)


def get_or_create_preference(db: Session, user: User) -> NutritionPreference:
    pref = db.scalar(select(NutritionPreference).where(NutritionPreference.user_id == user.id))
    if pref is None:
        pref = NutritionPreference(user_id=user.id, diet_style="balanced", meals_per_day=3)
        db.add(pref)
        db.flush()
    return pref


def _parse_list(text: str | None) -> list[str]:
    if not text:
        return []
    parts = []
    for chunk in str(text).replace("\n", ",").replace(";", ",").split(","):
        c = chunk.strip().lower()
        if c:
            parts.append(c)
    return parts


def _meal_blocked(meal: dict, diet_style: str, allergy_tokens: list[str], dislike_tokens: list[str]) -> bool:
    tags = set(meal.get("tags") or [])
    if diet_style != "balanced" and diet_style not in tags:
        return True
    allergens = set(meal.get("allergens") or [])
    haystack = " ".join([meal["name"].lower(), " ".join(meal.get("ingredients") or [])])
    for token in allergy_tokens:
        for allergen, keywords in ALLERGEN_KEYWORDS.items():
            if token == allergen or any(k in token for k in keywords) or token in allergen:
                if allergen in allergens:
                    return True
                if any(k in haystack for k in keywords):
                    return True
    for token in dislike_tokens:
        if len(token) >= 3 and token in haystack:
            return True
    return False


def _pick_meal(slot: str, diet_style: str, allergy_tokens: list[str], dislike_tokens: list[str], seed: int, used: set[str]) -> dict:
    candidates = [
        m for m in MEAL_LIBRARY
        if slot in m["slots"] and not _meal_blocked(m, diet_style, allergy_tokens, dislike_tokens)
    ]
    if not candidates:
        # Relax slot restriction first, then diet if still empty — always keep allergies.
        candidates = [m for m in MEAL_LIBRARY if not _meal_blocked(m, diet_style, allergy_tokens, dislike_tokens)]
    if not candidates:
        candidates = [m for m in MEAL_LIBRARY if not _meal_blocked(m, "balanced", allergy_tokens, [])]
    if not candidates:
        return {
            "name": "Simple balanced plate", "slots": [slot], "desc": "A palm of protein, a fist of vegetables, a cupped hand of whole grains and a thumb of healthy fats.",
            "calories": 450, "protein_g": 30, "carbs_g": 45, "fat_g": 15, "tags": ["balanced"], "allergens": [],
            "ingredients": ["protein of choice", "mixed vegetables", "whole grains", "olive oil"], "prep_min": 15,
        }
    fresh = [m for m in candidates if m["name"] not in used] or candidates
    choice = fresh[(seed + len(used)) % len(fresh)]
    used.add(choice["name"])
    return choice


def build_meal_plan(
    plan_calories: int, protein_target_g: float, meals_per_day: int, diet_style: str,
    allergies: str | None, dislikes: str | None, day_type: str = "training",
) -> dict:
    meals_per_day = max(2, min(6, int(meals_per_day or 3)))
    slots = SLOT_PLANS[meals_per_day]
    protein_scale = 1.0
    carb_shift = 0.0
    if day_type == "training":
        carb_shift = 0.10
    elif day_type == "rest":
        carb_shift = -0.10
    allergy_tokens = _parse_list(allergies)
    dislike_tokens = _parse_list(dislikes)
    used: set[str] = set()
    meals = []
    for idx, (slot, share) in enumerate(slots):
        template = _pick_meal(slot, diet_style, allergy_tokens, dislike_tokens, idx + 1, used)
        slot_cal = plan_calories * share * (1.0 + (carb_shift * 0.35 if slot in {"breakfast", "lunch", "morning_snack"} else 0.0))
        scale = slot_cal / max(1.0, float(template["calories"]))
        scale = max(0.4, min(2.4, scale))
        protein = template["protein_g"] * scale
        carbs = template["carbs_g"] * scale * (1 + carb_shift)
        fat = template["fat_g"] * scale * (1 - carb_shift * 0.5)
        meals.append({
            "slot": slot,
            "slot_label": SLOT_LABELS.get(slot, slot.title()),
            "name": template["name"],
            "description": template["desc"],
            "calories": round(template["calories"] * scale),
            "protein_g": _r(protein, 1),
            "carbs_g": _r(carbs, 1),
            "fat_g": _r(fat, 1),
            "portion_scale": round(scale, 2),
            "portion_note": f"~{round(scale, 2)}x the base recipe serving shown" + (" (adjust to your hunger and training)" if day_type == "training" else ""),
            "ingredients": template["ingredients"],
            "tags": template["tags"],
            "prep_min": template["prep_min"],
        })
    total = {
        "calories": sum(m["calories"] for m in meals),
        "protein_g": _r(sum(m["protein_g"] for m in meals), 1),
        "carbs_g": _r(sum(m["carbs_g"] for m in meals), 1),
        "fat_g": _r(sum(m["fat_g"] for m in meals), 1),
    }
    return {
        "day_type": day_type,
        "meals_per_day": meals_per_day,
        "meals": meals,
        "totals": total,
        "target": {"calories": plan_calories, "protein_g": round(protein_target_g)},
        "note": (
            "Training-day meals add a little carbohydrate around the workout; rest days trim carbs slightly and keep protein steady."
            if day_type == "training" else
            "Rest-day meals keep protein high and shift a small amount of carbohydrate toward vegetables and healthy fats."
        ),
    }


def nutrition_adherence(db: Session, user: User, targets: dict, today: date | None = None) -> dict:
    """Adherence computed ONLY from real logged meals and water in the last 7 days."""
    today = today or date.today()
    start = today - timedelta(days=6)
    logs = list(db.scalars(select(FoodLog).where(FoodLog.user_id == user.id, FoodLog.date >= start, FoodLog.date <= today)).all())
    water = list(db.scalars(select(WaterLog).where(WaterLog.user_id == user.id, WaterLog.date >= start, WaterLog.date <= today)).all())
    by_day: dict[date, list[FoodLog]] = {}
    for log in logs:
        by_day.setdefault(log.date, []).append(log)
    water_by_day: dict[date, int] = {}
    for row in water:
        water_by_day[row.date] = water_by_day.get(row.date, 0) + int(row.amount_ml or 0)

    cal_target = float(targets.get("calorie_target") or 0)
    protein_target = float(targets.get("protein_target_g") or 0)
    water_goal = float(targets.get("water_goal_ml") or 2500)
    today_logs = by_day.get(today, [])
    today_cal = sum(l.calories for l in today_logs)
    today_protein = sum(l.protein_g for l in today_logs)
    today_carbs = sum(l.carbs_g for l in today_logs)
    today_fat = sum(l.fat_g for l in today_logs)
    today_water = water_by_day.get(today, 0)

    log_days = 0
    in_band_days = 0
    protein_days = 0
    water_days = 0
    total_cal = 0.0
    total_protein = 0.0
    for offset in range(7):
        d = today - timedelta(days=offset)
        day_logs = by_day.get(d, [])
        if day_logs:
            log_days += 1
            c = sum(l.calories for l in day_logs)
            p = sum(l.protein_g for l in day_logs)
            total_cal += c
            total_protein += p
            if cal_target > 0 and cal_target * 0.85 <= c <= cal_target * 1.15:
                in_band_days += 1
            if protein_target > 0 and p >= protein_target * 0.75:
                protein_days += 1
        if water_goal > 0 and water_by_day.get(d, 0) >= water_goal * 0.8:
            water_days += 1
    # 7-day adherence: 50% calorie band, 30% protein, 20% hydration, based on all 7 days.
    adherence_pct = round(((in_band_days / 7) * 50 + (protein_days / 7) * 30 + (water_days / 7) * 20))
    adherence_pct = max(0, min(100, adherence_pct))
    if log_days == 0 and water_days == 0:
        label = "Not logged yet"
    elif adherence_pct >= 80:
        label = "Excellent consistency"
    elif adherence_pct >= 60:
        label = "Good consistency"
    elif adherence_pct >= 35:
        label = "Building consistency"
    else:
        label = "Early days"
    today_pct = 0
    if cal_target > 0 and today_cal > 0:
        today_pct = round(min(1.0, today_cal / cal_target) * 50 + min(1.0, today_protein / max(1.0, protein_target)) * 35 + min(1.0, today_water / max(1.0, water_goal)) * 15)
    return {
        "today": {
            "date": today.isoformat(),
            "calories": round(today_cal),
            "protein_g": _r(today_protein, 1),
            "carbs_g": _r(today_carbs, 1),
            "fat_g": _r(today_fat, 1),
            "water_ml": today_water,
            "meal_count": len(today_logs),
            "calorie_target": round(cal_target),
            "protein_target_g": round(protein_target),
            "water_goal_ml": round(water_goal),
            "calorie_pct": round((today_cal / cal_target * 100) if cal_target else 0),
            "protein_pct": round((today_protein / protein_target * 100) if protein_target else 0),
            "water_pct": round((today_water / water_goal * 100) if water_goal else 0),
            "adherence_pct": today_pct,
            "logged": bool(today_logs or today_water),
        },
        "week": {
            "days": 7,
            "logged_days": log_days,
            "calorie_band_days": in_band_days,
            "protein_days": protein_days,
            "hydration_days": water_days,
            "avg_calories": round(total_cal / log_days) if log_days else 0,
            "avg_protein_g": _r(total_protein / log_days, 1) if log_days else 0,
            "adherence_pct": adherence_pct,
            "label": label,
        },
        "note": "Adherence is calculated from your logged meals and water over the last 7 days. Unlogged days are not assumed to be zero intake or failure.",
    }


def build_nutrition_plan(db: Session, user: User, today: date | None = None) -> dict:
    today = today or date.today()
    profile = get_or_create_profile(db, user)
    pref = get_or_create_preference(db, user)
    targets = calculate_targets(profile)
    comp = calculate_composition(profile)
    target = db.scalar(select(TargetPhysique).where(TargetPhysique.user_id == user.id))
    assessment = db.scalar(
        select(BodyAssessment).where(BodyAssessment.user_id == user.id).order_by(BodyAssessment.created_at.desc(), BodyAssessment.id.desc())
    )

    goal = GOALS_BY_ID.get(target.goal_type if target else "", None)
    goal_plan = (goal or {}).get("plan") or {}
    weight = float(profile.current_weight_kg or comp.get("weight_kg") or 72.0)
    sex = comp.get("sex_basis") or "neutral"
    bmr = comp.get("bmr_estimate")
    maintenance = targets.get("maintenance_calories") or (round(bmr * 1.4) if bmr else 0)
    base_cal = targets.get("calorie_target") or maintenance or round(weight * 28)
    adjust_pct = float(goal_plan.get("calorie_adjustment_pct") or 0)
    suggested_cal = round(base_cal * (1 + adjust_pct / 100.0))
    floor = 1200 if sex == "female" else 1500
    suggested_cal = max(floor, min(4200, suggested_cal))
    protein_per_kg = float(goal_plan.get("protein_per_kg") or 1.7)
    protein_per_kg = max(1.2, min(2.2, protein_per_kg))
    suggested_protein = round(min(2.2 * weight, max(1.2 * weight, weight * protein_per_kg)))
    fat_g = round((suggested_cal * 0.27) / 9)
    carbs_g = max(60, round((suggested_cal - suggested_protein * 4 - fat_g * 9) / 4))
    water_goal = int(targets.get("water_goal_ml") or 2500)

    meals_per_day = pref.meals_per_day or 3
    training_plan = build_meal_plan(suggested_cal, suggested_protein, meals_per_day, pref.diet_style, pref.allergies, pref.disliked_foods, "training")
    rest_plan = build_meal_plan(suggested_cal, suggested_protein, meals_per_day, pref.diet_style, pref.allergies, pref.disliked_foods, "rest")

    # Which day type is today? Use scheduled/completed workout if available, otherwise alternate by weekday.
    from app.workouts.models import Workout

    todays_workouts = list(db.scalars(select(Workout).where(Workout.user_id == user.id, Workout.date == today)).all())
    is_training_day = any((w.focus or "").strip().lower() != "rest" for w in todays_workouts) if todays_workouts else today.weekday() in {0, 2, 4}
    if not todays_workouts:
        rec = db.scalar(select(RecoveryLog).where(RecoveryLog.user_id == user.id, RecoveryLog.date == today))
        if rec and rec.rest_day:
            is_training_day = False

    adherence = nutrition_adherence(db, user, targets, today)
    return {
        "preference": {
            "diet_style": pref.diet_style,
            "meals_per_day": pref.meals_per_day,
            "allergies": pref.allergies or "",
            "disliked_foods": pref.disliked_foods or "",
            "notes": pref.notes or "",
        },
        "diet_styles": DIET_STYLES,
        "profile_targets": {
            "calorie_target": targets["calorie_target"],
            "protein_target_g": targets["protein_target_g"],
            "carb_target_g": targets["carb_target_g"],
            "fat_target_g": targets["fat_target_g"],
            "water_goal_ml": water_goal,
        },
        "suggested": {
            "calorie_target": suggested_cal,
            "protein_target_g": suggested_protein,
            "carb_target_g": carbs_g,
            "fat_target_g": fat_g,
            "water_goal_ml": water_goal,
            "adjustment_pct": adjust_pct,
            "floor_applied": suggested_cal == floor,
            "goal_type": target.goal_type if target else None,
            "goal_label": target.label if target else "No dream physique selected yet",
            "basis": "Safe coaching estimate from your profile targets and selected dream physique — not a medical prescription.",
            "safe_range": {"min_calories": floor, "max_protein_per_kg": 2.2},
        },
        "today_day_type": "training" if is_training_day else "rest",
        "meal_plans": {"training": training_plan, "rest": rest_plan},
        "recommended_today": training_plan if is_training_day else rest_plan,
        "adherence": adherence,
        "assessment_context": {
            "has_assessment": assessment is not None,
            "latest_assessment_date": assessment.date.isoformat() if assessment else None,
            "confidence_label": assessment.confidence_label if assessment else None,
        },
        "coupling_note": "Carbohydrate portions flex slightly between training and rest days; protein and micronutrient quality stay steady. Logging meals updates adherence and the server-validated XP ledger.",
    }
