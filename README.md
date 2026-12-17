# FinPulse OS

**Live Market Lakehouse, Leak-Free Quantitative Backtester & Institutional Risk Web Terminal**

`FinPulse OS` is a cross-domain monorepo unifying **Quantitative Finance**, **Modern Data Engineering**, and **Full-Stack Software Engineering** in a single reproducible stack:

```
Yahoo Finance (25 US / IDX / Crypto & Macro Tickers)
   │
   ▼
Python Ingestion + Automated Quality Contracts (pipeline/)
   │  • Split & dividend OHLC adjustment
   │  • Duplicate, null, positive-price, OHLC-envelope, return-jump & freshness audits
   ▼
DuckDB Analytical Lakehouse (data/finpulse.duckdb)
   │  • assets | raw_daily_prices | clean_daily_prices | ingestion_runs | quality_checks
   │  • warehouse/ pre-structured for Phase 2 dbt-duckdb Medallion models
   ▼
Event-Driven Anti-Lookahead Quant Engine + FastAPI (backend/)
   │  • Signal evaluated strictly at bar t close -> filled at bar t+1 open
   │  • Configurable commission & slippage (bps), exact cash/share accounting
   │  • 3 causal strategies: SMA Crossover, Time-Series Momentum, RSI & Bollinger Reversion
   │  • Automated pytest proofs verifying zero lookahead bias under future shocks
   ▼
Next.js Institutional Dark Terminal (frontend/)
   • Multi-asset watchlist (US ETFs/Equities, IDX Blue-Chips, Crypto & Macro)
   • Synchronized Equity Curve & Underwater Drawdown charts
   • Institutional KPI ribbon, sortable Trade Log, Monthly Returns heatmap & Lakehouse Health
```

---

## Market Universe (25 Instruments, Zero API Keys)

| Group | Annualization | Symbols |
| :--- | :---: | :--- |
| **US Equities & ETFs (10)** | 252 d/yr | `SPY`, `QQQ`, `IWM`, `AAPL`, `MSFT`, `NVDA`, `AMZN`, `GOOGL`, `META`, `JPM` |
| **IDX Blue-Chips (8)** | 252 d/yr | `^JKSE`, `BBCA.JK`, `BBRI.JK`, `BMRI.JK`, `TLKM.JK`, `ASII.JK`, `ICBP.JK`, `UNVR.JK` |
| **Crypto & Macro Proxies (7)** | 365 / 252 d/yr | `BTC-USD`, `ETH-USD`, `GLD`, `TLT`, `USO`, `^VIX`, `USDIDR=X` |

---

## Quickstart (Local Development)

### 1. Python Environment & Live Market Ingestion
```bash
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r backend/requirements.txt

# Populate DuckDB lakehouse with 10 years of daily data across all 25 assets
python -m pipeline.ingest --period 10y
```

### 2. Run Backend Tests (Anti-Lookahead Proofs + Quality Contracts + API)
```bash
cd backend
pytest -v
```

### 3. Start FastAPI Backend (`http://127.0.0.1:8000`)
```bash
# From repository root (or with PYTHONPATH=.):
uvicorn app.main:app --app-dir backend --reload --port 8000
```

### 4. Start Next.js Terminal (`http://localhost:3000`)
```bash
cd frontend
npm install
npm run dev
```

---

## Quantitative Integrity Guarantees

- **Strict Next-Bar Open Execution (`t → t+1`):** Signals are evaluated exclusively using bars `0..t` at bar `t` close and executed strictly at bar `t+1` open (`open * (1 ± slippage_bps/10000)` with commission `fee_bps/10000`).
- **Automated Prefix-Invariance Tests (`backend/tests/test_lookahead.py`):** Every strategy is stress-tested by injecting extreme future shocks (`+400%` / `-88%`) strictly after cutoffs `T ∈ {60, 120, 200}` and asserting bit-for-bit identical positions and equity curves across `0..T`.
- **Corporate-Action Adjusted OHLC:** Clean OHLC bars scale `open/high/low/close` uniformly by `adj_close / close` so stock splits (e.g., `NVDA`, `AAPL`, `BBCA.JK`) never generate spurious drawdown or momentum artifacts.
- **Asset-Aware Annualization:** Equities/IDX/Macro annualize at 252 trading days; 24/7 crypto instruments (`BTC-USD`, `ETH-USD`) annualize at 365 days.

---

## Roadmap

- **Phase 1 (Current — Shipped):** Automated 25-asset DuckDB lakehouse with quality contracts, leak-free 3-strategy quant backtester + tear-sheet metrics, FastAPI REST API, Next.js Institutional Dark Terminal, and GitHub Actions CI + scheduled ingestion.
- **Phase 2 (Next):** `dbt-duckdb` Medallion models (`warehouse/`), parametric/historical/Monte Carlo VaR & CVaR, multi-asset portfolio optimizer, and Discord/Slack drift alerting.
- **Phase 3 (Planned):** Walk-forward optimization, Hidden Markov Model (HMM) regime detection, Docker Compose stack, and live public deployment (Vercel + Render/Railway).
