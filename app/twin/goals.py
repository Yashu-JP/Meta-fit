"""Dream-physique catalogue, clothing catalogue and figure math for the Twin."""

from __future__ import annotations

from app.profiles.service import calculate_composition, resolve_age

SIMULATION_DISCLAIMER = (
    "The simulated twin is a motivational projection based on your logged habits and selected goal. "
    "It is a game-style visualisation, not proof of real physical change, medical advice, or a prediction."
)

ESTIMATE_DISCLAIMER = (
    "Actual body state is built only from your submitted photos, measurements and reassessments. "
    "Photos cannot accurately determine body-fat percentage, muscle mass or internal body composition; "
    "all values are labelled coaching estimates."
)

GOAL_GOALS: list[dict] = [
    {
        "id": "fat_to_lean",
        "label": "Fat to lean",
        "short": "Fat to lean",
        "icon": "flame",
        "tagline": "Reduce softness, keep your strength",
        "summary": "A steady calorie deficit, high protein and full-body resistance training reduce fat while protecting lean tissue.",
        "primary_goal": "fat_loss",
        "body_path": "cut_muscular",
        "outcomes": ["Moderate, sustainable calorie deficit", "High protein to protect muscle", "Full-body strength plus easy cardio"],
        "plan": {"calorie_adjustment_pct": -16, "protein_per_kg": 1.9, "strength_sessions": 3, "cardio_min_per_week": 120, "rep_range": "8-15", "focus": "Full-body strength and daily movement"},
    },
    {
        "id": "lean_to_muscular",
        "label": "Lean to muscular",
        "short": "Lean to muscular",
        "icon": "dumbbell",
        "tagline": "Build size onto a lighter frame",
        "summary": "A controlled surplus with progressive lifting adds visible muscle across shoulders, chest, back and arms.",
        "primary_goal": "muscle_gain",
        "body_path": "lean_bulk",
        "outcomes": ["Small controlled calorie surplus", "Progressive overload on big lifts", "Shoulders, chest and arms gain size"],
        "plan": {"calorie_adjustment_pct": 10, "protein_per_kg": 1.8, "strength_sessions": 4, "cardio_min_per_week": 60, "rep_range": "6-12", "focus": "Progressive upper/lower hypertrophy"},
    },
    {
        "id": "lean_defined",
        "label": "Lean and defined",
        "short": "Lean & defined",
        "icon": "sparkles",
        "tagline": "Tight waist, clear muscle definition",
        "summary": "A gentle deficit paired with resistance training and consistent protein reveals a leaner, sharper shape.",
        "primary_goal": "fat_loss",
        "body_path": "cut_muscular",
        "outcomes": ["Mild calorie deficit", "Resistance training to retain muscle", "Visible definition through consistency"],
        "plan": {"calorie_adjustment_pct": -12, "protein_per_kg": 2.0, "strength_sessions": 3, "cardio_min_per_week": 100, "rep_range": "8-12", "focus": "Hypertrophy with controlled conditioning"},
    },
    {
        "id": "athletic",
        "label": "Athletic",
        "short": "Athletic",
        "icon": "activity",
        "tagline": "Balanced strength, speed and stamina",
        "summary": "A blended plan that develops strength, conditioning, mobility and recovery for an all-round athletic build.",
        "primary_goal": "healthy_tracking",
        "body_path": "stay_fit",
        "outcomes": ["Balanced strength and cardio", "Mobility and recovery habits", "Steady composition improvement"],
        "plan": {"calorie_adjustment_pct": 0, "protein_per_kg": 1.7, "strength_sessions": 4, "cardio_min_per_week": 150, "rep_range": "6-15", "focus": "Strength, conditioning and mobility"},
    },
    {
        "id": "muscle_development",
        "label": "Muscle development",
        "short": "Muscle dev",
        "icon": "body",
        "tagline": "Prioritise hypertrophy and size",
        "summary": "A higher-volume hypertrophy plan with a modest surplus, plenty of protein and structured recovery.",
        "primary_goal": "muscle_gain",
        "body_path": "lean_bulk",
        "outcomes": ["Modest calorie surplus", "High weekly muscle-group volume", "Plenty of protein and sleep"],
        "plan": {"calorie_adjustment_pct": 12, "protein_per_kg": 2.0, "strength_sessions": 4, "cardio_min_per_week": 45, "rep_range": "8-12", "focus": "Upper/lower hypertrophy blocks"},
    },
    {
        "id": "body_recomposition",
        "label": "Body recomposition",
        "short": "Recomp",
        "icon": "refresh",
        "tagline": "Swap fat for muscle at a steady weight",
        "summary": "Eat near maintenance, train consistently with progressive resistance and let your body slowly trade fat for muscle.",
        "primary_goal": "healthy_tracking",
        "body_path": "recomp",
        "outcomes": ["Calories around maintenance", "Protein at every meal", "Muscle rises while fat falls"],
        "plan": {"calorie_adjustment_pct": 0, "protein_per_kg": 2.0, "strength_sessions": 3, "cardio_min_per_week": 90, "rep_range": "8-15", "focus": "Full-body strength with easy movement"},
    },
    {
        "id": "strength_oriented",
        "label": "Strength-oriented",
        "short": "Strength",
        "icon": "shield",
        "tagline": "Train for heavier, stronger lifts",
        "summary": "Lower-rep compound lifting with long rests and a small surplus to build strength and dense muscle.",
        "primary_goal": "muscle_gain",
        "body_path": "lean_bulk",
        "outcomes": ["Compound lifts in lower rep ranges", "Longer rest between heavy sets", "Small surplus with adequate protein"],
        "plan": {"calorie_adjustment_pct": 7, "protein_per_kg": 1.9, "strength_sessions": 4, "cardio_min_per_week": 50, "rep_range": "3-6", "focus": "Compound strength progression"},
    },
    {
        "id": "custom",
        "label": "Custom",
        "short": "Custom",
        "icon": "sliders",
        "tagline": "Describe your own direction",
        "summary": "Tell us what you are aiming for in your own words and optionally add a reference photo. We match it to a safe, sensible plan.",
        "primary_goal": "healthy_tracking",
        "body_path": "recomp",
        "outcomes": ["Built around your description", "Matched to safe training and nutrition ranges", "Editable any time"],
        "plan": {"calorie_adjustment_pct": 0, "protein_per_kg": 1.8, "strength_sessions": 3, "cardio_min_per_week": 90, "rep_range": "8-12", "focus": "Custom balanced plan"},
    },
]
GOALS_BY_ID = {g["id"]: g for g in GOAL_GOALS}

