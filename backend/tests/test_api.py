"""FastAPI integration tests backed by an isolated temporary DuckDB lakehouse."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import app
from pipeline.db import get_connection, init_db


@pytest.fixture()
def seeded_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    db_file = tmp_path / "test_finpulse.duckdb"
    monkeypatch.setenv("FINPULSE_DB_PATH", str(db_file))
    init_db(db_file)

    dates = pd.bdate_range("2024-01-02", periods=160)
    t = np.arange(len(dates), dtype=float)
    close = 500.0 + 35.0 * np.sin(t / 12.0) + 0.4 * t
    open_px = np.concatenate([[500.0], close[:-1]])
    df = pd.DataFrame(
        {
            "symbol": "SPY",
            "trade_date": dates.date,
            "open": open_px,
            "high": np.maximum(open_px, close) * 1.01,
            "low": np.minimum(open_px, close) * 0.99,
            "close": close,
            "adj_close": close,
            "volume": 50_000_000.0,
            "daily_return": pd.Series(close).pct_change(),
        }
    )

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    with get_connection(db_file, read_only=False) as conn:
        conn.register("_seed", df)
        conn.execute(
            """
            INSERT INTO clean_daily_prices
            SELECT symbol, trade_date, open, high, low, close, adj_close, volume, daily_return
            FROM _seed
            """
        )
        conn.execute(
            """
            INSERT INTO raw_daily_prices
            SELECT symbol, trade_date, open, high, low, close, adj_close, volume, ?
            FROM _seed
            """,
            [now],
        )
        conn.unregister("_seed")
        conn.execute(
            """
            INSERT INTO ingestion_runs VALUES (
                'run-test-001', ?, ?, 'SUCCESS', 1, 1, 160, TRUE, 'Seeded test run'
            )
            """,
            [now, now],
        )
        conn.execute(
            """
            INSERT INTO quality_checks VALUES (
                'run-test-001', 'no_null_prices', 'SPY', 'PASS', 0.0, '== 0 null OHLC rows', 'Clean', ?
            )
            """,
            [now],
        )

    return db_file


def test_health_and_universe_endpoints(seeded_db: Path) -> None:
    client = TestClient(app)

    health = client.get("/api/health")
    assert health.status_code == 200
    body = health.json()
    assert body["database_ready"] is True
    assert body["clean_rows"] == 160

    universe = client.get("/api/universe")
    assert universe.status_code == 200
    items = universe.json()
    assert len(items) == 25
    spy = next(a for a in items if a["symbol"] == "SPY")
    assert spy["bars_count"] == 160
    assert spy["latest_close"] is not None


def test_backtest_endpoint_returns_full_tearsheet(seeded_db: Path) -> None:
    client = TestClient(app)

    strategies = client.get("/api/strategies")
    assert strategies.status_code == 200
    assert len(strategies.json()) == 3

    resp = client.post(
        "/api/backtest",
        json={
            "symbol": "SPY",
            "strategy_id": "sma_crossover",
            "params": {"fast_window": 10, "slow_window": 30},
            "initial_capital": 100000,
            "fee_bps": 10,
            "slippage_bps": 5,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["symbol"] == "SPY"
    assert data["bars_count"] == 160
    assert len(data["equity_curve"]) == 160
    assert "sharpe_ratio" in data["metrics"]
    assert "max_drawdown_pct" in data["metrics"]
    assert len(data["monthly_returns"]) >= 1


def test_lakehouse_health_endpoint(seeded_db: Path) -> None:
    client = TestClient(app)
    resp = client.get("/api/lakehouse/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["tables"]["clean_daily_prices"] == 160
    assert data["quality_summary"]["PASS"] == 1
    assert data["latest_run_id"] == "run-test-001"


def test_ingest_endpoint_triggers_dbt_refresh(seeded_db: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.routers import market as market_router
    from pipeline.ingest import IngestionSummary

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    fake_summary = IngestionSummary(
        run_id="run-mock-01",
        status="SUCCESS",
        tickers_requested=1,
        tickers_succeeded=1,
        rows_upserted=160,
        quality_passed=True,
        failed_symbols=[],
        started_at=now,
        finished_at=now,
    )
    called = {"dbt": 0}

    def _fake_ingest(symbols, period="10y", db_path=None):
        return fake_summary

    def _fake_dbt(db_path):
        called["dbt"] += 1
        return True, None

    monkeypatch.setattr(market_router, "ingest_symbols", _fake_ingest)
    monkeypatch.setattr(market_router, "_refresh_dbt_marts", _fake_dbt)

    client = TestClient(app)
    resp = client.post("/api/ingest", json={"symbols": ["SPY"], "period": "1y"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["run_id"] == "run-mock-01"
    assert body["dbt_refreshed"] is True
    assert body["dbt_note"] is None
    assert called["dbt"] == 1
