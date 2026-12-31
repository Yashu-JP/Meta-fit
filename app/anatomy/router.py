from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.anatomy.evolution import build_evolution
from app.core.database import get_db
from app.core.security import get_current_user
from app.users.models import User

router = APIRouter(prefix="/anatomy", tags=["evolution"])


@router.get("/evolution")
def get_evolution(
    day: str | None = Query(default=None, alias="date"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    today = date.today()
    if day:
        try:
            today = date.fromisoformat(day)
        except ValueError:
            today = date.today()
    return build_evolution(db, user, today)
