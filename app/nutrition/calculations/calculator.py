from __future__ import annotations

import re
from difflib import SequenceMatcher

from app.nutrition.data.foods import FOODS, OTHER_UNITS, POPULAR_IDS, VITAMIN_UNITS

MEAL_TYPES = {
    "breakfast": "Breakfast",
    "morning_snack": "Morning snack",
    "lunch": "Lunch",
    "evening_snack": "Evening snack",
    "dinner": "Dinner",
}
MEAL_TYPE_ALIASES = {
    "breakfast": "breakfast",
    "morning_snack": "morning_snack",
    "morning snack": "morning_snack",
    "snack": "morning_snack",
    "snacks": "evening_snack",
    "lunch": "lunch",
    "dinner": "dinner",
    "evening_snack": "evening_snack",
    "evening snack": "evening_snack",
}

FOODS_BY_ID = {food["id"]: food for food in FOODS}


def normalize_meal_type(value: str | None) -> str:
    key = (value or "snacks").strip().lower()
    return MEAL_TYPE_ALIASES.get(key, "evening_snack")


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9 ]+", " ", (text or "").lower()).strip()


def _tokens(text: str) -> set[str]:
    stop = {"with", "and", "the", "a", "of", "in", "on", "grilled", "cooked", "raw", "fresh", "plain"}
    return {t for t in _norm(text).split() if t and t not in stop}


def lookup_food(name: str) -> tuple[dict | None, float]:
    """Fuzzy lookup against the reference food table. Returns (food, match_score)."""
    query = _norm(name)
    if not query:
        return None, 0.0
    query_tokens = _tokens(name)
    best: tuple[dict | None, float] = (None, 0.0)
    for food in FOODS:
        candidates = [food["name"], *food["aliases"]]
        score = 0.0
        for candidate in candidates:
            cand = _norm(candidate)
            if query == cand:
                score = max(score, 1.0)
                continue
            if len(cand) >= 4 and (cand in query or query in cand):
                ratio = min(len(cand), len(query)) / max(len(cand), len(query))
                score = max(score, 0.72 + 0.2 * ratio)
                continue
            cand_tokens = _tokens(candidate)
            if query_tokens and cand_tokens:
                overlap = len(query_tokens & cand_tokens)
                union = len(query_tokens | cand_tokens)
                jaccard = overlap / union
                seq = SequenceMatcher(None, query, cand).ratio()
                score = max(score, 0.55 * jaccard + 0.35 * seq + (0.08 if overlap else 0))
        if score > best[1]:
            best = (food, score)
    return best


def _generic_profile(name: str) -> tuple[dict, list[str]]:
    lowered = _norm(name)
    if any(word in lowered for word in ("salad", "vegetable", "greens", "broccoli", "spinach")):
        per100 = {"calories": 55, "protein_g": 2.5, "carbs_g": 7.5, "fat_g": 2.0, "fiber_g": 2.5, "sugar_g": 2.6, "sodium_mg": 90, "potassium_mg": 280, "calcium_mg": 45, "iron_mg": 1.0}
        guess = "vegetable-forward dish"
    elif any(word in lowered for word in ("chicken", "fish", "salmon", "tuna", "egg", "paneer", "tofu", "meat", "prawn", "protein")):
        per100 = {"calories": 165, "protein_g": 20.0, "carbs_g": 4.0, "fat_g": 7.5, "fiber_g": 0.6, "sugar_g": 1.2, "sodium_mg": 190, "potassium_mg": 270, "calcium_mg": 35, "iron_mg": 1.1}
        guess = "protein-rich dish"
    elif any(word in lowered for word in ("rice", "roti", "bread", "pasta", "noodle", "potato", "quinoa", "oats", "grain")):
        per100 = {"calories": 150, "protein_g": 4.5, "carbs_g": 28.0, "fat_g": 2.8, "fiber_g": 2.2, "sugar_g": 2.0, "sodium_mg": 180, "potassium_mg": 170, "calcium_mg": 24, "iron_mg": 1.0}
        guess = "carbohydrate-rich dish"
    elif any(word in lowered for word in ("nuts", "almond", "cashew", "peanut", "oil", "butter", "cheese", "avocado")):
        per100 = {"calories": 540, "protein_g": 15.0, "carbs_g": 18.0, "fat_g": 46.0, "fiber_g": 6.0, "sugar_g": 5.0, "sodium_mg": 60, "potassium_mg": 520, "calcium_mg": 80, "iron_mg": 2.2}
        guess = "fat-rich dish"
    elif any(word in lowered for word in ("fruit", "apple", "banana", "berry", "mango", "orange", "papaya")):
        per100 = {"calories": 60, "protein_g": 0.8, "carbs_g": 14.5, "fat_g": 0.3, "fiber_g": 2.3, "sugar_g": 10.5, "sodium_mg": 2, "potassium_mg": 190, "calcium_mg": 12, "iron_mg": 0.3}
        guess = "fruit"
    else:
        per100 = {"calories": 140, "protein_g": 7.0, "carbs_g": 16.0, "fat_g": 5.5, "fiber_g": 1.8, "sugar_g": 3.2, "sodium_mg": 210, "potassium_mg": 230, "calcium_mg": 38, "iron_mg": 1.0}
        guess = "mixed dish"
    return per100, [f"Generic {guess} reference profile"]


