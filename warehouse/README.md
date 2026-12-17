# Warehouse (Phase 2 — dbt-duckdb Medallion Layer)

This directory is reserved for Phase 2 of `FinPulse OS`:
- `models/bronze/` — Raw ingested OHLCV & macro series from DuckDB `raw_daily_prices`
- `models/silver/` — Adjusted returns, corporate-action normalized prices, rolling volatility, and cross-market calendar alignment
- `models/gold/` — Pre-computed factor signals, portfolio risk exposures (VaR/CVaR), and BI-ready marts
- `tests/` — Automated `dbt test` schema, freshness, and distribution-drift contracts

Phase 1 already isolates raw ingestion (`raw_daily_prices`) from validated clean prices (`clean_daily_prices`) and quality audit logs (`ingestion_runs`, `quality_checks`) inside `data/finpulse.duckdb`, so dbt models can attach directly without schema rework.