OUTFITS: list[dict] = [
    {"id": "studio_onyx", "label": "Studio Onyx", "color": "#3F4A5A", "accent": "#C7B8FF", "top": True, "style": "Training tee + shorts", "description": "Clean charcoal training set with lavender trim."},
    {"id": "lavender_dawn", "label": "Lavender Dawn", "color": "#8E7CC3", "accent": "#EFE9FF", "top": True, "style": "Soft-compression tee + shorts", "description": "Signature Meta-fit lavender studio look."},
    {"id": "sage_calm", "label": "Sage Calm", "color": "#5F8A76", "accent": "#DCEFE4", "top": True, "style": "Recovery tee + shorts", "description": "Muted sage kit for balanced training days."},
    {"id": "ember_red", "label": "Ember Red", "color": "#A84E5C", "accent": "#FFD9DE", "top": True, "style": "Performance tee + shorts", "description": "Warm crimson for heavy sessions."},
    {"id": "midnight_ink", "label": "Midnight Ink", "color": "#2B3350", "accent": "#9FBAFF", "top": True, "style": "Tech tee + shorts", "description": "Deep navy kit with cool blue accents."},
    {"id": "sand_stone", "label": "Sand Stone", "color": "#A58C75", "accent": "#F4E8DB", "top": True, "style": "Neutral tee + shorts", "description": "Earthy everyday training set."},
    {"id": "sunrise_coral", "label": "Sunrise Coral", "color": "#D47C6A", "accent": "#FFEFE5", "top": True, "style": "Lightweight tee + shorts", "description": "Energetic coral for morning workouts."},
    {"id": "sports_bra_classic", "label": "Sports Bra Classic", "color": "#4A5568", "accent": "#E9E3FF", "top": False, "style": "Sports bra + shorts", "description": "Minimal training kit for warmer sessions."},
]
OUTFITS_BY_ID = {o["id"]: o for o in OUTFITS}

SEX_DEFAULTS = {
    "male": {"bf": 18.0, "mm": 42.0, "height": 178.0, "weight": 78.0},
    "female": {"bf": 24.0, "mm": 34.0, "height": 165.0, "weight": 62.0},
    "neutral": {"bf": 21.0, "mm": 38.0, "height": 172.0, "weight": 70.0},
}


def _clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def _r1(v: float) -> float:
    return round(float(v), 1)


