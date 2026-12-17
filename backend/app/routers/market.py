"""Market data, universe, and lakehouse health endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query

from app.schemas import IngestRequest, PriceBar, UniverseAsset
from pipeline.db import get_connection, init_db, resolve_db_path
from pipeline.ingest import ingest_symbols

router = APIRouter(prefix="/api", tags=["market"])


@router.get("/health")
def health_check() -> dict[str, Any]:
    db_path = resolve_db_path()
    if not db_path.exists():
        return {"status": "ok", "database_ready": False, "clean_rows": 0, "assets_loaded": 0}

    with get_connection(db_path, read_only=True) as conn:
        clean_rows = int(conn.execute("SELECT COUNT(*) FROM clean_daily_prices").fetchone()[0])
        assets_loaded = int(conn.execute("SELECT COUNT(DISTINCT symbol) FROM clean_daily_prices").fetchone()[0])
    return {
        "status": "ok",
        "database_ready": clean_rows > 0,
        "clean_rows": clean_rows,
        "assets_loaded": assets_loaded,
    }


@router.get("/universe", response_model=list[UniverseAsset])
def get_universe() -> list[UniverseAsset]:
    db_path = resolve_db_path()
    if not db_path.exists():
        init_db(db_path)

    with get_connection(db_path, read_only=True) as conn:
        rows = conn.execute(
            """
            WITH ranked AS (
                SELECT
                    symbol,
                    trade_date,
                    close,
                    daily_return,
                    ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY trade_date DESC) AS rn_desc,
                    COUNT(*) OVER (PARTITION BY symbol) AS bars_count,
                    MIN(trade_date) OVER (PARTITION BY symbol) AS earliest_date,
                    MAX(trade_date) OVER (PARTITION BY symbol) AS latest_date
                FROM clean_daily_prices
            ),
            latest AS (
                SELECT symbol, close AS latest_close, daily_return AS latest_ret,
                       bars_count, earliest_date, latest_date
                FROM ranked
                WHERE rn_desc = 1
            ),
            year_ago AS (
                SELECT symbol, close AS close_1y
                FROM ranked
                WHERE rn_desc = 252
            )
            SELECT
                a.symbol,
                a.name,
                a.asset_class,
                a.exchange,
                a.currency,
                a.annualization_days,
                a.benchmark_symbol,
                CAST(l.latest_date AS VARCHAR) AS latest_date,
                CAST(l.earliest_date AS VARCHAR) AS earliest_date,
                COALESCE(l.bars_count, 0) AS bars_count,
                l.latest_close,
                CASE WHEN l.latest_ret IS NOT NULL THEN ROUND(l.latest_ret * 100.0, 2) ELSE NULL END AS change_1d_pct,
                CASE
                    WHEN l.latest_close IS NOT NULL AND y.close_1y IS NOT NULL AND y.close_1y > 0
                    THEN ROUND(((l.latest_close / y.close_1y) - 1.0) * 100.0, 2)
                    ELSE NULL
                END AS change_1y_pct
            FROM assets a
            LEFT JOIN latest l ON a.symbol = l.symbol
            LEFT JOIN year_ago y ON a.symbol = y.symbol
            ORDER BY
                CASE a.asset_class
                    WHEN 'US Equities & ETFs' THEN 1
                    WHEN 'IDX Blue-Chips' THEN 2
                    ELSE 3
                END,
                a.symbol
            """
        ).fetchall()

    return [
        UniverseAsset(
            symbol=r[0],
            name=r[1],
            asset_class=r[2],
            exchange=r[3],
            currency=r[4],
            annualization_days=int(r[5]),
            benchmark_symbol=r[6],
            latest_date=r[7],
            earliest_date=r[8],
            bars_count=int(r[9]),
            latest_close=round(float(r[10]), 4) if r[10] is not None else None,
            change_1d_pct=float(r[11]) if r[11] is not None else None,
            change_1y_pct=float(r[12]) if r[12] is not None else None,
        )
        for r in rows
    ]


@router.get("/prices/{symbol}", response_model=list[PriceBar])
def get_prices(
    symbol: str,
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
) -> list[PriceBar]:
    db_path = resolve_db_path()
    if not db_path.exists():
        raise HTTPException(status_code=404, detail="Market lakehouse not initialized. Run ingestion first.")

    sql = """
        SELECT
            CAST(trade_date AS VARCHAR) AS trade_date,
            open, high, low, close, volume, daily_return
        FROM clean_daily_prices
        WHERE symbol = ?
    """
    params: list[Any] = [symbol]
    if start_date:
        sql += " AND trade_date >= CAST(? AS DATE)"
        params.append(start_date)
    if end_date:
        sql += " AND trade_date <= CAST(? AS DATE)"
        params.append(end_date)
    sql += " ORDER BY trade_date ASC"

    with get_connection(db_path, read_only=True) as conn:
        rows = conn.execute(sql, params).fetchall()

    if not rows:
        raise HTTPException(status_code=404, detail=f"No price history found for symbol '{symbol}'.")

    return [
        PriceBar(
            date=r[0],
            open=round(float(r[1]), 4),
            high=round(float(r[2]), 4),
            low=round(float(r[3]), 4),
            close=round(float(r[4]), 4),
            volume=float(r[5]),
            daily_return=round(float(r[6]) * 100.0, 4) if r[6] is not None else None,
        )
        for r in rows
    ]


@router.get("/lakehouse/health")
def get_lakehouse_health() -> dict[str, Any]:
    db_path = resolve_db_path()
    if not db_path.exists():
        init_db(db_path)

    with get_connection(db_path, read_only=True) as conn:
        raw_rows = int(conn.execute("SELECT COUNT(*) FROM raw_daily_prices").fetchone()[0])
        clean_rows = int(conn.execute("SELECT COUNT(*) FROM clean_daily_prices").fetchone()[0])
        assets_total = int(conn.execute("SELECT COUNT(*) FROM assets").fetchone()[0])
        assets_ingested = int(conn.execute("SELECT COUNT(DISTINCT symbol) FROM clean_daily_prices").fetchone()[0])
        date_span = conn.execute(
            "SELECT CAST(MIN(trade_date) AS VARCHAR), CAST(MAX(trade_date) AS VARCHAR) FROM clean_daily_prices"
        ).fetchone()

        runs = conn.execute(
            """
            SELECT
                run_id,
                CAST(started_at AS VARCHAR),
                CAST(finished_at AS VARCHAR),
                status,
                tickers_requested,
                tickers_succeeded,
                rows_upserted,
                quality_passed,
                notes
            FROM ingestion_runs
            ORDER BY started_at DESC
            LIMIT 10
            """
        ).fetchall()

        latest_run_id = runs[0][0] if runs else None
        checks_summary = {"PASS": 0, "WARN": 0, "FAIL": 0}
        checks_list: list[dict[str, Any]] = []

        if latest_run_id:
            check_rows = conn.execute(
                """
                SELECT check_name, symbol, status, metric_value, threshold, detail, CAST(checked_at AS VARCHAR)
                FROM quality_checks
                WHERE run_id = ?
                ORDER BY
                    CASE status WHEN 'FAIL' THEN 1 WHEN 'WARN' THEN 2 ELSE 3 END,
                    symbol,
                    check_name
                """,
                [latest_run_id],
            ).fetchall()
            for cr in check_rows:
                st = str(cr[2])
                if st in checks_summary:
                    checks_summary[st] += 1
                checks_list.append(
                    {
                        "check_name": cr[0],
                        "symbol": cr[1],
                        "status": st,
                        "metric_value": float(cr[3]) if cr[3] is not None else None,
                        "threshold": cr[4],
                        "detail": cr[5],
                        "checked_at": cr[6],
                    }
                )

    return {
        "tables": {
            "raw_daily_prices": raw_rows,
            "clean_daily_prices": clean_rows,
            "assets_total": assets_total,
            "assets_ingested": assets_ingested,
            "earliest_date": date_span[0],
            "latest_date": date_span[1],
        },
        "latest_run_id": latest_run_id,
        "quality_summary": checks_summary,
        "recent_runs": [
            {
                "run_id": r[0],
                "started_at": r[1],
                "finished_at": r[2],
                "status": r[3],
                "tickers_requested": int(r[4]),
                "tickers_succeeded": int(r[5]),
                "rows_upserted": int(r[6]),
                "quality_passed": bool(r[7]),
                "notes": r[8],
            }
            for r in runs
        ],
        "quality_checks": checks_list,
    }


@router.post("/ingest")
def trigger_ingest(payload: IngestRequest) -> dict[str, Any]:
    summary = ingest_symbols(payload.symbols, period=payload.period)
    return {
        "run_id": summary.run_id,
        "status": summary.status,
        "tickers_requested": summary.tickers_requested,
        "tickers_succeeded": summary.tickers_succeeded,
        "rows_upserted": summary.rows_upserted,
        "quality_passed": summary.quality_passed,
        "failed_symbols": summary.failed_symbols,
        "started_at": summary.started_at.isoformat(),
        "finished_at": summary.finished_at.isoformat(),
    }
