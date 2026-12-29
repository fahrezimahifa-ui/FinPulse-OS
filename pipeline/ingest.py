"""Automated daily OHLCV ingestion pipeline into DuckDB for FinPulse OS.

Run from repository root:
    python -m pipeline.ingest
    python -m pipeline.ingest --symbols SPY QQQ BBCA.JK --period 5y
"""

from __future__ import annotations

import argparse
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import yfinance as yf

from pipeline.db import get_connection, init_db
from pipeline.quality import QualityCheckResult, clean_and_validate_ohlcv
from pipeline.universe import AssetSpec, DEFAULT_SYMBOLS, infer_asset_spec

logger = logging.getLogger("finpulse.ingest")


def register_custom_asset(spec: AssetSpec, db_path: str | Path | None = None) -> AssetSpec:
    """Register or update a custom ticker inside the DuckDB `assets` dimension table."""
    init_db(db_path)
    with get_connection(db_path, read_only=False) as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO assets (
                symbol, name, asset_class, exchange, currency, annualization_days, benchmark_symbol
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [
                spec.symbol,
                spec.name,
                spec.asset_class,
                spec.exchange,
                spec.currency,
                spec.annualization_days,
                spec.benchmark_symbol,
            ],
        )
    return spec


def lookup_ticker_metadata(symbol: str) -> AssetSpec:
    """Fetch lightweight metadata from yfinance for a user-supplied ticker symbol."""
    sym = symbol.strip().upper()
    info: dict = {}
    try:
        tk = yf.Ticker(sym)
        raw_info = tk.info
        if isinstance(raw_info, dict):
            info = raw_info
    except Exception as exc:
        logger.warning("Metadata lookup fallback for %s: %s", sym, exc)
    return infer_asset_spec(sym, info)


@dataclass(frozen=True)
class IngestionSummary:
    run_id: str
    status: str
    tickers_requested: int
    tickers_succeeded: int
    rows_upserted: int
    quality_passed: bool
    failed_symbols: list[str]
    started_at: datetime
    finished_at: datetime


def _extract_ticker_frame(downloaded: pd.DataFrame, symbol: str, multi_ticker: bool) -> pd.DataFrame:
    """Normalize yfinance download output (single or multi-index columns) into flat OHLCV."""
    if downloaded.empty:
        return pd.DataFrame()

    if isinstance(downloaded.columns, pd.MultiIndex):
        level0 = downloaded.columns.get_level_values(0)
        level1 = downloaded.columns.get_level_values(1)
        if symbol in level0:
            sub = downloaded[symbol].copy()
        elif symbol in level1:
            sub = downloaded.xs(symbol, axis=1, level=1).copy()
        elif not multi_ticker:
            sub = downloaded.droplevel(-1, axis=1).copy()
        else:
            return pd.DataFrame()
    else:
        sub = downloaded.copy()

    sub = sub.dropna(how="all")
    if sub.empty:
        return pd.DataFrame()

    sub = sub.reset_index()
    date_col = "Date" if "Date" in sub.columns else sub.columns[0]
    rename_map = {
        date_col: "trade_date",
        "Open": "open",
        "High": "high",
        "Low": "low",
        "Close": "close",
        "Adj Close": "adj_close",
        "Volume": "volume",
    }
    sub = sub.rename(columns=rename_map)

    if "adj_close" not in sub.columns and "close" in sub.columns:
        sub["adj_close"] = sub["close"]
    if "volume" not in sub.columns:
        sub["volume"] = 0.0

    required = ["trade_date", "open", "high", "low", "close", "adj_close", "volume"]
    missing = [col for col in required if col not in sub.columns]
    if missing:
        logger.warning("Missing columns %s for %s", missing, symbol)
        return pd.DataFrame()

    return sub[required].copy()


