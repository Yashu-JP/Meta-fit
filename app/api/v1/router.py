from fastapi import APIRouter

from app.activity.router import router as activity_router
from app.ai.router import router as ai_router
from app.anatomy.router import router as anatomy_router
from app.authentication.router import router as auth_router
from app.exercises.router import router as exercises_router
from app.integrations.router import router as integrations_router
from app.intelligence.analytics.router import router as analytics_router
from app.intelligence.fitness_engine.router import router as dashboard_router
from app.nutrition.router import router as nutrition_router
from app.profiles.router import router as profile_router
from app.twin.router import router as twin_router
from app.users.router import router as settings_router
from app.workouts.router import router as workouts_router

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(integrations_router)
api_router.include_router(auth_router)
api_router.include_router(profile_router)
api_router.include_router(nutrition_router)
api_router.include_router(anatomy_router)
api_router.include_router(twin_router)
api_router.include_router(exercises_router)
api_router.include_router(workouts_router)
api_router.include_router(activity_router)
api_router.include_router(dashboard_router)
api_router.include_router(analytics_router)
api_router.include_router(ai_router)
api_router.include_router(settings_router)
