"""Rolling & Expanding Walk-Forward Optimization (WFO) engine for FinPulse OS.

Prevents backtest overfitting by optimizing strategy parameters strictly on
in-sample (IS) training folds and evaluating the chosen parameters strictly
out-of-sample (OOS) on subsequent unseen bars, stitching the compounded OOS
equity curve seamlessly across fold boundaries (including cross-fold switch
friction when selected parameters change the held position).
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from app.quant.engine import BacktestConfig, evaluate_backtest_fast, run_backtest
from app.quant.metrics import compute_drawdown_series


DEFAULT_PARAM_GRIDS: dict[str, list[dict[str, Any]]] = {
    "sma_crossover": [
        {"fast_window": 10, "slow_window": 30},
        {"fast_window": 10, "slow_window": 50},
        {"fast_window": 20, "slow_window": 50},
        {"fast_window": 20, "slow_window": 100},
        {"fast_window": 50, "slow_window": 150},
    ],
    "ts_momentum": [
        {"lookback": 21, "threshold_pct": 0.0},
        {"lookback": 42, "threshold_pct": 0.0},
        {"lookback": 63, "threshold_pct": 0.0},
        {"lookback": 126, "threshold_pct": 0.0},
        {"lookback": 63, "threshold_pct": 2.0},
    ],
    "rsi_bollinger": [
        {"rsi_period": 14, "rsi_oversold": 30.0, "rsi_overbought": 65.0, "bb_window": 20, "bb_std": 2.0},
        {"rsi_period": 14, "rsi_oversold": 35.0, "rsi_overbought": 65.0, "bb_window": 20, "bb_std": 2.0},
        {"rsi_period": 14, "rsi_oversold": 40.0, "rsi_overbought": 70.0, "bb_window": 20, "bb_std": 1.75},
        {"rsi_period": 10, "rsi_oversold": 32.0, "rsi_overbought": 68.0, "bb_window": 15, "bb_std": 2.0},
    ],
}


def run_walk_forward(
    df: pd.DataFrame,
    *,
    symbol: str,
    strategy_id: str,
    train_bars: int = 252,
    test_bars: int = 63,
    window_mode: str = "rolling",
    initial_capital: float = 100_000.0,
    fee_bps: float = 10.0,
    slippage_bps: float = 5.0,
    annualization_days: int = 252,
    risk_free_rate: float = 0.0,
) -> dict[str, Any]:
    """Execute rolling or expanding Walk-Forward Optimization and stitch OOS equity."""
    if strategy_id not in DEFAULT_PARAM_GRIDS:
        raise ValueError(f"Unsupported strategy_id '{strategy_id}' for walk-forward optimization.")
    if train_bars < 60 or test_bars < 20:
        raise ValueError("train_bars must be >= 60 and test_bars must be >= 20.")
    if window_mode not in ("rolling", "expanding"):
        raise ValueError("window_mode must be 'rolling' or 'expanding'.")

    bars = df.sort_values("trade_date").reset_index(drop=True).copy()
    n = len(bars)
    if n < train_bars + test_bars:
        raise ValueError(
            f"Need at least {train_bars + test_bars} bars for walk-forward optimization, got {n}."
        )

    grid = DEFAULT_PARAM_GRIDS[strategy_id]
    folds: list[dict[str, Any]] = []
    oos_points: list[dict[str, Any]] = []

    current_equity = float(initial_capital)
    bh_equity = float(initial_capital)
    prev_oos_position: int | None = None
    is_sharpes: list[float] = []
    switch_friction = (fee_bps + slippage_bps) / 10_000.0

    fold_id = 1
    train_end = train_bars
    while train_end + 20 <= n:
        train_start = 0 if window_mode == "expanding" else (train_end - train_bars)
        test_end = min(train_end + test_bars, n)
        if test_end - train_end < 15:
            break

        train_slice = bars.iloc[train_start:train_end]
        # Provide lookback warmup from trailing training bars so OOS signal does not lose 50 bars to warmup,
        # while strictly isolating optimization to train_slice ONLY.
        warmup_len = min(train_end - train_start, 160)
        eval_start = train_end - warmup_len
        eval_slice = bars.iloc[eval_start:test_end]
        oos_offset = train_end - eval_start

        best_params = grid[0]
        best_score = -1e9
        best_is_sharpe = 0.0
        best_is_return = 0.0

        for candidate in grid:
            try:
                is_sharpe, is_ret, is_trades = evaluate_backtest_fast(
                    train_slice,
                    BacktestConfig(
                        symbol=symbol,
                        strategy_id=strategy_id,
                        params=candidate,
                        initial_capital=initial_capital,
                        fee_bps=fee_bps,
                        slippage_bps=slippage_bps,
                        annualization_days=annualization_days,
                        risk_free_rate=risk_free_rate,
                    ),
                )
            except ValueError:
                continue

            # Prefer candidates that actually trade unless every candidate is negative
            score = is_sharpe + (0.05 if is_trades >= 1 else -0.25)
            if score > best_score:
                best_score = score
                best_params = candidate
                best_is_sharpe = float(is_sharpe)
                best_is_return = float(is_ret)

        # Evaluate winning IS parameters strictly out-of-sample on unseen test_end slice
        full_eval_res = run_backtest(
            eval_slice,
            BacktestConfig(
                symbol=symbol,
                strategy_id=strategy_id,
                params=best_params,
                initial_capital=initial_capital,
                fee_bps=fee_bps,
                slippage_bps=slippage_bps,
                annualization_days=annualization_days,
                risk_free_rate=risk_free_rate,
            ),
        )
        eval_curve = full_eval_res["equity_curve"]
        oos_curve_raw = eval_curve[oos_offset:]
        if len(oos_curve_raw) < 2:
            break

        # Stitch strictly relative to bar `oos_offset - 1` (last bar before OOS starts)
        # so the very first OOS bar's market return is faithfully preserved with zero dropped bars.
        anchor = eval_curve[oos_offset - 1] if oos_offset > 0 else oos_curve_raw[0]
        base_strat = anchor["strategy_equity"]
        base_bh = anchor["benchmark_equity"]
        fold_start_eq = current_equity
        fold_start_bh = bh_equity

        # Charge conservative 1-way rebalance friction if selected parameters flip exposure across fold seam
        first_oos_pos = int(oos_curve_raw[0]["position"])
        if prev_oos_position is not None and first_oos_pos != prev_oos_position and switch_friction > 0.0:
            fold_start_eq *= 1.0 - switch_friction

        fold_daily_eq: list[float] = [fold_start_eq]
        for pt in oos_curve_raw:
            scaled_strat = fold_start_eq * (pt["strategy_equity"] / base_strat)
            scaled_bh = fold_start_bh * (pt["benchmark_equity"] / base_bh)
            fold_daily_eq.append(scaled_strat)
            oos_points.append(
                {
                    "date": pt["date"],
                    "oos_equity": round(scaled_strat, 2),
                    "benchmark_equity": round(scaled_bh, 2),
                    "fold_id": fold_id,
                    "position": pt["position"],
                }
            )

        prev_oos_position = int(oos_curve_raw[-1]["position"])
        current_equity = fold_daily_eq[-1]
        bh_equity = oos_points[-1]["benchmark_equity"]

        fold_eq_series = pd.Series(fold_daily_eq, dtype=float)
        fold_rets = fold_eq_series.pct_change().dropna()
        fold_std = float(fold_rets.std(ddof=1)) if len(fold_rets) > 1 else 0.0
        fold_oos_sharpe = (
            float(fold_rets.mean()) / fold_std * math.sqrt(annualization_days)
            if fold_std > 1e-12
            else 0.0
        )
        fold_oos_ret = ((current_equity / max(fold_start_eq, 1e-6)) - 1.0) * 100.0
        fold_bh_ret = ((bh_equity / max(fold_start_bh, 1e-6)) - 1.0) * 100.0

        is_sharpes.append(best_is_sharpe)
        folds.append(
            {
                "fold_id": fold_id,
                "train_start": pd.Timestamp(train_slice["trade_date"].iloc[0]).strftime("%Y-%m-%d"),
                "train_end": pd.Timestamp(train_slice["trade_date"].iloc[-1]).strftime("%Y-%m-%d"),
                "test_start": oos_curve_raw[0]["date"],
                "test_end": oos_curve_raw[-1]["date"],
                "selected_params": best_params,
                "is_sharpe": round(best_is_sharpe, 2),
                "is_return_pct": round(best_is_return, 2),
                "oos_sharpe": round(fold_oos_sharpe, 2),
                "oos_return_pct": round(fold_oos_ret, 2),
                "benchmark_return_pct": round(fold_bh_ret, 2),
            }
        )

        fold_id += 1
        train_end += test_bars

    if not oos_points:
        raise ValueError("Unable to construct walk-forward folds for the selected date window.")

    oos_series = pd.Series([p["oos_equity"] for p in oos_points], dtype=float)
    bh_series = pd.Series([p["benchmark_equity"] for p in oos_points], dtype=float)
    oos_dd = compute_drawdown_series(oos_series)
    for i, pt in enumerate(oos_points):
        pt["oos_drawdown_pct"] = round(float(oos_dd.iloc[i]) * 100.0, 2)

    oos_daily_ret = oos_series.pct_change().dropna()
    oos_std = float(oos_daily_ret.std(ddof=1)) if len(oos_daily_ret) > 1 else 0.0
    oos_sharpe = (
        float(oos_daily_ret.mean()) / oos_std * math.sqrt(annualization_days)
        if oos_std > 1e-12
        else 0.0
    )

    elapsed_days = max(
        1,
        (pd.to_datetime(oos_points[-1]["date"]) - pd.to_datetime(oos_points[0]["date"])).days,
    )
    years = elapsed_days / 365.25
    oos_cagr = ((oos_series.iloc[-1] / initial_capital) ** (1.0 / years) - 1.0) if years > 0 else 0.0
    bh_cagr = ((bh_series.iloc[-1] / initial_capital) ** (1.0 / years) - 1.0) if years > 0 else 0.0

    avg_is_sharpe = float(np.mean(is_sharpes)) if is_sharpes else 0.0
    wfe_ratio = (oos_sharpe / avg_is_sharpe) if abs(avg_is_sharpe) > 1e-6 else 0.0
    positive_folds = sum(1 for f in folds if f["oos_return_pct"] > 0)

    # Server-side downsample OOS curve for very long horizons while preserving fold starts/ends
    if len(oos_points) > 850:
        keep_idx = {0, len(oos_points) - 1}
        seen_folds: set[int] = set()
        for idx, pt in enumerate(oos_points):
            if pt["fold_id"] not in seen_folds:
                seen_folds.add(pt["fold_id"])
                keep_idx.add(idx)
                if idx > 0:
                    keep_idx.add(idx - 1)
        step = max(1, len(oos_points) // max(1, 850 - len(keep_idx)))
        for idx in range(0, len(oos_points), step):
            keep_idx.add(idx)
        oos_curve_out = [oos_points[i] for i in sorted(keep_idx)]
    else:
        oos_curve_out = oos_points

    return {
        "symbol": symbol,
        "strategy_id": strategy_id,
        "window_mode": window_mode,
        "train_bars": train_bars,
        "test_bars": test_bars,
        "folds_count": len(folds),
        "oos_start_date": oos_points[0]["date"],
        "oos_end_date": oos_points[-1]["date"],
        "summary": {
            "oos_total_return_pct": round(((oos_series.iloc[-1] / initial_capital) - 1.0) * 100.0, 2),
            "benchmark_total_return_pct": round(((bh_series.iloc[-1] / initial_capital) - 1.0) * 100.0, 2),
            "oos_cagr_pct": round(oos_cagr * 100.0, 2),
            "benchmark_cagr_pct": round(bh_cagr * 100.0, 2),
            "oos_sharpe": round(oos_sharpe, 2),
            "avg_is_sharpe": round(avg_is_sharpe, 2),
            "walk_forward_efficiency": round(wfe_ratio, 2),
            "oos_max_drawdown_pct": round(float(oos_dd.min()) * 100.0, 2),
            "positive_oos_folds_pct": round((positive_folds / len(folds)) * 100.0, 1),
            "oos_ending_equity": round(float(oos_series.iloc[-1]), 2),
        },
        "folds": folds,
        "oos_equity_curve": oos_curve_out,
    }
