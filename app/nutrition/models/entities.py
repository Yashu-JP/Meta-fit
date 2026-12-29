from __future__ import annotations

from sqlalchemy import Column, Date, DateTime, Float, ForeignKey, Integer, JSON, String, Text

from app.core.database import Base
from app.users.models import utcnow


class FoodLog(Base):
    __tablename__ = "food_logs"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(Date, nullable=False, index=True)
    meal_type = Column(String(24), nullable=False, default="snacks")
    name = Column(String(180), nullable=False)
    weight_g = Column(Float, nullable=False, default=100.0)
    servings = Column(Float, nullable=False, default=1.0)

    calories = Column(Float, nullable=False, default=0.0)
    protein_g = Column(Float, nullable=False, default=0.0)
    carbs_g = Column(Float, nullable=False, default=0.0)
    fat_g = Column(Float, nullable=False, default=0.0)
    fiber_g = Column(Float, nullable=False, default=0.0)
    sugar_g = Column(Float, nullable=False, default=0.0)
    sodium_mg = Column(Float, nullable=False, default=0.0)
    potassium_mg = Column(Float, nullable=False, default=0.0)
    calcium_mg = Column(Float, nullable=False, default=0.0)
    iron_mg = Column(Float, nullable=False, default=0.0)

    vitamins = Column(JSON, nullable=False, default=dict)
    micronutrients = Column(JSON, nullable=False, default=dict)
    ingredients = Column(JSON, nullable=False, default=list)
    confidence = Column(Float, nullable=False, default=0.7)
    source = Column(String(48), nullable=False, default="database_estimate")
    image_url = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)


class WaterLog(Base):
    __tablename__ = "water_logs"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(Date, nullable=False, index=True)
    amount_ml = Column(Integer, nullable=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)
