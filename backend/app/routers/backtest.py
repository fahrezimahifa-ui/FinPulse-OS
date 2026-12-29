"""Quantitative backtesting API routes."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

import pandas as pd
from fastapi import APIRouter, HTTPException, Request

from app.quant.engine import BacktestConfig, run_backtest
from app.quant.strategies import STRATEGY_CATALOG
from app.schemas import BacktestRequest
from app.security import enforce_rate_limit
from pipeline.db import get_connection, resolve_db_path

router = APIRouter(prefix="/api", tags=["backtest"])


@router.get("/strategies")
def list_strategies() -> list[dict[str, Any]]:
    return [asdict(s) for s in STRATEGY_CATALOG]


@router.post("/backtest")
def execute_backtest(request: BacktestRequest, http_request: Request) -> dict[str, Any]:
    enforce_rate_limit(http_request, "backtest", limit=60, window_sec=60)
    db_path = resolve_db_path()
    if not db_path.exists():
        raise HTTPException(
            status_code=503,
            detail="Market lakehouse has not been populated yet. Run the ingestion pipeline first.",
        )

    sql = """
        SELECT trade_date, open, high, low, close, volume
        FROM clean_daily_prices
        WHERE symbol = ?
    """
    sql_params: list[Any] = [request.symbol]
    if request.start_date:
        sql += " AND trade_date >= CAST(? AS DATE)"
        sql_params.append(request.start_date)
    if request.end_date:
        sql += " AND trade_date <= CAST(? AS DATE)"
        sql_params.append(request.end_date)
    sql += " ORDER BY trade_date ASC"

    with get_connection(db_path, read_only=True) as conn:
        asset_row = conn.execute(
            "SELECT name, asset_class, currency, annualization_days FROM assets WHERE symbol = ?",
            [request.symbol],
        ).fetchone()
        df = conn.execute(sql, sql_params).df()

    if df.empty:
        raise HTTPException(
            status_code=404,
            detail=f"No price data available for '{request.symbol}' in the requested date range.",
        )

    if len(df) < 15:
        raise HTTPException(
            status_code=422,
            detail=f"Only {len(df)} bars available for '{request.symbol}' in this date window. Expand the date range.",
        )

    annualization_days = int(asset_row[3]) if asset_row else 252
    config = BacktestConfig(
        symbol=request.symbol,
        strategy_id=request.strategy_id,
        params=request.params,
        initial_capital=request.initial_capital,
        fee_bps=request.fee_bps,
        slippage_bps=request.slippage_bps,
        annualization_days=annualization_days,
    )

    try:
        result = run_backtest(df, config)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if asset_row:
        result["asset_name"] = asset_row[0]
        result["asset_class"] = asset_row[1]
        result["currency"] = asset_row[2]
        result["annualization_days"] = annualization_days
    else:
        result["asset_name"] = request.symbol
        result["asset_class"] = "Custom"
        result["currency"] = "USD"
        result["annualization_days"] = 252

    return result
