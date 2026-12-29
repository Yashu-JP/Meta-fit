from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.v1.router import api_router
from app.config import settings
from app.core.database import init_db
from app.core.exceptions import MetaFitError
from app.core.logging import configure_logging

configure_logging()
logger = logging.getLogger("metafit")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    logger.info("%s %s started in %s mode", settings.app_name, settings.app_version, settings.environment)
    yield


app = FastAPI(
    title="Meta-fit API",
    description="Refined Echo — 360° Fitness Intelligence Platform. Backend for dashboard, nutrition, anatomy, workouts, activity, analytics and AI observations.",
    version=settings.app_version,
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

# CORS is only needed when the frontend is hosted on a separate origin.
if settings.cors_origin_list:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )


@app.middleware("http")
async def add_timing_header(request: Request, call_next):
    started = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Process-Time-Ms"] = f"{(time.perf_counter() - started) * 1000:.1f}"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(MetaFitError)
async def metafit_error_handler(_request: Request, exc: MetaFitError):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_request: Request, exc: RequestValidationError):
    fields: dict[str, str] = {}
    for err in exc.errors():
        location = [str(part) for part in err.get("loc", []) if part not in ("body", "query", "path")]
        key = ".".join(location) or "request"
        fields[key] = err.get("msg", "Invalid value")
    return JSONResponse(
        status_code=422,
        content={"detail": {"code": "request_validation_error", "message": "Please review the submitted fields.", "details": {"fields": fields}}},
    )


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(_request: Request, exc: StarletteHTTPException):
    detail = exc.detail
    if isinstance(detail, str):
        detail = {"code": "http_error", "message": detail, "details": {}}
    return JSONResponse(status_code=exc.status_code, content={"detail": detail}, headers=getattr(exc, "headers", None))


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": {"code": "internal_error", "message": "Something went wrong on the server. Please try again.", "details": {}}},
    )


app.include_router(api_router)

# User-uploaded files (profile photos, meal photos)
settings.upload_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(settings.upload_dir)), name="uploads")

# Static PWA frontend. API routes are matched before this mount.
if settings.web_dir.exists():
    app.mount("/", StaticFiles(directory=str(settings.web_dir), html=True), name="web")
