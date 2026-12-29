"""Batch 2 v2.0 tests: causal HMM gating, vol targeting, stops, shorting, ERC/HRP/frontier, FX, stress, rotation & brief."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.quant.engine import BacktestConfig, run_backtest
from app.quant.risk import (
    align_and_convert_prices,
    analyze_portfolio_risk,
    run_stress_analysis,
)
from app.quant.rotation import run_rotation_backtest


def _make_ohlcv(n: int = 340, seed: int = 17, drift: float = 0.0005) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range("2022-01-03", periods=n)
    t = np.arange(n, dtype=float)
    rets = drift + 0.015 * np.sin(t / 15.0) + rng.normal(0.0, 0.012, size=n)
    close = 100.0 * np.cumprod(1.0 + rets)
    open_px = np.concatenate([[100.0], close[:-1]])
    return pd.DataFrame(
        {
            "trade_date": dates.date,
            "open": open_px,
            "high": np.maximum(open_px, close) * 1.01,
            "low": np.minimum(open_px, close) * 0.99,
            "close": close,
            "volume": 1_000_000.0,
        }
    )


def test_causal_overlays_are_strictly_prefix_invariant() -> None:
    """Regime gating, vol targeting, stop-loss, trailing-stop & shorting must never leak future bars."""
    df_orig = _make_ohlcv(300, seed=41)
    df_shock = df_orig.copy()
    cutoff = 210
    df_shock.loc[cutoff + 1 :, ["open", "high", "low", "close"]] *= 4.5
    df_shock.loc[cutoff + 2 :, ["open", "high", "low", "close"]] *= 0.2

    cfg = BacktestConfig(
        symbol="OVERLAY_TEST",
        strategy_id="sma_crossover",
        params={"fast_window": 10, "slow_window": 30},
        regime_gate_enabled=True,
        regime_stress_threshold=0.55,
        regime_defensive_weight=0.0,
        vol_target_pct=15.0,
        stop_loss_pct=8.0,
        trailing_stop_pct=10.0,
        allow_short=True,
        fee_bps=10.0,
        slippage_bps=5.0,
    )

    r_orig = run_backtest(df_orig, cfg)
    r_shock = run_backtest(df_shock, cfg)
    r_trunc = run_backtest(df_orig.iloc[: cutoff + 1].copy(), cfg)

    assert r_orig["equity_curve"][: cutoff + 1] == r_shock["equity_curve"][: cutoff + 1]
    assert r_orig["equity_curve"][: cutoff + 1] == r_trunc["equity_curve"]
    assert "sma_fast" in r_orig["equity_curve"][-1]
    assert "causal_stress_prob" in r_orig["equity_curve"][-1]


def test_rotation_backtest_is_prefix_invariant() -> None:
    dates = pd.bdate_range("2022-01-03", periods=280)
    rng = np.random.default_rng(7)
    close_data = {}
    open_data = {}
    for idx, sym in enumerate(["A", "B", "C", "D"]):
        r = 0.0004 + 0.012 * np.sin(np.arange(280) / (16.0 + idx * 4)) + rng.normal(0.0, 0.01, 280)
        c = 100.0 * np.cumprod(1.0 + r)
        close_data[sym] = c
        open_data[sym] = np.concatenate([[100.0], c[:-1]])

    c_df = pd.DataFrame(close_data, index=dates)
    o_df = pd.DataFrame(open_data, index=dates)

    c_shock = c_df.copy()
    o_shock = o_df.copy()
    cutoff = 190
    c_shock.iloc[cutoff + 1 :] *= 3.0
    o_shock.iloc[cutoff + 1 :] *= 3.0

    res_orig = run_rotation_backtest(o_df, c_df, factor="momentum_3m", top_k=2, rebalance_days=21)
    res_shock = run_rotation_backtest(o_shock, c_shock, factor="momentum_3m", top_k=2, rebalance_days=21)

    orig_prefix = [p for p in res_orig["equity_curve"] if p["date"] <= dates[cutoff].strftime("%Y-%m-%d")]
    shock_prefix = [p for p in res_shock["equity_curve"] if p["date"] <= dates[cutoff].strftime("%Y-%m-%d")]
    assert orig_prefix == shock_prefix
    assert res_orig["rebalances_count"] >= 4
    assert len(res_orig["latest_signal"]) == 4


def test_erc_hrp_frontier_fx_alignment_and_stress() -> None:
    rng = np.random.default_rng(55)
    dates = pd.bdate_range("2020-01-02", periods=600)
    us_c = 100.0 * np.cumprod(1.0 + rng.normal(0.0005, 0.012, 600))
    idx_c = 5000.0 * np.cumprod(1.0 + rng.normal(0.0004, 0.015, 600))
    gld_c = 150.0 * np.cumprod(1.0 + rng.normal(0.0003, 0.009, 600))
    fx_c = 14000.0 * np.cumprod(1.0 + rng.normal(0.0002, 0.004, 600))

    prices = pd.DataFrame({"SPY": us_c, "BBCA.JK": idx_c, "GLD": gld_c}, index=dates)
    # Introduce holiday gap in BBCA.JK to verify recovery
    prices.iloc[100:115, 1] = np.nan
    fx_s = pd.Series(fx_c, index=dates)
    cur_map = {"SPY": "USD", "BBCA.JK": "IDR", "GLD": "USD"}

    rets, inner_days, recovered = align_and_convert_prices(
        prices, cur_map, fx_s, base_currency="USD", calendar_mode="bday_ffill"
    )
    assert recovered >= 10
    assert len(rets) > inner_days

    for method in ("erc", "hrp", "min_vol", "max_sharpe"):
        res = analyze_portfolio_risk(rets, weighting=method, base_currency="USD", inner_overlap_days=inner_days, recovered_days=recovered)
        w_sum = sum(a["weight_pct"] for a in res["allocations"])
        assert pytest.approx(w_sum, abs=0.3) == 100.0
        assert len(res["efficient_frontier"]["curve"]) >= 1
        assert len(res["rolling_metrics"]) >= 1

    # ERC should equalize risk contributions closely
    erc_res = analyze_portfolio_risk(rets, weighting="erc")
    rcs = [a["risk_contribution_pct"] for a in erc_res["allocations"]]
    assert max(rcs) - min(rcs) < 5.0

    stress = run_stress_analysis(
        rets,
        {
            "SPY": {"asset_class": "US Equities & ETFs", "currency": "USD"},
            "BBCA.JK": {"asset_class": "IDX Blue-Chips", "currency": "IDR"},
            "GLD": {"asset_class": "Crypto & Macro", "currency": "USD"},
        },
        weighting="erc",
        base_currency="USD",
        us_shock_pct=-25.0,
        idx_shock_pct=-20.0,
        defensive_shock_pct=8.0,
        usdidr_shock_pct=15.0,
    )
    assert stress["hypothetical_shock"]["portfolio_impact_pct"] < 0.0
    assert len(stress["historical_episodes"]) >= 1


def test_deterministic_research_brief_endpoint() -> None:
    client = TestClient(app)
    resp = client.post(
        "/api/brief/generate",
        json={
            "context_type": "backtest",
            "title": "SPY SMA 20/50",
            "symbol": "SPY",
            "currency": "USD",
            "start_date": "2023-12-18",
            "end_date": "2026-12-17",
            "metrics": {
                "total_return_pct": 23.28,
                "benchmark_return_pct": 57.40,
                "cagr_pct": 7.23,
                "sharpe_ratio": 0.71,
                "sortino_ratio": 0.96,
                "probabilistic_sharpe_pct": 88.0,
                "max_drawdown_pct": -9.47,
                "benchmark_max_drawdown_pct": -18.8,
                "max_drawdown_duration_days": 249,
                "total_trades": 6,
                "win_rate_pct": 83.3,
                "profit_factor": 4.69,
                "exposure_pct": 72.2,
                "annualized_turnover_pct": 382.0,
                "total_fees_paid": 1000.0,
            },
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["mode"] == "deterministic_local"
    assert "23.28%" in body["markdown"]
    assert "83.30%" in body["markdown"] or "83.3%" in body["markdown"]
    assert len(body["sections"]) == 4
