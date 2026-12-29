"""Event-driven bar-by-bar anti-lookahead backtesting engine.

Execution guarantee:
1. At bar `t` close, the strategy (plus optional causal HMM regime gate,
   volatility targeting, and stop-loss / trailing-stop rules) evaluates data
   strictly from `0..t` and emits a target allocation in `[-1.0, 1.0]`.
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
from app.quant.regimes import compute_causal_regime_probabilities
from app.quant.strategies import generate_signals, generate_signals_with_indicators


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
    # Batch 2 institutional overlays (all strictly causal)
    regime_gate_enabled: bool = False
    regime_stress_threshold: float = 0.60
    regime_defensive_weight: float = 0.0
    vol_target_pct: float | None = None
    stop_loss_pct: float | None = None
    trailing_stop_pct: float | None = None
    allow_short: bool = False


def evaluate_backtest_fast(df: pd.DataFrame, config: BacktestConfig) -> tuple[float, float, int]:
    """Lean bar-by-bar backtest scorer for fast WFO in-sample grid search."""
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


def _opt_round(arr: np.ndarray | None, idx: int, digits: int = 4) -> float | None:
    if arr is None:
        return None
    val = float(arr[idx])
    if not math.isfinite(val):
        return None
    return round(val, digits)


def downsample_equity_curve(
    equity_curve: list[dict[str, Any]],
    trades: list[dict[str, Any]],
    max_points: int = 900,
) -> list[dict[str, Any]]:
    """Reduce large equity curves while preserving start, end, peak, trough, and every trade date."""
    n = len(equity_curve)
    if n <= max_points:
        return equity_curve

    keep_dates: set[str] = {equity_curve[0]["date"], equity_curve[-1]["date"]}
    for t in trades:
        keep_dates.add(t["entry_date"])
        keep_dates.add(t["exit_date"])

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


def _build_external_benchmark_series(
    dates: pd.Series,
    bench_df: pd.DataFrame | None,
    initial_capital: float,
    fee_rate: float,
    slip_rate: float,
) -> np.ndarray | None:
    """Align external benchmark closes to strategy trade dates with causal forward-fill."""
    if bench_df is None or bench_df.empty:
        return None
    b = bench_df.sort_values("trade_date").copy()
    b["trade_date"] = pd.to_datetime(b["trade_date"])
    target_idx = pd.to_datetime(dates)
    s_close = b.set_index("trade_date")["close"].astype(float)
    s_open = b.set_index("trade_date")["open"].astype(float) if "open" in b.columns else s_close

    # Reindex to union, forward-fill strictly backward->forward (zero lookahead!), then pick target dates
    union_idx = s_close.index.union(target_idx).sort_values()
    aligned_close = s_close.reindex(union_idx).ffill().bfill().reindex(target_idx).to_numpy(dtype=float)
    aligned_open = s_open.reindex(union_idx).ffill().bfill().reindex(target_idx).to_numpy(dtype=float)
    if len(aligned_close) == 0 or not math.isfinite(aligned_close[0]) or aligned_open[0] <= 0:
        return None

    entry_px = aligned_open[0] * (1.0 + slip_rate)
    shares = (initial_capital / (1.0 + fee_rate)) / entry_px
    return shares * aligned_close


def run_backtest(
    df: pd.DataFrame,
    config: BacktestConfig,
    *,
    external_benchmark_df: pd.DataFrame | None = None,
    external_benchmark_symbol: str | None = None,
) -> dict[str, Any]:
    """Execute a leak-free bar-by-bar backtest on cleaned OHLCV bars with optional overlays."""
    if df.empty or len(df) < 10:
        raise ValueError("At least 10 daily bars are required to run a backtest.")
    if config.initial_capital <= 0:
        raise ValueError("initial_capital must be strictly positive.")
    if config.fee_bps < 0 or config.slippage_bps < 0:
        raise ValueError("fee_bps and slippage_bps cannot be negative.")

    bars = df.sort_values("trade_date").reset_index(drop=True).copy()
    target_weights, signal_reasons, resolved_params, indicators = generate_signals_with_indicators(
        bars,
        config.strategy_id,
        config.params,
        allow_short=config.allow_short,
    )

    fee_rate = config.fee_bps / 10_000.0
    slip_rate = config.slippage_bps / 10_000.0
    daily_rf = config.risk_free_rate / config.annualization_days

    dates = pd.to_datetime(bars["trade_date"])
    opens = bars["open"].to_numpy(dtype=float)
    highs = bars["high"].to_numpy(dtype=float)
    lows = bars["low"].to_numpy(dtype=float)
    closes = bars["close"].to_numpy(dtype=float)
    targets = target_weights.to_numpy(dtype=float)
    reasons = signal_reasons.to_numpy(dtype=object)
    n = len(bars)

    # Optional strictly causal forward-only HMM stress probabilities
    causal_stress: np.ndarray | None = None
    causal_ready: np.ndarray | None = None
    if config.regime_gate_enabled:
        cdf = compute_causal_regime_probabilities(bars, n_states=3, warmup_bars=126, refit_every=21)
        causal_stress = cdf["causal_stress_prob"].to_numpy(dtype=float)
        causal_ready = cdf["causal_ready"].to_numpy(dtype=bool)

    # Optional strictly causal trailing 21d realized vol for volatility targeting
    realized_vol_21d: np.ndarray | None = None
    if config.vol_target_pct is not None and config.vol_target_pct > 0:
        r_series = bars["close"].astype(float).pct_change()
        realized_vol_21d = (
            r_series.rolling(21, min_periods=10).std(ddof=1) * math.sqrt(config.annualization_days)
        ).to_numpy(dtype=float)

    stop_loss_dec = (config.stop_loss_pct / 100.0) if (config.stop_loss_pct and config.stop_loss_pct > 0) else None
    trail_stop_dec = (
        (config.trailing_stop_pct / 100.0) if (config.trailing_stop_pct and config.trailing_stop_pct > 0) else None
    )

    cash = float(config.initial_capital)
    shares = 0.0
    total_fees_paid = 0.0
    traded_notional = 0.0
    regime_gated_bars = 0
    stop_exits = 0

    pending_target: float | None = None
    pending_reason = ""
    pending_is_stop = False

    equity_vals = [0.0] * n
    position_vals = [0.0] * n
    trades: list[dict[str, Any]] = []
    open_trade: dict[str, Any] | None = None
    peak_close_since_entry = 0.0
    trough_close_since_entry = 0.0
    current_weight_est = 0.0
    stop_lock_sign = 0  # prevents immediate re-entry on same raw direction right after stop until signal flips

    def _close_open_trade(exit_i: int, exit_date_str: str, fill_px: float, gross_notional: float, exit_fee: float, reason_txt: str) -> None:
        nonlocal open_trade, total_fees_paid, traded_notional
        if open_trade is None:
            return
        if open_trade["side"] == "LONG":
            net_proceeds = gross_notional - exit_fee
            net_pnl = net_proceeds - open_trade["entry_cost"]
        else:
            # Short PnL = entry_proceeds - buyback_cost
            buyback_cost = gross_notional + exit_fee
            net_pnl = open_trade["entry_proceeds"] - buyback_cost
        base_cost = open_trade["entry_cost"]
        net_ret_pct = (net_pnl / base_cost) * 100.0 if base_cost > 0 else 0.0
        holding_days = max(1, (dates.iloc[exit_i] - dates.iloc[open_trade["entry_idx"]]).days)
        trades.append(
            {
                "trade_id": open_trade["trade_id"],
                "status": "CLOSED",
                "side": open_trade["side"],
                "entry_date": open_trade["entry_date"],
                "exit_date": exit_date_str,
                "entry_price": open_trade["entry_price"],
                "exit_price": round(fill_px, 4),
                "shares": round(abs(open_trade["shares"]), 4),
                "net_pnl": round(net_pnl, 2),
                "net_return_pct": round(net_ret_pct, 2),
                "holding_days": holding_days,
                "entry_reason": open_trade["entry_reason"],
                "exit_reason": reason_txt,
            }
        )
        open_trade = None

    for i in range(n):
        if i > 0 and cash > 0.0 and daily_rf > 0.0 and shares >= 0.0:
            cash *= 1.0 + daily_rf

        trade_date_str = dates.iloc[i].strftime("%Y-%m-%d")
        open_px = opens[i]
        close_px = closes[i]

        # 1. Execute any pending order strictly at bar i OPEN
        if pending_target is not None:
            eq_open = cash + shares * open_px
            if pending_target == 0.0 and shares != 0.0:
                if shares > 0.0:
                    fill_px = open_px * (1.0 - slip_rate)
                    gross = shares * fill_px
                    fee = gross * fee_rate
                    cash += gross - fee
                else:
                    fill_px = open_px * (1.0 + slip_rate)
                    gross = abs(shares) * fill_px
                    fee = gross * fee_rate
                    cash -= gross + fee
                total_fees_paid += fee
                traded_notional += gross
                _close_open_trade(i, trade_date_str, fill_px, gross, fee, pending_reason)
                if pending_is_stop:
                    stop_exits += 1
                shares = 0.0
                current_weight_est = 0.0

            elif pending_target != 0.0:
                desired_sign = 1 if pending_target > 0 else -1
                cur_sign = 1 if shares > 0 else (-1 if shares < 0 else 0)
                if cur_sign != 0 and cur_sign != desired_sign:
                    # Close opposite leg first
                    if shares > 0.0:
                        fill_px = open_px * (1.0 - slip_rate)
                        gross = shares * fill_px
                        fee = gross * fee_rate
                        cash += gross - fee
                    else:
                        fill_px = open_px * (1.0 + slip_rate)
                        gross = abs(shares) * fill_px
                        fee = gross * fee_rate
                        cash -= gross + fee
                    total_fees_paid += fee
                    traded_notional += gross
                    _close_open_trade(i, trade_date_str, fill_px, gross, fee, pending_reason)
                    shares = 0.0
                    eq_open = cash

                if shares == 0.0:
                    target_notional = max(0.0, eq_open * abs(pending_target))
                    investable = target_notional / (1.0 + fee_rate)
                    if desired_sign > 0:
                        fill_px = open_px * (1.0 + slip_rate)
                        bought = investable / fill_px
                        fee = investable * fee_rate
                        cash = max(0.0, eq_open - bought * fill_px - fee)
                        shares = bought
                        total_fees_paid += fee
                        traded_notional += bought * fill_px
                        open_trade = {
                            "trade_id": len(trades) + 1,
                            "side": "LONG",
                            "entry_date": trade_date_str,
                            "entry_idx": i,
                            "entry_price": round(fill_px, 4),
                            "entry_cost": bought * fill_px + fee,
                            "entry_proceeds": 0.0,
                            "shares": bought,
                            "entry_reason": pending_reason,
                        }
                        peak_close_since_entry = close_px
                        trough_close_since_entry = close_px
                    else:
                        fill_px = open_px * (1.0 - slip_rate)
                        sold = investable / fill_px
                        fee = investable * fee_rate
                        gross_short = sold * fill_px
                        cash = eq_open + gross_short - fee
                        shares = -sold
                        total_fees_paid += fee
                        traded_notional += gross_short
                        open_trade = {
                            "trade_id": len(trades) + 1,
                            "side": "SHORT",
                            "entry_date": trade_date_str,
                            "entry_idx": i,
                            "entry_price": round(fill_px, 4),
                            "entry_cost": gross_short,
                            "entry_proceeds": gross_short - fee,
                            "shares": sold,
                            "entry_reason": pending_reason,
                        }
                        peak_close_since_entry = close_px
                        trough_close_since_entry = close_px
                    current_weight_est = pending_target
                else:
                    # Fractional rebalance of same-direction position (e.g. vol targeting / HMM scaling)
                    target_val = eq_open * pending_target
                    cur_val = shares * open_px
                    delta_val = target_val - cur_val
                    if abs(delta_val) >= eq_open * 0.05:
                        if delta_val > 0:
                            fill_px = open_px * (1.0 + slip_rate)
                            add_sh = (delta_val / (1.0 + fee_rate)) / fill_px
                            fee = add_sh * fill_px * fee_rate
                            cash = cash - add_sh * fill_px - fee
                            shares += add_sh
                            traded_notional += add_sh * fill_px
                            total_fees_paid += fee
                        else:
                            fill_px = open_px * (1.0 - slip_rate)
                            sell_sh = abs(delta_val) / fill_px
                            gross = sell_sh * fill_px
                            fee = gross * fee_rate
                            cash = cash + gross - fee
                            shares -= sell_sh
                            traded_notional += gross
                            total_fees_paid += fee
                        current_weight_est = pending_target

            pending_target = None
            pending_reason = ""
            pending_is_stop = False

        # 2. Mark to market at bar i CLOSE
        eq_close = cash + shares * close_px
        equity_vals[i] = eq_close
        position_vals[i] = (shares * close_px) / eq_close if eq_close > 1e-6 else 0.0

        # Track peak/trough for trailing stops
        if shares > 0.0:
            peak_close_since_entry = max(peak_close_since_entry, close_px)
        elif shares < 0.0:
            trough_close_since_entry = min(trough_close_since_entry, close_px)

        # 3. Evaluate strictly causal signal + overlays at bar i CLOSE
        raw_desired = float(targets[i])
        reason_i = str(reasons[i])
        raw_sign = 1 if raw_desired > 0 else (-1 if raw_desired < 0 else 0)

        # Clear stop lockout once the raw signal leaves the stopped-out direction
        if stop_lock_sign != 0 and raw_sign != stop_lock_sign:
            stop_lock_sign = 0

        desired = 0.0 if (stop_lock_sign != 0 and raw_sign == stop_lock_sign) else raw_desired

        # Apply stop-loss / trailing-stop checks against open position
        is_stop_trigger = False
        if open_trade is not None and shares != 0.0:
            entry_px = float(open_trade["entry_price"])
            if shares > 0.0:
                if stop_loss_dec is not None and close_px <= entry_px * (1.0 - stop_loss_dec):
                    desired = 0.0
                    reason_i = f"Stop-loss (-{config.stop_loss_pct:.1f}%)"
                    is_stop_trigger = True
                    stop_lock_sign = 1
                elif trail_stop_dec is not None and close_px <= peak_close_since_entry * (1.0 - trail_stop_dec):
                    desired = 0.0
                    reason_i = f"Trailing stop (-{config.trailing_stop_pct:.1f}%)"
                    is_stop_trigger = True
                    stop_lock_sign = 1
            else:
                if stop_loss_dec is not None and close_px >= entry_px * (1.0 + stop_loss_dec):
                    desired = 0.0
                    reason_i = f"Short stop-loss (+{config.stop_loss_pct:.1f}%)"
                    is_stop_trigger = True
                    stop_lock_sign = -1
                elif trail_stop_dec is not None and close_px >= trough_close_since_entry * (1.0 + trail_stop_dec):
                    desired = 0.0
                    reason_i = f"Short trailing stop (+{config.trailing_stop_pct:.1f}%)"
                    is_stop_trigger = True
                    stop_lock_sign = -1

        # Apply strictly causal forward-only HMM regime gate
        if not is_stop_trigger and causal_stress is not None and causal_ready is not None:
            if causal_ready[i] and causal_stress[i] >= config.regime_stress_threshold:
                cap = max(0.0, min(1.0, config.regime_defensive_weight))
                if abs(desired) > cap:
                    sign_d = 1.0 if desired > 0 else -1.0
                    desired = sign_d * cap if cap > 0 else 0.0
                    reason_i = f"HMM gate P(Stress)={causal_stress[i]*100:.0f}%"
                    regime_gated_bars += 1

        # Apply strictly causal volatility targeting (capped at 1.0x, zero hidden leverage)
        if not is_stop_trigger and realized_vol_21d is not None and abs(desired) > 0.0:
            rv = realized_vol_21d[i]
            if math.isfinite(rv) and rv > 1e-4:
                scale = min(1.0, (config.vol_target_pct / 100.0) / rv)  # type: ignore[operator]
                desired = desired * scale

        # Queue order if entry/exit/flip or meaningful fractional rebalance (>=15%)
        cur_sign = 1 if shares > 0 else (-1 if shares < 0 else 0)
        des_sign = 1 if desired > 0 else (-1 if desired < 0 else 0)
        need_order = (
            cur_sign != des_sign
            or (des_sign != 0 and abs(desired - current_weight_est) >= 0.15)
        )
        if need_order:
            pending_target = desired
            pending_reason = reason_i
            pending_is_stop = is_stop_trigger

    # Mark currently open position at final close
    if open_trade is not None and shares != 0.0:
        final_close = closes[-1]
        if open_trade["side"] == "LONG":
            mtm_value = shares * final_close
            unrealized_pnl = mtm_value - open_trade["entry_cost"]
        else:
            buyback_mtm = abs(shares) * final_close
            unrealized_pnl = open_trade["entry_proceeds"] - buyback_mtm
        unrealized_ret = (unrealized_pnl / open_trade["entry_cost"]) * 100.0 if open_trade["entry_cost"] > 0 else 0.0
        holding_days = max(1, (dates.iloc[-1] - dates.iloc[open_trade["entry_idx"]]).days)
        trades.append(
            {
                "trade_id": open_trade["trade_id"],
                "status": "OPEN",
                "side": open_trade["side"],
                "entry_date": open_trade["entry_date"],
                "exit_date": dates.iloc[-1].strftime("%Y-%m-%d"),
                "entry_price": open_trade["entry_price"],
                "exit_price": round(final_close, 4),
                "shares": round(abs(open_trade["shares"]), 4),
                "net_pnl": round(unrealized_pnl, 2),
                "net_return_pct": round(unrealized_ret, 2),
                "holding_days": holding_days,
                "entry_reason": open_trade["entry_reason"],
                "exit_reason": "Open position (mark-to-market)",
            }
        )

    # Matched Buy & Hold or external benchmark (e.g., SPY / ^JKSE)
    ext_bench = _build_external_benchmark_series(
        dates, external_benchmark_df, config.initial_capital, fee_rate, slip_rate
    )
    if ext_bench is not None:
        benchmark_vals = ext_bench.tolist()
        bench_label = external_benchmark_symbol or config.symbol
    else:
        bh_entry_px = opens[0] * (1.0 + slip_rate)
        bh_shares = (config.initial_capital / (1.0 + fee_rate)) / bh_entry_px
        benchmark_vals = [bh_shares * px for px in closes]
        bench_label = config.symbol

    strat_series = pd.Series(equity_vals, dtype=float)
    bench_series = pd.Series(benchmark_vals, dtype=float)
    pos_series = pd.Series(np.abs(position_vals), dtype=float)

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
    metrics["regime_gated_bars"] = int(regime_gated_bars)
    metrics["stop_exits"] = int(stop_exits)

    sma_fast_arr = indicators.get("sma_fast")
    sma_slow_arr = indicators.get("sma_slow")
    bb_upper_arr = indicators.get("bb_upper")
    bb_mid_arr = indicators.get("bb_mid")
    bb_lower_arr = indicators.get("bb_lower")

    equity_curve = [
        {
            "date": dates.iloc[i].strftime("%Y-%m-%d"),
            "open": round(float(opens[i]), 4),
            "high": round(float(highs[i]), 4),
            "low": round(float(lows[i]), 4),
            "close": round(float(closes[i]), 4),
            "strategy_equity": round(float(equity_vals[i]), 2),
            "benchmark_equity": round(float(benchmark_vals[i]), 2),
            "strategy_drawdown_pct": round(float(strat_dd.iloc[i]) * 100.0, 2),
            "benchmark_drawdown_pct": round(float(bench_dd.iloc[i]) * 100.0, 2),
            "position": round(float(position_vals[i]), 2),
            "sma_fast": _opt_round(sma_fast_arr, i),
            "sma_slow": _opt_round(sma_slow_arr, i),
            "bb_upper": _opt_round(bb_upper_arr, i),
            "bb_mid": _opt_round(bb_mid_arr, i),
            "bb_lower": _opt_round(bb_lower_arr, i),
            "causal_stress_prob": round(float(causal_stress[i]) * 100.0, 1) if causal_stress is not None else None,
        }
        for i in range(n)
    ]

    monthly_returns = compute_monthly_returns(dates, strat_series)

    return {
        "symbol": config.symbol,
        "benchmark_symbol": bench_label,
        "strategy_id": config.strategy_id,
        "params": resolved_params,
        "overlays": {
            "regime_gate_enabled": config.regime_gate_enabled,
            "regime_stress_threshold": config.regime_stress_threshold,
            "regime_defensive_weight": config.regime_defensive_weight,
            "vol_target_pct": config.vol_target_pct,
            "stop_loss_pct": config.stop_loss_pct,
            "trailing_stop_pct": config.trailing_stop_pct,
            "allow_short": config.allow_short,
        },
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
