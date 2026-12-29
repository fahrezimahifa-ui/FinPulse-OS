"""Pydantic v2 request and response schemas for FinPulse OS API."""

from __future__ import annotations

import math
import re
from typing import Any

from pydantic import BaseModel, Field, field_validator

from pipeline.universe import DEFAULT_SYMBOLS

SYMBOL_PATTERN = r"^[A-Z0-9^.=_-]{1,20}$"
ISO_DATE_PATTERN = r"^\d{4}-\d{2}-\d{2}$"
ALLOWED_UNIVERSE_SYMBOLS = frozenset(DEFAULT_SYMBOLS)
_SYMBOL_RE = re.compile(SYMBOL_PATTERN)


class UniverseAsset(BaseModel):
    symbol: str
    name: str
    asset_class: str
    exchange: str
    currency: str
    annualization_days: int
    benchmark_symbol: str
    is_custom: bool = False
    is_index: bool = False
    latest_date: str | None = None
    earliest_date: str | None = None
    bars_count: int = 0
    latest_close: float | None = None
    change_1d_pct: float | None = None
    change_1y_pct: float | None = None


class TickerSearchItem(BaseModel):
    symbol: str
    name: str
    exchange: str
    asset_class: str
    currency: str
    already_loaded: bool = False


class AddTickerRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=20)
    period: str = Field(default="10y", pattern="^(1y|2y|5y|10y|max)$")
    refresh_dbt: bool = Field(default=True)

    @field_validator("symbol")
    @classmethod
    def _clean_symbol(cls, value: str) -> str:
        sym = value.strip().upper()
        if not _SYMBOL_RE.match(sym):
            raise ValueError(f"Invalid ticker symbol format: '{value}'.")
        return sym


class WatchlistRecord(BaseModel):
    id: str
    name: str
    symbols: list[str]
    updated_at: str


class WatchlistUpsertRequest(BaseModel):
    id: str | None = Field(default=None, max_length=48, pattern=r"^[a-z0-9-]{1,48}$")
    name: str = Field(..., min_length=1, max_length=48)
    symbols: list[str] = Field(..., min_length=1, max_length=30)

    @field_validator("name")
    @classmethod
    def _trim_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Watchlist name cannot be empty.")
        return cleaned

    @field_validator("symbols")
    @classmethod
    def _validate_symbols(cls, value: list[str]) -> list[str]:
        deduped = list(dict.fromkeys(s.strip().upper() for s in value if s and s.strip()))
        for s in deduped:
            if not _SYMBOL_RE.match(s):
                raise ValueError(f"Invalid ticker symbol format: '{s}'.")
        if not deduped:
            raise ValueError("Watchlist must contain at least one symbol.")
        return deduped


class PriceBar(BaseModel):
    date: str
    open: float
    high: float
    low: float
    close: float
    volume: float
    daily_return: float | None = None


class BacktestRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=20, pattern=SYMBOL_PATTERN)
    strategy_id: str = Field(..., pattern="^(sma_crossover|ts_momentum|rsi_bollinger)$")
    params: dict[str, Any] = Field(default_factory=dict)
    start_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN, description="ISO YYYY-MM-DD")
    end_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN, description="ISO YYYY-MM-DD")
    initial_capital: float = Field(default=100_000.0, gt=0, le=100_000_000)
    fee_bps: float = Field(default=10.0, ge=0, le=500)
    slippage_bps: float = Field(default=5.0, ge=0, le=500)
    risk_free_rate_pct: float = Field(default=0.0, ge=0.0, le=20.0)
    downsample: bool = Field(default=True)
    # Batch 2 overlays & comparisons
    regime_gate_enabled: bool = Field(default=False)
    regime_stress_threshold: float = Field(default=0.60, ge=0.20, le=0.95)
    regime_defensive_weight: float = Field(default=0.0, ge=0.0, le=0.50)
    vol_target_pct: float | None = Field(default=None, ge=2.0, le=100.0)
    stop_loss_pct: float | None = Field(default=None, ge=1.0, le=60.0)
    trailing_stop_pct: float | None = Field(default=None, ge=1.0, le=60.0)
    allow_short: bool = Field(default=False)
    benchmark_symbol: str | None = Field(default=None, max_length=20)
    compare_strategy_id: str | None = Field(default=None, pattern="^(sma_crossover|ts_momentum|rsi_bollinger)$")

    @field_validator("benchmark_symbol")
    @classmethod
    def _validate_benchmark_symbol(cls, value: str | None) -> str | None:
        if value is None or value == "" or value.upper() == "SAME":
            return None
        sym = value.strip().upper()
        if not _SYMBOL_RE.match(sym):
            raise ValueError(f"Invalid benchmark symbol: '{value}'.")
        return sym

    @field_validator("params")
    @classmethod
    def _validate_params(cls, value: dict[str, Any]) -> dict[str, Any]:
        if len(value) > 12:
            raise ValueError("Too many strategy parameters supplied.")
        cleaned: dict[str, Any] = {}
        for k, v in value.items():
            if not isinstance(k, str) or len(k) > 40:
                raise ValueError("Invalid strategy parameter key.")
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise ValueError(f"Parameter '{k}' must be numeric.")
            if not math.isfinite(float(v)) or abs(float(v)) > 10_000:
                raise ValueError(f"Parameter '{k}' out of safe numeric bounds.")
            cleaned[k] = v
        return cleaned


