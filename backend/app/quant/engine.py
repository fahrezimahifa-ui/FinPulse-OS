"""Event-driven bar-by-bar anti-lookahead backtesting engine.

Execution guarantee:
1. At bar `t` close, the strategy evaluates data strictly from `0..t` and emits a
   target allocation (`0.0` or `1.0`).
2. Any required allocation change is queued as a pending order.
3. Pending orders execute strictly at bar `t+1` OPEN with configurable slippage
   and commission bps.
4. Portfolio equity is marked to market at every bar's CLOSE.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from app.quant.metrics import (
    compute_drawdown_series,
    compute_metrics,
    compute_monthly_returns,
)
from app.quant.strategies import generate_signals


@dataclass(frozen=True)
class BacktestConfig:
    symbol: str
    strategy_id: str
    params: dict[str, Any]
    initial_capital: float = 100_000.0
    fee_bps: float = 10.0
    slippage_bps: float = 5.0
    annualization_days: int = 252
    risk_free_rate: float = 0.0


def evaluate_backtest_fast(df: pd.DataFrame, config: BacktestConfig) -> tuple[float, float, int]:
    """Lean bar-by-bar backtest scorer for fast WFO in-sample grid search.

    Executes the exact same `t close -> t+1 open` causal fill rules as `run_backtest()`
    without constructing equity curve dicts, trade logs, or monthly return tables.
    Returns `(sharpe_ratio, total_return_pct, closed_trades_count)`.
    """
    if df.empty or len(df) < 10:
        raise ValueError("At least 10 daily bars are required to run a backtest.")

    bars = df.sort_values("trade_date").reset_index(drop=True)
    target_weights, _, _ = generate_signals(bars, config.strategy_id, config.params)

    fee_rate = config.fee_bps / 10_000.0
    slip_rate = config.slippage_bps / 10_000.0
    daily_rf = config.risk_free_rate / config.annualization_days

    opens = bars["open"].to_numpy(dtype=np.float64)
    closes = bars["close"].to_numpy(dtype=np.float64)
    targets = target_weights.to_numpy(dtype=np.float64)

    n = len(bars)
    cash = float(config.initial_capital)
    shares = 0.0
    pending_target: float | None = None
    equity = np.empty(n, dtype=np.float64)
    closed_trades = 0

    for i in range(n):
        if i > 0 and cash > 0.0 and daily_rf > 0.0:
            cash *= 1.0 + daily_rf

        open_px = opens[i]
        close_px = closes[i]

        if pending_target is not None:
            if pending_target > 0.0 and shares == 0.0:
                fill_px = open_px * (1.0 + slip_rate)
                investable = cash / (1.0 + fee_rate)
                shares = investable / fill_px
                cash = 0.0
            elif pending_target == 0.0 and shares > 0.0:
                fill_px = open_px * (1.0 - slip_rate)
                gross = shares * fill_px
                cash += gross * (1.0 - fee_rate)
                shares = 0.0
                closed_trades += 1
            pending_target = None

        equity[i] = cash + shares * close_px

        desired = targets[i]
        current = 1.0 if shares > 0.0 else 0.0
        if desired != current:
            pending_target = desired

    rets = np.diff(equity) / equity[:-1]
    sd = float(np.std(rets, ddof=1)) if len(rets) > 1 else 0.0
    sharpe = (float(np.mean(rets - daily_rf)) / sd * math.sqrt(config.annualization_days)) if sd > 1e-12 else 0.0
    total_ret_pct = ((equity[-1] / equity[0]) - 1.0) * 100.0
    return sharpe, float(total_ret_pct), closed_trades


def downsample_equity_curve(
    equity_curve: list[dict[str, Any]],
    trades: list[dict[str, Any]],
    max_points: int = 850,
) -> list[dict[str, Any]]:
    """Reduce large equity curves while preserving start, end, trough, and every trade date."""
    n = len(equity_curve)
    if n <= max_points:
        return equity_curve

    keep_dates: set[str] = {equity_curve[0]["date"], equity_curve[-1]["date"]}
    for t in trades:
        keep_dates.add(t["entry_date"])
        keep_dates.add(t["exit_date"])

    # Always preserve max drawdown point and peak equity point
    min_dd_idx = min(range(n), key=lambda i: equity_curve[i]["strategy_drawdown_pct"])
    max_eq_idx = max(range(n), key=lambda i: equity_curve[i]["strategy_equity"])
    keep_indices: set[int] = {0, n - 1, min_dd_idx, max_eq_idx}

    for i, pt in enumerate(equity_curve):
        if pt["date"] in keep_dates:
            keep_indices.add(i)

    step = max(1, n // max(1, max_points - len(keep_indices)))
    for i in range(0, n, step):
        keep_indices.add(i)

    return [equity_curve[i] for i in sorted(keep_indices)]


def run_backtest(df: pd.DataFrame, config: BacktestConfig) -> dict[str, Any]:
    """Execute a leak-free bar-by-bar backtest on cleaned OHLCV bars."""
    if df.empty or len(df) < 10:
        raise ValueError("At least 10 daily bars are required to run a backtest.")
    if config.initial_capital <= 0:
        raise ValueError("initial_capital must be strictly positive.")
    if config.fee_bps < 0 or config.slippage_bps < 0:
        raise ValueError("fee_bps and slippage_bps cannot be negative.")

    bars = df.sort_values("trade_date").reset_index(drop=True).copy()
    target_weights, signal_reasons, resolved_params = generate_signals(
        bars,
        config.strategy_id,
        config.params,
    )

    fee_rate = config.fee_bps / 10_000.0
    slip_rate = config.slippage_bps / 10_000.0
    daily_rf = config.risk_free_rate / config.annualization_days

    dates = pd.to_datetime(bars["trade_date"])
    opens = bars["open"].to_numpy(dtype=float)
    closes = bars["close"].to_numpy(dtype=float)
    targets = target_weights.to_numpy(dtype=float)
    reasons = signal_reasons.to_numpy(dtype=object)

    n = len(bars)
    cash = float(config.initial_capital)
    shares = 0.0
    total_fees_paid = 0.0
    traded_notional = 0.0

    # Pending order decided at close of bar t-1, executed at open of bar t
    pending_target: float | None = None
    pending_reason: str = ""

    equity_vals = [0.0] * n
    position_vals = [0.0] * n
    trades: list[dict[str, Any]] = []
    open_trade: dict[str, Any] | None = None

    for i in range(n):
        if i > 0 and cash > 0.0 and daily_rf > 0.0:
            cash *= 1.0 + daily_rf

        trade_date_str = dates.iloc[i].strftime("%Y-%m-%d")
        open_px = opens[i]
        close_px = closes[i]

        # 1. Execute any pending order from bar i-1 strictly at bar i OPEN
        if pending_target is not None:
            if pending_target > 0.0 and shares == 0.0:
                fill_px = open_px * (1.0 + slip_rate)
                # Solve shares * fill_px * (1 + fee_rate) = cash
                investable = cash / (1.0 + fee_rate)
                bought_shares = investable / fill_px
                fee = investable * fee_rate
                cash -= bought_shares * fill_px + fee
                cash = max(0.0, cash)
                shares = bought_shares
                total_fees_paid += fee
                traded_notional += bought_shares * fill_px

                open_trade = {
                    "trade_id": len(trades) + 1,
                    "entry_date": trade_date_str,
                    "entry_idx": i,
                    "entry_price": round(fill_px, 4),
                    "entry_fee": fee,
                    "entry_cost": bought_shares * fill_px + fee,
                    "shares": bought_shares,
                    "entry_reason": pending_reason,
                }
            elif pending_target == 0.0 and shares > 0.0:
                fill_px = open_px * (1.0 - slip_rate)
                gross_proceeds = shares * fill_px
                fee = gross_proceeds * fee_rate
                net_proceeds = gross_proceeds - fee
                cash += net_proceeds
                total_fees_paid += fee
                traded_notional += gross_proceeds

                if open_trade is not None:
                    net_pnl = net_proceeds - open_trade["entry_cost"]
                    net_ret_pct = (net_pnl / open_trade["entry_cost"]) * 100.0
                    holding_days = max(1, (dates.iloc[i] - dates.iloc[open_trade["entry_idx"]]).days)
                    trades.append(
                        {
                            "trade_id": open_trade["trade_id"],
                            "status": "CLOSED",
                            "entry_date": open_trade["entry_date"],
                            "exit_date": trade_date_str,
                            "entry_price": open_trade["entry_price"],
                            "exit_price": round(fill_px, 4),
                            "shares": round(open_trade["shares"], 4),
                            "net_pnl": round(net_pnl, 2),
                            "net_return_pct": round(net_ret_pct, 2),
                            "holding_days": holding_days,
                            "entry_reason": open_trade["entry_reason"],
                            "exit_reason": pending_reason,
                        }
                    )
                    open_trade = None
                shares = 0.0

            pending_target = None
            pending_reason = ""

        # 2. Mark to market at bar i CLOSE
        equity_vals[i] = cash + shares * close_px
        position_vals[i] = 1.0 if shares > 0.0 else 0.0

        # 3. Evaluate strictly causal signal at bar i CLOSE -> queue for bar i+1 OPEN
        desired = float(targets[i])
        current = 1.0 if shares > 0.0 else 0.0
        if desired != current:
            pending_target = desired
            pending_reason = str(reasons[i])

    # Record currently open trade (marked to market at final close) for full transparency
    if open_trade is not None and shares > 0.0:
        final_close = closes[-1]
        mtm_value = shares * final_close
        unrealized_pnl = mtm_value - open_trade["entry_cost"]
        unrealized_ret = (unrealized_pnl / open_trade["entry_cost"]) * 100.0
        holding_days = max(1, (dates.iloc[-1] - dates.iloc[open_trade["entry_idx"]]).days)
        trades.append(
            {
                "trade_id": open_trade["trade_id"],
                "status": "OPEN",
                "entry_date": open_trade["entry_date"],
                "exit_date": dates.iloc[-1].strftime("%Y-%m-%d"),
                "entry_price": open_trade["entry_price"],
                "exit_price": round(final_close, 4),
                "shares": round(open_trade["shares"], 4),
                "net_pnl": round(unrealized_pnl, 2),
                "net_return_pct": round(unrealized_ret, 2),
                "holding_days": holding_days,
                "entry_reason": open_trade["entry_reason"],
                "exit_reason": "Open position (mark-to-market)",
            }
        )

    # Buy & Hold Benchmark with identical initial capital, fees, and slippage on day 0 open
    bh_entry_px = opens[0] * (1.0 + slip_rate)
    bh_shares = (config.initial_capital / (1.0 + fee_rate)) / bh_entry_px
    benchmark_vals = [bh_shares * px for px in closes]

    strat_series = pd.Series(equity_vals, dtype=float)
    bench_series = pd.Series(benchmark_vals, dtype=float)
    pos_series = pd.Series(position_vals, dtype=float)

    strat_dd = compute_drawdown_series(strat_series)
    bench_dd = compute_drawdown_series(bench_series)

    metrics = compute_metrics(
        dates=dates,
        strategy_equity=strat_series,
        benchmark_equity=bench_series,
        positions=pos_series,
        trades=trades,
        total_fees_paid=total_fees_paid,
        annualization_days=config.annualization_days,
        risk_free_rate=config.risk_free_rate,
        traded_notional=traded_notional,
    )

    equity_curve = [
        {
            "date": dates.iloc[i].strftime("%Y-%m-%d"),
            "close": round(float(closes[i]), 4),
            "strategy_equity": round(float(equity_vals[i]), 2),
            "benchmark_equity": round(float(benchmark_vals[i]), 2),
            "strategy_drawdown_pct": round(float(strat_dd.iloc[i]) * 100.0, 2),
            "benchmark_drawdown_pct": round(float(bench_dd.iloc[i]) * 100.0, 2),
            "position": int(position_vals[i]),
        }
        for i in range(n)
    ]

    monthly_returns = compute_monthly_returns(dates, strat_series)

    return {
        "symbol": config.symbol,
        "strategy_id": config.strategy_id,
        "params": resolved_params,
        "initial_capital": config.initial_capital,
        "fee_bps": config.fee_bps,
        "slippage_bps": config.slippage_bps,
        "risk_free_rate_pct": round(config.risk_free_rate * 100.0, 2),
        "start_date": dates.iloc[0].strftime("%Y-%m-%d"),
        "end_date": dates.iloc[-1].strftime("%Y-%m-%d"),
        "bars_count": n,
        "metrics": metrics,
        "equity_curve": equity_curve,
        "monthly_returns": monthly_returns,
        "trades": trades,
    }
