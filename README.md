# FinPulse OS

**Live Market Lakehouse, dbt Medallion Warehouse, Leak-Free Quant Backtester & Institutional Risk Web Terminal**

![Backtest Terminal](docs/screenshots/backtest-terminal.png)

`FinPulse OS` is an end-to-end, cross-domain quantitative research platform unifying **Quantitative Finance**, **Modern Data Engineering (`DuckDB + dbt`)**, and **Full-Stack Software Engineering (`FastAPI + Next.js/TypeScript + Docker`)** in a single, zero-API-key reproducible monorepo.

> **Deep-Dive Handbook:** Read [**docs/ARCHITECTURE_AND_THEORY.md**](docs/ARCHITECTURE_AND_THEORY.md) for the complete architecture walkthrough, full LaTeX finance & statistical theory with worked examples, 5 Mermaid diagrams, **14 Architecture Decision Records (ADRs)** explaining rejected alternatives, honest limitations, and a quick-reference glossary.

---

## Architecture

```mermaid
flowchart LR
    YF["Yahoo Finance API\n(25 US / IDX / Macro Tickers)"]
    ING["Python Ingestion & Quality\n(pipeline/ingest.py, quality.py)"]
    DB[("DuckDB Lakehouse\ndata/finpulse.duckdb")]
    DBT["dbt Medallion Layer\nBronze -> Silver -> Gold\n(25 automated dbt tests)"]
    API["FastAPI + Quant Engine\n(Backtest, VaR/CVaR,\nWalk-Forward, Gaussian HMM)"]
    UI["Next.js 15 Dark Terminal\n(TypeScript, Tailwind v4,\nRecharts, CSV Export)"]
    CI["GitHub Actions\n(CI + Weekday Daily Ingest)"]

    YF --> ING --> DB --> DBT --> DB
    DB --> API --> UI
    CI -. scheduled .-> ING
    CI -. scheduled .-> DBT
```

### Key Layers
- **Ingestion & Data Quality (`pipeline/`):** Idempotent Yahoo Finance ingestion across **25** instruments (**64,413** clean daily bars over 10 years). Applies corporate-action split/dividend OHLC adjustment and records **175** automated quality contract checks per run (duplicate keys, nulls, positive prices, OHLC envelope integrity, extreme return jumps, and freshness).
- **dbt Medallion Warehouse (`warehouse/`):** `dbt-duckdb` project (`finpulse_warehouse`) materializing:
  - `main_bronze` (views): `stg_assets`, `stg_market_prices` (intraday returns, range %, log returns).
  - `main_silver` (table): `int_asset_analytics` (rolling 20D/50D/200D SMAs, 1M/3M/1Y momentum, 21D/63D annualized volatility, 52-week drawdown).
  - `main_gold` (tables): `mart_asset_scorecard` (1Y Sharpe, 95%/99% Historical VaR/CVaR, 200D trend regime) and `mart_asset_class_summary` (executive asset-class rollup).
  - **25/25 `dbt test` assertions** including singular SQL invariants verifying `CVaR <= VaR` and `99% <= 95%`.
- **Quantitative Engine & REST API (`backend/`):** FastAPI + Pydantic v2 exposing:
  - **Event-Driven Backtester:** Strict `bar t close → bar t+1 open` execution semantics with configurable commission & slippage (bps), matched Buy & Hold benchmark, and 3 causal strategies (*SMA Crossover*, *Time-Series Momentum*, *RSI & Bollinger Reversion*).
  - **Tail Risk & Multi-Asset Portfolio Lab:** Historical, Parametric Gaussian, Cornish-Fisher, and 10,000-path Student-t Monte Carlo VaR/CVaR (95%/99%), Inverse-Vol / Equal-Weight allocation, Euler risk contributions, diversification benefit, and pairwise correlation matrix.
  - **Walk-Forward Optimization (WFO):** Rolling in-sample grid search compounded strictly out-of-sample with Walk-Forward Efficiency Ratio (`OOS / IS Sharpe`) and per-fold audit log.
  - **Gaussian HMM Regime Detection:** Pure NumPy/SciPy log-space Baum-Welch EM + Viterbi decoding (2- or 3-state) classifying `Bull / Low-Vol`, `Transitional`, and `Stress / High-Vol` regimes with live posterior probabilities and Markov transition matrix.
  - **24/24 `pytest` tests** including prefix-invariance proofs verifying extreme future shocks never leak backward into historical signals or equity curves.
- **Institutional Dark Terminal (`frontend/`):** Next.js 15 App Router, TypeScript, Tailwind CSS v4, and Recharts across 5 synchronized research modes, multi-currency formatting (`USD` / `IDR`), 1-click CSV exports, responsive mobile watchlist drawer, and automatic cross-mode symbol syncing.

---

## Terminal Showcase

| Risk & Multi-Asset Portfolio Lab | Walk-Forward Optimization (16 Folds) |
| :---: | :---: |
| ![Risk and Portfolio Lab](docs/screenshots/risk-portfolio.png) | ![Walk-Forward Optimization](docs/screenshots/walk-forward.png) |

| Gaussian HMM Market Regimes | dbt Gold Medallion Scorecard |
| :---: | :---: |
| ![HMM Regimes](docs/screenshots/hmm-regimes.png) | ![dbt Gold Marts](docs/screenshots/dbt-gold-marts.png) |

