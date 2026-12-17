"""Phase 2 & Phase 3 mathematical and API tests: VaR/CVaR, Portfolio Risk, WFO, and HMM Regimes."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.quant.regimes import detect_market_regimes
from app.quant.risk import analyze_portfolio_risk, compute_tail_risk_metrics
from app.quant.walk_forward import run_walk_forward
from pipeline.db import get_connection, init_db


def _make_regime_switching_df(n: int = 500, seed: int = 123) -> pd.DataFrame:
    """Synthetic price series with clear low-vol bull vs high-vol stress regimes."""
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range("2022-01-03", periods=n)
    rets = np.concatenate(
        [
            rng.normal(0.0010, 0.006, size=180),   # Low-vol bull
            rng.normal(-0.0020, 0.032, size=140),  # High-vol stress
            rng.normal(0.0008, 0.007, size=n - 320),  # Recovery low-vol
        ]
    )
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


def test_var_and_cvar_mathematical_ordering_invariants() -> None:
    """CVaR (Expected Shortfall) must always be <= VaR, and 99% tail must be <= 95% tail."""
    rng = np.random.default_rng(99)
    rets = pd.Series(rng.standard_t(df=4, size=800) * 0.012)
    risk = compute_tail_risk_metrics(rets, mc_simulations=5_000)

    for method in ("historical", "parametric", "monte_carlo"):
        m = risk[method]
        assert m["cvar_95_pct"] <= m["var_95_pct"] <= 0.0
        assert m["cvar_99_pct"] <= m["var_99_pct"] <= 0.0
        assert m["var_99_pct"] <= m["var_95_pct"]
        assert m["cvar_99_pct"] <= m["cvar_95_pct"]

    assert len(risk["histogram"]) == 28


def test_portfolio_diversification_reduces_var_for_uncorrelated_assets() -> None:
    rng = np.random.default_rng(42)
    dates = pd.bdate_range("2023-01-02", periods=300)
    returns_df = pd.DataFrame(
        {
            "ASSET_A": rng.normal(0.0005, 0.015, size=300),
            "ASSET_B": rng.normal(0.0004, 0.015, size=300),
            "ASSET_C": rng.normal(0.0003, 0.025, size=300),
        },
        index=dates.date,
    )

    res = analyze_portfolio_risk(returns_df, weighting="inverse_vol")
    # Inverse-vol should assign smallest weight to highest-vol ASSET_C
    weights = {a["symbol"]: a["weight_pct"] for a in res["allocations"]}
    assert weights["ASSET_C"] < weights["ASSET_A"]
    assert pytest.approx(sum(weights.values()), abs=0.2) == 100.0
    # Uncorrelated assets must produce positive diversification benefit
    assert res["diversification_benefit_pct"] > 10.0
    assert len(res["correlation_matrix"]) == 3


def test_walk_forward_optimization_stitches_oos_folds_cleanly() -> None:
    df = _make_regime_switching_df(450, seed=11)
    res = run_walk_forward(
        df,
        symbol="SYNTH",
        strategy_id="sma_crossover",
        train_bars=180,
        test_bars=60,
        initial_capital=100_000.0,
    )
    assert res["folds_count"] >= 4
    assert len(res["oos_equity_curve"]) >= 200
    assert "walk_forward_efficiency" in res["summary"]
    # Verify folds strictly progress forward in time without overlap
    for i in range(1, len(res["folds"])):
        assert res["folds"][i]["test_start"] > res["folds"][i - 1]["test_start"]


def test_hmm_detects_distinct_volatility_regimes() -> None:
    df = _make_regime_switching_df(460, seed=7)
    res = detect_market_regimes(df, symbol="SYNTH", n_states=3)

    assert len(res["regime_stats"]) == 3
    # Canonical sorting: Stress/High-Vol must have strictly higher vol than Bull/Low-Vol
    low_vol = res["regime_stats"][0]["annualized_vol_pct"]
    high_vol = res["regime_stats"][-1]["annualized_vol_pct"]
    assert high_vol > low_vol * 1.8

    # Transition matrix rows must sum to ~100%
    for row in res["transition_matrix"]:
        assert pytest.approx(sum(row["probabilities"].values()), abs=0.5) == 100.0


def test_phase2_and_phase3_api_endpoints(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_file = tmp_path / "p23_test.duckdb"
    monkeypatch.setenv("FINPULSE_DB_PATH", str(db_file))
    init_db(db_file)

    df_spy = _make_regime_switching_df(420, seed=5)
    df_gld = _make_regime_switching_df(420, seed=88)

    with get_connection(db_file, read_only=False) as conn:
        for sym, frame in (("SPY", df_spy), ("GLD", df_gld)):
            f = frame.copy()
            f["symbol"] = sym
            f["adj_close"] = f["close"]
            f["daily_return"] = f["close"].pct_change()
            conn.register("_tmp", f)
            conn.execute(
                """
                INSERT INTO clean_daily_prices
                SELECT symbol, trade_date, open, high, low, close, adj_close, volume, daily_return
                FROM _tmp
                """
            )
            conn.unregister("_tmp")

    client = TestClient(app)

    r_asset = client.post("/api/risk/asset", json={"symbol": "SPY", "mc_simulations": 2000})
    assert r_asset.status_code == 200
    assert r_asset.json()["tail_risk"]["historical"]["cvar_95_pct"] <= r_asset.json()["tail_risk"]["historical"]["var_95_pct"]

    r_port = client.post("/api/risk/portfolio", json={"symbols": ["SPY", "GLD"], "weighting": "inverse_vol"})
    assert r_port.status_code == 200
    assert len(r_port.json()["allocations"]) == 2

    r_wfo = client.post(
        "/api/walk-forward",
        json={"symbol": "SPY", "strategy_id": "ts_momentum", "train_bars": 180, "test_bars": 60},
    )
    assert r_wfo.status_code == 200
    assert r_wfo.json()["folds_count"] >= 3

    r_hmm = client.post("/api/regimes", json={"symbol": "SPY", "n_states": 3})
    assert r_hmm.status_code == 200
    assert r_hmm.json()["current_regime"]["label"] in ("Bull / Low-Vol", "Transitional", "Stress / High-Vol")

    r_marts = client.get("/api/warehouse/marts")
    assert r_marts.status_code == 200
    assert r_marts.json()["dbt_ready"] is False
