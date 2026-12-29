# FinPulse OS — Complete Architecture, Engineering & Theory Handbook

> **Version:** `v1.0.0` · **Verified Snapshot:** `2026-12-18` · **Author:** Fahrezi Baihaki Mahifa  
> **Companion Docs:** [README.md](../README.md) · [Warehouse README](../warehouse/README.md)

This document is the complete technical companion to **FinPulse OS**. It explains *what* the system is, *how* it was engineered across three modular phases, the **exact mathematical and data-engineering theories** powering every module (with worked calculations on live data), and **14 Architecture Decision Records (ADRs)** documenting the exact trade-offs behind every route we chose—and every alternative we rejected.

---

## Table of Contents

1. [Executive TL;DR](#1-executive-tldr)
2. [System Architecture & How We Built It](#2-system-architecture--how-we-built-it)
3. [Data Engineering Theory & Lakehouse Design](#3-data-engineering-theory--lakehouse-design)
4. [Quantitative Finance & Statistical Theory](#4-quantitative-finance--statistical-theory)
5. [Software Engineering, API & Frontend Architecture](#5-software-engineering-api--frontend-architecture)
6. [Architecture Decision Records (Why We Didn't Take Other Routes)](#6-architecture-decision-records-why-we-didnt-take-other-routes)
7. [Honest Limitations & Real-World Production Gaps](#7-honest-limitations--real-world-production-gaps)
8. [Future Extensions (Beyond v1.0.0)](#8-future-extensions-beyond-v100)
9. [Quick-Reference Glossary](#9-quick-reference-glossary)

---

## 1. Executive TL;DR

**What is FinPulse OS?**  
`FinPulse OS` is a full-stack, self-contained **quantitative market lakehouse, risk analytics engine, and institutional dark web terminal**. It ingests 10 years of daily OHLCV market data across **25 instruments** (US equities & ETFs, Indonesian IDX blue-chips, and global crypto/macro proxies) into an embedded **DuckDB** analytical warehouse, transforms it through a tested **dbt** Medallion pipeline (`Bronze → Silver → Gold`), runs institutional quantitative engines via **FastAPI**, and renders an interactive 5-mode research workspace in **Next.js 15 (TypeScript + Tailwind CSS v4 + Recharts)**.

**Why does it exist?**  
Instead of building three disconnected toy projects for Finance/Quant, Data Engineering, and Software Engineering, `FinPulse OS` integrates all three disciplines into one cohesive, zero-API-key, reproducible system where:
- Every chart is backed by live, corporate-action-adjusted data in DuckDB (never hardcoded JSON or mock numbers).
- Every backtest is mathematically protected against **lookahead bias** via strict next-bar open execution and automated `pytest` prefix-invariance proofs.
- Every data transformation is governed by **175** ingestion quality contracts and **25** `dbt test` assertions.
- Anyone can run the entire stack locally in 4 commands or with a single `docker compose up --build`.

### 30-Second Stack Summary

| Layer | Technology | Role in FinPulse OS | Key File(s) |
| :--- | :--- | :--- | :--- |
| **Data Source** | Yahoo Finance (`yfinance`) | Free, zero-API-key 10-year daily OHLCV for 25 tickers | `pipeline/universe.py` |
| **Ingestion & Quality** | Python, Pandas, DuckDB | Idempotent upsert, split/dividend OHLC adjustment, 7 quality checks/ticker | `pipeline/ingest.py`, `pipeline/quality.py` |
| **Warehouse** | `dbt-duckdb` | Medallion SQL layers (`Bronze` views, `Silver` & `Gold` tables) + 25 tests | `warehouse/models/`, `warehouse/tests/` |
| **Quant Engine** | Python, NumPy, SciPy | Event-driven backtester, 4-method VaR/CVaR, Portfolio lab, WFO, Gaussian HMM | `backend/app/quant/*.py` |
| **API Layer** | FastAPI, Pydantic v2, Uvicorn | 10 typed REST endpoints, CORS regex support, auto `dbt run` on ingest | `backend/app/main.py`, `routers/*.py` |
| **Web Terminal** | Next.js 15, TypeScript, Tailwind v4, Recharts | 5-mode institutional dark UI, `USD`/`IDR` formatting, CSV exports | `frontend/src/components/*.tsx` |
| **Verification** | `pytest`, `dbt test`, Playwright, `tsc` | 24 Python tests, 25 dbt tests, 11 browser E2E checks, strict TS | `backend/tests/`, `.github/workflows/` |
| **Packaging & Ops** | Docker Compose, Render, Vercel, GitHub Actions | Multi-stage Dockerfiles, weekday scheduled ingest cron, free-tier deploy | `docker-compose.yml`, `render.yaml` |

### Verified Live Snapshot *(2026-12-18)*

| Metric | Observed Value |
| :--- | :--- |
| Instruments ingested | **25 / 25** (`10` US, `8` IDX, `7` Crypto & Macro) |
| Date coverage | `2016-12-17` to `2026-12-18` (**64,413** clean daily bars) |
| Ingestion quality contracts | **172 PASS · 3 WARN · 0 FAIL** (`quality_passed = True`) |
| `dbt` build & tests | **5 / 5** models built (`2.21s`), **25 / 25** tests passed (`0` warnings) |
| Backend test suite | **24 / 24** `pytest` passed (including 10 anti-lookahead proofs) |
| Frontend E2E (`1440×900` & `375×812`) | **11 / 11** Playwright checks passed (`0` console errors, `0` HTTP `>= 400`) |

---

## 2. System Architecture & How We Built It

### High-Level Data & Request Flow

```mermaid
flowchart LR
    subgraph External["External Data"]
        YF["Yahoo Finance\n(25 Daily OHLCV Series)"]
    end

    subgraph Pipeline["Data & Warehouse Layer"]
        ING["pipeline/ingest.py\nBatch + Fallback Fetch"]
        QC["pipeline/quality.py\n7 Contracts + Adj Factor"]
        DB[("data/finpulse.duckdb\nraw / clean / audit tables")]
        DBT["warehouse/ (dbt-duckdb)\nBronze -> Silver -> Gold"]
    end

    subgraph Backend["FastAPI + Quant Engine (:8000)"]
        API["REST Routers\n(market, backtest, analytics)"]
        BT["quant/engine.py\nBacktester (t -> t+1)"]
        RK["quant/risk.py\nVaR/CVaR + Portfolio"]
        WF["quant/walk_forward.py\nRolling IS/OOS WFO"]
        HM["quant/regimes.py\nGaussian HMM (EM+Viterbi)"]
    end

    subgraph Frontend["Next.js 15 Terminal (:3000)"]
        TW["TerminalWorkspace\nWatchlist + 5-Mode Shell"]
        VIEWS["Backtest | Risk | WFO\nHMM Regimes | dbt Marts"]
    end

    subgraph Ops["Automation"]
        CI["GitHub Actions CI\npytest + tsc + next build"]
        CRON["Weekday Cron (23:00 UTC)\ningest + dbt run + dbt test"]
    end

    YF --> ING --> QC --> DB
    DB --> DBT --> DB
    DB --> API
    API --> BT & RK & WF & HM
    API <--> TW --> VIEWS
    CRON -.-> ING
    CI -.-> API
```

### Modular Build Progression

Rather than writing everything in one sprawling sprint, we engineered the repository across four clean, tagged checkpoints on `main`:

1. **Phase 1 — MVP (`691d8d6`):** Scaffolded the monorepo with `warehouse/` pre-reserved for dbt. Built the 25-ticker `yfinance → DuckDB` ingestion pipeline, 7 data-quality contracts, the leak-free `t → t+1` backtester with 3 causal strategies, 18 `pytest` checks, FastAPI endpoints, the institutional dark Next.js terminal, and GitHub Actions CI. Verified in-browser and polished 6 layout details (KPI truncation, X-axis clipping, mobile header ticker, `-0.0%` normalization, uncapped 175 quality rows, and `USD`/`IDR` currency consistency).
2. **Phase 2 & 3 — Warehouse, Risk, WFO, HMM & Docker (`3b01bcc`):** Added the `dbt-duckdb` Medallion warehouse (5 models, 25 tests), 4-method VaR/CVaR & multi-asset portfolio risk engine, rolling Walk-Forward Optimizer, pure NumPy/SciPy Gaussian HMM regime detector, 4 new frontend research views inside a 5-mode shell, 5 new mathematical/API tests, `Dockerfile.backend`, `Dockerfile.frontend`, `docker-compose.yml`, and `render.yaml`.
3. **Production Hardening (`63c40ae`):** Added `.dockerignore`, `.env.example`, `frontend/.env.example`, MIT `LICENSE`, updated `warehouse/README.md`, untracked auto-generated `warehouse/.user.yml` and `frontend/tsconfig.tsbuildinfo`, wired automatic `dbt run` refresh after `POST /api/ingest`, added optional `FINPULSE_CORS_ORIGIN_REGEX` for Vercel preview deployments, fixed stale cross-mode symbol state when switching back to `Backtest`, formatted chart tooltips, and resolved `$0.000` zero-tick formatting, `00:00:00` WFO train date suffixes, and mobile overflow (`overflow-x-clip`).
4. **Release Polish (`d0de6f8`, tag `v1.0.0`):** Added the cumulative portfolio growth chart in `RiskPortfolioView`, RFC-4180 1-click CSV exports across Trade Log / WFO / dbt Gold Scorecard, branded SVG favicon (`icon.svg`), refreshed live market data to `2026-12-18`, captured 5 `2×` retina screenshots into `docs/screenshots/`, and upgraded `README.md`.

### Repository Map

```text
FinPulse-OS/
├── pipeline/                   # Ingestion, DuckDB schema & quality contracts
│   ├── universe.py             # 25 AssetSpec definitions (exchange, currency, 252/365d)
│   ├── db.py                   # Connection manager & DDL (5 core tables)
│   ├── quality.py              # Corporate-action adjustment & 7 quality checks
│   └── ingest.py               # Batch yfinance fetcher + single-ticker fallback + upsert
├── warehouse/                  # dbt-duckdb Medallion project
│   ├── dbt_project.yml         # Bronze (view), Silver (table), Gold (table)
│   ├── profiles.yml            # Reads FINPULSE_DB_PATH (default ../data/finpulse.duckdb)
│   ├── models/                 # bronze/, silver/, gold/, sources.yml, schema.yml
│   └── tests/                  # Singular SQL invariants (VaR ordering, positive prices)
├── backend/                    # FastAPI server & quantitative engine
│   ├── app/main.py             # App entrypoint, CORS config, router registration
│   ├── app/schemas.py          # Pydantic v2 request/response validation
│   ├── app/routers/            # market.py, backtest.py, analytics.py (10 endpoints)
│   ├── app/quant/              # strategies.py, engine.py, metrics.py, risk.py, walk_forward.py, regimes.py
│   └── tests/                  # 24 pytest tests (lookahead, engine, quality, API, Phase 2-3)
├── frontend/                   # Next.js 15 App Router web terminal
│   └── src/
│       ├── app/                # layout.tsx, globals.css, page.tsx, icon.svg
│       ├── components/         # TerminalWorkspace, WatchlistRail, StrategyControlBar,
│       │                       # KpiRibbon, PerformanceCharts, BottomAnalyticsTabs,
│       │                       # RiskPortfolioView, WalkForwardView, RegimeView, DbtMartsView
│       └── lib/                # api.ts, types.ts, format.ts, csv.ts
├── docs/screenshots/           # 5 retina (2880x1800) screenshots embedded in README
├── .github/workflows/          # ci.yml & daily-ingest.yml
├── Dockerfile.backend          # Self-bootstrapping Python 3.12 + DuckDB + dbt + FastAPI
├── Dockerfile.frontend         # Multi-stage Node 22 Alpine production Next.js image
├── docker-compose.yml          # One-command full-stack container orchestration
└── render.yaml                 # Render free-tier Docker blueprint
```

---

## 3. Data Engineering Theory & Lakehouse Design

### 3.1 OLAP vs. OLTP — Why Columnar Embedded Storage

Traditional relational databases (PostgreSQL, MySQL) are **row-oriented (OLTP)**: they store every column of a single row contiguously on disk. That is ideal for fetching or locking one user's bank account, but inefficient when computing a 200-day rolling moving average across 64,413 rows while ignoring `volume`, `open`, `high`, and `low`.

**DuckDB** is **column-oriented (OLAP)** and **vectorized**: it stores each column contiguously and processes batches of ~2,048 values per CPU SIMD instruction. In `FinPulse OS`, DuckDB executes all window functions in `int_asset_analytics` (3 SMAs, 2 rolling standard deviations, 3 lags, 1 rolling 52-week max) across all 64,413 rows in **0.62 seconds** without a separate database server process.

### 3.2 The Medallion Architecture (Bronze → Silver → Gold)

The Medallion pattern separates raw landing data from business-ready analytics so bugs in downstream calculations can be fixed and re-materialized without ever re-downloading upstream market feeds.

```mermaid
flowchart LR
    RAW["main.raw_daily_prices\n(Exact upstream OHLCV)"]
    CLN["main.clean_daily_prices\n(Validated & Adj OHLCV)"]
    AST["main.assets\n(25 Ticker Metadata)"]

    subgraph Bronze["main_bronze (SQL Views)"]
        B1["stg_assets"]
        B2["stg_market_prices\n(+intraday, range, log_return)"]
    end

    subgraph Silver["main_silver (SQL Table)"]
        S1["int_asset_analytics\n(64,413 rows · SMAs, Mom,\n21D/63D Vol, 52W DD)"]
    end

    subgraph Gold["main_gold (SQL Tables)"]
        G1["mart_asset_scorecard\n(25 rows · 1Y Sharpe,\nVaR/CVaR, 200D Trend)"]
        G2["mart_asset_class_summary\n(3 rows · Executive Rollup)"]
    end

    RAW -. audited via quality.py .-> CLN
    AST --> B1
    CLN --> B2
    B1 & B2 --> S1
    S1 --> G1 --> G2
```

- **Why Bronze is a `view`:** Zero duplicated storage; it simply renames columns and derives lightweight per-row columns (`intraday_return`, `daily_range_pct`, `log_return`).
- **Why Silver and Gold are `table`s:** Window functions (`STDDEV_SAMP`, `AVG`, `LAG`) and quantile aggregations (`QUANTILE_CONT`) are pre-computed once during `dbt run` so the FastAPI endpoint `GET /api/warehouse/marts` serves the entire 25-asset scorecard in milliseconds.

### 3.3 Idempotency & Composite Primary Keys

A pipeline is **idempotent** if running it twice produces the exact same database state as running it once. Both `raw_daily_prices` and `clean_daily_prices` enforce a composite primary key `PRIMARY KEY (symbol, trade_date)` and write via:

```sql
INSERT OR REPLACE INTO clean_daily_prices (
    symbol, trade_date, open, high, low, close, adj_close, volume, daily_return
)
SELECT symbol, trade_date, open, high, low, close, adj_close, volume, daily_return
FROM _clean_stage
```

Re-running `python -m pipeline.ingest --period 10y` ten times in a row (or clicking **Refresh data** repeatedly) never creates duplicate bars; it only inserts newly traded dates and updates any retroactively split-adjusted historical rows.

### 3.4 Corporate-Action Adjustment (Split & Dividend Scaling)

When a company like `NVDA`, `AAPL`, or `BBCA.JK` executes a stock split (e.g., 10-for-1), the raw nominal share price drops by 90% overnight. A naive backtester using raw `close` interprets this as a catastrophic `-90%` crash, corrupting every moving average, return, Sharpe ratio, and drawdown metric.

Even worse, many tutorials replace `close` with `adj_close` while leaving `open`, `high`, and `low` unadjusted—which breaks `t → t+1` open execution (buying at raw `$1,000` and marking to market at adjusted `$100`!).

`pipeline/quality.py` fixes this by computing the daily adjustment ratio and scaling **all four OHLC prices uniformly**:

$$f_t = \frac{\text{AdjClose}_t}{\text{Close}_t}, \qquad \tilde{P}_t = P_t \cdot f_t \quad \text{for } P \in \{\text{Open}, \text{High}, \text{Low}, \text{Close}\}$$

This eliminates artificial split cliffs and folds reinvested dividends into the price path while **preserving exact intraday ratios** (e.g., $\tilde{H}_t / \tilde{L}_t = H_t / L_t$ and $\tilde{O}_{t+1} / \tilde{C}_t$).

### 3.5 Data Quality Contracts & Real-World Findings

Every ingestion run executes **7 deterministic checks per symbol** ($7 \times 25 = 175$ checks) and persists every result to `quality_checks` with status `PASS`, `WARN`, or `FAIL`:

1. `no_duplicate_keys` — checks for duplicate `trade_date` entries (deduplicates keeping last on `WARN`).
2. `no_null_prices` — checks for missing OHLC values (drops incomplete rows on `WARN`).
3. `positive_prices` — ensures all OHLC values are strictly $> 0$.
4. `non_empty_history` — requires at least `60` valid daily bars (`FAIL` if violated).
5. `ohlc_envelope_integrity` — verifies $L_t \le \min(O_t, C_t)$ and $H_t \ge \max(O_t, C_t)$ (clamps minor upstream feed glitches on `WARN`).
6. `extreme_return_audit` — flags single-day moves $|r_t| > 50\%$ (retains genuine volatility on `WARN` rather than silently censoring real crashes).
7. `freshness_check` — confirms the latest bar is within `7` calendar days of the run date.

**Real upstream data issues caught on our `2026-12-18` run (`172 PASS · 3 WARN · 0 FAIL`):**
- `USDIDR=X` (`WARN`, `ohlc_envelope_integrity`): Repaired **195** upstream FX rows where Yahoo Finance reported `open` or `close` slightly outside the `low–high` envelope.
- `BTC-USD` (`WARN`, `ohlc_envelope_integrity`): Repaired **1** upstream OHLC envelope inconsistency.
- `^VIX` (`WARN`, `extreme_return_audit`): Detected **7** genuine single-day volatility spikes exceeding 50% (audited and retained—because `^VIX` *does* spike >50% during market shocks!).

---

## 4. Quantitative Finance & Statistical Theory

Every formula below matches the exact code in `backend/app/quant/` and `warehouse/models/`.

### 4.1 Simple Returns, Log Returns & Asset-Aware Annualization

- **Simple (arithmetic) daily return** (used for portfolio aggregation and equity curves):
  $$r_t = \frac{P_t - P_{t-1}}{P_{t-1}} = \frac{P_t}{P_{t-1}} - 1$$
- **Logarithmic (continuously compounded) return** (computed in `stg_market_prices` because log returns are additive over time: $\sum r_t^{\log} = \ln(P_T / P_0)$):
  $$r_t^{\log} = \ln(1 + r_t) = \ln\!\left(\frac{P_t}{P_{t-1}}\right)$$
- **Why annualization uses $N \in \{252, 365\}$:** Under the simplifying assumption of i.i.d. daily returns, mean return scales linearly with time ($N$) while standard deviation (volatility) scales with the square root of time ($\sqrt{N}$). US/IDX equities and macro ETFs trade ~**252** days/year, whereas crypto (`BTC-USD`, `ETH-USD`) trades 24/7 (**365** days/year). Using 252 for Bitcoin would systematically understate its annualized volatility by $\sim 17\%$. `pipeline/universe.py` stores `annualization_days` per asset so every metric (Sharpe, Sortino, Volatility, HMM stats) uses the right clock.

### 4.2 Anti-Lookahead Execution Semantics (`t → t+1`)

**Lookahead bias** is the #1 bug in retail backtests. It occurs whenever a strategy uses information at bar $t$ that was not yet known when the trade executed—for example, computing a moving average using today's close and pretending to buy at today's close (or using full-sample `mean()`/`std()` normalization).

```mermaid
sequenceDiagram
    participant Data as Market Bars (0..t)
    participant Strat as Strategy Signal Engine
    participant Queue as Pending Order Queue
    participant Exec as Portfolio Execution (t+1 Open)

    Note over Data,Strat: Bar t Close occurs
    Data->>Strat: Provide ONLY bars 0..t
    Strat->>Queue: Emit target weight w_t (0 or 1)
    Note over Queue,Exec: Overnight gap / next session begins
    Queue->>Exec: Execute strictly at Open_{t+1}
    Exec->>Exec: Apply slippage & commission bps
    Exec->>Exec: Mark-to-market at Close_{t+1}
```

**Exact fill accounting (`backend/app/quant/engine.py`):**  
Let $f = \text{fee\_bps} / 10{,}000$ and $\delta = \text{slippage\_bps} / 10{,}000$.
- **Buy fill** (slippage pushes your entry price *up*):
  $$P_{\text{buy}} = O_{t+1} \cdot (1 + \delta), \qquad \text{shares} = \frac{\text{Cash}}{(1 + f) \cdot P_{\text{buy}}}, \qquad \text{fee} = \text{shares} \cdot P_{\text{buy}} \cdot f$$
  Notice this guarantees $\text{shares} \cdot P_{\text{buy}} + \text{fee} = \text{Cash}$ identically—never allowing accidental negative cash (hidden leverage).

```python
# backend/app/quant/engine.py — exact next-bar open buy execution (zero hidden leverage)
fill_px = open_px * (1.0 + slip_rate)
investable = cash / (1.0 + fee_rate)
bought_shares = investable / fill_px
fee = investable * fee_rate
cash = max(0.0, cash - (bought_shares * fill_px + fee))
```
- **Sell fill** (slippage pushes your exit price *down*):
  $$P_{\text{sell}} = O_{t+1} \cdot (1 - \delta), \qquad \text{proceeds} = \text{shares} \cdot P_{\text{sell}} \cdot (1 - f)$$
- **Matched Buy & Hold benchmark:** Pays the exact same initial fee and slippage on bar 0 open, ensuring a fair apples-to-apples comparison.

**Formal Prefix-Invariance Proof (`backend/tests/test_lookahead.py`):**  
For every strategy and cutoff $T \in \{60, 120, 200\}$, our test suite constructs a shocked series $\tilde{P}$ where bars strictly after $T$ are multiplied by `5.0×` (`+400%`) and then `0.12×` (`-88%`), plus a truncated series $P_{0..T}$. It asserts:

$$\text{Equity}(P)_{0..T} \equiv \text{Equity}(\tilde{P})_{0..T} \equiv \text{Equity}(P_{0..T})_{0..T}$$

Plus a dedicated gap-open unit test (`test_execution_strictly_at_next_bar_open`) where a spike on bar 5 close triggers a buy and bar 6 opens at a deliberate gap of `150.0`—asserting the fill occurs on bar 6 at *exactly* `150.0`.

### 4.3 The 3 Causal Trading Strategies

1. **SMA Crossover (Trend Following):**
   $$\text{SMA}_k(t) = \frac{1}{k} \sum_{i=0}^{k-1} C_{t-i}, \qquad w_t = \begin{cases} 1 & \text{if } \text{SMA}_{\text{fast}}(t) > \text{SMA}_{\text{slow}}(t) \\ 0 & \text{otherwise} \end{cases}$$
   *Intuition:* Fast averages react quickly to new trends; slow averages filter out noise. Crossing upward captures sustained rallies and moves to cash during prolonged bear markets.

2. **Time-Series Momentum (TSMOM):**
   $$R_{t, L} = \frac{C_t}{C_{t-L}} - 1, \qquad w_t = \begin{cases} 1 & \text{if } R_{t, L} > h \\ 0 & \text{otherwise} \end{cases}$$
   *Intuition:* Based on Moskowitz, Ooi & Pedersen (2012), assets exhibit persistence over 1–12 month horizons. Default $L = 63$ trading days ($\approx 1$ quarter) and hurdle $h = 0\%$.

3. **RSI & Bollinger Band Mean Reversion:**
   - **Wilder's RSI** uses strictly causal exponential smoothing with $\alpha = 1/p$ (`adjust=False` in Pandas):
     $$\text{RS}_t = \frac{\text{EMA}_\alpha(\max(\Delta C_t, 0))}{\text{EMA}_\alpha(\max(-\Delta C_t, 0))}, \qquad \text{RSI}_t = 100 - \frac{100}{1 + \text{RS}_t}$$
   - **Bollinger Bands:** $\mu_t = \text{SMA}_w(t)$, $\sigma_t = \text{std}_w(t)$ (`ddof=0`), Lower Band $= \mu_t - k \cdot \sigma_t$.
   - **State machine:** Enters long when flat and ($\text{RSI}_t \le 35$ or $C_t \le \text{Lower BB}_t$). Exits to cash when long and ($\text{RSI}_t \ge 65$ or $C_t \ge \mu_t$).
   *Intuition:* Short-term overreactions tend to snap back toward the local mean; the stateful machine prevents whipsawing back and forth on neutral days.

### 4.4 Institutional Tear-Sheet Metrics

- **CAGR (Compound Annual Growth Rate):** $\text{CAGR} = \left(\frac{E_T}{E_0}\right)^{365.25 / \text{days}} - 1$. Uses true calendar elapsed days so comparisons across US (252d) and crypto (365d) are consistent.
- **Sharpe Ratio:** Measures excess return per unit of *total* risk (default $r_f = 0$):
  $$\text{Sharpe} = \frac{\mathbb{E}[r_t - r_{f,t}]}{\sigma(r_t)} \cdot \sqrt{N}$$
- **Sortino Ratio:** Penalizes only *downside* volatility ($\sigma_{\text{down}} = \sqrt{\mathbb{E}[\min(r_t - r_{f,t}, 0)^2]}$), so upside rallies do not hurt the ratio.
- **Underwater Drawdown & Max Drawdown:**
  $$\text{DD}_t = \frac{E_t}{\max_{s \le t} E_s} - 1 \le 0, \qquad \text{MaxDD} = \min_t \text{DD}_t$$
- **Calmar Ratio:** $\text{Calmar} = \frac{\text{CAGR}}{|\text{MaxDD}|}$ — return earned per unit of worst historical peak-to-trough pain.
- **Profit Factor:** $\text{PF} = \frac{\sum \text{Winning P\&L}}{|\sum \text{Losing P\&L}|}$ (values $> 1.0$ indicate net profitable closed trades).

### 4.5 Tail Risk: VaR & CVaR (Expected Shortfall)

**Value-at-Risk ($\text{VaR}_\alpha$)** answers: *"What is the worst daily loss I should expect $(1-\alpha)\%$ of the time?"* (e.g., $\alpha = 0.05$ gives 95% confidence).  
**Conditional VaR / Expected Shortfall ($\text{CVaR}_\alpha$)** answers: *"When things DO go worse than VaR (the worst 5% of days), what is my **average** loss?"*

$$\text{VaR}_\alpha = \inf \{ x \in \mathbb{R} : F_R(x) \ge \alpha \}, \qquad \text{CVaR}_\alpha = \mathbb{E}[R \mid R \le \text{VaR}_\alpha]$$

In risk theory (Artzner et al., 1999), **CVaR is a *coherent* risk measure** whereas VaR is not: VaR violates *sub-additivity* (combining two portfolios can paradoxically *increase* VaR) and is completely blind to how catastrophic the tail beyond the threshold is. That is why Basel III / FRTB transitioned banks toward Expected Shortfall, and why our singular dbt test `assert_valid_var_ordering.sql` enforces:

$$\text{CVaR}_{99\%} \le \text{VaR}_{99\%} \le \text{VaR}_{95\%} \quad \text{and} \quad \text{CVaR}_{95\%} \le \text{VaR}_{95\%}$$

```sql
-- warehouse/tests/assert_valid_var_ordering.sql — fails dbt test if ANY row returns
SELECT symbol, hist_var_95_pct, hist_cvar_95_pct, hist_var_99_pct, hist_cvar_99_pct
FROM {{ ref('mart_asset_scorecard') }}
WHERE hist_cvar_95_pct > hist_var_95_pct + 0.01
   OR hist_cvar_99_pct > hist_var_99_pct + 0.01
   OR hist_var_99_pct > hist_var_95_pct + 0.01
```

`backend/app/quant/risk.py` computes **four complementary estimators** side by side:

1. **Historical Empirical:** Non-parametric sample quantile `np.quantile(r, alpha)` and mean of returns $\le \text{VaR}_\alpha$.
2. **Parametric Gaussian:** Assumes $r_t \sim \mathcal{N}(\mu, \sigma^2)$ with $z_\alpha = \Phi^{-1}(\alpha)$:
   $$\text{VaR}_\alpha = \mu + z_\alpha \sigma, \qquad \text{CVaR}_\alpha = \mu - \sigma \frac{\phi(z_\alpha)}{\alpha}$$
3. **Cornish-Fisher Expansion:** Adjusts the Gaussian quantile $z$ for empirical skewness $S$ and excess kurtosis $K$:
   $$z_{\text{CF}} = z + \frac{z^2 - 1}{6} S + \frac{z^3 - 3z}{24} K - \frac{2z^3 - 5z}{36} S^2, \qquad \text{VaR}_\alpha^{\text{CF}} = \mu + z_{\text{CF}} \sigma$$
4. **Monte Carlo (Student-*t*, 10,000 paths):** Fits degrees of freedom $\nu$ (clamped to $[2.5, 60]$ so variance stays finite), location, and scale via MLE (`scipy.stats.t.fit`) to capture fat tails, then simulates 10,000 draws.

**Worked Example — Live `SPY` 3Y (`2023-12-18` to `2026-12-17`, 752 returns):**  
`SPY` exhibits **excess kurtosis $K = 17.91$** (far above a normal distribution's $K = 0$), **skewness $S = 0.76$**, worst day `-5.85%`, and best day `+10.50%`:

| Method (1-Day) | VaR 95% | CVaR 95% | VaR 99% | CVaR 99% |
| :--- | :---: | :---: | :---: | :---: |
| Historical empirical | `-1.53%` | `-2.34%` | `-2.81%` | `-4.00%` |
| Parametric Gaussian | `-1.61%` | `-2.04%` | `-2.31%` | `-2.65%` |
| Cornish-Fisher (fat-tail) | `-1.01%` | — | `-5.79%` | — |
| Monte Carlo (Student-*t*) | `-1.35%` | `-2.11%` | `-2.50%` | `-3.51%` |

*Takeaway:* At 99% confidence, plain Gaussian CVaR (`-2.65%`) dramatically underestimates actual tail danger compared to empirical (`-4.00%`) and Student-*t* Monte Carlo (`-3.51%`)—and note how Cornish-Fisher's polynomial can overshoot (`-5.79%`) when kurtosis is very high ($17.91$), which is *exactly* why displaying all four estimators together matters.

### 4.6 Multi-Asset Portfolio Risk & Euler Risk Decomposition

Given weight vector $\mathbf{w} \in \mathbb{R}^M$ ($\sum w_i = 1$) and daily covariance matrix $\Sigma$:
- **Inverse-Volatility Weighting:** $w_i = \frac{1/\sigma_i}{\sum_j 1/\sigma_j}$ — scales down volatile assets without trying to forecast noisy expected returns.
- **Portfolio Volatility:** $\sigma_p = \sqrt{\mathbf{w}^\top \Sigma \mathbf{w}}$.
- **Euler's Theorem for Homogeneous Functions:** Because $\sigma_p(\mathbf{w})$ is positively homogeneous of degree 1, total portfolio risk decomposes *exactly* into the sum of each asset's **component risk contribution**:
  $$\text{MCR}_i = \frac{\partial \sigma_p}{\partial w_i} = \frac{(\Sigma \mathbf{w})_i}{\sigma_p}, \qquad \text{RC}_i = w_i \cdot \text{MCR}_i, \qquad \sum_{i=1}^M \text{RC}_i = \sigma_p$$
- **Diversification Benefit:** Compares portfolio VaR against the weighted average of standalone VaRs (assuming perfect correlation $\rho = 1$):
  $$\text{DivBenefit} = \left(1 - \frac{|\text{VaR}_{95\%}(\text{portfolio})|}{\left|\sum_i w_i \cdot \text{VaR}_{95\%}(i)\right|}\right) \times 100\%$$

**Worked Example — 5-Asset Inverse-Vol Portfolio (`2023-12-18` to `2026-12-17`, 692 overlapping days, `` `$100,000` `` → `` `$131,013` ``):**

| Asset | Weight ($w_i$) | Risk Contrib ($\text{RC}_i / \sigma_p$) | Standalone Vol | Standalone VaR 95% |
| :--- | :---: | :---: | :---: | :---: |
| `SPY` | `25.88%` | `25.71%` | `15.76%` | `-1.53%` |
| `BBCA.JK` | `13.08%` | `14.68%` | `31.17%` | `-2.84%` |
| `GLD` | `18.23%` | `20.42%` | `22.37%` | `-2.00%` |
| `TLT` | `33.80%` | `16.66%` | `12.07%` | `-1.27%` |
| `BTC-USD` | `9.00%` | `22.54%` | `45.30%` | `-4.16%` |

- *Key insight:* `TLT` holds **33.8%** of capital yet contributes only **16.7%** of portfolio risk (low correlation with `BTC-USD` at `-0.03` and `BBCA.JK` at `0.02`). Meanwhile, `BTC-USD` holds just **9.0%** of capital yet drives **22.5%** of total risk (high vol + `0.42` correlation with `SPY`). That proves *inverse-volatility is not true equal risk contribution (Risk Parity)* when correlations differ from zero!
- *Diversification check:* Undiversified VaR 95% $= \sum w_i \text{VaR}_i = -1.93\%$. Actual portfolio VaR 95% $= -1.03\%$. Therefore:
  $$\text{DivBenefit} = \left(1 - \frac{1.03}{1.93}\right) \times 100\% \approx \mathbf{46.8\%}$$

### 4.7 Walk-Forward Optimization (WFO) & Overfitting Control

If you test 50 parameter combinations on 5 years of data and keep the winner, you are almost certainly **overfitting** to historical noise. **Walk-Forward Optimization** mimics real trading by repeatedly fitting parameters *only* on a trailing **in-sample (IS)** window and evaluating the winner strictly on the next unseen **out-of-sample (OOS)** block, then stitching the compounded OOS equity curve across all folds.

```mermaid
flowchart LR
    subgraph F1["Fold 1"]
        T1["IS Train: 252d\n(Grid Search)"] --> O1["OOS Test: 63d\n(Frozen Params)"]
    end
    subgraph F2["Fold 2 (shifted +63d)"]
        T2["IS Train: 252d\n(Grid Search)"] --> O2["OOS Test: 63d\n(Frozen Params)"]
    end
    subgraph F3["Fold 3 (shifted +126d)"]
        T3["IS Train: 252d\n(Grid Search)"] --> O3["OOS Test: 63d\n(Frozen Params)"]
    end
    O1 -. compound .-> O2 -. compound .-> O3
```

**Warmup isolation subtlety (`backend/app/quant/walk_forward.py`):**  
If we ran the OOS slice completely from scratch, a `SMA(50/150)` strategy would spend the entire 63-day test block in warmup with zero trades. Instead, we prepend up to `160` trailing *training* bars as causal indicator warmup, run the backtester on `[train_end - warmup : test_end]`, and slice strictly `[oos_offset:]` for OOS performance accounting—**while optimization only ever saw `train_slice`**.

- **Walk-Forward Efficiency Ratio (WFE):**
  $$\text{WFE} = \frac{\text{Sharpe}_{\text{OOS}}}{\overline{\text{Sharpe}}_{\text{IS}}}$$
  A WFE near `1.0` indicates the edge holds up out-of-sample; values below `0.5` signal severe overfitting decay. On live `SPY` 5Y (`SMA Crossover`, `252d IS / 63d OOS`, 16 folds): $\text{Sharpe}_{\text{OOS}} = 1.53$, $\overline{\text{Sharpe}}_{\text{IS}} = 1.51 \implies \text{WFE} = \mathbf{1.01\times}$ (`+93.46%` OOS return, `-9.09%` max drawdown, `81.2%` positive folds).

### 4.8 Gaussian Hidden Markov Models (HMM) for Regime Detection

Financial markets do not follow a single static distribution; they switch between calm bull regimes, noisy transitions, and turbulent stress regimes. A **Hidden Markov Model** models the unseen market regime $z_t \in \{0, \dots, K-1\}$ as a discrete Markov chain with initial distribution $\pi$, transition matrix $A_{ij} = P(z_t = j \mid z_{t-1} = i)$, and Gaussian emissions over standardized 2D observations $\mathbf{x}_t = [r_t, \sigma_{10,t}]$ (daily return and 10-day realized volatility):

$$p(\mathbf{x}_t \mid z_t = k) = \mathcal{N}\!\left(\mathbf{x}_t \;\middle|\; \boldsymbol{\mu}_k, \operatorname{diag}(\boldsymbol{\sigma}_k^2)\right)$$

`backend/app/quant/regimes.py` implements the full **Baum-Welch Expectation-Maximization (EM)** algorithm and **Viterbi decoding** in **log-space** (`scipy.special.logsumexp`) to prevent floating-point underflow (multiplying 1,245 daily probabilities $0.01^{1245}$ underflows IEEE-754 `float64` to `0.0`!):

1. **Deterministic initialization:** Partitions observations by volatility quantiles so repeated runs always converge cleanly (no random seed drift or label flipping).
2. **E-step (Forward-Backward):** Computes forward log-probabilities $\alpha_t(k)$, backward log-probabilities $\beta_t(k)$, smoothed state posteriors $\gamma_t(k) = P(z_t = k \mid \mathbf{x}_{1:T})$, and expected pairwise transition counts $\xi_t(i, j)$.

```python
# backend/app/quant/regimes.py — log-space forward pass (prevents float64 underflow)
log_alpha = np.empty((T, K), dtype=float)
log_alpha[0] = log_pi + log_B[0]
for t in range(1, T):
    log_alpha[t] = logsumexp(log_alpha[t - 1][:, None] + log_A, axis=0) + log_B[t]
```
3. **M-step:** Updates $\pi$, $A$, $\boldsymbol{\mu}_k$, and $\boldsymbol{\sigma}_k^2$ (with variance floor `0.02` to prevent covariance collapse onto a single outlier).
4. **Viterbi Decoding:** Dynamic programming finds the single globally most likely hidden state sequence $\arg\max_{z_{1:T}} P(z_{1:T} \mid \mathbf{x}_{1:T})$.
5. **Canonical ordering:** Sorts learned states strictly from lowest to highest mean realized volatility so State `0` is always **Bull / Low-Vol**, State `1` is **Transitional**, and State `2` is **Stress / High-Vol**.
6. **Expected Regime Duration:** For a geometric stay time with self-transition probability $A_{kk}$:
   $$\mathbb{E}[D_k] = \frac{1}{1 - A_{kk}}$$

**Worked Example — Live `SPY` 5Y 3-State HMM (`2022-01-03` to `2026-12-17`, 1,245 bars):**

```mermaid
stateDiagram-v2
    Bull: Bull / Low-Vol (9.0% vol, +22.9% ann)
    Trans: Transitional (15.4% vol, +3.1% ann)
    Stress: Stress / High-Vol (28.8% vol, +5.5% ann)

    Bull --> Bull: 95.5%
    Bull --> Trans: 4.5%
    Trans --> Trans: 92.9%
    Trans --> Bull: 4.5%
    Trans --> Stress: 2.6%
    Stress --> Stress: 95.8%
    Stress --> Trans: 4.2%
```

*Duration check:* For `Bull / Low-Vol`, $A_{00} = 0.955 \implies \mathbb{E}[D_0] = \frac{1}{1 - 0.955} \approx \mathbf{22.1\text{ days}}$ (~1 trading month). For `Stress / High-Vol`, $A_{22} = 0.958 \implies \mathbb{E}[D_2] \approx \mathbf{24.1\text{ days}}$. Notice also that `SPY` almost never jumps directly from `Bull` to `Stress` (`0.0%`); it almost always passes through `Transitional` first.

---

## 5. Software Engineering, API & Frontend Architecture

### 5.1 FastAPI & Pydantic v2 Contract Layer

The backend (`backend/app/`) exposes **10 REST endpoints** grouped cleanly by domain (`market.py`, `backtest.py`, `analytics.py`). Every request body passes through **Pydantic v2** schema validation (`backend/app/schemas.py`) before touching DuckDB or NumPy:
- `strategy_id` is constrained by regex `^(sma_crossover|ts_momentum|rsi_bollinger)$`.
- `fee_bps` and `slippage_bps` are bounded to `[0, 500]`; `initial_capital` to `(0, 100_000_000]`.
- Invalid domain combinations (e.g., `fast_window >= slow_window` or `rsi_oversold >= rsi_overbought`) raise `ValueError` inside `strategies.py` and map cleanly to HTTP `422 Unprocessable Entity` with descriptive messages—never a raw `500` traceback.
- **SQL Injection Safety:** Every user-supplied symbol or date is passed as a DuckDB `?` bind parameter—never string-interpolated. (Even the `IN (?, ?, ...)` clause in `/api/risk/portfolio` constructs only `"?"` placeholders and binds every ticker separately.)
- **Dynamic CORS:** Reads `FINPULSE_CORS_ORIGINS` (comma-separated exact origins) plus optional `FINPULSE_CORS_ORIGIN_REGEX` so Vercel preview URLs (`https://finpulse-os-*.vercel.app`) work without opening `*` with credentials.
- **Automatic `dbt` Refresh:** `POST /api/ingest` accepts `refresh_dbt: bool = True`. After `ingest_symbols()` succeeds, `_refresh_dbt_marts()` resolves the `dbt` binary inside the active virtualenv (`sys.executable`) and invokes `dbt run --profiles-dir .` with `FINPULSE_DB_PATH` forwarded—gracefully returning `dbt_refreshed: false` with a diagnostic note if `dbt` isn't installed, so ingestion itself is never discarded.

### 5.2 Multi-Layer Testing Pyramid

Instead of relying on manual clicks, correctness is verified across five independent layers:

| Layer | Tool | Count | What It Proves |
| :--- | :--- | :---: | :--- |
| **Runtime data contracts** | `pipeline/quality.py` | **175** / run | No duplicates/nulls, split-adjusted OHLC, envelope integrity, freshness |
| **Warehouse tests** | `dbt test` | **25** | Source/model `not_null`, `unique`, `accepted_values`, FK integrity, `CVaR <= VaR` |
| **Unit & quant proofs** | `pytest` | **19** | Prefix-invariance anti-lookahead, `t+1` open fill, fee drag, VaR ordering, diversification, WFO folding, HMM separation |
| **API integration tests** | `pytest` + `TestClient` | **5** | Isolated temporary DuckDB via `monkeypatch`, all 10 routes + mocked dbt ingest refresh |
| **Frontend build & E2E** | `tsc`, `next build`, Playwright | **11** E2E | Strict TypeScript, production SSR bundle, `0` console/HTTP errors, desktop & mobile layout |

### 5.3 Institutional Dark Terminal & UX Craft

The Next.js 15 frontend (`frontend/src/`) avoids generic SaaS card templates in favor of a disciplined **4-step dark luminance elevation ladder** (`globals.css`):
- **Canvas** `#0a0d12` → **Surface** `#10151d` → **Elevated** `#161d28` → **Overlay** `#1c2533`
- Depth comes from subtle luminance lifts, translucent hairline borders (`rgba(148, 163, 184, 0.14)`), and top-edge inner highlights (`inset 0 1px 0 rgba(255, 255, 255, 0.04)`)—not muddy dark drop shadows.
- **Typography:** `IBM Plex Sans` for UI labels and prose paired with `JetBrains Mono` + `font-variant-numeric: tabular-nums` on every price, KPI, table column, and chart axis so digits align vertically and never jitter when switching symbols.
- **Sticky-Safe Overflow:** The root wrapper uses `overflow-x-clip` rather than `overflow-x-hidden` so `position: sticky` stays functional on the top command bar and desktop watchlist rail while preventing accidental horizontal scroll on `375px` mobile screens.
- **Cross-Mode State Consistency:** Switching back to `Backtest` after selecting a new ticker or strategy inside `Risk & Portfolio`, `Walk-Forward`, or `HMM Regimes` automatically triggers a fresh backtest if `result.symbol !== selectedSymbol || result.strategy_id !== strategyId`.
- **RFC-4180 CSV Exports (`lib/csv.ts`):** Zero-dependency client-side serializer that properly escapes commas, quotes (`""`), and CRLF line endings for Excel/Google Sheets compatibility.

### 5.4 Containerization & Zero-Cost CI/CD

- **`Dockerfile.backend`:** Slim Python 3.12 image that checks `if [ ! -f "$FINPULSE_DB_PATH" ]` on startup and automatically runs `pipeline.ingest` + `dbt run` + `dbt test` before launching Uvicorn—making Render free-tier deployments zero-touch.
- **`Dockerfile.frontend`:** Multi-stage Node 22 Alpine build (compiles `.next` with `NEXT_PUBLIC_API_URL`, then copies only production `node_modules` and `.next` to the runner with `HOSTNAME=0.0.0.0`).
- **`.dockerignore`:** Excludes `.git`, `.venv`, `node_modules`, `.next`, local `data/*.duckdb`, and `warehouse/target` so Docker build contexts stay lean and fast.
- **GitHub Actions:** `ci.yml` runs on every push/PR (`pytest -v`, `tsc --noEmit`, `next build`); `daily-ingest.yml` runs weekdays at `23:00 UTC` (after both IDX and US market closes) and exits non-zero if any `quality_checks` row has `status = 'FAIL'` or `dbt test` fails.

---

## 6. Architecture Decision Records (Why We Didn't Take Other Routes)

Every engineering decision below records what we built, what alternatives we considered, **why we chose our route**, the trade-off we accepted, and **when to switch** as the system scales.

### Quick ADR Index

| ID | Decision | Chosen Route | Primary Rejected Alternative(s) |
| :-: | :--- | :--- | :--- |
| ADR-01 | Project selection | `FinPulse OS` | `LedgerGuard`, `AI-ResearchOps` |
| ADR-02 | Market universe | 25 Multi-Asset (US + IDX + Macro) | US-only, IDX-only |
| ADR-03 | Analytical database | Embedded `DuckDB` | PostgreSQL, SQLite, BigQuery |
| ADR-04 | Transformation layer | `dbt-duckdb` (SQL Medallion) | Pure Pandas scripts, Apache Spark |
| ADR-05 | Market data feed | `yfinance` (free, batch + fallback) | Polygon.io, Alpha Vantage, Bloomberg |
| ADR-06 | Backtester engine | Event-driven bar-by-bar loop | Vectorized Pandas (`signal.shift(1) * ret`) |
| ADR-07 | Execution timing | Bar `t` close → bar `t+1` open | Same-bar close, VWAP |
| ADR-08 | Tail risk model | 4 methods (incl. Student-*t* MC & CF) | Gaussian parametric VaR only |
| ADR-09 | Portfolio weighting | Inverse-Vol & Equal-Weight | Unconstrained Markowitz Mean-Variance |
| ADR-10 | HMM implementation | Custom NumPy/SciPy log-space EM | `hmmlearn`, `pomegranate` |
| ADR-11 | Validation scheme | Rolling Walk-Forward (IS/OOS) | Single 80/20 split, full-sample grid |
| ADR-12 | Backend framework | `FastAPI` + Pydantic v2 | Django REST, Flask, Go |
| ADR-13 | Frontend framework | `Next.js 15` + TypeScript + Tailwind | Streamlit, Vite React SPA |
| ADR-14 | Charts & hosting | `Recharts` + `Render & Vercel` | TradingView / Plotly + AWS EC2/ECS |

---

#### ADR-01: Why `FinPulse OS` Over `LedgerGuard` or `AI-ResearchOps`
- **Why chosen:** Among the three cross-domain flagship candidates, `FinPulse OS` is the only one that uses **real, live, continuously updating public data** (not simulated ledger transactions), requires **zero paid API keys or Docker daemons** to run Phase 1, and carries the strongest simultaneous credibility for Quant Research, Modern Data Engineering (`dbt + DuckDB`), and Full-Stack SWE.
- **Rejected:** `LedgerGuard` relies on synthetic transactions plus Postgres/Redis infra; `AI-ResearchOps` is lighter on core quantitative finance math and faces LLM API key/rate-limit exposure in public demos.
- **Trade-off:** Less emphasis on distributed systems concurrency (ACID row locking, Redis Lua rate limiting).
- **When to switch:** Build `LedgerGuard` next if targeting backend FinTech / payment-infrastructure SWE roles.

#### ADR-02: Why 25 Multi-Asset (US + IDX + Macro) Over Single-Market
- **Why chosen:** Demonstrates both global quantitative fluency (`SPY`, `NVDA`, `TLT`, `GLD`, `BTC-USD`) and local Indonesian market relevance (`^JKSE`, `BBCA.JK`, `BBRI.JK`, `BMRI.JK`), while forcing real engineering rigor around mixed currencies (`USD`/`IDR`), 252 vs. 365 annualization, and cross-market calendar alignment.
- **Rejected:** US-only (simpler calendar, misses Indonesian market story); IDX-only (misses global benchmarks like `SPY` and cross-asset diversification).
- **Trade-off:** Inner-joining US and IDX dates drops non-overlapping national holidays (e.g., 692 overlapping days vs. 752 SPY trading days over 3Y).
- **When to switch:** Use a single-market universe (e.g., full S&P 500 or LQ45) when building cross-sectional factor portfolios.

#### ADR-03: Why `DuckDB` Over PostgreSQL, SQLite, or BigQuery
- **Why chosen:** Zero-server, single-file columnar OLAP engine. Runs all 5 Medallion window-function models over 64,413 rows in ~2 seconds, integrates natively with Pandas (`conn.register` zero-copy) and `dbt-duckdb`, and works identically on Windows, Docker, and GitHub Actions without credentials.
- **Rejected:** **PostgreSQL** (row-oriented OLTP, requires a running daemon or cloud DB); **SQLite** (row-oriented, weak window/quantile analytics); **BigQuery/Snowflake** (requires cloud accounts, IAM keys, and risks billing limits for anyone cloning the repo).
- **Trade-off:** Single-writer file locking (concurrent writes must be serialized; solved by opening short-lived connections per request and `read_only=True` on reads).
- **When to switch:** Move to **MotherDuck**, **ClickHouse**, or **PostgreSQL + TimescaleDB** when supporting concurrent multi-user writes, tick-level streams, or datasets above ~50–100 GB.

#### ADR-04: Why `dbt-duckdb` Over Pure Pandas Scripts or Apache Spark
- **Why chosen:** `dbt` is the industry standard for Analytics Engineering. It enforces a clean SQL DAG (`ref()` / `source()`), separates Bronze/Silver/Gold materializations declaratively, and turns data validation into reproducible version-controlled `dbt test` assertions (25 checks in 1.4s).
- **Rejected:** **Pure Pandas** (harder to audit lineage, mixes transformation and orchestration, lacks declarative SQL schema tests); **Apache Spark** (JVM overhead and cluster complexity are massive overkill for 64K rows—a classic anti-pattern on small/medium data).
- **Trade-off:** Adds `dbt-core` dependency (~20s install) and SQL boilerplate.
- **When to switch:** Adopt **Spark / PySpark** or **Polars** when processing hundreds of millions of tick/intraday bars.

#### ADR-05: Why `yfinance` Over Polygon.io, Alpha Vantage, or Bloomberg
- **Why chosen:** 100% free, zero API keys required (anyone cloning the repo or running GitHub Actions works immediately), includes split/dividend-adjusted `Adj Close`, and covers US equities, `.JK` IDX stocks, FX (`USDIDR=X`), and crypto (`BTC-USD`) in one interface.
- **Rejected:** **Alpha Vantage** (strict 25 requests/day free cap—would take a full day to ingest 25 tickers); **Polygon.io** (no IDX `.JK` coverage on free tier); **Bloomberg** (enterprise license/Terminal locked).
- **Trade-off:** Unofficial Yahoo Finance endpoint can occasionally omit a ticker in batch mode or return dirty OHLC envelopes (mitigated via single-ticker fallback retry in `ingest.py` + automated envelope repair in `quality.py`).
- **When to switch:** Upgrade to licensed institutional feeds (Polygon, Refinitiv, Databento, or Bloomberg) for live capital trading or intraday tick data.

#### ADR-06: Why Event-Driven Bar-by-Bar Engine Over Vectorized Pandas
- **Why chosen:** Vectorized backtests (`(signal.shift(1) * ret).cumprod()`) are fast to write, but notorious for hiding subtle lookahead bugs, mishandling stateful position rules (like our RSI/Bollinger hysteresis entry/exit), and inaccurately charging fees on fractional turnover. A bar-by-bar loop tracks exact `cash`, `shares`, `pending_target`, `entry_cost`, and `open_trade` records, matching how real execution engines work—and still completes 2,500 daily bars in milliseconds.
- **Rejected:** Vectorized Pandas (`signal.shift(1) * ret`); heavy third-party frameworks like `backtrader` or `vectorbt` (obscure the core mechanics we want to prove and test transparently).
- **Trade-off:** Slightly slower than pure C/Numba vectorized sweeps if running 100,000-parameter grids.
- **When to switch:** Compile the inner loop with **Numba / Cython / Rust** if scaling to intraday minute bars or massive genetic optimizations.

#### ADR-07: Why Next-Bar Open (`t → t+1`) Over Same-Bar Close Execution
- **Why chosen:** In reality, you cannot observe today's 4:00 PM closing price, compute an indicator, and *also* fill at that exact 4:00 PM closing price without auction-order slippage or lookahead. Filling at `Open_{t+1}` captures real overnight gap risk (as tested directly in `test_execution_strictly_at_next_bar_open`).
- **Rejected:** Same-bar close execution (artificially inflates Sharpe, especially on mean-reversion strategies that buy sharp down-days).
- **Trade-off:** Slightly less optimistic backtest numbers than retail tools—which is a *feature*, not a bug.
- **When to switch:** Use intraday VWAP/TWAP execution models when trading institutional size on intraday bars.

#### ADR-08: Why Student-*t* Monte Carlo & Cornish-Fisher Over Gaussian-Only VaR
- **Why chosen:** Real asset returns have heavy tails and skewness (SPY excess kurtosis = `17.91`). Gaussian VaR systematically understates extreme crash risk. Showing all four methods side by side lets analysts immediately see *how much* tail risk Gaussian assumptions hide, and also exposes when Cornish-Fisher overshoots on extreme kurtosis.
- **Rejected:** Gaussian-only VaR (fails during every major market crisis).
- **Trade-off:** `scipy.stats.t.fit` + 10,000 draws adds ~50–100ms per request (still instant interactively).
- **When to switch:** Add **Filtered Historical Simulation (GARCH + bootstrap)** or **Extreme Value Theory (Peaks-Over-Threshold)** for derivatives desks.

#### ADR-09: Why Inverse-Volatility & Equal-Weight Over Unconstrained Markowitz
- **Why chosen:** Classic Markowitz Mean-Variance Optimization ($\max \mathbf{w}^\top \boldsymbol{\mu} - \frac{\lambda}{2} \mathbf{w}^\top \Sigma \mathbf{w}$) is famously an *"error maximizer"* (Michaud, 1989): tiny estimation errors in expected returns $\boldsymbol{\mu}$ cause extreme, unstable corner weights (e.g., 95% in one asset). Inverse-volatility relies only on variance $\sigma_i$, which is far more stable out-of-sample, while DeMiguel et al. (2009) showed naive $1/N$ equal-weight beats many sample-based MVO portfolios out-of-sample.
- **Rejected:** Unconstrained sample Markowitz MVO.
- **Trade-off:** Inverse-volatility ignores pairwise correlations (as our `BTC-USD` risk contribution of `22.5%` on `9.0%` weight proved).
- **When to switch:** Add **CVXPY-based True Risk Parity (ERC)**, **Hierarchical Risk Parity (HRP)**, or **Black-Litterman** in Phase 4.

#### ADR-10: Why Custom NumPy/SciPy Log-Space HMM Over `hmmlearn`
- **Why chosen:** `hmmlearn` relies on compiled C/C++ extensions (`cython` + `scikit-learn`) that frequently cause wheel-build failures on newer Python versions (like Python 3.13 on Windows) and bloated Docker images. Implementing diagonal Gaussian HMM Baum-Welch EM + Viterbi directly in ~130 lines of NumPy/SciPy using `logsumexp` gives zero C-compiler issues, guaranteed numerical stability, deterministic quantile initialization (no random label flipping), and full transparency into every equation.
- **Rejected:** `hmmlearn`, `pomegranate`.
- **Trade-off:** Limited to diagonal covariance Gaussian emissions (does not model within-state covariance between return and volatility directly, and runs pure-Python loops over $T$).
- **When to switch:** Add full-covariance emissions or accelerate the forward-backward loop with **Numba** if fitting models over >50,000 intraday bars.

#### ADR-11: Why Rolling Walk-Forward Over Single 80/20 Split
- **Why chosen:** A single 80/20 train/test split only tests parameters across *one* historical market regime (e.g., a bull market). Rolling Walk-Forward tests adaptability across **16+ distinct quarterly regimes**, exposes parameter instability in the per-fold audit table, and quantifies overfitting decay via the Walk-Forward Efficiency Ratio (`OOS / IS Sharpe`).
- **Rejected:** Full-sample grid search (pure overfitting); single 80/20 split (high variance, single regime).
- **Trade-off:** Smaller individual IS windows (`252d`) and higher compute cost (`grid_size × folds` backtests per request).
- **When to switch:** Add **Combinatorial Purged Cross-Validation (CPCV)** (López de Prado) when training ML classifiers on overlapping trade labels.

#### ADR-12: Why `FastAPI` Over Django REST or Flask
- **Why chosen:** Native Pydantic v2 request/response validation, automatic interactive OpenAPI/Swagger docs at `/docs`, concise async-ready routing, and first-class Python type hints—matching the exact Python ecosystem where DuckDB, Pandas, NumPy, and SciPy live.
- **Rejected:** **Django REST** (ORM and admin overhead don't fit a DuckDB OLAP backend); **Flask** (lacks built-in typed validation and OpenAPI generation); **Go/Rust** (would require re-implementing SciPy/dbt/yfinance or maintaining two backend services).
- **Trade-off:** Single-process GIL for CPU-bound Python loops (fine for interactive single-user analytics; scale horizontally with multiple Uvicorn workers).
- **When to switch:** Offload heavy optimization jobs to a **Rust/C++ worker** or **Celery/Redis** queue if serving hundreds of concurrent users.

#### ADR-13: Why `Next.js 15 + TypeScript` Over Streamlit or Vite SPA
- **Why chosen:** While Streamlit is faster for a 2-hour notebook demo, it limits layout precision, state synchronization, mobile ergonomics, and custom institutional styling—and does not prove modern full-stack SWE skills (`React`, `TypeScript`, `Next.js`, REST contract typing). Next.js 15 gives a true split-shell terminal UI, strict compile-time types matching Pydantic schemas, and instant zero-config deployment on Vercel.
- **Rejected:** **Streamlit** (full-script reruns, generic look, weak SWE resume signal); **Vite SPA** (equally capable for client rendering, but Next.js aligns directly with the Vercel deployment ecosystem and standard React full-stack hiring expectations).
- **Trade-off:** More upfront frontend code (~10 modular components vs. 1 Python script).
- **When to switch:** Use Streamlit only for throwaway internal data-science notebooks not meant for public showcase.

#### ADR-14: Why `Recharts` + `Render & Vercel` Over TradingView / AWS
- **Why chosen:** **Recharts** is composable, React-native, TypeScript-friendly, and natively supports `syncId` synchronized crosshairs between stacked charts (Equity + Drawdown, Price + HMM Stress Probability), plus custom React tooltips and Tailwind-aligned styling. **Render + Vercel** give 100% free-tier public hosting (`render.yaml` Docker blueprint for DuckDB/dbt/FastAPI + Vercel edge CDN for Next.js) with zero credit-card surprise risk.
- **Rejected:** **TradingView Lightweight Charts** (best for live tick/candlestick zooming, but imperative canvas API makes stacked synchronized histograms/custom React tooltips awkward); **Plotly** (huge ~3.5 MB JS bundle); **AWS EC2/ECS** (VPC/IAM/billing overhead for a portfolio project).
- **Trade-off:** Recharts SVG slows down above ~3,000 raw DOM points (mitigated by clean endpoint-preserving downsampling at `>900` bars on equity curves and `>700` bars on HMM timelines); Render free tier spins down after 15 minutes of inactivity.
- **When to switch:** Move to **Lightweight Charts** for live WebSocket candlestick/order-book apps, and **Fly.io / Railway / AWS ECS with persistent volumes** for always-on production SaaS.

---

## 7. Honest Limitations & Real-World Production Gaps

A credible quantitative or engineering project states its assumptions and boundaries openly:

1. **Survivorship Bias:** The 25-instrument universe consists of well-known surviving equities and ETFs as of 2026. It does not include delisted or bankrupt companies, which is a known upward bias in historical single-stock research (less severe for broad ETFs like `SPY` or macro proxies).
2. **Unhedged Cross-Currency FX in Mixed Portfolios:** The multi-asset portfolio lab combines local-currency daily returns of `BBCA.JK` (`IDR`) directly with `SPY` (`USD`) without converting `BBCA.JK` through `USDIDR=X`. For a USD-based investor, a 10% IDR depreciation adds currency drag not yet captured.
3. **Constant Basis-Point Slippage:** Transaction friction is modeled as a fixed `slippage_bps` regardless of order size or asset liquidity. Real institutional slippage scales with participation rate (e.g., square-root market impact law $\Delta P \propto \sigma \sqrt{Q / V}$).
4. **Calendar Alignment via Inner Join:** Multi-asset portfolio risk aligns tickers via `dropna(how="any")` (inner join on `trade_date`). Mixing US, IDX, and 24/7 crypto drops weekends and non-overlapping national holidays—so multi-day weekend crypto moves appear inside the next Monday bar rather than as separate observations.
5. **Long-Only, Zero Borrowing / Cash Yield:** Phase 1–3 strategies allocate only between `100% long` and `100% cash` earning `0%` interest (no short-selling, borrow fees, margin, or T-bill yield on idle cash).
6. **HMM In-Sample Fitting (Not Online Filtered):** The Gaussian HMM view runs full-window Baum-Welch EM + Viterbi decoding for *historical regime analysis*. Because it uses backward smoothing ($\beta_t$) over the chosen window, its labels are intentionally **not** fed into the leak-free backtester (doing so would require causal forward-only filtering $\alpha_t$ with rolling refits).
7. **Synchronous Ingestion & Ephemeral Free-Tier Disk:** `POST /api/ingest` runs synchronously (~15–20s for 25 tickers + `dbt run`), and Render's free tier resets its local filesystem on container restart (which `Dockerfile.backend` handles gracefully by re-bootstrapping DuckDB + dbt on boot).

---

## 8. Future Extensions (Beyond v1.0.0)

- **True Risk Parity (ERC) & Black-Litterman:** Replace/augment Inverse-Vol with `CVXPY` convex optimization equalizing Euler risk contributions $\text{RC}_i = \sigma_p / M$, plus Hierarchical Risk Parity (HRP) clustering.
- **FX-Normalized Portfolio Returns:** Convert non-USD instruments (`*.JK`) into USD base returns via `USDIDR=X` stored in `clean_daily_prices`, with a toggle for *Local* vs. *USD-Unhedged* returns.
- **Volatility Forecasting (`GARCH(1,1)` & `HAR-RV`):** Add conditional volatility forecasting and Filtered Historical Simulation VaR alongside static estimators.
- **Causal Regime-Conditioned Backtesting:** Implement rolling forward-only HMM filtering ($\alpha_t$ only, no $\beta_t$) so strategies can dynamically de-risk during detected high-volatility regimes without lookahead bias.
- **Persistent Cloud Storage & Async Workers:** Sync `finpulse.duckdb` to **MotherDuck** or Cloudflare R2/S3, and move `POST /api/ingest` + `dbt run` to an async background worker with progress streaming.

---

## 9. Quick-Reference Glossary

| Term | Plain-English Definition |
| :--- | :--- |
| **ADR** | *Architecture Decision Record* — a short document explaining why a technical choice was made, what was rejected, and when to revisit it. |
| **Annualization** | Scaling daily metrics to a 1-year horizon ($\times N$ for mean return, $\times \sqrt{N}$ for volatility; $N=252$ equities, $365$ crypto). |
| **Basis Point (bps)** | $1/100$ of $1\%$ ($1\text{ bps} = 0.0001$). `10 bps` fee = `0.10%`. |
| **Baum-Welch EM** | Iterative Expectation-Maximization algorithm used to learn the hidden transition and emission parameters of an HMM from unlabeled observations. |
| **CAGR** | *Compound Annual Growth Rate* — the smooth annual rate of return required to grow initial capital to ending equity over calendar time. |
| **Calmar Ratio** | $\text{CAGR} / |\text{Max Drawdown}|$ — return earned per unit of worst historical drawdown. |
| **Cornish-Fisher VaR** | A parametric VaR adjustment that modifies the normal $z$-score using empirical skewness and excess kurtosis to account for fat tails. |
| **CVaR (Expected Shortfall)** | Average loss on the worst $\alpha\%$ of days (strictly beyond VaR). A *coherent* risk measure preferred by Basel III. |
| **Data Contract** | An explicit, automated assertion on schema, nulls, uniqueness, or domain invariants enforced whenever data lands. |
| **dbt (data build tool)** | Framework for writing modular, version-controlled SQL transformations with DAG lineage and automated data tests. |
| **Drawdown** | Percentage drop from the highest prior equity peak to the current equity level ($\le 0$). |
| **Euler Risk Contribution** | Exact decomposition of total portfolio volatility $\sigma_p$ into the additive share contributed by each asset, accounting for correlations. |
| **Excess Kurtosis** | Measure of tail heaviness relative to a normal distribution ($0$ = normal; $>0$ = fat tails / frequent extreme moves). |
| **HMM** | *Hidden Markov Model* — statistical model assuming an observed sequence is generated by an unobserved chain of discrete hidden states (regimes). |
| **Idempotency** | Property that running an operation multiple times produces the exact same end state as running it once. |
| **In-Sample / Out-of-Sample** | Data used to fit/choose parameters (IS) vs. strictly unseen future data used to evaluate whether the strategy genuinely generalizes (OOS). |
| **Inverse-Volatility** | Weighting assets proportional to $1/\sigma_i$ so calmer assets receive larger weights and volatile assets smaller weights. |
| **Log-Sum-Exp (`logsumexp`)** | Numerical trick $\log \sum e^{x_i} = m + \log \sum e^{x_i - m}$ ($m = \max x_i$) that prevents floating-point underflow/overflow when multiplying tiny probabilities. |
| **Lookahead Bias** | Using future information not yet available at decision time when simulating historical trades. |
| **Markov Property** | The probability of tomorrow's regime depends only on today's regime, not the full prior history. |
| **Medallion Architecture** | Three-layer lakehouse pattern: **Bronze** (raw/staged), **Silver** (cleaned/enriched), **Gold** (business-ready marts). |
| **OLAP vs. OLTP** | Analytical (columnar, bulk scans & aggregations, e.g., DuckDB) vs. Transactional (row-oriented, fast single-row reads/writes, e.g., Postgres). |
| **Prefix Invariance** | Mathematical test confirming that modifying or deleting data after time $T$ causes zero change to outputs on $0..T$. |
| **Profit Factor** | Total gross winning P&L divided by absolute total gross losing P&L across closed trades. |
| **Sharpe Ratio** | Annualized excess return divided by annualized total volatility. |
| **Skewness** | Asymmetry of a return distribution (negative skew = heavier left/crash tail; positive skew = heavier right tail). |
| **Slippage** | Difference between the expected execution price and the actual fill price caused by bid-ask spread and market movement. |
| **Sortino Ratio** | Like Sharpe, but divides only by *downside* deviation instead of total volatility. |
| **Student-*t* Distribution** | Bell-shaped probability distribution with heavier tails than the Gaussian normal, parameterized by degrees of freedom $\nu$. |
| **Survivorship Bias** | Distortion caused by analyzing only assets that survived to the present while omitting delisted/failed ones. |
| **VaR (Value-at-Risk)** | Maximum expected loss over a given horizon (1 day) at a chosen confidence level (e.g., 95% or 99%). |
| **Viterbi Algorithm** | Dynamic programming algorithm that finds the single most probable sequence of hidden states in an HMM. |
| **Walk-Forward Efficiency** | Ratio of out-of-sample Sharpe to average in-sample Sharpe; measures how well a strategy resists overfitting decay. |

---

## v2.0 Frontier Upgrade Summary *(2026-12-29)*

`FinPulse OS` v2.0 upgrades the platform from a v1.0.0 research showcase into a fast, daily-use cross-border quantitative workstation while preserving strict zero-API-key boot and causal anti-lookahead guarantees.

### 1. Speed, Numerical Optimization & Bundle Hygiene
- **Vectorized Gaussian HMM (`backend/app/quant/regimes.py`):** Replaced Python-looped forward-backward passes with scalar-specialized $K \in \{2, 3\}$ NumPy EM recursions plus TTL caching (`backend/app/cache.py`). Verified on 10Y `SPY`: `34,356.8 ms -> 600.7 ms` cold (**57.2x**) and **`7.8 ms` cached** (**4,405x**).
- **Analytical SLSQP Gradients (`backend/app/quant/risk.py`):** Supplied exact closed-form gradients for Equal Risk Contribution (ERC), Global Minimum Variance, and Maximum Sharpe tangency solvers plus warm-starting across the 16-point Markowitz Efficient Frontier grid (`1,373.8 ms -> 497.8 ms`, **2.8x**).
- **Payload & Render Discipline:** Downsampled long-horizon curves cleanly (`backtest_btc_max`: `650.1 KB -> 365.7 KB` including OHLC and indicators), added `AbortController` cancellation across every client fetch, and eliminated skeleton-to-data shifts (**cumulative CLS `0.0317`** across all 7 desktop views; **`0.0192`** mobile vs `0.1236` baseline). Production `First Load JS` is **`132 kB`** (`/` `29.6 kB`) including TradingView Lightweight Charts v5.4.0.

### 2. Expanded Institutional Capabilities
- **Causal Overlays & Execution Charting:** TradingView Lightweight Charts v5.4.0 dual-pane canvas (`Equity & DD` with `BaselineSeries` anchored at `0%`, plus `Price & signals` with OHLC candles, SMA/BB overlays, `t+1` fills, and optional causal HMM stress posterior subplot). Supports causal regime gating, 21D volatility targeting, stop-loss / trailing-stop exits, short selling, cash yield (`rf`), external benchmark, and second-strategy comparison.
- **FX-Adjusted Cross-Border Portfolio & Stress Lab:** Business-day forward-filled calendar alignment across US, IDX, and Crypto with `LOCAL / USD / IDR` conversion via `USDIDR=X`, 7 weighting modes (`Inv-Vol`, `ERC Parity`, `HRP`, `Max-Sharpe`, `Min-Vol`, `Equal`, `Custom` + CSV `SYMBOL,WEIGHT` import), historical crisis replays (2020 COVID, 2022 Fed Rate Shock, 2018 Q4, worst 63D), and 5-factor shock sliders.
- **Cross-Sectional Rotation & Grounded Briefs:** Top-K monthly/quarterly rotation engine (`backend/app/quant/rotation.py`) with 200D SMA cash filter and live next-open ranking; deterministic zero-key memo engine (`POST /api/brief/generate`) with optional per-tab BYOK `gemini-2.5-flash` upgrade sent strictly via `X-Gemini-Api-Key` from browser `sessionStorage` (never persisted or logged).
- **Comfort & Verification:** Global `Cmd+K` / `Ctrl+K` palette, plain-English `?` metric explainers, URL `?mode=&symbol=&preset=` deep-linking, non-blocking toasts, optional `NEXT_PUBLIC_RESEARCHOPS_URL` bridge, **`36/36 pytest`**, and **`25/25 dbt test`** passing cleanly.

### 3. Third-Party Attribution
- Interactive financial charts use **TradingView Lightweight Charts** (Apache License 2.0) with the library attribution logo enabled in chart layouts.
