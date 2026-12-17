"""Automated data quality contracts for FinPulse OS market ingestion."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timezone

import numpy as np
import pandas as pd


@dataclass(frozen=True)
class QualityCheckResult:
    check_name: str
    symbol: str
    status: str  # "PASS" | "WARN" | "FAIL"
    metric_value: float
    threshold: str
    detail: str
    checked_at: datetime


def clean_and_validate_ohlcv(
    symbol: str,
    raw_df: pd.DataFrame,
    *,
    min_rows: int = 60,
    max_staleness_days: int = 7,
    as_of_date: date | None = None,
) -> tuple[pd.DataFrame, list[QualityCheckResult]]:
    """Clean raw OHLCV data using corporate-action adjustment and emit quality contracts.

    Adjustment logic:
    When `adj_close` differs from raw `close` (splits & dividends), we scale `open`,
    `high`, `low`, and `close` by the same `adj_close / close` factor in the clean
    layer so historical backtests never suffer artificial split cliffs while retaining
    authentic intraday OHLC ratios.
    """
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    today = as_of_date or date.today()
    checks: list[QualityCheckResult] = []

    if raw_df.empty:
        checks.append(
            QualityCheckResult(
                check_name="non_empty_history",
                symbol=symbol,
                status="FAIL",
                metric_value=0.0,
                threshold=f">= {min_rows} rows",
                detail="No price rows returned from upstream source.",
                checked_at=now,
            )
        )
        return pd.DataFrame(), checks

    df = raw_df.copy()
    df["trade_date"] = pd.to_datetime(df["trade_date"]).dt.date

    # 1. Duplicate key audit
    dup_count = int(df.duplicated(subset=["trade_date"]).sum())
    checks.append(
        QualityCheckResult(
            check_name="no_duplicate_keys",
            symbol=symbol,
            status="PASS" if dup_count == 0 else "WARN",
            metric_value=float(dup_count),
            threshold="== 0 duplicates",
            detail="Zero duplicate trade_date keys." if dup_count == 0 else f"Deduplicated {dup_count} duplicate dates.",
            checked_at=now,
        )
    )
    if dup_count > 0:
        df = df.drop_duplicates(subset=["trade_date"], keep="last")

    df = df.sort_values("trade_date").reset_index(drop=True)

    # 2. Null price audit
    price_cols = ["open", "high", "low", "close", "adj_close"]
    for col in price_cols + ["volume"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")

    # Fill adj_close from close if upstream omitted adj_close
    df["adj_close"] = df["adj_close"].fillna(df["close"])
    df["volume"] = df["volume"].fillna(0.0).clip(lower=0.0)

    null_price_rows = int(df[price_cols].isna().any(axis=1).sum())
    checks.append(
        QualityCheckResult(
            check_name="no_null_prices",
            symbol=symbol,
            status="PASS" if null_price_rows == 0 else "WARN",
            metric_value=float(null_price_rows),
            threshold="== 0 null OHLC rows",
            detail="No null OHLC values detected." if null_price_rows == 0 else f"Dropped {null_price_rows} rows with null OHLC values.",
            checked_at=now,
        )
    )
    df = df.dropna(subset=price_cols).copy()

    # 3. Positive price check
    non_positive_rows = int((df[["open", "high", "low", "close", "adj_close"]] <= 0).any(axis=1).sum())
    checks.append(
        QualityCheckResult(
            check_name="positive_prices",
            symbol=symbol,
            status="PASS" if non_positive_rows == 0 else "WARN",
            metric_value=float(non_positive_rows),
            threshold="all OHLC > 0",
            detail="All OHLC prices strictly positive." if non_positive_rows == 0 else f"Filtered {non_positive_rows} non-positive price rows.",
            checked_at=now,
        )
    )
    df = df[(df[["open", "high", "low", "close", "adj_close"]] > 0).all(axis=1)].copy()

    # 4. Row count sufficiency
    row_count = len(df)
    checks.append(
        QualityCheckResult(
            check_name="non_empty_history",
            symbol=symbol,
            status="PASS" if row_count >= min_rows else "FAIL",
            metric_value=float(row_count),
            threshold=f">= {min_rows} rows",
            detail=f"{row_count} valid daily bars available.",
            checked_at=now,
        )
    )

    if df.empty:
        return pd.DataFrame(), checks

    # Apply split/dividend adjustment factor uniformly across OHLC
    adj_factor = df["adj_close"] / df["close"]
    clean = pd.DataFrame(
        {
            "symbol": symbol,
            "trade_date": df["trade_date"],
            "open": (df["open"] * adj_factor).astype(float),
            "high": (df["high"] * adj_factor).astype(float),
            "low": (df["low"] * adj_factor).astype(float),
            "close": df["adj_close"].astype(float),
            "adj_close": df["adj_close"].astype(float),
            "volume": df["volume"].astype(float),
        }
    )

    # 5. OHLC envelope sanity (high >= max(open, close) and low <= min(open, close))
    tol = 1e-6
    high_viol = clean["high"] < np.maximum(clean["open"], clean["close"]) - tol
    low_viol = clean["low"] > np.minimum(clean["open"], clean["close"]) + tol
    ohlc_violations = int((high_viol | low_viol).sum())
    if ohlc_violations > 0:
        clean["high"] = np.maximum.reduce([clean["high"], clean["open"], clean["close"]])
        clean["low"] = np.minimum.reduce([clean["low"], clean["open"], clean["close"]])

    checks.append(
        QualityCheckResult(
            check_name="ohlc_envelope_integrity",
            symbol=symbol,
            status="PASS" if ohlc_violations == 0 else "WARN",
            metric_value=float(ohlc_violations),
            threshold="== 0 OHLC envelope violations",
            detail="All bars satisfy low <= open/close <= high."
            if ohlc_violations == 0
            else f"Repaired {ohlc_violations} upstream OHLC envelope inconsistencies.",
            checked_at=now,
        )
    )

    # 6. Daily returns and extreme-jump audit
    clean["daily_return"] = clean["close"].pct_change()
    extreme_jumps = int((clean["daily_return"].abs() > 0.50).sum())
    checks.append(
        QualityCheckResult(
            check_name="extreme_return_audit",
            symbol=symbol,
            status="PASS" if extreme_jumps == 0 else "WARN",
            metric_value=float(extreme_jumps),
            threshold="|daily_return| <= 50%",
            detail="No single-day moves above 50%."
            if extreme_jumps == 0
            else f"Detected {extreme_jumps} single-day return jumps exceeding 50% (audited, retained).",
            checked_at=now,
        )
    )

    # 7. Freshness audit
    latest_date = clean["trade_date"].iloc[-1]
    staleness_days = max(0, (today - latest_date).days)
    checks.append(
        QualityCheckResult(
            check_name="freshness_check",
            symbol=symbol,
            status="PASS" if staleness_days <= max_staleness_days else "WARN",
            metric_value=float(staleness_days),
            threshold=f"<= {max_staleness_days} calendar days",
            detail=f"Latest bar is {latest_date.isoformat()} ({staleness_days}d old).",
            checked_at=now,
        )
    )

    return clean, checks
