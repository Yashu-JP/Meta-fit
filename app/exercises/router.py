from fastapi import APIRouter, HTTPException, Query

from app.exercises.data import EXERCISE_CATEGORIES, EXERCISES, EXERCISES_BY_ID, exercise_categories_with_counts

router = APIRouter(prefix="/exercises", tags=["exercises"])


@router.get("")
def list_exercises(
    category: str | None = Query(default=None),
    q: str | None = Query(default=None),
    muscle: str | None = Query(default=None),
    difficulty: str | None = Query(default=None),
):
    items = EXERCISES
    if category and category != "all":
        items = [e for e in items if e["category"] == category]
    if muscle:
        items = [e for e in items if muscle in e["target_ids"]]
    if difficulty:
        items = [e for e in items if e["difficulty"].lower() == difficulty.lower()]
    if q:
        needle = q.strip().lower()
        items = [e for e in items if needle in e["name"].lower() or needle in e["target_muscle"].lower() or needle in e["equipment"].lower()]
    return {
        "categories": exercise_categories_with_counts(),
        "items": items,
        "total": len(items),
        "media_note": "Exercise demonstration tiles are placeholders until a licensed image or video URL is attached.",
    }


@router.get("/categories")
def list_categories():
    return {"items": exercise_categories_with_counts()}


@router.get("/{exercise_id}")
def get_exercise(exercise_id: str):
    item = EXERCISES_BY_ID.get(exercise_id)
    if not item:
        raise HTTPException(status_code=404, detail="Exercise not found")
    return item
