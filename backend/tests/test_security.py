"""Security hardening regression tests for FinPulse OS API."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


def test_security_headers_and_cors_allowlist() -> None:
    client = TestClient(app)
    res = client.get("/api/health", headers={"Origin": "https://evil-attacker.vercel.app"})
    assert res.status_code == 200
    assert res.headers.get("x-content-type-options") == "nosniff"
    assert res.headers.get("x-frame-options") == "DENY"
    assert res.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert "no-store" in (res.headers.get("cache-control") or "")
    assert "access-control-allow-origin" not in res.headers

    allowed = client.get("/api/health", headers={"Origin": "https://finpulse-os-green.vercel.app"})
    assert allowed.status_code == 200
    assert allowed.headers.get("access-control-allow-origin") == "https://finpulse-os-green.vercel.app"
    assert allowed.headers.get("access-control-allow-credentials") is None


def test_oversized_payload_rejected_413() -> None:
    client = TestClient(app)
    huge = "A" * (300 * 1024)
    res = client.post(
        "/api/backtest",
        content=f'{{"symbol":"{huge}"}}',
        headers={"Content-Type": "application/json"},
    )
    assert res.status_code == 413


def test_ingest_rejects_arbitrary_non_universe_symbols() -> None:
    client = TestClient(app)
    res = client.post("/api/ingest", json={"symbols": ["EVIL_TICKER"], "period": "1y"})
    assert res.status_code == 422


def test_prices_rejects_invalid_symbol_and_date() -> None:
    client = TestClient(app)
    bad_sym = client.get("/api/prices/SPY;DROP")
    assert bad_sym.status_code == 422

    bad_date = client.get("/api/prices/SPY?start_date=not-a-date")
    assert bad_date.status_code == 422
