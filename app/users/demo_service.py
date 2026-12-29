"""Isolated, clearly-labelled sample workspace for previewing Meta-fit.

Each preview sign-in creates a fresh throwaway account and 35 days of synthetic
records. Every generated ActivityDay uses source="preview" and the user is
flagged `is_demo=True` so the frontend can label all data as sample preview.
Real accounts never receive these records.
"""

from __future__ import annotations

import math
import random
import uuid
from datetime import date, datetime, time, timedelta

from sqlalchemy.orm import Session

from app.activity.models import ActivityDay, ActivitySession
from app.nutrition.calculations.calculator import analyze_food
from app.nutrition.models import FoodLog, WaterLog
from app.profiles.models import Profile, WeightLog
from app.users.models import User, UserSettings
from app.workouts.models import Workout, WorkoutExercise

PREVIEW_SOURCE = "preview"

FOOD_PLAN = {
    "breakfast": [
        [("Rolled oats, cooked", 250), ("Milk, toned", 180), ("Banana", 110), ("Almonds", 15)],
        [("Whole-grain toast with avocado", 180), ("Boiled eggs", 100), ("Orange", 150)],
        [("Vegetable poha", 200), ("Whey protein shake", 250), ("Banana", 100)],
        [("Masala dosa", 180), ("Greek yogurt, plain", 150), ("Blueberries", 80)],
    ],
    "lunch": [
        [("Grilled chicken breast", 180), ("Brown rice, cooked", 200), ("Mixed garden salad", 160), ("Olive oil", 8)],
        [("Paneer, pan-seared", 110), ("Whole-wheat roti", 90), ("Sautéed mixed vegetables", 180)],
        [("Rajma (kidney bean curry)", 220), ("Brown rice, cooked", 180), ("Mixed garden salad", 150), ("Greek yogurt, plain", 100)],
        [("Grilled salmon", 160), ("Quinoa, cooked", 160), ("Asparagus, cooked", 120)],
    ],
    "dinner": [
        [("Grilled salmon with asparagus & sweet potato", 330), ("Quinoa, cooked", 140)],
        [("Chicken curry", 240), ("Whole-wheat roti", 90), ("Spinach, sautéed", 120)],
        [("Firm tofu, pan-seared", 160), ("Brown rice, cooked", 180), ("Broccoli, steamed", 120)],
        [("Dal tadka (lentil curry)", 260), ("Steamed white rice", 180), ("Mixed garden salad", 150), ("Paneer, pan-seared", 60)],
    ],
    "morning_snack": [
        [("Greek yogurt, plain", 150), ("Blueberries", 100), ("Almonds", 10)],
        [("Whey protein shake", 300), ("Banana", 100)],
        [("Moong dal sprouts salad", 150), ("Apple, with skin", 150)],
    ],
    "evening_snack": [
        [("Greek yogurt, plain", 150), ("Almonds", 10)],
        [("Whey protein shake", 250), ("Banana", 100)],
        [("Boiled eggs", 100), ("Orange", 150)],
        [("Dark chocolate (70%)", 20), ("Almonds", 20)],
    ],
}

MEAL_IMAGES = {
    "breakfast": "/assets/illustrations/meal-breakfast.svg",
    "lunch": "/assets/illustrations/meal-lunch.svg",
    "dinner": "/assets/illustrations/meal-dinner.svg",
    "morning_snack": "/assets/illustrations/meal-snack.svg",
    "evening_snack": "/assets/illustrations/meal-snack.svg",
}

MEAL_HOURS = {"breakfast": 8, "morning_snack": 11, "lunch": 13, "evening_snack": 17, "dinner": 20}

ROUTE_CENTERS = [
    (12.9763, 77.5929),  # Cubbon Park area, Bengaluru — illustrative sample routes
    (12.9698, 77.5980),
    (12.9724, 77.5868),
    (12.9801, 77.6015),
]


def _weight_for_day(today: date, day: date) -> float:
    days_ago = (today - day).days
    return round(78.4 - 0.05 * (35 - days_ago), 1)


