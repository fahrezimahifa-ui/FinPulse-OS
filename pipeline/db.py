"""DuckDB lakehouse connection manager and schema initialization."""

from __future__ import annotations

import os
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

import duckdb

from pipeline.universe import UNIVERSE

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = REPO_ROOT / "data" / "finpulse.duckdb"


def resolve_db_path(db_path: str | Path | None = None) -> Path:
    """Resolve DuckDB database path from argument, env var, or default."""
    if db_path is not None:
        return Path(db_path)
    env_path = os.getenv("FINPULSE_DB_PATH")
    if env_path:
        return Path(env_path)
    return DEFAULT_DB_PATH


@contextmanager
def get_connection(
    db_path: str | Path | None = None,
    *,
    read_only: bool = False,
) -> Iterator[duckdb.DuckDBPyConnection]:
    """Yield a DuckDB connection and always close it cleanly."""
    path = resolve_db_path(db_path)
    if not read_only:
        path.parent.mkdir(parents=True, exist_ok=True)
    conn = duckdb.connect(str(path), read_only=read_only)
    try:
        yield conn
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS assets (
    symbol VARCHAR PRIMARY KEY,
    name VARCHAR NOT NULL,
    asset_class VARCHAR NOT NULL,
    exchange VARCHAR NOT NULL,
    currency VARCHAR NOT NULL,
    annualization_days INTEGER NOT NULL,
    benchmark_symbol VARCHAR NOT NULL
);

CREATE TABLE IF NOT EXISTS raw_daily_prices (
    symbol VARCHAR NOT NULL,
    trade_date DATE NOT NULL,
    open DOUBLE,
    high DOUBLE,
    low DOUBLE,
    close DOUBLE,
    adj_close DOUBLE,
    volume DOUBLE,
    ingested_at TIMESTAMP NOT NULL,
    PRIMARY KEY (symbol, trade_date)
);

CREATE TABLE IF NOT EXISTS clean_daily_prices (
    symbol VARCHAR NOT NULL,
    trade_date DATE NOT NULL,
    open DOUBLE NOT NULL,
    high DOUBLE NOT NULL,
    low DOUBLE NOT NULL,
    close DOUBLE NOT NULL,
    adj_close DOUBLE NOT NULL,
    volume DOUBLE NOT NULL,
    daily_return DOUBLE,
    PRIMARY KEY (symbol, trade_date)
);

CREATE TABLE IF NOT EXISTS ingestion_runs (
    run_id VARCHAR PRIMARY KEY,
    started_at TIMESTAMP NOT NULL,
    finished_at TIMESTAMP,
    status VARCHAR NOT NULL,
    tickers_requested INTEGER NOT NULL,
    tickers_succeeded INTEGER NOT NULL,
    rows_upserted INTEGER NOT NULL,
    quality_passed BOOLEAN NOT NULL,
    notes VARCHAR
);

CREATE TABLE IF NOT EXISTS quality_checks (
    run_id VARCHAR NOT NULL,
    check_name VARCHAR NOT NULL,
    symbol VARCHAR NOT NULL,
    status VARCHAR NOT NULL,
    metric_value DOUBLE,
    threshold VARCHAR NOT NULL,
    detail VARCHAR NOT NULL,
    checked_at TIMESTAMP NOT NULL
);
"""


def init_db(db_path: str | Path | None = None) -> Path:
    """Create all lakehouse tables and seed the curated assets dimension table."""
    path = resolve_db_path(db_path)
    with get_connection(path, read_only=False) as conn:
        conn.execute(SCHEMA_SQL)
        conn.executemany(
            """
            INSERT OR REPLACE INTO assets (
                symbol, name, asset_class, exchange, currency, annualization_days, benchmark_symbol
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    a.symbol,
                    a.name,
                    a.asset_class,
                    a.exchange,
                    a.currency,
                    a.annualization_days,
                    a.benchmark_symbol,
                )
                for a in UNIVERSE
            ],
        )
    return path
