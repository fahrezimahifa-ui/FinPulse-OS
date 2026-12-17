"use client";

import {
  Activity,
  AlertCircle,
  Database,
  GitBranch,
  Layers,
  LineChart as LineChartIcon,
  Menu,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchLakehouseHealth,
  fetchStrategies,
  fetchUniverse,
  runBacktestRequest,
  triggerMarketIngest,
} from "@/lib/api";
import { computePresetStartDate, formatPrice, formatSignedPct } from "@/lib/format";
import type {
  BacktestResult,
  LakehouseHealth,
  StrategyDefinition,
  UniverseAsset,
} from "@/lib/types";
import { BottomAnalyticsTabs } from "./BottomAnalyticsTabs";
import { DbtMartsView } from "./DbtMartsView";
import { KpiRibbon } from "./KpiRibbon";
import { PerformanceCharts } from "./PerformanceCharts";
import { RegimeView } from "./RegimeView";
import { RiskPortfolioView } from "./RiskPortfolioView";
import { type DatePreset, StrategyControlBar } from "./StrategyControlBar";
import { WalkForwardView } from "./WalkForwardView";
import { WatchlistRail } from "./WatchlistRail";

type ResearchMode = "backtest" | "risk" | "walk_forward" | "regimes" | "dbt_marts";

const RESEARCH_MODES: Array<{
  id: ResearchMode;
  label: string;
  icon: typeof LineChartIcon;
}> = [
  { id: "backtest", label: "Backtest", icon: LineChartIcon },
  { id: "risk", label: "Risk & Portfolio", icon: ShieldAlert },
  { id: "walk_forward", label: "Walk-Forward", icon: GitBranch },
  { id: "regimes", label: "HMM Regimes", icon: Layers },
  { id: "dbt_marts", label: "dbt Gold Marts", icon: Database },
];

function defaultParamsFor(strategy?: StrategyDefinition): Record<string, number> {
  if (!strategy) return { fast_window: 20, slow_window: 50 };
  const map: Record<string, number> = {};
  for (const p of strategy.parameters) {
    map[p.key] = p.default;
  }
  return map;
}

