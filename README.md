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
    UI["Next.js 15 Dark Terminal\n(TypeScript, Tailwind v4,\nTradingView LW Charts v5, Cmd+K)"]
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
  - **Event-Driven Backtester & Causal Overlays:** Strict `bar t close → bar t+1 open` execution semantics with configurable commission & slippage (bps), cash yield (`rf`), optional causal HMM stress gating, 21D volatility targeting, stop-loss / trailing-stop exits, optional short selling, external benchmark & second-strategy comparison, and 3 causal strategies (*SMA Crossover*, *Time-Series Momentum*, *RSI & Bollinger Reversion*).
  - **FX-Adjusted Tail Risk, Optimizers & Stress Lab:** Historical, Parametric Gaussian, Cornish-Fisher, and 10,000-path Student-t Monte Carlo VaR/CVaR (95%/99%); business-day forward-filled alignment across US/IDX/Crypto with `LOCAL/USD/IDR` conversion via `USDIDR=X`; 7 weighting modes (`Inv-Vol`, `ERC Parity`, `HRP`, `Max-Sharpe`, `Min-Vol`, `Equal`, `Custom` + CSV `SYMBOL,WEIGHT` import) with analytical SLSQP gradients and warm-started Markowitz Efficient Frontier; historical crisis replays (2020 COVID, 2022 Fed Rate Shock, 2018 Q4, worst 63D) plus 5-factor shock sliders with USD/IDR FX impact.
  - **Cross-Sectional Asset Rotation:** Leak-free Top-K monthly/quarterly rotation across 4 factors (`3M Momentum`, `6M Momentum`, `63D Sharpe`, `Vol-Adjusted Mom`) with optional 200D SMA cash filter, live target signal ranking, and rebalance CSV audit log.
  - **Walk-Forward Optimization (WFO):** Rolling or expanding anchored in-sample grid search compounded strictly out-of-sample with Walk-Forward Efficiency Ratio (`OOS / IS Sharpe`) and per-fold audit log.
  - **Vectorized Gaussian HMM Regime Detection:** Pure NumPy/SciPy scalar-specialized Baum-Welch EM + Viterbi decoding (2- or 3-state) classifying `Bull / Low-Vol`, `Transitional`, and `Stress / High-Vol` regimes (`57x` faster cold / `4,405x` faster cached on 10Y SPY).
  - **Grounded Research Brief Engine:** Zero-key deterministic memo generator (`POST /api/brief/generate`) with optional per-tab BYOK Gemini 2.5 Flash upgrade via `X-Gemini-Api-Key` header (stored strictly in browser `sessionStorage`, never logged or persisted).
  - **36/36 `pytest` tests** including prefix-invariance proofs verifying future shocks never leak backward into signals, causal overlays, or rotation weights.
- **Institutional Dark Terminal (`frontend/`):** Next.js 15 App Router, TypeScript, Tailwind CSS v4, TradingView Lightweight Charts v5.4.0 (Apache 2.0), and Recharts across 7 synchronized research modes (`Backtest`, `Walk-forward`, `HMM regimes`, `Risk & optimizer`, `Stress lab`, `Asset rotation`, `dbt Gold marts`). Includes `Cmd+K` / `Ctrl+K` command palette, `?` plain-English metric explainers, URL `?mode=&symbol=&preset=` deep-linking, session-only BYOK Settings drawer (with optional `NEXT_PUBLIC_RESEARCHOPS_URL` bridge), toast notifications, open ticker search/ingest with persistent watchlists, and responsive mobile/tablet drawers.

---

## Terminal Showcase

| Price Action, Indicators & `t+1` Fills | Risk, ERC Parity & Efficient Frontier |
| :---: | :---: |
| ![Price and Signals](docs/screenshots/price-signals.png) | ![Risk and Portfolio Lab](docs/screenshots/risk-portfolio.png) |

| Crisis Stress Replay & Factor Shock Lab | Cross-Sectional Asset Rotation |
| :---: | :---: |
| ![Stress Lab](docs/screenshots/stress-lab.png) | ![Asset Rotation](docs/screenshots/asset-rotation.png) |

| Walk-Forward Optimization (16 Folds) | Gaussian HMM Market Regimes |
| :---: | :---: |
| ![Walk-Forward Optimization](docs/screenshots/walk-forward.png) | ![HMM Regimes](docs/screenshots/hmm-regimes.png) |

| dbt Gold Medallion Scorecard |
| :---: |
| ![dbt Gold Marts](docs/screenshots/dbt-gold-marts.png) |

---

## Market Universe (25 Instruments)

