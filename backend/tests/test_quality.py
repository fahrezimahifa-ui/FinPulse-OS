"""Unit tests for DuckDB pipeline data quality contracts."""

from __future__ import annotations

from datetime import date

import pandas as pd

from pipeline.quality import clean_and_validate_ohlcv


def test_quality_contract_cleans_duplicates_nulls_and_adjusts_splits() -> None:
    dates = pd.bdate_range("2025-01-02", periods=70)
    rows = []
    for i, d in enumerate(dates):
        # Simulate 2-for-1 split on day 35: raw close drops 200 -> 100, adj_close stays smooth ~100
        raw_px = 200.0 if i < 35 else 100.0
        adj_px = 100.0 + i * 0.2
        rows.append(
            {
                "trade_date": d.date(),
                "open": raw_px * 0.99,
                "high": raw_px * 1.02,
                "low": raw_px * 0.98,
                "close": raw_px,
                "adj_close": adj_px,
                "volume": 1_000_000.0,
            }
        )

    # Inject 1 duplicate date and 1 null row
    rows.append(rows[-1].copy())
    rows.append(
        {
            "trade_date": date(2025, 6, 1),
            "open": None,
            "high": None,
            "low": None,
            "close": None,
            "adj_close": None,
            "volume": 0.0,
        }
    )

    clean_df, checks = clean_and_validate_ohlcv(
        "SPLITTEST",
        pd.DataFrame(rows),
        min_rows=60,
        as_of_date=dates[-1].date(),
    )

    assert len(clean_df) == 70
    # Split-adjusted return across day 35 must NOT show a fake -50% crash
    assert clean_df["daily_return"].abs().max() < 0.05

    check_map = {c.check_name: c for c in checks}
    assert check_map["no_duplicate_keys"].status == "WARN"
    assert check_map["no_duplicate_keys"].metric_value == 1.0
    assert check_map["no_null_prices"].status == "WARN"
    assert check_map["non_empty_history"].status == "PASS"
    assert check_map["freshness_check"].status == "PASS"


def test_empty_dataframe_fails_quality_contract() -> None:
    clean_df, checks = clean_and_validate_ohlcv("EMPTY", pd.DataFrame())
    assert clean_df.empty
    assert len(checks) == 1
    assert checks[0].status == "FAIL"
