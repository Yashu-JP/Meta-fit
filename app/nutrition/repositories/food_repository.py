from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.nutrition.models import FoodLog, WaterLog


def list_food_logs(db: Session, user_id: int, start: date, end: date) -> list[FoodLog]:
    return list(
        db.scalars(
            select(FoodLog)
            .where(FoodLog.user_id == user_id, FoodLog.date >= start, FoodLog.date <= end)
            .order_by(FoodLog.date.asc(), FoodLog.created_at.asc(), FoodLog.id.asc())
        ).all()
    )


def list_food_logs_for_day(db: Session, user_id: int, day: date) -> list[FoodLog]:
    return list(
        db.scalars(
            select(FoodLog)
            .where(FoodLog.user_id == user_id, FoodLog.date == day)
            .order_by(FoodLog.created_at.asc(), FoodLog.id.asc())
        ).all()
    )


def list_water_logs(db: Session, user_id: int, start: date, end: date) -> list[WaterLog]:
    return list(
        db.scalars(
            select(WaterLog)
            .where(WaterLog.user_id == user_id, WaterLog.date >= start, WaterLog.date <= end)
            .order_by(WaterLog.date.asc(), WaterLog.created_at.asc(), WaterLog.id.asc())
        ).all()
    )


def get_food_log(db: Session, user_id: int, log_id: int) -> FoodLog | None:
    return db.scalar(select(FoodLog).where(FoodLog.id == log_id, FoodLog.user_id == user_id))
