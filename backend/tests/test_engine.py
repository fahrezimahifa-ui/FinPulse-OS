"""Unit tests for backtest engine accounting, transaction costs, and edge cases."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.quant.engine import BacktestConfig, run_backtest


def _trending_df(n: int = 120) -> pd.DataFrame:
    dates = pd.bdate_range("2024-01-02", periods=n)
    t = np.arange(n, dtype=float)
    # Up then down then up so multiple round-trip trades occur
    close = 100.0 + 20.0 * np.sin(t / 10.0) + 0.3 * t
    open_px = np.concatenate([[100.0], close[:-1]])
    return pd.DataFrame(
        {
            "trade_date": dates.date,
            "open": open_px,
            "high": np.maximum(open_px, close) * 1.01,
            "low": np.minimum(open_px, close) * 0.99,
            "close": close,
            "volume": [1_000_000.0] * n,
        }
    )


def test_higher_fees_and_slippage_strictly_reduce_ending_equity() -> None:
    df = _trending_df(150)
    zero_cost = run_backtest(
        df,
        BacktestConfig("TEST", "sma_crossover", {"fast_window": 5, "slow_window": 15}, 100_000.0, fee_bps=0.0, slippage_bps=0.0),
    )
    high_cost = run_backtest(
        df,
        BacktestConfig("TEST", "sma_crossover", {"fast_window": 5, "slow_window": 15}, 100_000.0, fee_bps=50.0, slippage_bps=25.0),
    )

    assert zero_cost["metrics"]["total_trades"] >= 2
    assert high_cost["metrics"]["total_fees_paid"] > 0.0
    assert high_cost["metrics"]["ending_equity"] < zero_cost["metrics"]["ending_equity"]


def test_zero_trade_regime_preserves_exact_initial_capital() -> None:
    # Monotonically declining prices with high hurdle -> never enters long
    n = 80
    dates = pd.bdate_range("2024-01-02", periods=n)
    close = np.linspace(200.0, 100.0, n)
    df = pd.DataFrame(
        {
            "trade_date": dates.date,
            "open": close,
            "high": close,
            "low": close,
            "close": close,
            "volume": [100_000.0] * n,
        }
    )
    res = run_backtest(
        df,
        BacktestConfig("DOWN", "ts_momentum", {"lookback": 20, "threshold_pct": 10.0}, 50_000.0, fee_bps=10.0, slippage_bps=5.0),
    )
    assert res["trades"] == []
    assert res["metrics"]["ending_equity"] == pytest.approx(50_000.0, abs=1e-2)
    assert res["metrics"]["total_return_pct"] == 0.0
    assert res["metrics"]["max_drawdown_pct"] == 0.0
    assert res["metrics"]["exposure_pct"] == 0.0


def test_invalid_strategy_params_raise_clear_value_error() -> None:
    df = _trending_df(60)
    with pytest.raises(ValueError, match="fast_window"):
        run_backtest(df, BacktestConfig("TEST", "sma_crossover", {"fast_window": 50, "slow_window": 20}))

    with pytest.raises(ValueError, match="rsi_oversold"):
        run_backtest(df, BacktestConfig("TEST", "rsi_bollinger", {"rsi_oversold": 70, "rsi_overbought": 30}))