def _make_route(rng: random.Random, center: tuple[float, float], distance_km: float, duration_sec: int, points: int = 28) -> list[dict]:
    lat0, lng0 = center
    phase = rng.uniform(0, math.tau)
    wobble = rng.uniform(0.12, 0.28)
    radius_km = max(distance_km, 0.4) / math.tau * 1.04
    route = []
    for i in range(points):
        theta = math.tau * i / (points - 1)
        radial = radius_km * (1 + wobble * math.sin(3 * theta + phase) + 0.08 * math.cos(2 * theta - phase))
        lat = lat0 + (radial / 111.0) * math.sin(theta)
        lng = lng0 + (radial / (111.0 * math.cos(math.radians(lat0)))) * math.cos(theta)
        route.append({"lat": round(lat, 6), "lng": round(lng, 6), "t": round(duration_sec * i / (points - 1))})
    return route


def _workout_templates(progress: int) -> dict[int, dict]:
    """progress = number of weeks since the first seeded week (0..6)."""

    def load(base: float, inc: float, p: int = progress) -> float:
        return round(base + inc * p, 1)

    return {
        0: {
            "name": "Upper Body Strength", "focus": "Upper Body", "duration_min": 55, "notes": "Push and pull balance with a small weekly overload.",
            "exercises": [
                ("Barbell bench press", "Chest", 4, 8, load(55, 2.5), 90, 0),
                ("Bent-over barbell row", "Back", 4, 10, load(45, 2.5), 90, 0),
                ("Overhead dumbbell press", "Shoulders", 3, 10, load(16, 1), 75, 0),
                ("Dumbbell curl", "Biceps", 3, 12, load(12, 0.5), 60, 0),
                ("Cable triceps pushdown", "Triceps", 3, 12, load(22, 1.5), 60, 0),
            ],
        },
        1: {
            "name": "Lower Body Strength", "focus": "Lower Body", "duration_min": 60, "notes": "Squat and hinge emphasis; leave two reps in reserve.",
            "exercises": [
                ("Back squat", "Quadriceps", 4, 8, load(70, 2.5), 120, 0),
                ("Romanian deadlift", "Hamstrings", 3, 10, load(65, 2.5), 90, 0),
                ("Bulgarian split squat", "Glutes", 3, 10, load(16, 1), 75, 0),
                ("Standing calf raise", "Calves", 4, 15, load(40, 2.5), 60, 0),
                ("Dead bug", "Core", 3, 12, 0, 45, 0),
            ],
        },
        3: {
            "name": "Push, Core & Mobility", "focus": "Upper Body", "duration_min": 45, "notes": "Lower-fatigue upper session between the two strength days.",
            "exercises": [
                ("Incline dumbbell press", "Chest", 3, 10, load(22, 1), 75, 0),
                ("Dumbbell lateral raise", "Shoulders", 3, 15, load(8, 1), 45, 0),
                ("Push-up", "Chest", 3, 15, 0, 45, 0),
                ("Side plank", "Core", 3, 12, 0, 30, 0),
                ("Hanging knee raise", "Core", 3, 12, 0, 45, 0),
            ],
        },
        5: {
            "name": "Full Body & Conditioning", "focus": "Full Body", "duration_min": 50, "notes": "Strength primer followed by conditioning and loaded carries.",
            "exercises": [
                ("Conventional deadlift", "Full Body", 4, 6, load(85, 2.5), 150, 0),
                ("Pull-up", "Back", 4, 8, 0, 90, 0),
                ("Goblet squat", "Quadriceps", 3, 12, load(26, 2), 60, 0),
                ("Kettlebell swing", "Full Body", 3, 18, load(16, 1), 60, 0),
                ("Farmer's carry", "Forearms", 3, 30, load(24, 1), 60, 0),
            ],
        },
    }