export function TerminalWorkspace() {
  const [mode, setMode] = useState<ResearchMode>("backtest");
  const [universe, setUniverse] = useState<UniverseAsset[]>([]);
  const [strategies, setStrategies] = useState<StrategyDefinition[]>([]);
  const [lakehouse, setLakehouse] = useState<LakehouseHealth | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  // Active workbench state
  const [selectedSymbol, setSelectedSymbol] = useState("SPY");
  const [strategyId, setStrategyId] = useState<string>("sma_crossover");
  const [params, setParams] = useState<Record<string, number>>({
    fast_window: 20,
    slow_window: 50,
  });
  const [datePreset, setDatePreset] = useState<DatePreset>("3Y");
  const [initialCapital, setInitialCapital] = useState(100_000);
  const [feeBps, setFeeBps] = useState(10);
  const [slippageBps, setSlippageBps] = useState(5);

  const [result, setResult] = useState<BacktestResult | null>(null);
  const [running, setRunning] = useState(false);
  const [backtestError, setBacktestError] = useState<string | null>(null);

  const [ingesting, setIngesting] = useState(false);
  const [ingestBanner, setIngestBanner] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);

  const initializedRef = useRef(false);

  const selectedAsset = useMemo(
    () => universe.find((a) => a.symbol === selectedSymbol) ?? null,
    [universe, selectedSymbol]
  );

  const executeBacktest = useCallback(
    async (overrides?: {
      symbol?: string;
      strategyId?: string;
      params?: Record<string, number>;
      preset?: DatePreset;
      latestDate?: string | null;
    }) => {
      const sym = overrides?.symbol ?? selectedSymbol;
      const strat = overrides?.strategyId ?? strategyId;
      const p = overrides?.params ?? params;
      const preset = overrides?.preset ?? datePreset;
      const latestDt =
        overrides?.latestDate !== undefined
          ? overrides.latestDate
          : (universe.find((a) => a.symbol === sym)?.latest_date ?? null);

      const startDate = computePresetStartDate(latestDt, preset);

      setRunning(true);
      setBacktestError(null);
      try {
        const res = await runBacktestRequest({
          symbol: sym,
          strategy_id: strat,
          params: p,
          start_date: startDate,
          initial_capital: initialCapital,
          fee_bps: feeBps,
          slippage_bps: slippageBps,
        });
        setResult(res);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to run backtest.";
        setBacktestError(message);
      } finally {
        setRunning(false);
      }
    },
    [selectedSymbol, strategyId, params, datePreset, initialCapital, feeBps, slippageBps, universe]
  );

  const loadBootstrap = useCallback(async () => {
    setBootLoading(true);
    setBootError(null);
    try {
      const [univ, strats, health] = await Promise.all([
        fetchUniverse(),
        fetchStrategies(),
        fetchLakehouseHealth(),
      ]);
      setUniverse(univ);
      setStrategies(strats);
      setLakehouse(health);

      if (!initializedRef.current && univ.length > 0 && strats.length > 0) {
        initializedRef.current = true;
        const initialAsset =
          univ.find((a) => a.symbol === "SPY" && a.bars_count > 0) ??
          univ.find((a) => a.bars_count > 0) ??
          univ[0];
        const initialStrat = strats[0];
        const initParams = defaultParamsFor(initialStrat);
        setSelectedSymbol(initialAsset.symbol);
        setStrategyId(initialStrat.id);
        setParams(initParams);

        if (initialAsset.bars_count > 0) {
          const startDate = computePresetStartDate(initialAsset.latest_date, "3Y");
          setRunning(true);
          try {
            const firstRes = await runBacktestRequest({
              symbol: initialAsset.symbol,
              strategy_id: initialStrat.id,
              params: initParams,
              start_date: startDate,
              initial_capital: 100_000,
              fee_bps: 10,
              slippage_bps: 5,
            });
            setResult(firstRes);
          } catch (err) {
            setBacktestError(err instanceof Error ? err.message : "Initial backtest failed.");
          } finally {
            setRunning(false);
          }
        }
      }
    } catch (err) {
      setBootError(
        err instanceof Error
          ? err.message
          : "Unable to connect to the FinPulse OS FastAPI server on http://127.0.0.1:8000."
      );
    } finally {
      setBootLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (!mobileRailOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileRailOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileRailOpen]);

  function handleModeChange(nextMode: ResearchMode) {
    setMode(nextMode);
    if (
      nextMode === "backtest" &&
      selectedSymbol &&
      (result?.symbol !== selectedSymbol || result?.strategy_id !== strategyId)
    ) {
      const asset = universe.find((a) => a.symbol === selectedSymbol);
      void executeBacktest({
        symbol: selectedSymbol,
        strategyId,
        latestDate: asset?.latest_date ?? null,
      });
    }
  }

  function handleSelectSymbol(sym: string) {
    setSelectedSymbol(sym);
    setMobileRailOpen(false);
    const asset = universe.find((a) => a.symbol === sym);
    if (mode === "backtest") {
      void executeBacktest({ symbol: sym, latestDate: asset?.latest_date ?? null });
    }
  }

  function handleJumpToSymbolFromMarts(sym: string) {
    setSelectedSymbol(sym);
    setMode("backtest");
    const asset = universe.find((a) => a.symbol === sym);
    void executeBacktest({ symbol: sym, latestDate: asset?.latest_date ?? null });
  }

  function handleStrategyChange(nextId: string) {
    const def = strategies.find((s) => s.id === nextId);
    const nextParams = defaultParamsFor(def);
    setStrategyId(nextId);
    setParams(nextParams);
    if (mode === "backtest") {
      void executeBacktest({ strategyId: nextId, params: nextParams });
    }
  }

  function handleDatePresetChange(preset: DatePreset) {
    setDatePreset(preset);
    void executeBacktest({ preset });
  }

  async function handleRefreshMarketData() {
    setIngesting(true);
    setIngestBanner(null);
    try {
      const summary = await triggerMarketIngest("10y");
      const dbtSuffix = summary.dbt_refreshed ? " · dbt Gold marts rebuilt" : "";
      setIngestBanner(
        `Synced ${summary.tickers_succeeded}/${summary.tickers_requested} tickers (${summary.rows_upserted.toLocaleString()} clean bars)${dbtSuffix}`
      );
      const [univ, health] = await Promise.all([fetchUniverse(), fetchLakehouseHealth()]);
      setUniverse(univ);
      setLakehouse(health);
      setRefreshKey((k) => k + 1);
      const asset = univ.find((a) => a.symbol === selectedSymbol);
      if (mode === "backtest") {
        await executeBacktest({ latestDate: asset?.latest_date ?? null });
      }
    } catch (err) {
      setBacktestError(
        err instanceof Error ? err.message : "Market ingestion failed. Check internet connection."
      );
    } finally {
      setIngesting(false);
    }
  }

  const chg1d = selectedAsset?.change_1d_pct ?? null;

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-canvas text-foreground">
      {/* Top Command Bar */}
      <header className="sticky top-0 z-30 flex h-13 items-center justify-between gap-3 border-b border-border-subtle bg-surface/95 px-3.5 backdrop-blur">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileRailOpen(true)}
            aria-label="Open market watchlist"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle bg-elevated text-foreground lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/15 text-accent ring-1 ring-accent/35">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-foreground">
              FinPulse OS
            </span>
          </div>

          <span className="hidden h-4 w-px bg-border-subtle sm:inline-block" aria-hidden="true" />

          {selectedAsset ? (
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="font-mono text-xs font-semibold text-accent">
                {selectedAsset.symbol}
              </span>
              <span className="hidden max-w-[200px] truncate text-xs text-secondary md:inline">
                {selectedAsset.name}
              </span>
              <span className="font-mono text-xs font-medium text-foreground tabular-nums">
                {formatPrice(selectedAsset.latest_close, selectedAsset.currency)}
              </span>
              <span
                className={`hidden font-mono text-xs tabular-nums sm:inline ${
                  chg1d === null
                    ? "text-muted"
                    : chg1d >= 0
                      ? "text-gain"
                      : "text-loss"
                }`}
              >
                {formatSignedPct(chg1d)}
              </span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2.5">
          {lakehouse ? (
            <div className="hidden items-center gap-1.5 rounded-md border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] text-secondary md:flex">
              <ShieldCheck className="h-3.5 w-3.5 text-gain" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                DuckDB · {lakehouse.tables.clean_daily_prices.toLocaleString()} bars
              </span>
              <span className="text-muted">({lakehouse.tables.latest_date ?? "empty"})</span>
            </div>
          ) : null}

          <button
            type="button"
            onClick={handleRefreshMarketData}
            disabled={ingesting}
            aria-busy={ingesting}
            aria-label={ingesting ? "Syncing market data" : "Refresh market data"}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-elevated px-2.5 text-xs font-medium text-foreground transition-colors hover:border-accent disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${ingesting ? "animate-spin text-accent" : "text-secondary"}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{ingesting ? "Syncing…" : "Refresh data"}</span>
          </button>
        </div>
      </header>

      {/* Main Split Shell */}
      <div className="grid flex-1 grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* Desktop Left Watchlist Rail */}
        <div className="hidden h-[calc(100vh-52px)] lg:sticky lg:top-13 lg:block">
          <WatchlistRail
            assets={universe}
            selectedSymbol={selectedSymbol}
            onSelect={handleSelectSymbol}
            loading={bootLoading}
          />
        </div>

        {/* Mobile Watchlist Drawer */}
        {mobileRailOpen ? (
          <div
            className="fixed inset-0 z-50 flex lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Market watchlist"
          >
            <div
              className="fixed inset-0 bg-black/70 backdrop-blur-xs"
              onClick={() => setMobileRailOpen(false)}
            />
            <div className="relative z-10 flex h-full w-[300px] max-w-[85vw] flex-col bg-surface shadow-2xl">
              <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2.5">
                <span className="text-xs font-semibold text-foreground">Market universe</span>
                <button
                  type="button"
                  onClick={() => setMobileRailOpen(false)}
                  aria-label="Close watchlist"
                  className="rounded p-1 text-secondary hover:bg-elevated hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-hidden">
                <WatchlistRail
                  assets={universe}
                  selectedSymbol={selectedSymbol}
                  onSelect={handleSelectSymbol}
                  loading={bootLoading}
                />
              </div>
            </div>
          </div>
        ) : null}

        {/* Main Research Canvas */}
        <main className="min-w-0 space-y-3.5 p-3.5 lg:p-4">
          {/* Mode Navigation Bar */}
          <nav
            aria-label="Research modules"
            className="flex items-center gap-1 overflow-x-auto border-b border-border-subtle pb-2.5"
          >
            {RESEARCH_MODES.map((m) => {
              const Icon = m.icon;
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleModeChange(m.id)}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-elevated text-accent ring-1 ring-accent/45"
                      : "text-secondary hover:bg-surface hover:text-foreground"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </nav>

          {ingestBanner ? (
            <div className="flex items-center justify-between rounded-md border border-gain/35 bg-gain/10 px-3 py-2 text-xs text-gain">
              <span>{ingestBanner}</span>
              <button
                type="button"
                onClick={() => setIngestBanner(null)}
                aria-label="Dismiss notification"
                className="text-gain/80 hover:text-gain"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          {bootError ? (
            <div
              role="alert"
              className="surface-panel flex flex-wrap items-center justify-between gap-3 rounded-lg border-loss/40 p-4"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-loss" />
                <div>
                  <p className="text-xs font-semibold text-foreground">Backend connection failed</p>
                  <p className="mt-0.5 text-xs text-secondary">{bootError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadBootstrap()}
                className="rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-canvas hover:opacity-90"
              >
                Retry connection
              </button>
            </div>
          ) : null}

          {/* Mode 1: Backtest Workbench */}
          {mode === "backtest" ? (
            <>
              <StrategyControlBar
                strategies={strategies}
                selectedStrategyId={strategyId}
                onStrategyChange={handleStrategyChange}
                params={params}
                onParamChange={(key, value) => setParams((prev) => ({ ...prev, [key]: value }))}
                datePreset={datePreset}
                onDatePresetChange={handleDatePresetChange}
                currency={selectedAsset?.currency ?? "USD"}
                initialCapital={initialCapital}
                onInitialCapitalChange={setInitialCapital}
                feeBps={feeBps}
                onFeeBpsChange={setFeeBps}
                slippageBps={slippageBps}
                onSlippageBpsChange={setSlippageBps}
                onRun={() => void executeBacktest()}
                running={running}
              />

              {backtestError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-loss/40 bg-loss/10 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2 text-foreground">
                    <AlertCircle className="h-4 w-4 shrink-0 text-loss" />
                    <span>{backtestError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void executeBacktest()}
                    className="rounded border border-loss/50 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-loss/20"
                  >
                    Retry
                  </button>
                </div>
              ) : null}

              <KpiRibbon
                metrics={result?.metrics ?? null}
                currency={result?.currency ?? selectedAsset?.currency ?? "USD"}
                loading={running || bootLoading}
              />

              <PerformanceCharts result={result} loading={running || bootLoading} />

              <BottomAnalyticsTabs result={result} lakehouse={lakehouse} />
            </>
          ) : null}

          {/* Mode 2: Risk & Portfolio (Phase 2) */}
          {mode === "risk" ? (
            <RiskPortfolioView
              selectedSymbol={selectedSymbol}
              selectedAsset={selectedAsset}
              universe={universe}
              datePreset={datePreset}
            />
          ) : null}

          {/* Mode 3: Walk-Forward Optimization (Phase 3) */}
          {mode === "walk_forward" ? (
            <WalkForwardView
              selectedSymbol={selectedSymbol}
              selectedAsset={selectedAsset}
              strategies={strategies}
              strategyId={strategyId}
              onStrategyChange={handleStrategyChange}
              feeBps={feeBps}
              slippageBps={slippageBps}
              initialCapital={initialCapital}
            />
          ) : null}

          {/* Mode 4: Gaussian HMM Market Regimes (Phase 3) */}
          {mode === "regimes" ? (
            <RegimeView selectedSymbol={selectedSymbol} selectedAsset={selectedAsset} />
          ) : null}

          {/* Mode 5: dbt Gold Medallion Marts (Phase 2) */}
          {mode === "dbt_marts" ? (
            <DbtMartsView onJumpToSymbol={handleJumpToSymbolFromMarts} refreshKey={refreshKey} />
          ) : null}
        </main>
      </div>
    </div>
  );
}
