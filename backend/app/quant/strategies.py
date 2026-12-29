"""Strictly causal trading signal and indicator generators for FinPulse OS.

Every strategy computes target weights and chart overlay indicators at bar `t`
using ONLY market data from indices `0..t`. Execution happens strictly at bar
`t+1` open inside `engine.py`, guaranteeing zero lookahead bias.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd


@dataclass(frozen=True)
class StrategyMetadata:
    id: str
    name: str
    category: str
    summary: str
    parameters: list[dict[str, Any]]


STRATEGY_CATALOG: list[StrategyMetadata] = [
    StrategyMetadata(
        id="sma_crossover",
        name="SMA Crossover",
        category="Trend Following",
        summary="Goes long when the fast simple moving average rises above the slow moving average; moves to cash (or short) on downward cross.",
        parameters=[
            {"key": "fast_window", "label": "Fast SMA (d)", "type": "int", "default": 20, "min": 2, "max": 120, "step": 1},
            {"key": "slow_window", "label": "Slow SMA (d)", "type": "int", "default": 50, "min": 5, "max": 250, "step": 1},
        ],
    ),
    StrategyMetadata(
        id="ts_momentum",
        name="Time-Series Momentum",
        category="Momentum",
        summary="Allocates long when trailing N-day return exceeds the hurdle threshold, capturing persistent trend regimes.",
        parameters=[
            {"key": "lookback", "label": "Lookback (d)", "type": "int", "default": 63, "min": 5, "max": 252, "step": 1},
            {"key": "threshold_pct", "label": "Hurdle (%)", "type": "float", "default": 0.0, "min": -10.0, "max": 20.0, "step": 0.5},
        ],
    ),
    StrategyMetadata(
        id="rsi_bollinger",
        name="RSI & Bollinger Reversion",
        category="Mean Reversion",
        summary="Enters long on oversold RSI or lower Bollinger band touches; exits when RSI normalizes or price reverts to the middle band.",
        parameters=[
            {"key": "rsi_period", "label": "RSI period", "type": "int", "default": 14, "min": 5, "max": 30, "step": 1},
            {"key": "rsi_oversold", "label": "RSI oversold", "type": "float", "default": 35.0, "min": 15.0, "max": 45.0, "step": 1.0},
            {"key": "rsi_overbought", "label": "RSI exit", "type": "float", "default": 65.0, "min": 55.0, "max": 85.0, "step": 1.0},
            {"key": "bb_window", "label": "BB window", "type": "int", "default": 20, "min": 10, "max": 60, "step": 1},
            {"key": "bb_std", "label": "BB std", "type": "float", "default": 2.0, "min": 1.0, "max": 3.5, "step": 0.25},
        ],
    ),
]


def default_params_for_strategy(strategy_id: str) -> dict[str, Any]:
    for s in STRATEGY_CATALOG:
        if s.id == strategy_id:
            return {p["key"]: p["default"] for p in s.parameters}
    return {}


def _wilder_rsi(close: pd.Series, period: int) -> pd.Series:
    """Strictly causal Wilder's RSI using exponential smoothing."""
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = (-delta).clip(lower=0.0)
    avg_gain = gain.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    rsi = 100.0 - (100.0 / (1.0 + rs))
    rsi = rsi.where(~((avg_loss == 0.0) & (avg_gain > 0.0)), 100.0)
    rsi = rsi.where(~((avg_loss == 0.0) & (avg_gain == 0.0)), 50.0)
    return rsi


