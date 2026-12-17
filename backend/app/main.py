"""FastAPI application entrypoint for FinPulse OS."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Ensure repository root is importable for `pipeline.*` regardless of cwd
_REPO_ROOT = str(Path(__file__).resolve().parents[2])
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from app.routers import analytics, backtest, market

app = FastAPI(
    title="FinPulse OS API",
    version="0.3.0",
    description="Live DuckDB + dbt market lakehouse, leak-free backtesting, VaR/CVaR portfolio risk, Walk-Forward Optimization, and HMM regime detection API.",
)

allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "FINPULSE_CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]

allowed_origin_regex = os.getenv("FINPULSE_CORS_ORIGIN_REGEX") or None

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=allowed_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(market.router)
app.include_router(backtest.router)
app.include_router(analytics.router)


@app.get("/")
def root() -> dict[str, str]:
    return {"service": "FinPulse OS API", "version": "0.3.0", "docs": "/docs"}
