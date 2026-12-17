"""Institutional performance tear-sheet metrics and monthly returns matrix."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd


def compute_drawdown_series(equity: pd.Series) -> pd.Series:
    """Compute underwater drawdown series in decimal form (<= 0.0)."""
    running_max = equity.cummax()
    return (equity / running_max) - 1.0


def compute_monthly_returns(dates: pd.Series, equity: pd.Series) -> list[dict[str, Any]]:
    """Build year-by-month compounded return matrix (%) plus annual YTD."""
    if equity.empty:
        return []

    ts = pd.Series(equity.to_numpy(dtype=float), index=pd.to_datetime(dates))
    ts = ts.sort_index()
    daily_ret = ts.pct_change().dropna()
    if daily_ret.empty:
        return []

    monthly = (1.0 + daily_ret).resample("ME").prod() - 1.0
    by_year: dict[int, dict[str, float | None]] = {}

    for dt, val in monthly.items():
        yr = int(dt.year)
        mo = int(dt.month)
        if yr not in by_year:
            by_year[yr] = {str(m): None for m in range(1, 13)}
        by_year[yr][str(mo)] = round(float(val) * 100.0, 2)

    rows: list[dict[str, Any]] = []
    for yr in sorted(by_year.keys()):
        months = by_year[yr]
        compounded = 1.0
        for m in range(1, 13):
            v = months[str(m)]
            if v is not None:
                compounded *= 1.0 + (v / 100.0)
        rows.append(
            {
                "year": yr,
                "months": months,
                "ytd_pct": round((compounded - 1.0) * 100.0, 2),
            }
        )
    return rows


def compute_metrics(
    dates: pd.Series,
    strategy_equity: pd.Series,
    benchmark_equity: pd.Series,
    positions: pd.Series,
    trades: list[dict[str, Any]],
    total_fees_paid: float,
    *,
    annualization_days: int = 252,
    risk_free_rate: float = 0.0,
) -> dict[str, Any]:
    """Calculate comprehensive institutional tear-sheet metrics."""
    n = len(strategy_equity)
    if n < 2:
        raise ValueError("At least 2 bars are required to compute performance metrics.")

    start_eq = float(strategy_equity.iloc[0])
    end_eq = float(strategy_equity.iloc[-1])
    bench_start = float(benchmark_equity.iloc[0])
    bench_end = float(benchmark_equity.iloc[-1])

    total_return = (end_eq / start_eq) - 1.0
    bench_return = (bench_end / bench_start) - 1.0
    excess_return = total_return - bench_return

    # Calendar years elapsed for true CAGR
    dt_index = pd.to_datetime(dates)
    elapsed_days = max(1, (dt_index.iloc[-1] - dt_index.iloc[0]).days)
    years = elapsed_days / 365.25

    cagr = ((end_eq / start_eq) ** (1.0 / years) - 1.0) if years > 0 and end_eq > 0 else 0.0
    bench_cagr = ((bench_end / bench_start) ** (1.0 / years) - 1.0) if years > 0 and bench_end > 0 else 0.0

    daily_ret = strategy_equity.pct_change().dropna()
    bench_daily_ret = benchmark_equity.pct_change().dropna()

    daily_rf = risk_free_rate / annualization_days
    excess_daily = daily_ret - daily_rf

    std_daily = float(daily_ret.std(ddof=1)) if len(daily_ret) > 1 else 0.0
    ann_vol = std_daily * math.sqrt(annualization_days)

    bench_std = float(bench_daily_ret.std(ddof=1)) if len(bench_daily_ret) > 1 else 0.0
    bench_ann_vol = bench_std * math.sqrt(annualization_days)

    sharpe = (float(excess_daily.mean()) / std_daily * math.sqrt(annualization_days)) if std_daily > 1e-12 else 0.0
    bench_sharpe = (
        float((bench_daily_ret - daily_rf).mean()) / bench_std * math.sqrt(annualization_days)
        if bench_std > 1e-12
        else 0.0
    )

    downside = excess_daily[excess_daily < 0.0]
    downside_dev = math.sqrt(float((downside**2).mean())) if len(downside) > 0 else 0.0
    sortino = (float(excess_daily.mean()) / downside_dev * math.sqrt(annualization_days)) if downside_dev > 1e-12 else 0.0

    dd_series = compute_drawdown_series(strategy_equity)
    bench_dd_series = compute_drawdown_series(benchmark_equity)
    max_dd = float(dd_series.min())  # negative decimal
    bench_max_dd = float(bench_dd_series.min())

    calmar = (cagr / abs(max_dd)) if abs(max_dd) > 1e-9 else 0.0

    # Closed trade statistics
    closed_trades = [t for t in trades if t["status"] == "CLOSED"]
    total_trades = len(closed_trades)
    if total_trades > 0:
        wins = [t for t in closed_trades if t["net_pnl"] > 0]
        losses = [t for t in closed_trades if t["net_pnl"] <= 0]
        win_rate = len(wins) / total_trades
        gross_profit = sum(t["net_pnl"] for t in wins)
        gross_loss = abs(sum(t["net_pnl"] for t in losses))
        profit_factor = (gross_profit / gross_loss) if gross_loss > 1e-9 else (99.99 if gross_profit > 0 else 0.0)
        avg_trade_ret = float(np.mean([t["net_return_pct"] for t in closed_trades]))
        avg_holding_days = float(np.mean([t["holding_days"] for t in closed_trades]))
    else:
        win_rate = 0.0
        profit_factor = 0.0
        avg_trade_ret = 0.0
        avg_holding_days = 0.0

    exposure_pct = float((positions > 0).mean()) * 100.0

    return {
        "total_return_pct": round(total_return * 100.0, 2),
        "benchmark_return_pct": round(bench_return * 100.0, 2),
        "excess_return_pct": round(excess_return * 100.0, 2),
        "cagr_pct": round(cagr * 100.0, 2),
        "benchmark_cagr_pct": round(bench_cagr * 100.0, 2),
        "annualized_volatility_pct": round(ann_vol * 100.0, 2),
        "benchmark_volatility_pct": round(bench_ann_vol * 100.0, 2),
        "sharpe_ratio": round(sharpe, 2),
        "benchmark_sharpe_ratio": round(bench_sharpe, 2),
        "sortino_ratio": round(sortino, 2),
        "max_drawdown_pct": round(max_dd * 100.0, 2),
        "benchmark_max_drawdown_pct": round(bench_max_dd * 100.0, 2),
        "calmar_ratio": round(calmar, 2),
        "win_rate_pct": round(win_rate * 100.0, 2),
        "profit_factor": round(min(profit_factor, 99.99), 2),
        "avg_trade_return_pct": round(avg_trade_ret, 2),
        "avg_holding_days": round(avg_holding_days, 1),
        "total_trades": total_trades,
        "exposure_pct": round(exposure_pct, 1),
        "total_fees_paid": round(total_fees_paid, 2),
        "ending_equity": round(end_eq, 2),
        "benchmark_ending_equity": round(bench_end, 2),
    }