def actual_figure_from_profile(profile) -> dict:
    """Fallback actual-body figure derived only from the profile until an assessment exists."""
    comp = calculate_composition(profile)
    sex = comp.get("sex_basis") or "neutral"
    if sex not in SEX_DEFAULTS:
        sex = "neutral"
    d = SEX_DEFAULTS[sex]
    bf = comp.get("body_fat_pct")
    mm = comp.get("muscle_mass_pct")
    height = profile.height_cm or comp.get("height_cm") or d["height"]
    weight = profile.current_weight_kg or comp.get("weight_kg") or d["weight"]
    build = comp.get("build") or "athletic"
    if build not in {"skinny", "slim", "athletic", "bodybuilder", "heavier"}:
        build = "athletic"
    return {
        "gender": profile.gender or "prefer_not_to_say",
        "sex": sex,
        "height_cm": _r1(height),
        "weight_kg": _r1(weight),
        "age": resolve_age(profile) or 28,
        "body_fat_pct": _r1(bf if bf is not None else d["bf"]),
        "muscle_mass_pct": _r1(mm if mm is not None else d["mm"]),
        "build": build,
    }


def actual_figure_from_assessment(assessment, profile) -> dict:
    twin = dict(assessment.twin_state or {})
    fallback = actual_figure_from_profile(profile)
    figure = {
        "gender": twin.get("gender") or fallback["gender"],
        "sex": twin.get("sex") or fallback["sex"],
        "height_cm": float(twin.get("height_cm") or fallback["height_cm"]),
        "weight_kg": float(twin.get("weight_kg") or fallback["weight_kg"]),
        "age": int(twin.get("age") or fallback["age"]),
        "body_fat_pct": float(twin.get("body_fat_pct") or fallback["body_fat_pct"]),
        "muscle_mass_pct": float(twin.get("muscle_mass_pct") or fallback["muscle_mass_pct"]),
        "build": twin.get("build") or fallback["build"],
    }
    if figure["sex"] not in SEX_DEFAULTS:
        figure["sex"] = "neutral"
    return figure


def target_figure(actual: dict, goal_type: str, custom_description: str | None = None) -> dict:
    """Compute the dream-physique reference figure from the actual base figure."""
    sex = actual.get("sex") or "neutral"
    if sex not in SEX_DEFAULTS:
        sex = "neutral"
    ranges = {
        "male": {"bf_low": 10.0, "bf_mid": 14.0, "bf_high": 20.0, "mm_ceiling": 53.0},
        "female": {"bf_low": 18.0, "bf_mid": 23.0, "bf_high": 28.0, "mm_ceiling": 44.0},
        "neutral": {"bf_low": 14.0, "bf_mid": 18.5, "bf_high": 24.0, "mm_ceiling": 48.0},
    }[sex]
    bf = float(actual.get("body_fat_pct") or SEX_DEFAULTS[sex]["bf"])
    mm = float(actual.get("muscle_mass_pct") or SEX_DEFAULTS[sex]["mm"])
    weight = float(actual.get("weight_kg") or SEX_DEFAULTS[sex]["weight"])

    key = goal_type if goal_type in GOALS_BY_ID else "body_recomposition"
    if key == "custom":
        text = (custom_description or "").lower()
        if any(w in text for w in ("strength", "strong", "powerlift", "heavy")):
            key = "strength_oriented"
        elif any(w in text for w in ("lean", "cut", "shred", "fat", "slim", "define")):
            key = "fat_to_lean" if ("define" not in text and "lean" not in text) else "lean_defined"
        elif any(w in text for w in ("muscle", "bulk", "mass", "size", "bodybuild")):
            key = "muscle_development"
        elif any(w in text for w in ("athlet", "sport", "fit")):
            key = "athletic"
        else:
            key = "body_recomposition"

    if key == "fat_to_lean":
        t_bf = max(ranges["bf_low"], bf - 7.0)
        t_mm = min(ranges["mm_ceiling"] - 2.0, mm + 3.5)
        t_w = max(45.0, weight * 0.90)
        build = "athletic"
    elif key == "lean_to_muscular":
        t_bf = _clamp(bf + 1.0, ranges["bf_low"] + 1.0, ranges["bf_high"])
        t_mm = min(ranges["mm_ceiling"], mm + 8.5)
        t_w = weight * 1.09
        build = "bodybuilder" if t_mm >= ranges["mm_ceiling"] - 7.0 else "athletic"
    elif key == "lean_defined":
        t_bf = max(ranges["bf_low"], min(bf - 4.5, ranges["bf_high"] - 2.0))
        t_mm = min(ranges["mm_ceiling"] - 2.0, mm + 5.0)
        t_w = weight * 0.96
        build = "athletic"
    elif key == "athletic":
        t_bf = max(ranges["bf_low"] + 2.0, min(bf - 2.5, ranges["bf_mid"] + 1.5))
        t_mm = min(ranges["mm_ceiling"] - 3.0, mm + 5.0)
        t_w = weight * 0.99
        build = "athletic"
    elif key == "muscle_development":
        t_bf = _clamp(max(bf, ranges["bf_low"] + 2.0), ranges["bf_low"], ranges["bf_high"] - 1.0)
        t_mm = min(ranges["mm_ceiling"], mm + 10.0)
        t_w = weight * 1.12
        build = "bodybuilder"
    elif key == "strength_oriented":
        t_bf = _clamp(bf + 0.5, ranges["bf_low"] + 1.0, ranges["bf_high"])
        t_mm = min(ranges["mm_ceiling"] - 1.0, mm + 7.0)
        t_w = weight * 1.07
        build = "bodybuilder" if t_mm >= ranges["mm_ceiling"] - 8.0 else "athletic"
    else:  # body_recomposition
        t_bf = max(ranges["bf_low"] + 1.0, min(bf - 4.0, ranges["bf_high"] - 2.0))
        t_mm = min(ranges["mm_ceiling"] - 3.0, mm + 5.5)
        t_w = weight * 1.0
        build = "athletic"

    # Always a visible, safe step forward from the actual form.
    t_mm = min(ranges["mm_ceiling"], max(t_mm, mm + 2.0))
    if key not in {"lean_to_muscular", "muscle_development", "strength_oriented"}:
        t_bf = min(t_bf, max(ranges["bf_low"], bf - 2.0))
    t_bf = _r1(_clamp(t_bf, 5.0, 55.0))
    t_mm = _r1(_clamp(t_mm, 18.0, 60.0))
    t_w = _r1(_clamp(t_w, 35.0, 350.0))
    return {
        "gender": actual.get("gender") or "prefer_not_to_say",
        "sex": sex,
        "height_cm": _r1(float(actual.get("height_cm") or SEX_DEFAULTS[sex]["height"])),
        "weight_kg": t_w,
        "age": int(actual.get("age") or 28),
        "body_fat_pct": t_bf,
        "muscle_mass_pct": t_mm,
        "muscle_mass_kg": _r1(t_w * t_mm / 100.0),
        "fat_mass_kg": _r1(t_w * t_bf / 100.0),
        "build": build,
        "matched_goal": key,
    }


