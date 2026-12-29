"""Strictly causal Cross-Sectional Multi-Asset Rotation Backtester.

At every rebalance bar `t` close, scores every eligible asset using strictly
trailing `0..t` returns (Momentum 3M / 6M, Trailing 63D Sharpe, or Risk-Adjusted
Momentum), selects the top-K assets (optionally filtering out assets below
their 200D SMA into cash), and executes rebalances strictly at bar `t+1` OPEN
with realistic commission and slippage bps applied to exact portfolio turnover.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from app.quant.metrics import compute_drawdown_series, compute_metrics, compute_monthly_returns


def _score_assets_at(
    close_mat: np.ndarray,
    idx: int,
    factor: str,
    trend_filter_200d: bool,
    ann_days: int,
) -> tuple[list[tuple[int, float]], set[int]]:
    """Return sorted `(col_idx, score)` descending using strictly `0..idx` bars."""
    scores: list[tuple[int, float]] = []
    above_200d: set[int] = set()
    n_assets = close_mat.shape[1]

    for j in range(n_assets):
        col = close_mat[: idx + 1, j]
        px_now = col[-1]
        if not math.isfinite(px_now) or px_now <= 0:
            continue

        if trend_filter_200d:
            if len(col) >= 200:
                sma200 = float(np.mean(col[-200:]))
                if px_now >= sma200:
                    above_200d.add(j)
            else:
                above_200d.add(j)
        else:
            above_200d.add(j)

        if factor == "momentum_3m":
            if len(col) <= 63:
                continue
            sc = (px_now / col[-64]) - 1.0
        elif factor == "momentum_6m":
            if len(col) <= 126:
                continue
            sc = (px_now / col[-127]) - 1.0
        elif factor == "sharpe_63d":
            if len(col) <= 63:
                continue
            w = col[-64:]
            rets = np.diff(w) / w[:-1]
            sd = float(np.std(rets, ddof=1))
            sc = (float(np.mean(rets)) / sd * math.sqrt(ann_days)) if sd > 1e-12 else 0.0
        elif factor == "inv_vol_mom":
            if len(col) <= 63:
                continue
            mom = (px_now / col[-64]) - 1.0
            w = col[-64:]
            rets = np.diff(w) / w[:-1]
            vol = float(np.std(rets, ddof=1)) * math.sqrt(ann_days)
            sc = mom / max(vol, 0.05)
        else:
            raise ValueError(f"Unsupported rotation factor: '{factor}'.")

        if math.isfinite(sc):
            scores.append((j, float(sc)))

    scores.sort(key=lambda x: x[1], reverse=True)
    return scores, above_200d


def run_rotation_backtest(
    open_pivot: pd.DataFrame,
    close_pivot: pd.DataFrame,
    *,
    factor: str = "momentum_3m",
    top_k: int = 3,
    rebalance_days: int = 21,
    trend_filter_200d: bool = True,
    initial_capital: float = 100_000.0,
    fee_bps: float = 10.0,
    slippage_bps: float = 5.0,
    annualization_days: int = 252,
    risk_free_rate: float = 0.0,
    base_currency: str = "USD",
) -> dict[str, Any]:
    """Execute leak-free cross-sectional rotation backtest vs equal-weight universe."""
    c_df = close_pivot.sort_index().ffill().dropna(how="any")
    o_df = open_pivot.sort_index().reindex(c_df.index).ffill().bfill()
    symbols = list(c_df.columns)
    m = len(symbols)
    n = len(c_df)

    if m < 3:
        raise ValueError("Select at least 3 assets for multi-asset rotation.")
    if n < 140:
        raise ValueError(f"Need at least 140 aligned trading days for rotation backtest, got {n}.")
    top_k = max(1, min(top_k, m))

    opens = o_df.to_numpy(dtype=float)
    closes = c_df.to_numpy(dtype=float)
    dates = pd.to_datetime(c_df.index)

    fee_rate = fee_bps / 10_000.0
    slip_rate = slippage_bps / 10_000.0
    daily_rf = risk_free_rate / annualization_days

    cash = float(initial_capital)
    shares = np.zeros(m, dtype=float)
    pending_weights: np.ndarray | None = None
    total_fees_paid = 0.0
    traded_notional = 0.0

    # Equal-weight buy & hold benchmark across all eligible assets
    ew_capital_per = initial_capital / m
    ew_shares = np.array(
        [(ew_capital_per / (1.0 + fee_rate)) / (opens[0, j] * (1.0 + slip_rate)) for j in range(m)],
        dtype=float,
    )

    equity_vals = np.zeros(n, dtype=float)
    bench_vals = np.zeros(n, dtype=float)
    positions_exposed = np.zeros(n, dtype=float)
    rebalance_log: list[dict[str, Any]] = []
    warmup = 127 if factor == "momentum_6m" else 64

    for i in range(n):
        if i > 0 and cash > 0.0 and daily_rf > 0.0:
            cash *= 1.0 + daily_rf

        # 1. Execute pending rebalance strictly at bar i OPEN
        if pending_weights is not None:
            eq_open = cash + float(np.sum(shares * opens[i]))
            cur_vals = shares * opens[i]
            target_vals = pending_weights * eq_open
            deltas = target_vals - cur_vals

            # Sells first to free cash
            for j in range(m):
                if deltas[j] < -1e-6:
                    sell_val = min(abs(deltas[j]), shares[j] * opens[i, j])
                    fill_px = opens[i, j] * (1.0 - slip_rate)
                    sell_sh = sell_val / opens[i, j]
                    gross = sell_sh * fill_px
                    fee = gross * fee_rate
                    cash += gross - fee
                    shares[j] = max(0.0, shares[j] - sell_sh)
                    total_fees_paid += fee
                    traded_notional += gross

            # Buys funded strictly from available cash
            buy_need = float(np.sum(np.maximum(deltas, 0.0)))
            scale = min(1.0, cash / max(buy_need * (1.0 + fee_rate), 1e-9)) if buy_need > 0 else 0.0
            for j in range(m):
                if deltas[j] > 1e-6 and scale > 0.0:
                    alloc = deltas[j] * scale
                    fill_px = opens[i, j] * (1.0 + slip_rate)
                    investable = alloc / (1.0 + fee_rate)
                    buy_sh = investable / fill_px
                    fee = investable * fee_rate
                    cash = max(0.0, cash - buy_sh * fill_px - fee)
                    shares[j] += buy_sh
                    total_fees_paid += fee
                    traded_notional += buy_sh * fill_px

            holdings_list = [
                {"symbol": symbols[j], "weight_pct": round(float(pending_weights[j]) * 100.0, 1)}
                for j in range(m)
                if pending_weights[j] > 0.001
            ]
            rebalance_log.append(
                {
                    "date": dates[i].strftime("%Y-%m-%d"),
                    "equity_at_rebalance": round(eq_open, 2),
                    "cash_weight_pct": round(max(0.0, (1.0 - float(np.sum(pending_weights))) * 100.0), 1),
                    "holdings": holdings_list,
                }
            )
            pending_weights = None

        # 2. Mark to market at CLOSE
        eq_close = cash + float(np.sum(shares * closes[i]))
        equity_vals[i] = eq_close
        bench_vals[i] = float(np.sum(ew_shares * closes[i]))
        positions_exposed[i] = 1.0 - (cash / max(eq_close, 1e-6))

        # 3. Signal strictly at bar i CLOSE -> schedule rebalance for i+1 OPEN
        if i >= warmup and ((i - warmup) % rebalance_days == 0):
            ranked, above_200d = _score_assets_at(closes, i, factor, trend_filter_200d, annualization_days)
            chosen = [col_idx for col_idx, _ in ranked[:top_k] if col_idx in above_200d]
            next_w = np.zeros(m, dtype=float)
            # Allocate fixed 1/top_k slot per passing winner; failing slots stay in cash
            slot = 1.0 / top_k
            for col_idx in chosen:
                next_w[col_idx] = slot
            pending_weights = next_w

    # Compute current latest signal from final bar close
    latest_ranked, latest_above = _score_assets_at(closes, n - 1, factor, trend_filter_200d, annualization_days)
    latest_picks = [
        {
            "symbol": symbols[col_idx],
            "score": round(score * (100.0 if "momentum" in factor else 1.0), 2),
            "above_200d": col_idx in latest_above,
            "target_weight_pct": round((100.0 / top_k) if (rank_i < top_k and col_idx in latest_above) else 0.0, 1),
        }
        for rank_i, (col_idx, score) in enumerate(latest_ranked)
    ]

    strat_s = pd.Series(equity_vals, dtype=float)
    bench_s = pd.Series(bench_vals, dtype=float)
    pos_s = pd.Series(positions_exposed, dtype=float)
    strat_dd = compute_drawdown_series(strat_s)

    metrics = compute_metrics(
        dates=pd.Series(dates),
        strategy_equity=strat_s,
        benchmark_equity=bench_s,
        positions=pos_s,
        trades=[],
        total_fees_paid=total_fees_paid,
        annualization_days=annualization_days,
        risk_free_rate=risk_free_rate,
        traded_notional=traded_notional,
    )

    step = n // 650 + 1 if n > 650 else 1
    equity_curve = [
        {
            "date": dates[i].strftime("%Y-%m-%d"),
            "strategy_equity": round(float(equity_vals[i]), 2),
            "benchmark_equity": round(float(bench_vals[i]), 2),
            "drawdown_pct": round(float(strat_dd.iloc[i]) * 100.0, 2),
            "exposure_pct": round(float(positions_exposed[i]) * 100.0, 1),
        }
        for i in range(n)
        if i % step == 0 or i == n - 1
    ]

    return {
        "symbols": symbols,
        "factor": factor,
        "top_k": top_k,
        "rebalance_days": rebalance_days,
        "trend_filter_200d": trend_filter_200d,
        "base_currency": base_currency,
        "start_date": dates[0].strftime("%Y-%m-%d"),
        "end_date": dates[-1].strftime("%Y-%m-%d"),
        "bars_count": n,
        "rebalances_count": len(rebalance_log),
        "metrics": metrics,
        "equity_curve": equity_curve,
        "monthly_returns": compute_monthly_returns(pd.Series(dates), strat_s),
        "rebalance_log": list(reversed(rebalance_log[-24:])),
        "latest_signal": latest_picks,
    }