| Asset Class | Annualization | Symbols |
| :--- | :---: | :--- |
| **US Equities & ETFs (10)** | 252 d/yr | `SPY`, `QQQ`, `IWM`, `AAPL`, `MSFT`, `NVDA`, `AMZN`, `GOOGL`, `META`, `JPM` |
| **IDX Blue-Chips (8)** | 252 d/yr | `^JKSE`, `BBCA.JK`, `BBRI.JK`, `BMRI.JK`, `TLKM.JK`, `ASII.JK`, `ICBP.JK`, `UNVR.JK` |
| **Crypto & Macro Proxies (7)** | 365 / 252 d/yr | `BTC-USD`, `ETH-USD`, `GLD`, `TLT`, `USO`, `^VIX`, `USDIDR=X` |

---

## Sample Verified Metrics *(v2.0, as of 2026-12-29)*

- **Lakehouse & Tests:** `25/25` seeded tickers (plus open Yahoo Finance ticker add/remove), `64,413` clean daily bars, `175` ingestion quality contracts (`0` failures), `5/5` dbt models, `25/25` dbt tests (`0` warnings), `36/36` `pytest` tests passed.
- **Performance & Weight:** `First Load JS` **`132 kB`** (`/` `29.6 kB`); cumulative CLS across all 7 desktop views **`0.0317`** (`390px` mobile **`0.0192`**, down from `0.1236`); `regimes_spy_10y` **`600.7ms` cold / `7.8ms` cached** (down from `34,356.8ms`, **57x / 4,405x**); `regimes_spy_5y` **`217.1ms`** (down from `11,113.0ms`); `walk_forward_spy_5y` **`800.5ms`** (down from `3,684.9ms`, **4.6x**); `risk_portfolio_5asset_3y` **`497.8ms`** (analytical SLSQP gradients + warm-start frontier); `stress_5asset` **`130.0ms`**; `rotation_core_5y` **`176.9ms`**.
- **SPY 3Y Backtest (`SMA 20/50`, 10 bps fee / 5 bps slip):** `+23.28%` total return, `0.71` Sharpe (`PSR 88%`), `-9.47%` max drawdown (vs `-18.8%` Buy & Hold), `83.3%` win rate across `6` trades.
- **5-Asset ERC Risk Parity (`SPY`, `BBCA.JK`, `GLD`, `TLT`, `BTC-USD`, 3Y, USD):** `+5.79%` CAGR (`FX impact -0.58 pp`), `0.56` Sharpe, `-1.09%` 1-day 95% VaR (**`+46.3%` diversification lift**, `92d` max recovery).
- **SPY 5Y Walk-Forward (`SMA Crossover`, 252d IS / 63d OOS):** `+86.39%` stitched OOS return, `1.43` OOS Sharpe vs `1.51` avg IS Sharpe (**`0.95x` WF efficiency**), `81.2%` positive folds (`16` folds).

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

# 2. Run full backend test suite (36 tests)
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
| `GET /api/universe` | Seeded & custom assets with latest close, 1D/1Y change, and coverage |
| `GET /api/universe/search` | Live Yahoo Finance ticker lookup for open universe expansion |
| `POST /api/universe/add` | Ingest any valid ticker into DuckDB + refresh dbt Gold marts |
| `GET/POST/DELETE /api/watchlists` | Persistent user watchlists stored in DuckDB |
| `GET /api/lakehouse/health` | Latest ingestion runs and per-ticker quality contract results |
| `POST /api/ingest` | On-demand Yahoo Finance ingestion + automatic `dbt run` Gold mart refresh |
| `POST /api/backtest` | Leak-free `t → t+1` strategy backtester with causal HMM gate, vol target, stops, benchmark & compare |
| `POST /api/risk/asset` | Historical, Parametric, Cornish-Fisher & 10K Monte Carlo VaR/CVaR + histogram |
| `POST /api/risk/portfolio` | FX-adjusted portfolio VaR/CVaR, ERC/HRP/Max-Sharpe/Min-Vol optimizers, Efficient Frontier & correlation |
| `POST /api/risk/stress` | Historical crisis replays + 5-factor simultaneous shock simulator (including USD/IDR FX) |
| `POST /api/rotation-backtest` | Cross-sectional Top-K rotation backtester with 200D SMA filter & live ranking signal |
| `POST /api/walk-forward` | Rolling or expanding Walk-Forward Optimization with stitched OOS equity & fold audit |
| `POST /api/regimes` | Vectorized Gaussian HMM (Baum-Welch EM + Viterbi) regime timeline, stats & Markov matrix |
| `POST /api/brief/generate` | Zero-key grounded memo generator with optional BYOK `X-Gemini-Api-Key` upgrade |
| `GET /api/warehouse/marts` | Live query against dbt `main_gold` Medallion factor & risk marts |

---

## License

All Rights Reserved — View & Evaluation Only. See [`LICENSE`](LICENSE), [`NOTICE`](NOTICE), and [`CITATION.cff`](CITATION.cff).

Copyright (c) 2026 Fahrezi Baihaki Mahifa. Publicly readable for viewing and evaluation only; copying, redeploying, redistributing, or claiming authorship requires written permission. Earlier commits originally published under the MIT License remain subject to those terms only for those historical snapshots.
