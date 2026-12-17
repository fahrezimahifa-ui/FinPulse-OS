# Warehouse — dbt-duckdb Medallion Layer

This directory contains the production `dbt-duckdb` project (`finpulse_warehouse`) that transforms ingested DuckDB market data into tested Bronze, Silver, and Gold analytical marts.

## Medallion Architecture

| Layer | Schema | Materialization | Models |
| :--- | :--- | :---: | :--- |
| **Bronze** | `main_bronze` | `view` | `stg_assets`, `stg_market_prices` (intraday return, range %, log return) |
| **Silver** | `main_silver` | `table` | `int_asset_analytics` (rolling 20D/50D/200D SMAs, 1M/3M/1Y momentum, 21D/63D annualized vol, 52-week drawdown) |
| **Gold** | `main_gold` | `table` | `mart_asset_scorecard` (latest 1Y Sharpe, 95%/99% Historical VaR/CVaR, 200D trend regime per asset), `mart_asset_class_summary` (executive rollup by asset class) |

## Automated Data Tests (25 total)

- **23 schema/source tests** (`models/sources.yml`, `models/schema.yml`): `not_null`, `unique`, `accepted_values`, and `relationships` referential integrity across all layers.
- **2 singular SQL tests** (`tests/`):
  - `assert_valid_var_ordering.sql` — guarantees CVaR (Expected Shortfall) is always at least as extreme as VaR (`CVaR <= VaR`, `99% <= 95%`).
  - `assert_positive_gold_prices.sql` — guarantees all Gold scorecard prices are strictly positive and volatilities are non-negative.

## Commands

Run from `warehouse/` (or after `python -m pipeline.ingest --period 10y`):

```bash
dbt run --profiles-dir .
dbt test --profiles-dir .
```

The profile reads `FINPULSE_DB_PATH` (defaulting to `../data/finpulse.duckdb`).
