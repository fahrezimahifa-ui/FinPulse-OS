"""Institutional performance tear-sheet metrics and monthly returns matrix."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats


def compute_drawdown_series(equity: pd.Series) -> pd.Series:
    """Compute underwater drawdown series in decimal form (<= 0.0)."""
    running_max = equity.cummax()
    return (equity / running_max) - 1.0


def _compute_max_drawdown_duration_days(dates: pd.Series, equity: pd.Series) -> int:
    """Longest calendar-day span from an equity high-water mark until full recovery (or end)."""
    if len(equity) < 2:
        return 0
    dt = pd.to_datetime(dates).to_numpy()
    vals = equity.to_numpy(dtype=float)
    peak = vals[0]
    peak_date = dt[0]
    max_days = 0
    for i in range(1, len(vals)):
        if vals[i] >= peak:
            span = int((dt[i] - peak_date) / np.timedelta64(1, "D"))
            if vals[i - 1] < peak and span > max_days:
                max_days = span
            peak = vals[i]
            peak_date = dt[i]
        else:
            span = int((dt[i] - peak_date) / np.timedelta64(1, "D"))
            if span > max_days:
                max_days = span
    return max(0, max_days)


def _probabilistic_sharpe_ratio(daily_ret: np.ndarray, daily_rf: float = 0.0) -> float:
    """Bailey & Lopez de Prado Probabilistic Sharpe Ratio (P(SR* > 0)) in [0, 100]%."""
    n = len(daily_ret)
    if n < 10:
        return 50.0
    excess = daily_ret - daily_rf
    sd = float(np.std(excess, ddof=1))
    if sd <= 1e-12:
        return 50.0
    sr_daily = float(np.mean(excess)) / sd
    skew = float(stats.skew(excess, bias=False)) if n > 2 else 0.0
    kurt_pearson = float(stats.kurtosis(excess, fisher=False, bias=False)) if n > 3 else 3.0
    denom_sq = 1.0 - skew * sr_daily + ((kurt_pearson - 1.0) / 4.0) * (sr_daily**2)
    if denom_sq <= 1e-12:
        return 100.0 if sr_daily > 0 else 0.0
    z = (sr_daily * math.sqrt(n - 1)) / math.sqrt(denom_sq)
    return float(stats.norm.cdf(z) * 100.0)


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
    traded_notional: float | None = None,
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
    r_s = daily_ret.to_numpy(dtype=float)
    r_b = bench_daily_ret.to_numpy(dtype=float)

    daily_rf = risk_free_rate / annualization_days
    excess_daily = r_s - daily_rf
    bench_excess_daily = r_b - daily_rf

    std_daily = float(np.std(r_s, ddof=1)) if len(r_s) > 1 else 0.0
    ann_vol = std_daily * math.sqrt(annualization_days)

    bench_std = float(np.std(r_b, ddof=1)) if len(r_b) > 1 else 0.0
    bench_ann_vol = bench_std * math.sqrt(annualization_days)

    sharpe = (float(np.mean(excess_daily)) / std_daily * math.sqrt(annualization_days)) if std_daily > 1e-12 else 0.0
    bench_sharpe = (
        float(np.mean(bench_excess_daily)) / bench_std * math.sqrt(annualization_days)
        if bench_std > 1e-12
        else 0.0
    )

    # Institutional full-sample target semi-deviation for Sortino Ratio (MAR = daily_rf)
    downside_clipped = np.minimum(excess_daily, 0.0)
    downside_dev = math.sqrt(float(np.mean(downside_clipped * downside_clipped))) if len(excess_daily) > 0 else 0.0
    sortino = (
        float(np.mean(excess_daily)) / downside_dev * math.sqrt(annualization_days)
        if downside_dev > 1e-12
        else 0.0
    )

    # Alpha, Beta, Tracking Error, Information Ratio
    min_len = min(len(r_s), len(r_b))
    if min_len > 2 and bench_std > 1e-12:
        cov_sb = float(np.cov(r_s[:min_len], r_b[:min_len], ddof=1)[0, 1])
        var_b = float(np.var(r_b[:min_len], ddof=1))
        beta = cov_sb / var_b if var_b > 1e-18 else 0.0
        alpha_daily = float(np.mean(excess_daily[:min_len])) - beta * float(np.mean(bench_excess_daily[:min_len]))
        alpha_ann = alpha_daily * annualization_days
        active_ret = r_s[:min_len] - r_b[:min_len]
        te_daily = float(np.std(active_ret, ddof=1))
        info_ratio = (float(np.mean(active_ret)) / te_daily * math.sqrt(annualization_days)) if te_daily > 1e-12 else 0.0
    else:
        beta = 0.0
        alpha_ann = 0.0
        info_ratio = 0.0

    psr_pct = _probabilistic_sharpe_ratio(r_s, daily_rf=daily_rf)

    dd_series = compute_drawdown_series(strategy_equity)
    bench_dd_series = compute_drawdown_series(benchmark_equity)
    max_dd = float(dd_series.min())  # negative decimal
    bench_max_dd = float(bench_dd_series.min())
    max_dd_duration_days = _compute_max_drawdown_duration_days(dates, strategy_equity)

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

    avg_equity = max(float(strategy_equity.mean()), 1e-6)
    if traded_notional is not None and years > 0:
        ann_turnover_pct = (traded_notional / avg_equity / years) * 100.0
    else:
        # Fallback estimate from position deltas
        pos_turnover = float(np.sum(np.abs(np.diff(positions.to_numpy(dtype=float)))))
        ann_turnover_pct = (pos_turnover / max(years, 1e-6)) * 100.0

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
        "alpha_pct": round(alpha_ann * 100.0, 2),
        "beta": round(beta, 2),
        "information_ratio": round(info_ratio, 2),
        "probabilistic_sharpe_pct": round(psr_pct, 1),
        "max_drawdown_pct": round(max_dd * 100.0, 2),
        "benchmark_max_drawdown_pct": round(bench_max_dd * 100.0, 2),
        "max_drawdown_duration_days": int(max_dd_duration_days),
        "calmar_ratio": round(calmar, 2),
        "annualized_turnover_pct": round(ann_turnover_pct, 1),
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
