"""Pydantic v2 request and response schemas for FinPulse OS API."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class UniverseAsset(BaseModel):
    symbol: str
    name: str
    asset_class: str
    exchange: str
    currency: str
    annualization_days: int
    benchmark_symbol: str
    latest_date: str | None = None
    earliest_date: str | None = None
    bars_count: int = 0
    latest_close: float | None = None
    change_1d_pct: float | None = None
    change_1y_pct: float | None = None


class PriceBar(BaseModel):
    date: str
    open: float
    high: float
    low: float
    close: float
    volume: float
    daily_return: float | None = None


class BacktestRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=20)
    strategy_id: str = Field(..., pattern="^(sma_crossover|ts_momentum|rsi_bollinger)$")
    params: dict[str, Any] = Field(default_factory=dict)
    start_date: str | None = Field(default=None, description="ISO YYYY-MM-DD")
    end_date: str | None = Field(default=None, description="ISO YYYY-MM-DD")
    initial_capital: float = Field(default=100_000.0, gt=0, le=100_000_000)
    fee_bps: float = Field(default=10.0, ge=0, le=500)
    slippage_bps: float = Field(default=5.0, ge=0, le=500)


class IngestRequest(BaseModel):
    symbols: list[str] | None = None
    period: str = Field(default="10y", pattern="^(1y|2y|5y|10y|max)$")
