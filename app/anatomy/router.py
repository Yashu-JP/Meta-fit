from fastapi import APIRouter, HTTPException

from app.anatomy.data import MUSCLE_REGIONS, MUSCLES, MUSCLES_BY_ID, muscle_list_item

router = APIRouter(prefix="/anatomy", tags=["anatomy"])


@router.get("/muscles")
def list_muscles():
    return {
        "regions": [{**region, "count": sum(1 for m in MUSCLES if m["region"] == region["id"])} for region in MUSCLE_REGIONS],
        "items": [muscle_list_item(m) for m in MUSCLES],
        "total": len(MUSCLES),
        "disclaimer": "Anatomy content is educational and is not a medical diagnosis or treatment plan.",
    }


@router.get("/muscles/{muscle_id}")
def get_muscle(muscle_id: str):
    muscle = MUSCLES_BY_ID.get(muscle_id)
    if not muscle:
        raise HTTPException(status_code=404, detail="Muscle not found")
    return muscle