def figure_at(actual: dict, goal: dict, t: float) -> dict:
    """Interpolate the simulated figure between the actual base (t=0) and dream target (t=1)."""
    t = _clamp(float(t), 0.0, 1.0)
    start_bf = float(actual.get("body_fat_pct") or 20.0)
    start_mm = float(actual.get("muscle_mass_pct") or 40.0)
    start_w = float(actual.get("weight_kg") or 72.0)
    end_bf = float(goal.get("body_fat_pct") or start_bf)
    end_mm = float(goal.get("muscle_mass_pct") or start_mm)
    end_w = float(goal.get("weight_kg") or start_w)
    bf = _r1(_clamp(start_bf + (end_bf - start_bf) * t, 5.0, 55.0))
    mm = _r1(_clamp(start_mm + (end_mm - start_mm) * t, 18.0, 60.0))
    w = _r1(_clamp(start_w + (end_w - start_w) * t, 35.0, 350.0))
    if t <= 0.05:
        build = actual.get("build") or "athletic"
    elif t >= 0.72:
        build = goal.get("build") or "athletic"
    elif actual.get("build") == "heavier" and t < 0.45:
        build = "heavier"
    elif actual.get("build") == "skinny" and t < 0.45:
        build = "slim"
    else:
        build = "athletic"
    return {
        "gender": actual.get("gender") or "prefer_not_to_say",
        "sex": actual.get("sex") or "neutral",
        "height_cm": _r1(float(actual.get("height_cm") or 172.0)),
        "weight_kg": w,
        "age": int(actual.get("age") or 28),
        "body_fat_pct": bf,
        "muscle_mass_pct": mm,
        "muscle_mass_kg": _r1(w * mm / 100.0),
        "fat_mass_kg": _r1(w * bf / 100.0),
        "build": build,
        "factor": round(t, 4),
    }


def goal_options_with_targets(actual: dict, custom_description: str | None = None) -> list[dict]:
    out = []
    for goal in GOAL_GOALS:
        g = dict(goal)
        g["target_state"] = target_figure(actual, goal["id"], custom_description if goal["id"] == "custom" else None)
        g["estimated"] = True
        out.append(g)
    return out
