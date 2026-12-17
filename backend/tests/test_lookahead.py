"""Mathematical anti-lookahead bias proofs for FinPulse OS quant engine.

Core invariant:
Mutating or truncating any market bars strictly after index T MUST produce
bit-for-bit identical signals, positions, and equity curves for all bars 0..T.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.quant.engine import BacktestConfig, run_backtest


def _make_synthetic_ohlcv(n: int = 260, seed: int = 42) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range("2023-01-02", periods=n)
    # Oscillating + trending regime so all 3 strategies trigger multiple trades
    t = np.arange(n, dtype=float)
    returns = 0.0005 + 0.018 * np.sin(t / 14.0) + rng.normal(0.0, 0.015, size=n)
    close = 100.0 * np.cumprod(1.0 + returns)
    open_px = np.concatenate([[100.0], close[:-1] * (1.0 + rng.normal(0.0, 0.004, size=n - 1))])
    high = np.maximum(open_px, close) * (1.0 + np.abs(rng.normal(0.0, 0.006, size=n)))
    low = np.minimum(open_px, close) * (1.0 - np.abs(rng.normal(0.0, 0.006, size=n)))
    volume = rng.integers(500_000, 5_000_000, size=n).astype(float)

    return pd.DataFrame(
        {
            "trade_date": dates.date,
            "open": open_px,
            "high": high,
            "low": low,
            "close": close,
            "volume": volume,
        }
    )


@pytest.mark.parametrize(
    ("strategy_id", "params"),
    [
        ("sma_crossover", {"fast_window": 10, "slow_window": 30}),
        ("ts_momentum", {"lookback": 25, "threshold_pct": 0.0}),
        ("rsi_bollinger", {"rsi_period": 14, "rsi_oversold": 38, "rsi_overbought": 62, "bb_window": 20, "bb_std": 1.8}),
    ],
)
@pytest.mark.parametrize("cutoff", [60, 120, 200])
def test_zero_lookahead_under_future_perturbation(strategy_id: str, params: dict, cutoff: int) -> None:
    """Extreme shocks after bar `cutoff` must never alter equity or positions on 0..cutoff."""
    df_orig = _make_synthetic_ohlcv(260, seed=7)
    df_shocked = df_orig.copy()

    # Apply extreme +400% / -80% future distortion strictly after `cutoff`
    df_shocked.loc[cutoff + 1 :, ["open", "high", "low", "close"]] *= 5.0
    df_shocked.loc[cutoff + 2 :, ["open", "high", "low", "close"]] *= 0.12

    cfg = BacktestConfig(
        symbol="SYNTH",
        strategy_id=strategy_id,
        params=params,
        initial_capital=100_000.0,
        fee_bps=10.0,
        slippage_bps=5.0,
    )

    res_orig = run_backtest(df_orig, cfg)
    res_shocked = run_backtest(df_shocked, cfg)
    res_truncated = run_backtest(df_orig.iloc[: cutoff + 1].copy(), cfg)

    orig_prefix = res_orig["equity_curve"][: cutoff + 1]
    shocked_prefix = res_shocked["equity_curve"][: cutoff + 1]
    trunc_prefix = res_truncated["equity_curve"]

    assert orig_prefix == shocked_prefix, f"Future shock leaked backward into 0..{cutoff} for {strategy_id}!"
    assert orig_prefix == trunc_prefix, f"Truncated prefix diverged from full run for {strategy_id}!"


def test_execution_strictly_at_next_bar_open() -> None:
    """A crossover triggered at bar t close must execute strictly at bar t+1 OPEN."""
    # Bars 0..4 flat at 100, bar 5 close spikes to 140 -> SMA(2) > SMA(4) on bar 5 close
    # Bar 6 opens at 150 (deliberate gap) -> fill MUST happen on bar 6 at 150.0, not bar 5 close 140.0
    closes = [100.0, 100.0, 100.0, 100.0, 100.0, 140.0, 155.0, 160.0, 165.0, 170.0, 175.0, 180.0]
    opens = [100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 150.0, 155.0, 160.0, 165.0, 170.0, 175.0]
    dates = pd.bdate_range("2024-01-02", periods=len(closes))

    df = pd.DataFrame(
        {
            "trade_date": dates.date,
            "open": opens,
            "high": np.maximum(opens, closes),
            "low": np.minimum(opens, closes),
            "close": closes,
            "volume": [1_000_000.0] * len(closes),
        }
    )

    res = run_backtest(
        df,
        BacktestConfig(
            symbol="GAPTEST",
            strategy_id="sma_crossover",
            params={"fast_window": 2, "slow_window": 4},
            initial_capital=100_000.0,
            fee_bps=0.0,
            slippage_bps=0.0,
        ),
    )

    assert len(res["trades"]) == 1
    trade = res["trades"][0]
    # Signal fires on bar 5 close (2024-01-09), fills on bar 6 open (2024-01-10) at 150.0
    assert trade["entry_date"] == dates[6].strftime("%Y-%m-%d")
    assert trade["entry_price"] == pytest.approx(150.0, abs=1e-4)
    # Position must still be 0 on bar 5, and 1 starting on bar 6
    assert res["equity_curve"][5]["position"] == 0
    assert res["equity_curve"][6]["position"] == 1