def create_demo_user(db: Session) -> User:
    rng = random.Random()
    today = date.today()
    now = datetime.now()
    suffix = uuid.uuid4().hex[:8]
    email = f"preview+{suffix}@metafit.preview"

    user = User(
        email=email,
        name="Aarav Sen",
        auth_provider="demo",
        is_demo=True,
        onboarding_complete=True,
        created_at=now - timedelta(days=36),
        last_login_at=now,
    )
    db.add(user)
    db.flush()

    profile = Profile(
        user_id=user.id,
        full_name="Aarav Sen",
        email=email,
        mobile="+91 98••••••21",
        occupation="Product Designer",
        date_of_birth=date(today.year - 29, 4, 16),
        age=29,
        gender="male",
        height_cm=178,
        current_weight_kg=_weight_for_day(today, today),
        target_weight_kg=72.5,
        units="metric",
        calorie_intake=2420,
        maintenance_calories=2550,
        calorie_target=2250,
        activity_level="moderately_active",
        workout_experience="intermediate",
        training_frequency=4,
        preferred_workout_time="evening",
        primary_goal="fat_loss",
        step_goal=10000,
        water_goal_ml=2500,
        protein_target_g=round(_weight_for_day(today, today) * 1.8),
        weekly_workout_target=4,
    )
    db.add(profile)
    db.add(UserSettings(user_id=user.id))

    # ---------- Weight logs: 12 weigh-ins across 35 days with mild noise ----------
    weight_days = [0, 2, 4, 7, 10, 13, 16, 19, 22, 26, 30, 33, 35]
    for i, days_ago in enumerate(weight_days):
        d = today - timedelta(days=days_ago)
        noise = 0 if days_ago == 0 else rng.uniform(-0.18, 0.18)
        db.add(WeightLog(user_id=user.id, date=d, weight_kg=round(_weight_for_day(today, d) + noise, 1), note="Sample preview weigh-in" if i else None))

    # ---------- Nutrition: 35 days × 5 meal slots, computed from the reference table ----------
    for offset in range(35, -1, -1):
        d = today - timedelta(days=offset)
        day_index = 35 - offset
        b_choice = FOOD_PLAN["breakfast"][day_index % len(FOOD_PLAN["breakfast"])]
        l_choice = FOOD_PLAN["lunch"][(day_index + 1) % len(FOOD_PLAN["lunch"])]
        d_choice = FOOD_PLAN["dinner"][(day_index + 2) % len(FOOD_PLAN["dinner"])]
        ms_choice = FOOD_PLAN["morning_snack"][day_index % len(FOOD_PLAN["morning_snack"])]
        es_choice = FOOD_PLAN["evening_snack"][(day_index + 1) % len(FOOD_PLAN["evening_snack"])]

        # Keep a few lighter days and one higher-intake weekend day so data looks human.
        slots = [("breakfast", b_choice), ("morning_snack", ms_choice), ("lunch", l_choice), ("evening_snack", es_choice), ("dinner", d_choice)]
        if day_index % 9 == 4:
            slots = [s for s in slots if s[0] != "evening_snack"]
        if d.weekday() == 6 and day_index % 2 == 0:
            slots.append(("evening_snack", FOOD_PLAN["evening_snack"][0]))
        if d == today and day_index % 2 == 0:
            # Leave today's dinner unlogged so the daily timeline has an open slot.
            slots = [s for s in slots if s[0] != "dinner"]

        for meal_type, items in slots:
            for food_name, weight in items:
                analysis = analyze_food(food_name, weight, 1.0, meal_type)
                db.add(
                    FoodLog(
                        user_id=user.id,
                        date=d,
                        meal_type=meal_type,
                        name=analysis["recognized_name"],
                        weight_g=weight,
                        servings=1.0,
                        calories=analysis["calories"],
                        protein_g=analysis["protein_g"],
                        carbs_g=analysis["carbs_g"],
                        fat_g=analysis["fat_g"],
                        fiber_g=analysis["fiber_g"],
                        sugar_g=analysis["sugar_g"],
                        sodium_mg=analysis["sodium_mg"],
                        potassium_mg=analysis["potassium_mg"],
                        calcium_mg=analysis["calcium_mg"],
                        iron_mg=analysis["iron_mg"],
                        vitamins=analysis["vitamins"],
                        micronutrients=analysis["micronutrients"],
                        ingredients=analysis["ingredients"],
                        confidence=analysis["confidence"],
                        source=analysis["source"],
                        image_url=MEAL_IMAGES.get(meal_type),
                        created_at=datetime.combine(d, time(MEAL_HOURS.get(meal_type, 12), rng.randint(0, 25))),
                    )
                )

        total_water = rng.choice([2000, 2250, 2500, 2500, 2750, 2900]) + (250 if d.weekday() < 5 else 0)
        for amount, hour in [(350, 9), (600, 12), (650, 15), (max(total_water - 1600, 250), 19)]:
            db.add(WaterLog(user_id=user.id, date=d, amount_ml=amount, created_at=datetime.combine(d, time(hour, 10))))

    # ---------- Workouts: 5 completed weeks + current week + next week ----------
    monday = today - timedelta(days=today.weekday())
    first_monday = monday - timedelta(weeks=4)
    missed_date = monday - timedelta(weeks=2) + timedelta(days=3)

    for week_offset in range(-4, 2):
        week_start = monday + timedelta(weeks=week_offset)
        progress = week_offset + 4
        templates = _workout_templates(max(0, progress))
        for weekday_index, template in templates.items():
            workout_date = week_start + timedelta(days=weekday_index)
            if week_offset == 1 and workout_date > today + timedelta(days=7):
                continue
            if workout_date < first_monday:
                continue
            if workout_date == missed_date:
                status = "planned"
            elif workout_date < today:
                status = "completed"
            elif workout_date == today:
                status = "planned"
            else:
                status = "planned"
            completed = status == "completed"
            workout = Workout(
                user_id=user.id,
                date=workout_date,
                name=template["name"],
                focus=template["focus"],
                duration_min=template["duration_min"],
                status=status,
                notes=template["notes"],
                created_at=datetime.combine(workout_date, time(6, 30)),
                completed_at=datetime.combine(workout_date, time(19, 45)) if completed else None,
            )
            for order, (name, muscle_group, sets, reps, weight_kg, rest_sec, duration_min) in enumerate(template["exercises"]):
                workout.exercises.append(
                    WorkoutExercise(
                        name=name,
                        muscle_group=muscle_group,
                        sets=sets,
                        reps=reps,
                        weight_kg=weight_kg,
                        rest_sec=rest_sec,
                        duration_min=duration_min,
                        completed=completed,
                        order_index=order,
                    )
                )
            db.add(workout)

        for weekday_index in (2, 4, 6):
            rest_date = week_start + timedelta(days=weekday_index)
            if rest_date < first_monday or (week_offset == 1 and rest_date > today + timedelta(days=7)):
                continue
            db.add(
                Workout(
                    user_id=user.id,
                    date=rest_date,
                    name="Recovery & Mobility",
                    focus="Rest",
                    duration_min=20,
                    status="rest",
                    notes="Easy walk, hip mobility and an earlier bedtime. Rest days are part of the plan.",
                    created_at=datetime.combine(rest_date, time(6, 30)),
                )
            )
    db.flush()

    # ---------- Activity sessions & daily summaries ----------
    session_plan: list[dict] = []
    for week_offset in range(-4, 1):
        week_start = monday + timedelta(weeks=week_offset)
        week_number = week_offset + 4
        candidates = [
            (1, "walking", round(3.6 + 0.25 * week_number, 1), "06:45"),
            (3, "running", round(4.0 + 0.22 * week_number, 1), "06:20"),
            (5, "walking", round(5.2 + 0.3 * week_number, 1), "07:30"),
        ]
        if week_number % 2 == 0:
            candidates.append((6, "walking", round(2.6 + 0.15 * week_number, 1), "17:45"))
        for weekday_index, mode, distance, hhmm in candidates:
            session_date = week_start + timedelta(days=weekday_index)
            if session_date > today:
                continue
            if session_date == today and rng.random() < 0.55:
                continue
            hour, minute = (int(part) for part in hhmm.split(":"))
            started = datetime.combine(session_date, time(hour, minute, rng.randint(0, 40)))
            speed = (5.1 + 0.14 * week_number + rng.uniform(-0.2, 0.2)) if mode == "walking" else (9.1 + 0.18 * week_number + rng.uniform(-0.3, 0.3))
            duration_sec = int(distance / speed * 3600)
            stride = 0.76 if mode == "walking" else (1.04 + 0.005 * week_number)
            steps = int(distance * 1000 / stride)
            avg_pace = int(duration_sec / distance)
            calories = round(distance * (78 if mode == "running" else 58), 1)
            elevation = int(rng.uniform(8, 22) + (week_number * 2) + (14 if mode == "running" else 0))
            center = ROUTE_CENTERS[(week_number + weekday_index) % len(ROUTE_CENTERS)]
            route = _make_route(rng, center, distance, duration_sec)
            avg_hr = round(rng.uniform(112, 122) if mode == "walking" else rng.uniform(142, 154), 0)
            session_plan.append({
                "date": session_date, "mode": mode, "started_at": started, "ended_at": started + timedelta(seconds=duration_sec),
                "duration_sec": duration_sec, "distance_km": round(distance, 2), "avg_speed_kmh": round(speed, 2),
                "max_speed_kmh": round(speed * (1.28 if mode == "running" else 1.22), 2), "avg_pace_sec_km": avg_pace,
                "steps": steps, "stride_length_m": round(stride, 2), "elevation_gain_m": elevation, "calories": calories,
                "route": route, "avg_hr": float(avg_hr), "max_hr": float(min(avg_hr + rng.randint(18, 28), 188)), "week_number": week_number,
            })

    sessions_by_day: dict[date, list[dict]] = {}
    for s in session_plan:
        sessions_by_day.setdefault(s["date"], []).append(s)
        db.add(
            ActivitySession(
                user_id=user.id, mode=s["mode"], started_at=s["started_at"], ended_at=s["ended_at"],
                duration_sec=s["duration_sec"], distance_km=s["distance_km"], avg_speed_kmh=s["avg_speed_kmh"],
                max_speed_kmh=s["max_speed_kmh"], avg_pace_sec_km=s["avg_pace_sec_km"], steps=s["steps"],
                stride_length_m=s["stride_length_m"], elevation_gain_m=s["elevation_gain_m"], calories=s["calories"],
                route=s["route"], avg_hr=s["avg_hr"], max_hr=s["max_hr"], source=PREVIEW_SOURCE,
                created_at=s["ended_at"] + timedelta(minutes=2),
            )
        )

    for offset in range(35, -1, -1):
        d = today - timedelta(days=offset)
        day_index = 35 - offset
        weekday_factor = 1.06 if d.weekday() < 5 else 0.86
        base_steps = int(rng.uniform(8600, 10800) * weekday_factor)
        if day_index % 11 == 3:
            base_steps = int(base_steps * 0.62)  # a genuinely quieter day
        day_sessions = sessions_by_day.get(d, [])
        session_steps = sum(s["steps"] for s in day_sessions)
        session_distance = sum(s["distance_km"] for s in day_sessions)
        session_seconds = sum(s["duration_sec"] for s in day_sessions)
        session_calories = sum(s["calories"] for s in day_sessions)
        session_walk_seconds = sum(s["duration_sec"] for s in day_sessions if s["mode"] == "walking")
        steps = base_steps + session_steps
        distance_km = round(base_steps * 0.000762 + session_distance, 2)
        active_minutes = round(base_steps / 112 + session_seconds / 60)
        walking_minutes = round(base_steps / 105 + session_walk_seconds / 60)
        calories_burned = round(base_steps * 0.04 + session_calories)
        sedentary = max(260, 620 - active_minutes - round(base_steps / 260))
        resting_hr = round(63.2 - 0.12 * day_index + rng.uniform(-0.8, 0.8), 1)
        vo2 = round(45.4 + 0.055 * day_index, 1) if offset <= 2 else None
        exercise_hr = (round(rng.uniform(128, 146), 0) if day_sessions else None)
        db.add(
            ActivityDay(
                user_id=user.id, date=d, steps=steps, step_goal=10000, distance_km=distance_km,
                active_minutes=active_minutes, walking_minutes=walking_minutes, resting_hr=resting_hr,
                exercise_hr=float(exercise_hr) if exercise_hr else None, vo2max=vo2, calories_burned=float(calories_burned),
                sedentary_minutes=sedentary, source=PREVIEW_SOURCE,
                created_at=datetime.combine(d, time(21, 0)), updated_at=datetime.combine(d, time(21, 0)),
            )
        )

    user.last_login_at = now
    db.commit()
    db.refresh(user)
    return user