def _fmt(value: float, unit: str) -> float:
    if unit in ("g", "mg") and value < 10:
        return round(value, 2)
    if value < 1:
        return round(value, 2)
    if value < 10:
        return round(value, 1)
    return round(value)


def _confidence(score: float) -> tuple[float, str]:
    if score >= 0.86:
        return round(min(score, 0.96), 2), "High"
    if score >= 0.62:
        return round(score, 2), "Moderate"
    return round(max(score, 0.3), 2), "Low"


def analyze_food(name: str, weight_g: float, servings: float = 1.0, meal_type: str | None = None) -> dict:
    """Return a transparent nutrition estimate for a named food and quantity.

    Values are scaled per gram and per serving. Confidence communicates match
    quality, not clinical certainty.
    """
    clean_name = (name or "").strip()
    weight_g = max(float(weight_g or 0), 1.0)
    servings = max(float(servings or 1.0), 0.1)
    total_grams = weight_g * servings
    factor = weight_g / 100.0

    food, score = lookup_food(clean_name)
    matched = food is not None and score >= 0.45
    if matched:
        per100 = food["per100"]
        vitamins_src = food["vitamins"]
        other_src = food["other"]
        ingredients = list(food["ingredients"])
        display_name = clean_name if len(clean_name) > 2 else food["name"]
        canonical_name = food["name"]
        category = food["category"]
        confidence, confidence_label = _confidence(score)
        # Do not imply a strong match when the query only partially resembles the database entry.
        if score < 0.72:
            confidence = min(confidence, 0.58)
            confidence_label = "Moderate" if confidence >= 0.55 else "Low"
        source = "database_estimate"
        note = "Estimated from the Meta-fit reference food table. Preparation, brand and portion variance can change values."
    else:
        per100, ingredients = _generic_profile(clean_name)
        vitamins_src = {}
        other_src = {}
        display_name = clean_name
        canonical_name = clean_name
        category = "estimated"
        confidence, confidence_label = 0.34, "Low"
        source = "generic_estimate"
        note = "No close match was found in the reference table. Values use a category-based generic estimate and should be reviewed."

    def scaled(key: str) -> float:
        return round(float(per100.get(key, 0)) * factor * servings, 1)

    calories = round(float(per100.get("calories", 0)) * factor * servings)
    vitamins = []
    for key, (label, unit) in VITAMIN_UNITS.items():
        amount = _fmt(float(vitamins_src.get(key, 0)) * factor * servings, unit)
        vitamins.append({"key": key, "name": label, "amount": amount, "unit": unit})
    others = []
    for key, (label, unit) in OTHER_UNITS.items():
        amount = _fmt(float(other_src.get(key, 0)) * factor * servings, unit)
        others.append({"key": key, "name": label, "amount": amount, "unit": unit})

    macro_calories = scaled("protein_g") * 4 + scaled("carbs_g") * 4 + scaled("fat_g") * 9

    return {
        "input_name": clean_name,
        "recognized_name": canonical_name if matched else display_name,
        "display_name": display_name if matched else display_name.title(),
        "matched_food_id": food["id"] if matched and food else None,
        "matched": bool(matched),
        "match_score": round(score, 2),
        "category": category,
        "meal_type": normalize_meal_type(meal_type),
        "weight_g": round(weight_g, 1),
        "servings": round(servings, 2),
        "total_weight_g": round(total_grams, 1),
        "calories": calories,
        "protein_g": scaled("protein_g"),
        "carbs_g": scaled("carbs_g"),
        "fat_g": scaled("fat_g"),
        "fiber_g": scaled("fiber_g"),
        "sugar_g": scaled("sugar_g"),
        "sodium_mg": scaled("sodium_mg"),
        "potassium_mg": scaled("potassium_mg"),
        "calcium_mg": scaled("calcium_mg"),
        "iron_mg": scaled("iron_mg"),
        "vitamins": vitamins,
        "micronutrients": others,
        "ingredients": ingredients,
        "confidence": confidence,
        "confidence_label": confidence_label,
        "source": source,
        "estimate_note": note,
        "macro_calorie_check": round(macro_calories),
        "macro_calorie_delta": round(calories - macro_calories, 1),
    }


def serialize_food_summary(food: dict) -> dict:
    return {
        "id": food["id"],
        "name": food["name"],
        "category": food["category"],
        "default_serving_g": food["default_serving_g"],
        "per100": food["per100"],
    }


def popular_foods(limit: int = 10) -> list[dict]:
    items = []
    for food_id in POPULAR_IDS[:limit]:
        food = FOODS_BY_ID.get(food_id)
        if food:
            items.append(
                {
                    **serialize_food_summary(food),
                    "suggested_grams": food["default_serving_g"],
                    "estimated_calories": round(food["per100"]["calories"] * food["default_serving_g"] / 100),
                }
            )
    return items


def food_reference_table() -> list[dict]:
    return [serialize_food_summary(food) for food in FOODS]