def generate_signals_with_indicators(
    df: pd.DataFrame,
    strategy_id: str,
    params: dict[str, Any] | None = None,
    *,
    allow_short: bool = False,
) -> tuple[pd.Series, pd.Series, dict[str, Any], dict[str, np.ndarray]]:
    """Return `(target_weight, signal_reason, resolved_params, overlay_indicators)`.

    All values at index `t` depend strictly on `df.iloc[:t+1]`.
    """
    params = dict(params or {})
    close = df["close"].astype(float)
    n = len(df)
    indicators: dict[str, np.ndarray] = {}

    if strategy_id == "sma_crossover":
        fast_window = int(params.get("fast_window", 20))
        slow_window = int(params.get("slow_window", 50))
        if fast_window < 2 or slow_window < 3:
            raise ValueError("SMA windows must be >= 2 (fast) and >= 3 (slow).")
        if fast_window >= slow_window:
            raise ValueError("fast_window must be strictly smaller than slow_window.")

        fast_sma = close.rolling(window=fast_window, min_periods=fast_window).mean()
        slow_sma = close.rolling(window=slow_window, min_periods=slow_window).mean()

        target = pd.Series(0.0, index=df.index, dtype=float)
        reasons = pd.Series("Warmup (insufficient history)", index=df.index, dtype=object)

        valid = fast_sma.notna() & slow_sma.notna()
        bullish = valid & (fast_sma > slow_sma)
        bearish = valid & (fast_sma <= slow_sma)

        target.loc[bullish] = 1.0
        target.loc[bearish] = -1.0 if allow_short else 0.0
        reasons.loc[bullish] = f"SMA({fast_window}) > SMA({slow_window})"
        reasons.loc[bearish] = (
            f"Short: SMA({fast_window}) <= SMA({slow_window})"
            if allow_short
            else f"SMA({fast_window}) <= SMA({slow_window})"
        )

        indicators["sma_fast"] = fast_sma.to_numpy(dtype=float)
        indicators["sma_slow"] = slow_sma.to_numpy(dtype=float)
        return target, reasons, {"fast_window": fast_window, "slow_window": slow_window}, indicators

    if strategy_id == "ts_momentum":
        lookback = int(params.get("lookback", 63))
        threshold_pct = float(params.get("threshold_pct", 0.0))
        if lookback < 2:
            raise ValueError("lookback must be >= 2 trading days.")

        trailing_ret = close.pct_change(periods=lookback)
        hurdle = threshold_pct / 100.0

        target = pd.Series(0.0, index=df.index, dtype=float)
        reasons = pd.Series("Warmup (insufficient history)", index=df.index, dtype=object)

        valid = trailing_ret.notna()
        long_mask = valid & (trailing_ret > hurdle)
        flat_mask = valid & (trailing_ret <= hurdle)

        target.loc[long_mask] = 1.0
        target.loc[flat_mask] = -1.0 if allow_short else 0.0
        reasons.loc[long_mask] = f"{lookback}d return > {threshold_pct:.1f}%"
        reasons.loc[flat_mask] = (
            f"Short: {lookback}d return <= {threshold_pct:.1f}%"
            if allow_short
            else f"{lookback}d return <= {threshold_pct:.1f}%"
        )

        # Overlay reference price level N days ago scaled by hurdle for visual clarity
        indicators["sma_slow"] = (close.shift(lookback) * (1.0 + hurdle)).to_numpy(dtype=float)
        return target, reasons, {"lookback": lookback, "threshold_pct": threshold_pct}, indicators

    if strategy_id == "rsi_bollinger":
        rsi_period = int(params.get("rsi_period", 14))
        rsi_oversold = float(params.get("rsi_oversold", 35.0))
        rsi_overbought = float(params.get("rsi_overbought", 65.0))
        bb_window = int(params.get("bb_window", 20))
        bb_std = float(params.get("bb_std", 2.0))

        if rsi_period < 2 or bb_window < 5:
            raise ValueError("rsi_period must be >= 2 and bb_window >= 5.")
        if rsi_oversold >= rsi_overbought:
            raise ValueError("rsi_oversold must be strictly less than rsi_overbought.")

        rsi = _wilder_rsi(close, rsi_period)
        bb_mid = close.rolling(window=bb_window, min_periods=bb_window).mean()
        bb_sd = close.rolling(window=bb_window, min_periods=bb_window).std(ddof=0)
        bb_lower = bb_mid - bb_std * bb_sd
        bb_upper = bb_mid + bb_std * bb_sd

        weights = np.zeros(n, dtype=float)
        reason_list: list[str] = ["Warmup (insufficient history)"] * n

        in_pos = 0  # 0 flat, 1 long, -1 short
        rsi_vals = rsi.to_numpy()
        close_vals = close.to_numpy()
        mid_vals = bb_mid.to_numpy()
        lower_vals = bb_lower.to_numpy()
        upper_vals = bb_upper.to_numpy()

        for i in range(n):
            if np.isnan(rsi_vals[i]) or np.isnan(mid_vals[i]):
                weights[i] = 0.0
                reason_list[i] = "Warmup (insufficient history)"
                continue

            if in_pos == 0:
                if rsi_vals[i] <= rsi_oversold:
                    in_pos = 1
                    reason_list[i] = f"RSI({rsi_period})={rsi_vals[i]:.1f} <= {rsi_oversold:.0f}"
                elif close_vals[i] <= lower_vals[i]:
                    in_pos = 1
                    reason_list[i] = f"Close <= Lower BB({bb_window}, {bb_std:.1f}σ)"
                elif allow_short and (rsi_vals[i] >= rsi_overbought or close_vals[i] >= upper_vals[i]):
                    in_pos = -1
                    reason_list[i] = f"Short overbought RSI={rsi_vals[i]:.1f}"
                else:
                    reason_list[i] = "Flat (awaiting reversion signal)"
            elif in_pos == 1:
                if rsi_vals[i] >= rsi_overbought:
                    in_pos = -1 if allow_short else 0
                    reason_list[i] = f"RSI({rsi_period})={rsi_vals[i]:.1f} >= {rsi_overbought:.0f}"
                elif close_vals[i] >= mid_vals[i]:
                    in_pos = 0
                    reason_list[i] = f"Reverted above BB({bb_window}) mean"
                else:
                    reason_list[i] = "Holding long reversion"
            else:
                if rsi_vals[i] <= rsi_oversold:
                    in_pos = 1
                    reason_list[i] = f"Flip long RSI={rsi_vals[i]:.1f}"
                elif close_vals[i] <= mid_vals[i]:
                    in_pos = 0
                    reason_list[i] = f"Covered at BB({bb_window}) mean"
                else:
                    reason_list[i] = "Holding short reversion"

            weights[i] = float(in_pos)

        target = pd.Series(weights, index=df.index, dtype=float)
        reasons = pd.Series(reason_list, index=df.index, dtype=object)
        indicators["bb_upper"] = upper_vals
        indicators["bb_mid"] = mid_vals
        indicators["bb_lower"] = lower_vals
        return (
            target,
            reasons,
            {
                "rsi_period": rsi_period,
                "rsi_oversold": rsi_oversold,
                "rsi_overbought": rsi_overbought,
                "bb_window": bb_window,
                "bb_std": bb_std,
            },
            indicators,
        )

    raise ValueError(f"Unknown strategy_id '{strategy_id}'. Valid options: sma_crossover, ts_momentum, rsi_bollinger.")


def generate_signals(
    df: pd.DataFrame,
    strategy_id: str,
    params: dict[str, Any] | None = None,
) -> tuple[pd.Series, pd.Series, dict[str, Any]]:
    """Backward-compatible wrapper returning `(target_weight, signal_reason, resolved_params)`."""
    target, reasons, resolved, _ = generate_signals_with_indicators(df, strategy_id, params)
    return target, reasons, resolved
