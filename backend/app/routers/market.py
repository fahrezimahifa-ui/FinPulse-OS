"""Market data, open ticker universe, custom watchlists, and lakehouse health endpoints."""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import sys
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Query, Request

from app.cache import analytics_cache
from app.schemas import (
    ISO_DATE_PATTERN,
    SYMBOL_PATTERN,
    AddTickerRequest,
    IngestRequest,
    PriceBar,
    TickerSearchItem,
    UniverseAsset,
    WatchlistRecord,
    WatchlistUpsertRequest,
)
from app.security import enforce_rate_limit
from pipeline.db import (
    REPO_ROOT,
    db_rw_lock,
    ensure_watchlists_table,
    get_connection,
    init_db,
    resolve_db_path,
)
from pipeline.ingest import ingest_symbols, lookup_ticker_metadata, register_custom_asset
from pipeline.universe import (
    CORE_SYMBOL_SET,
    POPULAR_SUGGESTIONS,
    infer_asset_spec,
    is_index_symbol,
)

logger = logging.getLogger("finpulse.api.market")
router = APIRouter(prefix="/api", tags=["market"])
_SYMBOL_RE = re.compile(SYMBOL_PATTERN)
_ingest_lock = threading.Lock()
MAX_TOTAL_UNIVERSE_ASSETS = 100