def ingest_symbols(
    symbols: list[str] | None = None,
    *,
    period: str = "10y",
    db_path: str | Path | None = None,
) -> IngestionSummary:
    """Fetch daily OHLCV via yfinance, validate quality contracts, and upsert into DuckDB."""
    target_symbols = list(symbols or DEFAULT_SYMBOLS)
    init_db(db_path)

    run_id = f"run-{uuid.uuid4().hex[:12]}"
    started_at = datetime.now(timezone.utc).replace(tzinfo=None)
    failed_symbols: list[str] = []
    all_checks: list[QualityCheckResult] = []
    total_rows_upserted = 0
    succeeded = 0

    logger.info("Starting ingestion %s for %d symbols (period=%s)", run_id, len(target_symbols), period)

    try:
        downloaded = yf.download(
            tickers=target_symbols,
            period=period,
            interval="1d",
            group_by="ticker",
            auto_adjust=False,
            actions=False,
            progress=False,
            threads=True,
        )
    except Exception as exc:
        logger.exception("Batch yfinance download failed: %s", exc)
        downloaded = pd.DataFrame()

    multi_ticker = len(target_symbols) > 1
    ingested_at = datetime.now(timezone.utc).replace(tzinfo=None)

    raw_frames: list[pd.DataFrame] = []
    clean_frames: list[pd.DataFrame] = []

    for symbol in target_symbols:
        raw_df = _extract_ticker_frame(downloaded, symbol, multi_ticker=multi_ticker)
        # Fallback single-ticker fetch if batch omitted a ticker (common for FX / IDX)
        if raw_df.empty:
            try:
                single = yf.download(
                    tickers=symbol,
                    period=period,
                    interval="1d",
                    auto_adjust=False,
                    actions=False,
                    progress=False,
                )
                raw_df = _extract_ticker_frame(single, symbol, multi_ticker=False)
            except Exception as exc:
                logger.warning("Fallback download failed for %s: %s", symbol, exc)
                raw_df = pd.DataFrame()

        clean_df, checks = clean_and_validate_ohlcv(symbol, raw_df)
        all_checks.extend(checks)

        if clean_df.empty:
            failed_symbols.append(symbol)
            continue

        raw_out = raw_df.copy()
        raw_out["symbol"] = symbol
        raw_out["trade_date"] = pd.to_datetime(raw_out["trade_date"]).dt.date
        raw_out = raw_out.drop_duplicates(subset=["trade_date"], keep="last")
        raw_out["ingested_at"] = ingested_at
        raw_frames.append(
            raw_out[["symbol", "trade_date", "open", "high", "low", "close", "adj_close", "volume", "ingested_at"]]
        )
        clean_frames.append(clean_df)
        succeeded += 1

    quality_passed = all(c.status != "FAIL" for c in all_checks) and succeeded > 0
    finished_at = datetime.now(timezone.utc).replace(tzinfo=None)
    status = "SUCCESS" if not failed_symbols else ("PARTIAL" if succeeded > 0 else "FAILED")
    notes = (
        "All tickers ingested cleanly."
        if not failed_symbols
        else f"Failed tickers: {', '.join(failed_symbols)}"
    )

    with get_connection(db_path, read_only=False) as conn:
        if raw_frames:
            combined_raw = pd.concat(raw_frames, ignore_index=True)
            conn.register("_raw_stage", combined_raw)
            conn.execute(
                """
                INSERT OR REPLACE INTO raw_daily_prices (
                    symbol, trade_date, open, high, low, close, adj_close, volume, ingested_at
                )
                SELECT symbol, trade_date, open, high, low, close, adj_close, volume, ingested_at
                FROM _raw_stage
                """
            )
            conn.unregister("_raw_stage")

        if clean_frames:
            combined_clean = pd.concat(clean_frames, ignore_index=True)
            total_rows_upserted = len(combined_clean)
            conn.register("_clean_stage", combined_clean)
            conn.execute(
                """
                INSERT OR REPLACE INTO clean_daily_prices (
                    symbol, trade_date, open, high, low, close, adj_close, volume, daily_return
                )
                SELECT symbol, trade_date, open, high, low, close, adj_close, volume, daily_return
                FROM _clean_stage
                """
            )
            conn.unregister("_clean_stage")

        conn.execute(
            """
            INSERT INTO ingestion_runs (
                run_id, started_at, finished_at, status,
                tickers_requested, tickers_succeeded, rows_upserted, quality_passed, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                run_id,
                started_at,
                finished_at,
                status,
                len(target_symbols),
                succeeded,
                total_rows_upserted,
                quality_passed,
                notes,
            ],
        )

        if all_checks:
            conn.executemany(
                """
                INSERT INTO quality_checks (
                    run_id, check_name, symbol, status, metric_value, threshold, detail, checked_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        run_id,
                        c.check_name,
                        c.symbol,
                        c.status,
                        c.metric_value,
                        c.threshold,
                        c.detail,
                        c.checked_at,
                    )
                    for c in all_checks
                ],
            )

    logger.info(
        "Completed %s: status=%s succeeded=%d/%d rows=%d quality_passed=%s",
        run_id,
        status,
        succeeded,
        len(target_symbols),
        total_rows_upserted,
        quality_passed,
    )
    return IngestionSummary(
        run_id=run_id,
        status=status,
        tickers_requested=len(target_symbols),
        tickers_succeeded=succeeded,
        rows_upserted=total_rows_upserted,
        quality_passed=quality_passed,
        failed_symbols=failed_symbols,
        started_at=started_at,
        finished_at=finished_at,
    )


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    )
    parser = argparse.ArgumentParser(description="FinPulse OS DuckDB Market Ingestion Pipeline")
    parser.add_argument("--symbols", nargs="*", default=None, help="Optional subset of ticker symbols")
    parser.add_argument("--period", default="10y", help="yfinance lookback period (e.g. 5y, 10y, max)")
    parser.add_argument("--db-path", default=None, help="Optional custom DuckDB file path")
    args = parser.parse_args()

    summary = ingest_symbols(args.symbols, period=args.period, db_path=args.db_path)
    print(
        f"[{summary.status}] run={summary.run_id} | tickers={summary.tickers_succeeded}/{summary.tickers_requested} "
        f"| rows={summary.rows_upserted:,} | quality_passed={summary.quality_passed}"
    )
    if summary.failed_symbols:
        print(f"Failed symbols: {', '.join(summary.failed_symbols)}")


if __name__ == "__main__":
    main()
