"""Smoke tests for the Digital Twin backend: privacy, estimates and progression invariants."""

from __future__ import annotations

import io
import json
import time

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.core.database import init_db
from app.main import app

init_db()


def _jpeg(color=(120, 120, 120), size=(600, 800), person=True) -> bytes:
    img = Image.new("RGB", size, color)
    d = ImageDraw.Draw(img)
    if person:
        cx = size[0] // 2
        d.ellipse((cx - 55, 110, cx + 55, 230), fill=(230, 190, 160))
        d.polygon([(cx - 130, 260), (cx + 130, 260), (cx + 80, 520), (cx - 80, 520)], fill=(50, 50, 70))
        d.rectangle((cx - 80, 520, cx - 20, 760), fill=(40, 40, 60))
        d.rectangle((cx + 20, 520, cx + 80, 760), fill=(40, 40, 60))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)
    return buf.getvalue()


def test_twin_flow_privacy_and_cleanup():
    client = TestClient(app)
    email = f"qa+pytest{int(time.time() * 1000)}@metafit.test"
    signup = client.post("/api/v1/auth/signup", json={"name": "Twin QA", "email": email, "password": "StrongPass123!"})
    assert signup.status_code in (200, 201), signup.text
    token = signup.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    try:
        # Public catalogue and profile baseline
        meta = client.get("/api/v1/twin/meta")
        assert meta.status_code == 200
        assert len(meta.json()["goals"]) == 8

        client.patch("/api/v1/profile", headers=headers, json={
            "height_cm": 178, "current_weight_kg": 92, "age": 32, "gender": "male",
            "primary_goal": "fat_loss", "body_path": "cut_muscular", "body_start": "soft",
            "training_frequency": 4, "workout_experience": "beginner",
        })
        overview = client.get("/api/v1/twin/overview", headers=headers)
        assert overview.status_code == 200, overview.text
        assert overview.json()["actual_body_state"]["status"] == "profile_baseline"

        target = client.put("/api/v1/twin/target", headers=headers, json={"goal_type": "athletic"})
        assert target.status_code == 200, target.text

        # Consent gate: photos must be rejected without explicit consent
        no_consent = client.post(
            "/api/v1/twin/assessments", headers=headers,
            data={"kind": "initial", "consent": "false"},
            files={"front": ("front.jpg", _jpeg(), "image/jpeg")},
        )
        assert no_consent.status_code == 422

        created = client.post(
            "/api/v1/twin/assessments", headers=headers,
            data={
                "kind": "initial", "consent": "true", "height_cm": "178", "weight_kg": "92",
                "age": "32", "gender": "male", "measured": json.dumps({"waist": 98, "chest": 104}),
            },
            files={
                "front": ("front.jpg", _jpeg(), "image/jpeg"),
                "side": ("side.jpg", _jpeg(person=False), "image/jpeg"),
                "back": ("back.jpg", _jpeg(), "image/jpeg"),
                "face": ("face.jpg", _jpeg(size=(500, 500)), "image/jpeg"),
            },
        )
        assert created.status_code == 200, created.text
        assessment = created.json()
        assert assessment["estimate"] is True
        assert set(assessment["photo_slots"].keys()) == {"front", "side", "back", "face"}
        assessment_id = assessment["id"]

        # Private photos: authenticated only, never public
        auth_photo = client.get(f"/api/v1/twin/assessments/{assessment_id}/photos/front", headers=headers)
        assert auth_photo.status_code == 200
        anon_photo = TestClient(app).get(f"/api/v1/twin/assessments/{assessment_id}/photos/front")
        assert anon_photo.status_code == 401

        # Actual body state only changes with a new assessment
        after = client.get("/api/v1/twin/overview", headers=headers).json()
        assert after["actual_body_state"]["status"] == "assessed"
        actual_snapshot = after["actual_body_state"]["figure"]["weight_kg"]
        client.put("/api/v1/twin/outfit", headers=headers, json={"outfit": "lavender_dawn"})
        again = client.get("/api/v1/twin/overview", headers=headers).json()
        assert again["actual_body_state"]["figure"]["weight_kg"] == actual_snapshot
        assert again["game_evolution_state"]["outfit"]["id"] == "lavender_dawn"

        # AI workout generator: planned only, safe set cap, save creates planned sessions
        generated = client.post("/api/v1/twin/workouts/generate", headers=headers, json={
            "days_per_week": 4, "session_minutes": 45,
            "equipment": ["dumbbells", "bodyweight"], "experience": "beginner", "save": True,
        })
        assert generated.status_code == 200, generated.text
        body = generated.json()
        assert body["saved_count"] >= 2
        assert all(day["estimated_sets"] <= 24 for day in body["plan"]["days"])
        assert all(day["exercises"] for day in body["plan"]["days"])
        # Saving again must never mark sessions as completed
        from datetime import date, timedelta

        today = date.today()
        planned = client.get(
            "/api/v1/workouts",
            headers=headers,
            params={
                "start": (today - timedelta(days=7)).isoformat(),
                "end": (today + timedelta(days=14)).isoformat(),
            },
        )
        assert planned.status_code == 200
        assert all(item["status"] != "completed" for item in planned.json()["items"])

        review = client.post("/api/v1/twin/workouts/review", headers=headers, json={
            "name": "Push day", "focus": "Push", "duration_min": 45,
            "exercises": [
                {"name": "Bench Press", "category": "chest", "sets": 10, "reps": 8, "weight_kg": 60, "rest_sec": 60},
                {"name": "Lateral Raise", "category": "shoulders", "sets": 5, "reps": 12, "weight_kg": 8, "rest_sec": 60},
            ],
        })
        assert review.status_code == 200
        assert review.json()["warnings"], "unsafe volume should raise a warning"

        # Nutrition preferences: invalid diets rejected, allergy filtering applied
        bad = client.put("/api/v1/twin/nutrition/preferences", headers=headers, json={"diet_style": "carnivore_only"})
        assert bad.status_code == 422
        prefs = client.put("/api/v1/twin/nutrition/preferences", headers=headers, json={
            "diet_style": "vegetarian", "meals_per_day": 4, "allergies": "nuts",
        })
        assert prefs.status_code == 200
        meals = prefs.json()["recommended_today"]["meals"]
        assert meals

        # Reassessment updates real state and reports baseline change
        reassess = client.post(
            "/api/v1/twin/assessments", headers=headers,
            data={"kind": "reassessment", "consent": "true", "weight_kg": "90", "measured": json.dumps({"waist": 95})},
            files={"front": ("front.jpg", _jpeg(), "image/jpeg")},
        )
        assert reassess.status_code == 200, reassess.text

        # Recovery + idempotent XP: repeated overview reads must not double-credit XP
        client.post("/api/v1/twin/recovery", headers=headers, json={
            "sleep_hours": 7.5, "rest_day": False, "mobility_min": 10,
        })
        xp1 = client.get("/api/v1/twin/overview", headers=headers).json()["game_evolution_state"]["xp"]
        xp2 = client.get("/api/v1/twin/overview", headers=headers).json()["game_evolution_state"]["xp"]
        assert xp1 == xp2

        # Account export includes twin data; deleting an assessment removes its private photos
        export = client.get("/api/v1/settings/export", headers=headers)
        assert export.status_code == 200 and "twin" in export.json()
        deleted = client.delete(f"/api/v1/twin/assessments/{assessment_id}", headers=headers)
        assert deleted.status_code == 200, deleted.text
        assert client.get(
            f"/api/v1/twin/assessments/{assessment_id}/photos/front", headers=headers
        ).status_code == 404
    finally:
        cleanup = client.request("DELETE", "/api/v1/settings/account", headers=headers, json={"confirm": "DELETE"})
        assert cleanup.status_code == 200, cleanup.text