---

## Market Universe (25 Instruments)

| Asset Class | Annualization | Symbols |
| :--- | :---: | :--- |
| **US Equities & ETFs (10)** | 252 d/yr | `SPY`, `QQQ`, `IWM`, `AAPL`, `MSFT`, `NVDA`, `AMZN`, `GOOGL`, `META`, `JPM` |
| **IDX Blue-Chips (8)** | 252 d/yr | `^JKSE`, `BBCA.JK`, `BBRI.JK`, `BMRI.JK`, `TLKM.JK`, `ASII.JK`, `ICBP.JK`, `UNVR.JK` |
| **Crypto & Macro Proxies (7)** | 365 / 252 d/yr | `BTC-USD`, `ETH-USD`, `GLD`, `TLT`, `USO`, `^VIX`, `USDIDR=X` |

---

## Sample Verified Metrics *(as of 2026-12-18)*

- **Lakehouse Coverage:** `25/25` tickers, `64,413` clean daily bars, `175` ingestion quality contracts (`0` failures), `5/5` dbt models, `25/25` dbt tests (`0` warnings).
- **SPY 3Y Backtest (`SMA 20/50`, 10 bps fee / 5 bps slip):** `+23.28%` total return, `0.71` Sharpe, `-9.47%` max drawdown (vs `-18.8%` Buy & Hold), `83.3%` win rate across `6` trades.
- **5-Asset Inverse-Vol Portfolio (`SPY`, `BBCA.JK`, `GLD`, `TLT`, `BTC-USD`, 3Y):** `+9.43%` CAGR, `0.96` Sharpe, `-1.03%` 1-day 95% VaR vs `-1.93%` undiversified (**`+46.8%` diversification benefit**).
- **SPY 5Y Walk-Forward (`SMA Crossover`, 252d IS / 63d OOS):** `+93.46%` stitched OOS return, `1.53` OOS Sharpe vs `1.51` avg IS Sharpe (**`1.01x` WF efficiency**), `81.2%` positive folds (`16` folds).

---

## Quickstart

### Option A — Local Development
```bash
# 1. Python environment, market ingestion & dbt Medallion warehouse
python -m venv .venv
.\.venv\Scripts\Activate.ps1            # macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements.txt

python -m pipeline.ingest --period 10y
cd warehouse && dbt run --profiles-dir . && dbt test --profiles-dir . && cd ..

# 2. Run full backend test suite (24 tests)
cd backend && pytest -v && cd ..

# 3. Start FastAPI backend (http://127.0.0.1:8000)
uvicorn app.main:app --app-dir backend --reload --port 8000

# 4. Start Next.js terminal (http://localhost:3000)
cd frontend && npm install && npm run dev
```

### Option B — One-Command Docker Compose
```bash
docker compose up --build
```
The backend container automatically bootstraps DuckDB ingestion and runs `dbt run && dbt test` on first boot, exposing the API on `:8000` and the Next.js terminal on `:3000`.

### Option C — Cloud Deployment (Render + Vercel)
1. **Backend (Render):** Create a **New → Blueprint** pointing to this repository. Render auto-detects [`render.yaml`](render.yaml), builds [`Dockerfile.backend`](Dockerfile.backend), and exposes `/api/health`.
2. **Frontend (Vercel):** Import the repository with Root Directory set to `frontend/` and set `NEXT_PUBLIC_API_URL` to your Render service URL.
3. **CORS:** Update `FINPULSE_CORS_ORIGINS` (and optionally `FINPULSE_CORS_ORIGIN_REGEX` for preview URLs) in Render to match your Vercel domain. See [`.env.example`](.env.example).

---

## Core API Endpoints

| Endpoint | Description |
| :--- | :--- |
| `GET /api/health` | Lakehouse readiness, row count, and loaded ticker count |
| `GET /api/universe` | 25 curated assets with latest close, 1D/1Y change, and coverage |
| `GET /api/lakehouse/health` | Latest ingestion runs and per-ticker quality contract results |
| `POST /api/ingest` | On-demand Yahoo Finance ingestion + automatic `dbt run` Gold mart refresh |
| `POST /api/backtest` | Leak-free `t → t+1` strategy backtester + full tear-sheet |
| `POST /api/risk/asset` | Historical, Parametric, Cornish-Fisher & 10K Monte Carlo VaR/CVaR + histogram |
| `POST /api/risk/portfolio` | Multi-asset portfolio VaR/CVaR, Euler risk contributions, diversification benefit & correlation matrix |
| `POST /api/walk-forward` | Rolling Walk-Forward Optimization with stitched OOS equity & fold audit |
| `POST /api/regimes` | Gaussian HMM (Baum-Welch EM + Viterbi) regime timeline, stats & Markov matrix |
| `GET /api/warehouse/marts` | Live query against dbt `main_gold` Medallion factor & risk marts |

---

## License

All Rights Reserved — View & Evaluation Only. See [`LICENSE`](LICENSE), [`NOTICE`](NOTICE), and [`CITATION.cff`](CITATION.cff).

Copyright (c) 2026 Fahrezi Baihaki Mahifa. Publicly readable for viewing and evaluation only; copying, redeploying, redistributing, or claiming authorship requires written permission. Earlier commits originally published under the MIT License remain subject to those terms only for those historical snapshots.