def _query_universe_assets(db_path: Path) -> list[UniverseAsset]:
    with get_connection(db_path, read_only=True) as conn:
        rows = conn.execute(
            """
            WITH ranked AS (
                SELECT
                    p.symbol,
                    p.trade_date,
                    p.close,
                    p.daily_return,
                    a.annualization_days,
                    ROW_NUMBER() OVER (PARTITION BY p.symbol ORDER BY p.trade_date DESC) AS rn_desc,
                    COUNT(*) OVER (PARTITION BY p.symbol) AS bars_count,
                    MIN(p.trade_date) OVER (PARTITION BY p.symbol) AS earliest_date,
                    MAX(p.trade_date) OVER (PARTITION BY p.symbol) AS latest_date
                FROM clean_daily_prices p
                INNER JOIN assets a ON p.symbol = a.symbol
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
                WHERE rn_desc = annualization_days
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
                    WHEN 'Crypto & Macro' THEN 3
                    ELSE 4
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
            is_custom=r[0] not in CORE_SYMBOL_SET,
            is_index=is_index_symbol(r[0]),
            latest_date=r[7],
            earliest_date=r[8],
            bars_count=int(r[9]),
            latest_close=round(float(r[10]), 4) if r[10] is not None else None,
            change_1d_pct=float(r[11]) if r[11] is not None else None,
            change_1y_pct=float(r[12]) if r[12] is not None else None,
        )
        for r in rows
    ]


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

    return analytics_cache.get_or_compute(
        db_path,
        "universe",
        {},
        lambda: _query_universe_assets(db_path),
    )


@router.get("/universe/search", response_model=list[TickerSearchItem])
def search_universe_tickers(
    q: str = Query(default="", max_length=40),
    http_request: Request = None,  # type: ignore[assignment]
) -> list[TickerSearchItem]:
    """Search both loaded lakehouse symbols and live Yahoo Finance global tickers."""
    if http_request is not None:
        enforce_rate_limit(http_request, "ticker_search", limit=40, window_sec=60)

    db_path = resolve_db_path()
    if not db_path.exists():
        init_db(db_path)

    loaded_assets = get_universe()
    loaded_map = {a.symbol: a for a in loaded_assets}
    query = q.strip()
    q_upper = query.upper()
    q_lower = query.lower()

    results: list[TickerSearchItem] = []
    seen: set[str] = set()

    if not query:
        for sug in POPULAR_SUGGESTIONS:
            sym = sug["symbol"]
            seen.add(sym)
            results.append(
                TickerSearchItem(
                    symbol=sym,
                    name=sug["name"],
                    exchange=sug["exchange"],
                    asset_class=sug["asset_class"],
                    currency=sug["currency"],
                    already_loaded=sym in loaded_map,
                )
            )
        return results

    # 1. Local loaded matches
    for a in loaded_assets:
        if q_lower in a.symbol.lower() or q_lower in a.name.lower():
            if a.symbol not in seen:
                seen.add(a.symbol)
                results.append(
                    TickerSearchItem(
                        symbol=a.symbol,
                        name=a.name,
                        exchange=a.exchange,
                        asset_class=a.asset_class,
                        currency=a.currency,
                        already_loaded=True,
                    )
                )

    # 2. Local curated expansion suggestions
    for sug in POPULAR_SUGGESTIONS:
        sym = sug["symbol"]
        if sym in seen:
            continue
        if q_lower in sym.lower() or q_lower in sug["name"].lower():
            seen.add(sym)
            results.append(
                TickerSearchItem(
                    symbol=sym,
                    name=sug["name"],
                    exchange=sug["exchange"],
                    asset_class=sug["asset_class"],
                    currency=sug["currency"],
                    already_loaded=sym in loaded_map,
                )
            )

    # 3. Live Yahoo Finance global symbol search (best-effort, fast timeout)
    try:
        resp = httpx.get(
            "https://query2.finance.yahoo.com/v1/finance/search",
            params={"q": query, "quotesCount": 8, "newsCount": 0},
            headers={"User-Agent": "Mozilla/5.0 FinPulseOS/2.0"},
            timeout=3.5,
        )
        if resp.status_code == 200:
            quotes = resp.json().get("quotes", [])
            for item in quotes:
                sym = str(item.get("symbol") or "").strip().upper()
                if not sym or sym in seen or not _SYMBOL_RE.match(sym):
                    continue
                qtype = str(item.get("quoteType") or "").upper()
                if qtype and qtype not in {"EQUITY", "ETF", "INDEX", "CRYPTOCURRENCY", "CURRENCY", "MUTUALFUND", "FUTURE"}:
                    continue
                spec = infer_asset_spec(sym, item)
                seen.add(sym)
                results.append(
                    TickerSearchItem(
                        symbol=spec.symbol,
                        name=spec.name,
                        exchange=spec.exchange,
                        asset_class=spec.asset_class,
                        currency=spec.currency,
                        already_loaded=sym in loaded_map,
                    )
                )
    except Exception as exc:
        logger.debug("Yahoo ticker search unavailable (offline fallback active): %s", exc)

    # 4. If the user typed an exact valid ticker not returned above, allow direct add
    if _SYMBOL_RE.match(q_upper) and q_upper not in seen:
        spec = infer_asset_spec(q_upper)
        results.insert(
            0,
            TickerSearchItem(
                symbol=spec.symbol,
                name=f"Direct Yahoo Finance lookup ({spec.symbol})",
                exchange=spec.exchange,
                asset_class=spec.asset_class,
                currency=spec.currency,
                already_loaded=q_upper in loaded_map,
            ),
        )

    return results[:12]


@router.post("/universe/add")
def add_ticker_to_universe(payload: AddTickerRequest, request: Request) -> dict[str, Any]:
    """Validate, register, and ingest any global Yahoo Finance ticker into the DuckDB lakehouse."""
    enforce_rate_limit(request, "universe_add", limit=10, window_sec=300)
    db_path = resolve_db_path()
    if not db_path.exists():
        init_db(db_path)

    sym = payload.symbol
    with get_connection(db_path, read_only=True) as conn:
        existing_row = conn.execute("SELECT symbol FROM assets WHERE symbol = ?", [sym]).fetchone()
        total_assets = int(conn.execute("SELECT COUNT(*) FROM assets").fetchone()[0])

    if not existing_row and total_assets >= MAX_TOTAL_UNIVERSE_ASSETS:
        raise HTTPException(
            status_code=422,
            detail=f"Universe limit reached ({MAX_TOTAL_UNIVERSE_ASSETS} instruments). Remove a custom ticker first.",
        )

    if not _ingest_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=429,
            detail="Another ingestion is currently running. Please retry in a few seconds.",
            headers={"Retry-After": "10"},
        )

    try:
        spec = lookup_ticker_metadata(sym)
        summary = ingest_symbols([sym], period=payload.period, db_path=db_path)
        if summary.tickers_succeeded == 0:
            raise HTTPException(
                status_code=422,
                detail=f"No valid daily price history returned by Yahoo Finance for '{sym}'. Check the ticker format (e.g. TSLA, BBNI.JK, SOL-USD).",
            )

        register_custom_asset(spec, db_path=db_path)

        dbt_refreshed = False
        dbt_note: str | None = None
        if payload.refresh_dbt:
            dbt_refreshed, dbt_note = _refresh_dbt_marts(db_path)

        analytics_cache.invalidate()
        assets = _query_universe_assets(db_path)
        added_asset = next((a for a in assets if a.symbol == sym), None)
    finally:
        _ingest_lock.release()

    return {
        "asset": added_asset.model_dump() if added_asset else None,
        "ingest": {
            "run_id": summary.run_id,
            "rows_upserted": summary.rows_upserted,
            "quality_passed": summary.quality_passed,
            "dbt_refreshed": dbt_refreshed,
            "dbt_note": dbt_note,
        },
    }


@router.delete("/universe/{symbol}")
def remove_custom_ticker(symbol: str, request: Request) -> dict[str, Any]:
    """Remove a user-added custom ticker (core 25 benchmark instruments are protected)."""
    enforce_rate_limit(request, "universe_delete", limit=20, window_sec=300)
    sym = symbol.strip().upper()
    if not _SYMBOL_RE.match(sym):
        raise HTTPException(status_code=422, detail="Invalid ticker symbol format.")
    if sym in CORE_SYMBOL_SET:
        raise HTTPException(status_code=400, detail=f"'{sym}' is a core benchmark instrument and cannot be deleted.")

    db_path = resolve_db_path()
    if not db_path.exists():
        raise HTTPException(status_code=404, detail="Market lakehouse not initialized.")

    with get_connection(db_path, read_only=False) as conn:
        exists = conn.execute("SELECT 1 FROM assets WHERE symbol = ?", [sym]).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail=f"Custom ticker '{sym}' not found.")
        conn.execute("DELETE FROM clean_daily_prices WHERE symbol = ?", [sym])
        conn.execute("DELETE FROM raw_daily_prices WHERE symbol = ?", [sym])
        conn.execute("DELETE FROM assets WHERE symbol = ?", [sym])
        ensure_watchlists_table(conn)
        wl_rows = conn.execute("SELECT id, symbols_json FROM watchlists").fetchall()
        for wid, sjson in wl_rows:
            syms = [s for s in json.loads(sjson) if s != sym]
            conn.execute("UPDATE watchlists SET symbols_json = ? WHERE id = ?", [json.dumps(syms), wid])

    analytics_cache.invalidate()
    return {"deleted": sym}


@router.get("/watchlists", response_model=list[WatchlistRecord])
def list_watchlists() -> list[WatchlistRecord]:
    db_path = resolve_db_path()
    if not db_path.exists():
        init_db(db_path)

    with get_connection(db_path, read_only=False) as conn:
        ensure_watchlists_table(conn)
        rows = conn.execute(
            "SELECT id, name, symbols_json, CAST(updated_at AS VARCHAR) FROM watchlists ORDER BY updated_at ASC"
        ).fetchall()

    return [
        WatchlistRecord(id=r[0], name=r[1], symbols=json.loads(r[2]), updated_at=r[3])
        for r in rows
    ]


@router.post("/watchlists", response_model=WatchlistRecord)
def upsert_watchlist(payload: WatchlistUpsertRequest, request: Request) -> WatchlistRecord:
    enforce_rate_limit(request, "watchlists", limit=60, window_sec=60)
    db_path = resolve_db_path()
    if not db_path.exists():
        init_db(db_path)

    wid = payload.id or f"wl-{uuid.uuid4().hex[:8]}"
    now = datetime.now(timezone.utc).replace(tzinfo=None)

    with get_connection(db_path, read_only=False) as conn:
        ensure_watchlists_table(conn)
        total = int(conn.execute("SELECT COUNT(*) FROM watchlists WHERE id != ?", [wid]).fetchone()[0])
        if total >= 20:
            raise HTTPException(status_code=422, detail="Watchlist limit reached (max 20 watchlists).")
        conn.execute(
            """
            INSERT OR REPLACE INTO watchlists (id, name, symbols_json, updated_at)
            VALUES (?, ?, ?, ?)
            """,
            [wid, payload.name, json.dumps(payload.symbols), now],
        )

    return WatchlistRecord(id=wid, name=payload.name, symbols=payload.symbols, updated_at=now.isoformat())


@router.delete("/watchlists/{watchlist_id}")
def delete_watchlist(watchlist_id: str, request: Request) -> dict[str, Any]:
    enforce_rate_limit(request, "watchlists", limit=30, window_sec=60)
    if not re.match(r"^[a-z0-9-]{1,48}$", watchlist_id):
        raise HTTPException(status_code=422, detail="Invalid watchlist ID.")
    db_path = resolve_db_path()
    if not db_path.exists():
        raise HTTPException(status_code=404, detail="Lakehouse not initialized.")

    with get_connection(db_path, read_only=False) as conn:
        ensure_watchlists_table(conn)
        exists = conn.execute("SELECT 1 FROM watchlists WHERE id = ?", [watchlist_id]).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Watchlist not found.")
        conn.execute("DELETE FROM watchlists WHERE id = ?", [watchlist_id])

    return {"deleted": watchlist_id}


@router.get("/prices/{symbol}", response_model=list[PriceBar])
def get_prices(
    symbol: str,
    start_date: str | None = Query(default=None, pattern=ISO_DATE_PATTERN),
    end_date: str | None = Query(default=None, pattern=ISO_DATE_PATTERN),
) -> list[PriceBar]:
    if not _SYMBOL_RE.match(symbol):
        raise HTTPException(status_code=422, detail="Invalid ticker symbol format.")
    db_path = resolve_db_path()
    if not db_path.exists():
        raise HTTPException(status_code=404, detail="Market lakehouse not initialized. Run ingestion first.")

    def _compute() -> list[PriceBar]:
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

    return analytics_cache.get_or_compute(
        db_path,
        "prices",
        {"symbol": symbol, "start_date": start_date, "end_date": end_date},
        _compute,
    )


@router.get("/lakehouse/health")
def get_lakehouse_health() -> dict[str, Any]:
    db_path = resolve_db_path()
    if not db_path.exists():
        init_db(db_path)

    def _compute() -> dict[str, Any]:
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

    return analytics_cache.get_or_compute(db_path, "lakehouse_health", {}, _compute)


def _refresh_dbt_marts(db_path: Path) -> tuple[bool, str | None]:
    """Run `dbt run` inside warehouse/ to refresh Medallion marts against `db_path`."""
    warehouse_dir = REPO_ROOT / "warehouse"
    if not (warehouse_dir / "dbt_project.yml").exists():
        return False, "warehouse/dbt_project.yml not found"

    venv_dbt = Path(sys.executable).with_name("dbt.exe" if os.name == "nt" else "dbt")
    dbt_bin = str(venv_dbt) if venv_dbt.exists() else shutil.which("dbt")
    if not dbt_bin:
        return False, "dbt CLI not installed in current environment"

    env = os.environ.copy()
    env["FINPULSE_DB_PATH"] = str(db_path.resolve())
    try:
        with db_rw_lock:
            proc = subprocess.run(
                [dbt_bin, "run", "--profiles-dir", "."],
                cwd=str(warehouse_dir),
                env=env,
                capture_output=True,
                text=True,
                timeout=120,
                check=False,
            )
    except Exception as exc:
        logger.warning("dbt refresh error: %s", exc)
        return False, "dbt refresh failed due to an internal error."

    if proc.returncode != 0:
        tail = (proc.stderr or proc.stdout or "").strip().splitlines()[-1:]
        msg = tail[0] if tail else f"dbt exited with code {proc.returncode}"
        logger.warning("dbt refresh failed: %s", msg)
        return False, "dbt mart refresh exited with a non-zero status."

    return True, None


@router.post("/ingest")
def trigger_ingest(payload: IngestRequest, request: Request) -> dict[str, Any]:
    enforce_rate_limit(request, "ingest", limit=3, window_sec=300)
    db_path = resolve_db_path()

    # Validate symbols against registered universe assets (core + explicitly added custom symbols)
    registered_symbols: set[str] = set(CORE_SYMBOL_SET)
    if db_path.exists():
        with get_connection(db_path, read_only=True) as conn:
            registered_symbols.update(r[0] for r in conn.execute("SELECT symbol FROM assets").fetchall())

    if payload.symbols:
        unknown = [s for s in payload.symbols if s not in registered_symbols]
        if unknown:
            raise HTTPException(
                status_code=422,
                detail=f"Unsupported symbols outside configured universe: {', '.join(unknown[:5])}. Use /api/universe/add to onboard new tickers.",
            )
        target_symbols = payload.symbols
    else:
        target_symbols = sorted(registered_symbols)

    if not _ingest_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=429,
            detail="A market data ingestion is already in progress. Please retry shortly.",
            headers={"Retry-After": "15"},
        )
    try:
        summary = ingest_symbols(target_symbols, period=payload.period)
        dbt_refreshed = False
        dbt_note: str | None = None
        if payload.refresh_dbt and summary.tickers_succeeded > 0:
            dbt_refreshed, dbt_note = _refresh_dbt_marts(db_path)
        analytics_cache.invalidate()
    finally:
        _ingest_lock.release()

    return {
        "run_id": summary.run_id,
        "status": summary.status,
        "tickers_requested": summary.tickers_requested,
        "tickers_succeeded": summary.tickers_succeeded,
        "rows_upserted": summary.rows_upserted,
        "quality_passed": summary.quality_passed,
        "failed_symbols": summary.failed_symbols,
        "dbt_refreshed": dbt_refreshed,
        "dbt_note": dbt_note,
        "started_at": summary.started_at.isoformat(),
        "finished_at": summary.finished_at.isoformat(),
    }
