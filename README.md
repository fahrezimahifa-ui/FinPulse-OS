# FinPulse OS

**Live Market Lakehouse, dbt Medallion Warehouse, Leak-Free Quant Backtester & Institutional Risk Web Terminal**

`FinPulse OS` is a full-stack cross-domain monorepo combining **Quantitative Finance**, **Modern Data Engineering (`DuckDB + dbt`)**, and **Full-Stack Software Engineering (`FastAPI + Next.js/TypeScript + Docker`)** across Phases 1, 2, and 3:

```
Yahoo Finance (25 US / IDX / Crypto & Macro Tickers — Zero API Keys)
   │
   ▼
Python Ingestion + Automated Quality Contracts (pipeline/)
   │  • Corporate-action split/dividend OHLC adjustment
   │  • Duplicate, null, positive-price, OHLC-envelope, jump & freshness audits
   ▼
DuckDB Analytical Lakehouse + dbt Medallion Warehouse (warehouse/)
   │  • Bronze: main_bronze.stg_assets, main_bronze.stg_market_prices
   │  • Silver: main_silver.int_asset_analytics (SMAs, 1M/3M/1Y momentum, 21D/63D vol, 52W DD)
   │  • Gold:   main_gold.mart_asset_scorecard, main_gold.mart_asset_class_summary
   │  • 25 automated `dbt test` assertions (including singular VaR/CVaR ordering checks)
   ▼
Quantitative Research & Risk Engine + FastAPI (backend/)
   │  • Event-Driven Leak-Free Backtester (strict bar t close -> t+1 open execution, fees & slippage)
   │  • Risk & Portfolio Engine: Historical, Parametric, Cornish-Fisher & 10K Student-t Monte Carlo VaR/CVaR,
   │    Multi-Asset Inverse-Vol / Equal-Weight Portfolios, Euler Risk Contributions & Correlation Matrix
   │  • Rolling Walk-Forward Optimization (IS grid search -> stitched OOS equity + WF Efficiency Ratio)
   │  • Gaussian Hidden Markov Model (Baum-Welch EM + Viterbi 2/3-State Regime Detection & Markov Matrix)
   │  • 23 automated pytest proofs (anti-lookahead prefix invariance, VaR invariants, WFO, HMM, API)
   ▼
Next.js 15 Institutional Dark Web Terminal (frontend/)
   • 5 Research Modes: Backtest | Risk & Portfolio | Walk-Forward | HMM Regimes | dbt Gold Marts
   • Docker Compose (`docker-compose.yml`), Render Blueprint (`render.yaml`), GitHub Actions CI & Daily Pipeline
```

---

## Market Universe (25 Instruments)

| Group | Annualization | Symbols |
| :--- | :---: | :--- |
| **US Equities & ETFs (10)** | 252 d/yr | `SPY`, `QQQ`, `IWM`, `AAPL`, `MSFT`, `NVDA`, `AMZN`, `GOOGL`, `META`, `JPM` |
| **IDX Blue-Chips (8)** | 252 d/yr | `^JKSE`, `BBCA.JK`, `BBRI.JK`, `BMRI.JK`, `TLKM.JK`, `ASII.JK`, `ICBP.JK`, `UNVR.JK` |
| **Crypto & Macro Proxies (7)** | 365 / 252 d/yr | `BTC-USD`, `ETH-USD`, `GLD`, `TLT`, `USO`, `^VIX`, `USDIDR=X` |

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

# 2. Run full backend test suite (23 tests)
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
The backend container automatically bootstraps DuckDB ingestion and runs `dbt run && dbt test` on first start, then exposes the API on `:8000` and the Next.js terminal on `:3000`.

### Option C — Public Cloud Deployment (Free Tier)
- **Backend API:** Deploy via [render.yaml](render.yaml) on Render (Docker runtime, `/api/health` check).
- **Frontend Terminal:** Import `frontend/` into Vercel and set `NEXT_PUBLIC_API_URL` to your Render API URL.

---

## Core API Endpoints

| Endpoint | Description |
| :--- | :--- |
| `GET /api/health` | Lakehouse readiness, row count, and loaded ticker count |
| `GET /api/universe` | 25 curated assets with latest close, 1D/1Y change, and coverage |
| `POST /api/ingest` | On-demand Yahoo Finance ingestion + quality contract audit |
| `POST /api/backtest` | Leak-free `t -> t+1` strategy backtester + full tear-sheet |
| `POST /api/risk/asset` | Historical, Parametric, Cornish-Fisher & 10K Monte Carlo VaR/CVaR + histogram |
| `POST /api/risk/portfolio` | Multi-asset portfolio VaR/CVaR, Euler risk contributions, diversification benefit & correlation matrix |
| `POST /api/walk-forward` | Rolling Walk-Forward Optimization with stitched OOS equity & fold audit |
| `POST /api/regimes` | Gaussian HMM (Baum-Welch EM + Viterbi) regime timeline, stats & Markov matrix |
| `GET /api/warehouse/marts` | Live query against dbt `main_gold` Medallion factor & risk marts |
