"""Phase 2 & Phase 3 quant analytics endpoints: Risk (VaR/CVaR), WFO, HMM Regimes & dbt Gold Marts."""

from __future__ import annotations

import re
from typing import Any

import pandas as pd
from fastapi import APIRouter, HTTPException, Request

from app.cache import analytics_cache
from app.quant.regimes import detect_market_regimes
from app.quant.risk import analyze_portfolio_risk, compute_tail_risk_metrics
from app.quant.walk_forward import run_walk_forward
from app.schemas import (
    AssetRiskRequest,
    PortfolioRiskRequest,
    RegimeRequest,
    WalkForwardRequest,
)
from app.security import enforce_rate_limit
from pipeline.db import get_connection, resolve_db_path

router = APIRouter(prefix="/api", tags=["analytics"])
_SAFE_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _load_symbol_bars(
    symbol: str,
    start_date: str | None,
    end_date: str | None,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    db_path = resolve_db_path()
    if not db_path.exists():
        raise HTTPException(status_code=503, detail="Market lakehouse not initialized.")

    sql = """
        SELECT trade_date, open, high, low, close, volume, daily_return
        FROM clean_daily_prices
        WHERE symbol = ?
    """
    params: list[Any] = [symbol]
    if start_date:
        sql += " AND trade_date >= CAST(? AS DATE)"
        params.append(start_date)
    if end_date:
        sql += " AND trade_date <= CAST(? AS DATE)"
        params.append(end_date)
    sql += " ORDER BY trade_date ASC"

    with get_connection(db_path, read_only=True) as conn:
        asset_row = conn.execute(
            "SELECT name, asset_class, currency, annualization_days FROM assets WHERE symbol = ?",
            [symbol],
        ).fetchone()
        df = conn.execute(sql, params).df()

    if df.empty:
        raise HTTPException(status_code=404, detail=f"No price data available for '{symbol}'.")

    meta = {
        "asset_name": asset_row[0] if asset_row else symbol,
        "asset_class": asset_row[1] if asset_row else "Custom",
        "currency": asset_row[2] if asset_row else "USD",
        "annualization_days": int(asset_row[3]) if asset_row else 252,
    }
    return df, meta


@router.post("/risk/asset")
def get_asset_risk(request: AssetRiskRequest, http_request: Request) -> dict[str, Any]:
    enforce_rate_limit(http_request, "risk", limit=45, window_sec=60)
    db_path = resolve_db_path()

    def _compute() -> dict[str, Any]:
        df, meta = _load_symbol_bars(request.symbol, request.start_date, request.end_date)
        returns = df["close"].astype(float).pct_change().dropna()
        try:
            tail = compute_tail_risk_metrics(
                returns,
                annualization_days=meta["annualization_days"],
                mc_simulations=request.mc_simulations,
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        return {
            "symbol": request.symbol,
            **meta,
            "start_date": str(pd.Timestamp(df["trade_date"].iloc[0]).date()),
            "end_date": str(pd.Timestamp(df["trade_date"].iloc[-1]).date()),
            "tail_risk": tail,
        }

    return analytics_cache.get_or_compute(db_path, "risk_asset", request.model_dump(), _compute)


@router.post("/risk/portfolio")
def get_portfolio_risk(request: PortfolioRiskRequest, http_request: Request) -> dict[str, Any]:
    enforce_rate_limit(http_request, "risk", limit=45, window_sec=60)
    db_path = resolve_db_path()
    if not db_path.exists():
        raise HTTPException(status_code=503, detail="Market lakehouse not initialized.")

    unique_symbols = list(dict.fromkeys(request.symbols))
    if len(unique_symbols) < 2:
        raise HTTPException(status_code=422, detail="Provide at least 2 distinct symbols.")

    def _compute() -> dict[str, Any]:
        placeholders = ", ".join(["?"] * len(unique_symbols))
        sql = f"""
            SELECT symbol, trade_date, daily_return
            FROM clean_daily_prices
            WHERE symbol IN ({placeholders})
              AND daily_return IS NOT NULL
        """
        params: list[Any] = list(unique_symbols)
        if request.start_date:
            sql += " AND trade_date >= CAST(? AS DATE)"
            params.append(request.start_date)
        if request.end_date:
            sql += " AND trade_date <= CAST(? AS DATE)"
            params.append(request.end_date)
        sql += " ORDER BY trade_date ASC"

        with get_connection(db_path, read_only=True) as conn:
            raw = conn.execute(sql, params).df()
            ann_rows = conn.execute(
                f"SELECT symbol, annualization_days FROM assets WHERE symbol IN ({placeholders})",
                list(unique_symbols),
            ).fetchall()

        if raw.empty:
            raise HTTPException(status_code=404, detail="No overlapping return series found for requested symbols.")

        pivoted = raw.pivot(index="trade_date", columns="symbol", values="daily_return")
        available_cols = [s for s in unique_symbols if s in pivoted.columns]
        if len(available_cols) < 2:
            raise HTTPException(status_code=404, detail="Fewer than 2 requested symbols have price history.")

        ann_map = {r[0]: int(r[1]) for r in ann_rows}
        all_crypto = all(ann_map.get(s, 252) == 365 for s in available_cols)
        ann_days = 365 if all_crypto else 252

        try:
            return analyze_portfolio_risk(
                pivoted[available_cols],
                weighting=request.weighting,
                custom_weights=request.custom_weights,
                initial_capital=request.initial_capital,
                annualization_days=ann_days,
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    return analytics_cache.get_or_compute(db_path, "risk_portfolio", request.model_dump(), _compute)


@router.post("/walk-forward")
def execute_walk_forward(request: WalkForwardRequest, http_request: Request) -> dict[str, Any]:
    enforce_rate_limit(http_request, "wfo", limit=30, window_sec=60)
    db_path = resolve_db_path()

    def _compute() -> dict[str, Any]:
        df, meta = _load_symbol_bars(request.symbol, request.start_date, request.end_date)
        try:
            res = run_walk_forward(
                df,
                symbol=request.symbol,
                strategy_id=request.strategy_id,
                train_bars=request.train_bars,
                test_bars=request.test_bars,
                window_mode=request.window_mode,
                initial_capital=request.initial_capital,
                fee_bps=request.fee_bps,
                slippage_bps=request.slippage_bps,
                annualization_days=meta["annualization_days"],
                risk_free_rate=request.risk_free_rate_pct / 100.0,
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        return {**res, **meta}

    return analytics_cache.get_or_compute(db_path, "walk_forward", request.model_dump(), _compute)


@router.post("/regimes")
def get_market_regimes(request: RegimeRequest, http_request: Request) -> dict[str, Any]:
    enforce_rate_limit(http_request, "regimes", limit=30, window_sec=60)
    db_path = resolve_db_path()

    def _compute() -> dict[str, Any]:
        df, meta = _load_symbol_bars(request.symbol, request.start_date, request.end_date)
        try:
            res = detect_market_regimes(
                df,
                symbol=request.symbol,
                n_states=request.n_states,
                annualization_days=meta["annualization_days"],
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        return {**res, **meta}

    return analytics_cache.get_or_compute(db_path, "regimes", request.model_dump(), _compute)


@router.get("/warehouse/marts")
def get_dbt_gold_marts() -> dict[str, Any]:
    """Read dbt-built Gold Medallion tables (mart_asset_scorecard & mart_asset_class_summary)."""
    db_path = resolve_db_path()
    if not db_path.exists():
        return {"dbt_ready": False, "scorecard": [], "asset_class_summary": []}

    def _compute() -> dict[str, Any]:
        with get_connection(db_path, read_only=True) as conn:
            tables = conn.execute(
                """
                SELECT table_schema, table_name
                FROM information_schema.tables
                WHERE table_name IN ('mart_asset_scorecard', 'mart_asset_class_summary')
                """
            ).fetchall()
            schema_map = {t[1]: t[0] for t in tables}

            if "mart_asset_scorecard" not in schema_map:
                return {"dbt_ready": False, "scorecard": [], "asset_class_summary": []}

            gold_schema = schema_map["mart_asset_scorecard"]
            if not _SAFE_IDENT_RE.match(str(gold_schema)):
                raise HTTPException(status_code=500, detail="Invalid warehouse schema identifier.")
            scorecard_df = conn.execute(
                f"""
                SELECT
                    symbol, asset_name, asset_class, exchange, currency, annualization_days,
                    CAST(as_of_date AS VARCHAR) AS as_of_date,
                    latest_close, mom_1m_pct, mom_3m_pct, mom_1y_pct,
                    vol_21d_pct, vol_63d_pct, drawdown_52w_pct,
                    sharpe_1y, hist_var_95_pct, hist_cvar_95_pct,
                    hist_var_99_pct, hist_cvar_99_pct, trend_regime
                FROM "{gold_schema}".mart_asset_scorecard
                ORDER BY asset_class, symbol
                """
            ).df()

            summary_df = conn.execute(
                f"""
                SELECT
                    asset_class, asset_count, avg_mom_1m_pct, avg_mom_3m_pct, avg_mom_1y_pct,
                    avg_vol_63d_pct, avg_sharpe_1y, avg_var_95_pct, avg_cvar_95_pct, assets_above_200d
                FROM "{gold_schema}".mart_asset_class_summary
                ORDER BY asset_class
                """
            ).df()

        scorecard = scorecard_df.astype(object).where(pd.notna(scorecard_df), None).to_dict(orient="records")
        summary = summary_df.astype(object).where(pd.notna(summary_df), None).to_dict(orient="records")

        return {
            "dbt_ready": True,
            "gold_schema": gold_schema,
            "scorecard": scorecard,
            "asset_class_summary": summary,
        }

    return analytics_cache.get_or_compute(db_path, "warehouse_marts", {}, _compute)
