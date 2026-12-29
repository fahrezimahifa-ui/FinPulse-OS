"""FastAPI application entrypoint for FinPulse OS."""

from __future__ import annotations

import logging
import os
import sys
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# Ensure repository root is importable for `pipeline.*` regardless of cwd
_REPO_ROOT = str(Path(__file__).resolve().parents[2])
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from app.routers import analytics, backtest, brief, market
from app.security import SecurityHeadersAndBodyLimitMiddleware

logger = logging.getLogger("finpulse.api")
disable_docs = os.getenv("FINPULSE_DISABLE_DOCS", "").strip().lower() in {"1", "true", "yes"}

app = FastAPI(
    title="FinPulse OS API",
    version="2.0.0",
    description="Live DuckDB + dbt market lakehouse, leak-free backtesting, VaR/CVaR portfolio risk, Walk-Forward Optimization, and HMM regime detection API.",
    docs_url=None if disable_docs else "/docs",
    redoc_url=None if disable_docs else "/redoc",
    openapi_url=None if disable_docs else "/openapi.json",
)

allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "FINPULSE_CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]

allowed_origin_regex = (
    os.getenv("FINPULSE_CORS_ORIGIN_REGEX")
    or r"^https://finpulse-os-[a-z0-9-]+\.vercel\.app$"
)

app.add_middleware(SecurityHeadersAndBodyLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=allowed_origin_regex,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "X-Gemini-Api-Key"],
)


@app.exception_handler(Exception)
async def _unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled FinPulse OS API exception: %s", exc)
    return JSONResponse(status_code=500, content={"detail": "Internal server error."})


app.include_router(market.router)
app.include_router(backtest.router)
app.include_router(analytics.router)
app.include_router(brief.router)


@app.get("/")
def root() -> dict[str, str]:
    payload = {"service": "FinPulse OS API", "version": "2.0.0"}
    if not disable_docs:
        payload["docs"] = "/docs"
    return payload