class IngestRequest(BaseModel):
    symbols: list[str] | None = Field(default=None, max_length=50)
    period: str = Field(default="10y", pattern="^(1y|2y|5y|10y|max)$")
    refresh_dbt: bool = Field(default=True, description="Rebuild dbt Medallion marts after ingestion")

    @field_validator("symbols")
    @classmethod
    def _validate_symbols(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        deduped = list(dict.fromkeys(s.strip().upper() for s in value if s and s.strip()))
        invalid = [s for s in deduped if not _SYMBOL_RE.match(s)]
        if invalid:
            raise ValueError(f"Invalid ticker symbol format: {', '.join(invalid[:5])}")
        return deduped or None


class AssetRiskRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=20, pattern=SYMBOL_PATTERN)
    start_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN)
    end_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN)
    mc_simulations: int = Field(default=10_000, ge=1_000, le=50_000)


class PortfolioRiskRequest(BaseModel):
    symbols: list[str] = Field(..., min_length=2, max_length=10)
    weighting: str = Field(
        default="inverse_vol",
        pattern="^(equal|inverse_vol|erc|hrp|min_vol|max_sharpe|custom)$",
    )
    custom_weights: dict[str, float] | None = None
    base_currency: str = Field(default="LOCAL", pattern="^(LOCAL|USD|IDR)$")
    calendar_mode: str = Field(default="bday_ffill", pattern="^(bday_ffill|inner_overlap)$")
    risk_free_rate_pct: float = Field(default=0.0, ge=0.0, le=20.0)
    start_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN)
    end_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN)
    initial_capital: float = Field(default=100_000.0, gt=0, le=100_000_000)

    @field_validator("symbols")
    @classmethod
    def _validate_portfolio_symbols(cls, value: list[str]) -> list[str]:
        for s in value:
            if not _SYMBOL_RE.match(s):
                raise ValueError(f"Invalid ticker symbol format: '{s}'.")
        return value


class StressTestRequest(BaseModel):
    symbols: list[str] = Field(..., min_length=2, max_length=10)
    weighting: str = Field(
        default="inverse_vol",
        pattern="^(equal|inverse_vol|erc|hrp|min_vol|max_sharpe|custom)$",
    )
    custom_weights: dict[str, float] | None = None
    base_currency: str = Field(default="USD", pattern="^(LOCAL|USD|IDR)$")
    initial_capital: float = Field(default=100_000.0, gt=0, le=100_000_000)
    us_shock_pct: float = Field(default=-20.0, ge=-80.0, le=80.0)
    idx_shock_pct: float = Field(default=-15.0, ge=-80.0, le=80.0)
    crypto_shock_pct: float = Field(default=-40.0, ge=-90.0, le=150.0)
    defensive_shock_pct: float = Field(default=5.0, ge=-50.0, le=50.0)
    usdidr_shock_pct: float = Field(default=10.0, ge=-40.0, le=60.0)

    @field_validator("symbols")
    @classmethod
    def _validate_stress_symbols(cls, value: list[str]) -> list[str]:
        for s in value:
            if not _SYMBOL_RE.match(s):
                raise ValueError(f"Invalid ticker symbol format: '{s}'.")
        return value


class RotationBacktestRequest(BaseModel):
    symbols: list[str] = Field(..., min_length=3, max_length=25)
    factor: str = Field(default="momentum_3m", pattern="^(momentum_3m|momentum_6m|sharpe_63d|inv_vol_mom)$")
    top_k: int = Field(default=3, ge=1, le=8)
    rebalance_days: int = Field(default=21, ge=5, le=126)
    trend_filter_200d: bool = Field(default=True)
    base_currency: str = Field(default="USD", pattern="^(LOCAL|USD|IDR)$")
    start_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN)
    end_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN)
    initial_capital: float = Field(default=100_000.0, gt=0, le=100_000_000)
    fee_bps: float = Field(default=10.0, ge=0, le=500)
    slippage_bps: float = Field(default=5.0, ge=0, le=500)
    risk_free_rate_pct: float = Field(default=0.0, ge=0.0, le=20.0)

    @field_validator("symbols")
    @classmethod
    def _validate_rotation_symbols(cls, value: list[str]) -> list[str]:
        deduped = list(dict.fromkeys(s.strip().upper() for s in value if s and s.strip()))
        for s in deduped:
            if not _SYMBOL_RE.match(s):
                raise ValueError(f"Invalid ticker symbol format: '{s}'.")
        if len(deduped) < 3:
            raise ValueError("Provide at least 3 distinct symbols for rotation.")
        return deduped


class WalkForwardRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=20, pattern=SYMBOL_PATTERN)
    strategy_id: str = Field(..., pattern="^(sma_crossover|ts_momentum|rsi_bollinger)$")
    train_bars: int = Field(default=252, ge=60, le=756)
    test_bars: int = Field(default=63, ge=20, le=252)
    window_mode: str = Field(default="rolling", pattern="^(rolling|expanding)$")
    start_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN)
    end_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN)
    initial_capital: float = Field(default=100_000.0, gt=0, le=100_000_000)
    fee_bps: float = Field(default=10.0, ge=0, le=500)
    slippage_bps: float = Field(default=5.0, ge=0, le=500)
    risk_free_rate_pct: float = Field(default=0.0, ge=0.0, le=20.0)


class RegimeRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=20, pattern=SYMBOL_PATTERN)
    n_states: int = Field(default=3, ge=2, le=3)
    start_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN)
    end_date: str | None = Field(default=None, pattern=ISO_DATE_PATTERN)
