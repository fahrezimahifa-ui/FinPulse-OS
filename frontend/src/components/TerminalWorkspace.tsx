"use client";

import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Database,
  Flame,
  GitBranch,
  Layers,
  LineChart as LineChartIcon,
  Menu,
  RefreshCw,
  Repeat2,
  Search,
  Settings2,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addTickerToUniverse,
  fetchLakehouseHealth,
  fetchStrategies,
  fetchUniverse,
  fetchWatchlists,
  isAbortError,
  removeCustomTicker,
  runBacktestRequest,
  triggerMarketIngest,
  upsertWatchlist,
} from "@/lib/api";
import { computePresetStartDate, formatPrice, formatSignedPct } from "@/lib/format";
import type {
  BacktestResult,
  LakehouseHealth,
  StrategyDefinition,
  UniverseAsset,
  WatchlistRecord,
} from "@/lib/types";
import { BottomAnalyticsTabs } from "./BottomAnalyticsTabs";
import { CommandPalette } from "./CommandPalette";
import { KpiRibbon } from "./KpiRibbon";
import { useSlidingNavIndicator } from "./MotionPrimitives";
import { type BriefRequestPayload, ResearchBriefDrawer } from "./ResearchBriefDrawer";
import { SettingsDrawer } from "./SettingsDrawer";
import { type DatePreset, type OverlayConfig, StrategyControlBar } from "./StrategyControlBar";
import { ToastHost, type ToastItem } from "./ToastHost";
import { WatchlistRail } from "./WatchlistRail";

function ChartLoadingSkeleton() {
  return (
    <section className="surface-panel min-h-[540px] p-6" aria-busy="true">
      <div className="skeleton h-5 w-56 rounded-[6px]" />
      <div className="skeleton mt-1.5 h-4 w-72 rounded-[4px]" />
      <div className="skeleton mt-4 h-[20px] w-64 rounded-[4px]" />
      <div className="skeleton mt-2 h-[416px] rounded-[10px]" />
    </section>
  );
}

function ModeLoadingSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="skeleton h-[140px]" />
      <div className="skeleton h-[340px]" />
    </div>
  );
}

const loadPerfCharts = () => import("./PerformanceCharts").then((m) => m.PerformanceCharts);
const loadRiskView = () => import("./RiskPortfolioView").then((m) => m.RiskPortfolioView);
const loadStressView = () => import("./StressLabView").then((m) => m.StressLabView);
const loadRotationView = () => import("./RotationView").then((m) => m.RotationView);
const loadWfoView = () => import("./WalkForwardView").then((m) => m.WalkForwardView);
const loadRegimeView = () => import("./RegimeView").then((m) => m.RegimeView);
const loadDbtView = () => import("./DbtMartsView").then((m) => m.DbtMartsView);

const PerformanceCharts = dynamic(loadPerfCharts, { ssr: false, loading: ChartLoadingSkeleton });
const RiskPortfolioView = dynamic(loadRiskView, { loading: ModeLoadingSkeleton });
const StressLabView = dynamic(loadStressView, { loading: ModeLoadingSkeleton });
const RotationView = dynamic(loadRotationView, { ssr: false, loading: ModeLoadingSkeleton });
const WalkForwardView = dynamic(loadWfoView, { loading: ModeLoadingSkeleton });
const RegimeView = dynamic(loadRegimeView, { loading: ModeLoadingSkeleton });
const DbtMartsView = dynamic(loadDbtView, { loading: ModeLoadingSkeleton });

type ResearchMode =
  | "backtest"
  | "walk_forward"
  | "regimes"
  | "risk"
  | "stress"
  | "rotation"
  | "dbt_marts";

interface ModeNavItem {
  id: ResearchMode;
  label: string;
  section: string;
  icon: typeof LineChartIcon;
}

const BACKTEST_ITEM: ModeNavItem = {
  id: "backtest",
  label: "Backtest",
  section: "Workbench",
  icon: LineChartIcon,
};

const NAV_GROUPS: Array<{
  id: "research" | "portfolio" | "lakehouse";
  title: string;
  items: ModeNavItem[];
}> = [
  {
    id: "research",
    title: "Research",
    items: [
      { id: "walk_forward", label: "Walk-forward", section: "Research", icon: GitBranch },
      { id: "regimes", label: "HMM regimes", section: "Research", icon: Layers },
    ],
  },
  {
    id: "portfolio",
    title: "Portfolio",
    items: [
      { id: "risk", label: "Risk & optimizer", section: "Portfolio", icon: ShieldAlert },
      { id: "stress", label: "Stress lab", section: "Portfolio", icon: Flame },
      { id: "rotation", label: "Asset rotation", section: "Portfolio", icon: Repeat2 },
    ],
  },
  {
    id: "lakehouse",
    title: "Lakehouse",
    items: [{ id: "dbt_marts", label: "dbt Gold marts", section: "Lakehouse", icon: Database }],
  },
];

const ALL_MODES: ModeNavItem[] = [BACKTEST_ITEM, ...NAV_GROUPS.flatMap((g) => g.items)];
const VALID_MODE_IDS = new Set<string>(ALL_MODES.map((m) => m.id));
const VALID_PRESETS = new Set<string>(["1Y", "3Y", "5Y", "MAX"]);
const ONBOARD_KEY = "finpulse_onboarded_v2";
const RESEARCHOPS_URL = (process.env.NEXT_PUBLIC_RESEARCHOPS_URL ?? "").trim();

const DEFAULT_OVERLAYS: OverlayConfig = {
  regimeGateEnabled: false,
  regimeStressThreshold: 0.6,
  regimeDefensiveWeight: 0.0,
  volTargetPct: "",
  stopLossPct: "",
  trailingStopPct: "",
  riskFreeRatePct: "0",
  allowShort: false,
  benchmarkSymbol: "SAME",
  compareStrategyId: "NONE",
};

function BrandMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <rect width="24" height="24" rx="7" fill="#1E448A" />
      <path
        d="M5.5 14.5L9.25 10.5L12.75 13.5L18.5 7.5"
        stroke="#F4F6FA"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="18.5" cy="7.5" r="1.75" fill="#38BDF8" />
    </svg>
  );
}

function defaultParamsFor(strategy?: StrategyDefinition): Record<string, number> {
  if (!strategy) return { fast_window: 20, slow_window: 50 };
  const map: Record<string, number> = {};
  for (const p of strategy.parameters) {
    map[p.key] = p.default;
  }
  return map;
}

function parseOptionalPositive(val: string): number | null {
  const n = parseFloat(val);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function TerminalWorkspace() {
  const [mode, setMode] = useState<ResearchMode>("backtest");
  const [universe, setUniverse] = useState<UniverseAsset[]>([]);
  const [watchlists, setWatchlists] = useState<WatchlistRecord[]>([]);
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
  const [overlays, setOverlays] = useState<OverlayConfig>(DEFAULT_OVERLAYS);

  const [result, setResult] = useState<BacktestResult | null>(null);
  const [running, setRunning] = useState(false);
  const [backtestError, setBacktestError] = useState<string | null>(null);

  const [ingesting, setIngesting] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<"research" | "portfolio" | "lakehouse", boolean>>({
    research: true,
    portfolio: true,
    lakehouse: true,
  });
  const desktopNavRef = useRef<HTMLElement | null>(null);
  const navIndicator = useSlidingNavIndicator(
    desktopNavRef,
    `${mode}-${collapsed}-${openGroups.research}-${openGroups.portfolio}-${openGroups.lakehouse}`
  );

  // Grounded Research Brief Drawer
  const [briefPayload, setBriefPayload] = useState<BriefRequestPayload | null>(null);

  const initializedRef = useRef(false);
  const urlHydratedRef = useRef(false);
  const backtestAbortRef = useRef<AbortController | null>(null);

  const pushToast = useCallback((tone: ToastItem["tone"], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const selectedAsset = useMemo(
    () => universe.find((a) => a.symbol === selectedSymbol) ?? null,
    [universe, selectedSymbol]
  );

  const isBacktestDirty = useMemo(() => {
    if (!result) return false;
    if (result.initial_capital !== initialCapital) return true;
    if (result.fee_bps !== feeBps || result.slippage_bps !== slippageBps) return true;
    for (const [k, v] of Object.entries(params)) {
      if (result.params[k] !== v) return true;
    }
    if (result.overlays) {
      if (result.overlays.regime_gate_enabled !== overlays.regimeGateEnabled) return true;
      if (result.overlays.allow_short !== overlays.allowShort) return true;
      if ((result.overlays.vol_target_pct ?? null) !== parseOptionalPositive(overlays.volTargetPct)) return true;
      if ((result.overlays.stop_loss_pct ?? null) !== parseOptionalPositive(overlays.stopLossPct)) return true;
      if ((result.overlays.trailing_stop_pct ?? null) !== parseOptionalPositive(overlays.trailingStopPct)) return true;
    }
    return false;
  }, [result, initialCapital, feeBps, slippageBps, params, overlays]);

  const activeNav = ALL_MODES.find((m) => m.id === mode) ?? BACKTEST_ITEM;

  const executeBacktest = useCallback(
    async (overrides?: {
      symbol?: string;
      strategyId?: string;
      params?: Record<string, number>;
      preset?: DatePreset;
      latestDate?: string | null;
      overlays?: OverlayConfig;
    }) => {
      const sym = overrides?.symbol ?? selectedSymbol;
      const strat = overrides?.strategyId ?? strategyId;
      const p = overrides?.params ?? params;
      const preset = overrides?.preset ?? datePreset;
      const ov = overrides?.overlays ?? overlays;
      const latestDt =
        overrides?.latestDate !== undefined
          ? overrides.latestDate
          : (universe.find((a) => a.symbol === sym)?.latest_date ?? null);

      const startDate = computePresetStartDate(latestDt, preset);

      backtestAbortRef.current?.abort();
      const controller = new AbortController();
      backtestAbortRef.current = controller;

      setRunning(true);
      setBacktestError(null);
      try {
        const res = await runBacktestRequest(
          {
            symbol: sym,
            strategy_id: strat,
            params: p,
            start_date: startDate,
            initial_capital: initialCapital,
            fee_bps: feeBps,
            slippage_bps: slippageBps,
            risk_free_rate_pct: Math.max(0, parseFloat(ov.riskFreeRatePct) || 0),
            regime_gate_enabled: ov.regimeGateEnabled,
            regime_stress_threshold: ov.regimeStressThreshold,
            regime_defensive_weight: ov.regimeDefensiveWeight,
            vol_target_pct: parseOptionalPositive(ov.volTargetPct),
            stop_loss_pct: parseOptionalPositive(ov.stopLossPct),
            trailing_stop_pct: parseOptionalPositive(ov.trailingStopPct),
            allow_short: ov.allowShort,
            benchmark_symbol: ov.benchmarkSymbol !== "SAME" ? ov.benchmarkSymbol : null,
            compare_strategy_id: ov.compareStrategyId !== "NONE" ? ov.compareStrategyId : null,
          },
          controller.signal
        );
        setResult(res);
      } catch (err) {
        if (isAbortError(err)) return;
        const message = err instanceof Error ? err.message : "Failed to run backtest.";
        setBacktestError(message);
      } finally {
        if (!controller.signal.aborted) setRunning(false);
      }
    },
    [selectedSymbol, strategyId, params, datePreset, overlays, initialCapital, feeBps, slippageBps, universe]
  );

  const loadBootstrap = useCallback(async () => {
    setBootLoading(true);
    setBootError(null);
    try {
      const [univ, strats, health, wls] = await Promise.all([
        fetchUniverse(),
        fetchStrategies(),
        fetchLakehouseHealth(),
        fetchWatchlists().catch(() => [] as WatchlistRecord[]),
      ]);
      setUniverse(univ);
      setStrategies(strats);
      setLakehouse(health);
      setWatchlists(wls);

      if (!initializedRef.current && univ.length > 0 && strats.length > 0) {
        initializedRef.current = true;
        // Hydrate ?mode=&symbol=&preset= deep-link parameters safely
        const qs = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
        const qsMode = qs?.get("mode") ?? "";
        const qsSymbol = (qs?.get("symbol") ?? qs?.get("ticker") ?? "").toUpperCase();
        const qsPreset = (qs?.get("preset") ?? "").toUpperCase();

        const resolvedMode: ResearchMode = VALID_MODE_IDS.has(qsMode)
          ? (qsMode as ResearchMode)
          : "backtest";
        const resolvedPreset: DatePreset = VALID_PRESETS.has(qsPreset)
          ? (qsPreset as DatePreset)
          : "3Y";
        const initialAsset =
          (qsSymbol ? univ.find((a) => a.symbol.toUpperCase() === qsSymbol && a.bars_count > 0) : null) ??
          univ.find((a) => a.symbol === "SPY" && a.bars_count > 0) ??
          univ.find((a) => a.bars_count > 0) ??
          univ[0];
        const initialStrat = strats[0];
        const initParams = defaultParamsFor(initialStrat);
        setMode(resolvedMode);
        setDatePreset(resolvedPreset);
        setSelectedSymbol(initialAsset.symbol);
        setStrategyId(initialStrat.id);
        setParams(initParams);
        urlHydratedRef.current = true;

        if (initialAsset.bars_count > 0 && resolvedMode === "backtest") {
          const startDate = computePresetStartDate(initialAsset.latest_date, resolvedPreset);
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
            if (!isAbortError(err)) {
              setBacktestError(err instanceof Error ? err.message : "Initial backtest failed.");
            }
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
    return () => backtestAbortRef.current?.abort();
  }, [loadBootstrap]);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setShowOnboarding(false);
        try {
          window.localStorage.setItem(ONBOARD_KEY, "1");
        } catch {
          // ignore
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Show gentle zero-CLS floating orientation tip once on first visit
  useEffect(() => {
    try {
      if (!window.localStorage.getItem(ONBOARD_KEY)) {
        setShowOnboarding(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Keep ?mode=&symbol=&preset= synced for bookmarkable deep links
  useEffect(() => {
    if (!urlHydratedRef.current || typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("mode", mode);
    url.searchParams.set("symbol", selectedSymbol);
    url.searchParams.set("preset", datePreset);
    window.history.replaceState(null, "", url.pathname + url.search);
  }, [mode, selectedSymbol, datePreset]);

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
    setMobileRailOpen(false);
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
    try {
      const summary = await triggerMarketIngest("10y");
      const dbtSuffix = summary.dbt_refreshed ? " and dbt Gold marts rebuilt" : "";
      pushToast(
        "success",
        `Synced ${summary.tickers_succeeded}/${summary.tickers_requested} tickers (${summary.rows_upserted.toLocaleString()} clean bars)${dbtSuffix}.`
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
      const msg = err instanceof Error ? err.message : "Market ingestion failed. Check internet connection.";
      setBacktestError(msg);
      pushToast("error", msg);
    } finally {
      setIngesting(false);
    }
  }

  async function handleAddTicker(symbol: string) {
    const res = await addTickerToUniverse(symbol, "10y");
    const [univ, health] = await Promise.all([fetchUniverse(), fetchLakehouseHealth()]);
    setUniverse(univ);
    setLakehouse(health);
    setRefreshKey((k) => k + 1);
    const addedSym = res.asset?.symbol ?? symbol.toUpperCase();
    setSelectedSymbol(addedSym);
    pushToast(
      "success",
      `Added ${addedSym} (${res.ingest.rows_upserted.toLocaleString()} clean bars${
        res.ingest.dbt_refreshed ? ", dbt Gold marts updated" : ""
      }).`
    );
    if (mode === "backtest") {
      await executeBacktest({
        symbol: addedSym,
        latestDate: res.asset?.latest_date ?? null,
      });
    }
  }

  async function handleRemoveCustomTicker(symbol: string) {
    await removeCustomTicker(symbol);
    const [univ, health, wls] = await Promise.all([
      fetchUniverse(),
      fetchLakehouseHealth(),
      fetchWatchlists().catch(() => watchlists),
    ]);
    setUniverse(univ);
    setLakehouse(health);
    setWatchlists(wls);
    setRefreshKey((k) => k + 1);
    pushToast("info", `Removed custom ticker ${symbol}.`);
    if (selectedSymbol === symbol) {
      const fallback = univ.find((a) => a.symbol === "SPY") ?? univ[0];
      if (fallback) {
        setSelectedSymbol(fallback.symbol);
        if (mode === "backtest") {
          void executeBacktest({ symbol: fallback.symbol, latestDate: fallback.latest_date });
        }
      }
    }
  }

  async function handleToggleStar(symbol: string) {
    const primary = watchlists[0] ?? {
      id: "core-cross-border",
      name: "Core Cross-Border",
      symbols: ["SPY"],
      updated_at: new Date().toISOString(),
    };
    const exists = primary.symbols.includes(symbol);
    const nextSymbols = exists
      ? primary.symbols.filter((s) => s !== symbol)
      : [...primary.symbols, symbol];
    if (nextSymbols.length === 0) return;

    const updated = await upsertWatchlist({
      id: primary.id,
      name: primary.name,
      symbols: nextSymbols,
    });
    setWatchlists((prev) =>
      prev.length === 0 ? [updated] : prev.map((w, idx) => (idx === 0 ? updated : w))
    );
    pushToast("info", exists ? `Removed ${symbol} from Watchlist.` : `Starred ${symbol} in Watchlist.`);
  }

  function handleResetWorkspace() {
    const spy = universe.find((a) => a.symbol === "SPY") ?? universe[0];
    const strat = strategies[0];
    const p = defaultParamsFor(strat);
    setMode("backtest");
    setDatePreset("3Y");
    setInitialCapital(100_000);
    setFeeBps(10);
    setSlippageBps(5);
    setOverlays(DEFAULT_OVERLAYS);
    if (strat) {
      setStrategyId(strat.id);
      setParams(p);
    }
    if (spy) {
      setSelectedSymbol(spy.symbol);
      void executeBacktest({
        symbol: spy.symbol,
        strategyId: strat?.id ?? "sma_crossover",
        params: p,
        preset: "3Y",
        overlays: DEFAULT_OVERLAYS,
        latestDate: spy.latest_date,
      });
    }
    pushToast("info", "Workspace reset to SPY 3Y SMA Crossover defaults.");
  }

  function dismissOnboarding() {
    setShowOnboarding(false);
    try {
      window.localStorage.setItem(ONBOARD_KEY, "1");
    } catch {
      // ignore
    }
  }

  const chg1d = selectedAsset?.change_1d_pct ?? null;

  const preloadMode = useCallback((nextMode: ResearchMode) => {
    if (nextMode === "risk") void loadRiskView();
    else if (nextMode === "stress") void loadStressView();
    else if (nextMode === "rotation") void loadRotationView();
    else if (nextMode === "walk_forward") void loadWfoView();
    else if (nextMode === "regimes") void loadRegimeView();
    else if (nextMode === "dbt_marts") void loadDbtView();
  }, []);

  const renderNavItem = (item: ModeNavItem, isMobile: boolean, isTreeChild = false) => {
    const Icon = item.icon;
    const isActive = mode === item.id;
    const isCompact = collapsed && !isMobile;

    return (
      <button
        key={item.id}
        type="button"
        data-mode={item.id}
        data-nav-active={!isMobile && isActive ? "true" : undefined}
        title={isCompact ? item.label : undefined}
        onMouseEnter={() => preloadMode(item.id)}
        onFocus={() => preloadMode(item.id)}
        onClick={() => handleModeChange(item.id)}
        aria-current={isActive ? "page" : undefined}
        className={`tap-press group relative z-10 flex w-full items-center rounded-[8px] text-[13px] cursor-pointer ${
          isMobile ? "min-h-[42px]" : "h-8.5"
        } ${
          isCompact
            ? "justify-center px-0"
            : isTreeChild
            ? "gap-2.5 pl-3 pr-2.5"
            : "gap-2.5 px-2.5"
        } ${
          isActive
            ? isMobile
              ? "bg-elevated text-foreground font-medium ring-1 ring-white/[0.08]"
              : "text-foreground font-medium"
            : "text-secondary font-normal hover:bg-white/[0.04] hover:text-foreground"
        }`}
      >
        <Icon
          className={`h-4 w-4 shrink-0 ${
            isActive ? "text-accent" : "text-muted group-hover:text-foreground"
          }`}
          strokeWidth={1.7}
        />
        {!isCompact && <span className="truncate">{item.label}</span>}
      </button>
    );
  };

  const renderSidebar = (isMobile = false) => {
    const isCompact = collapsed && !isMobile;
    return (
      <div className="flex h-full flex-col bg-[var(--bg-sidebar)]">
        <div
          className={`flex h-14 shrink-0 items-center ${
            isCompact ? "justify-center px-2" : "justify-between px-4"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark />
            {!isCompact && (
              <span className="truncate text-[14.5px] font-semibold tracking-[-0.02em] text-foreground">
                FinPulse OS
              </span>
            )}
          </div>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileRailOpen(false)}
              aria-label="Close navigation menu"
              className="flex h-10 w-10 items-center justify-center rounded-[8px] text-secondary hover:bg-white/[0.06] hover:text-foreground cursor-pointer"
            >
              <X className="h-4.5 w-4.5" strokeWidth={1.75} />
            </button>
          ) : (
            !isCompact && (
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                aria-label="Collapse sidebar"
                className="tap-press flex h-7 w-7 items-center justify-center rounded-[7px] border border-border-subtle bg-surface text-muted hover:text-foreground cursor-pointer"
              >
                <ChevronsLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )
          )}
        </div>

        {isCompact && !isMobile && (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
              className="tap-press flex h-7 w-7 items-center justify-center rounded-[7px] border border-border-subtle bg-surface text-muted hover:text-foreground cursor-pointer"
            >
              <ChevronsRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        )}

        <nav
          ref={!isMobile ? desktopNavRef : undefined}
          aria-label="Research modules"
          className={`relative flex shrink-0 flex-col border-b border-border-subtle ${
            isCompact ? "px-2.5 pb-3 pt-1 gap-2" : "px-3 pb-3 pt-1 gap-2.5"
          }`}
        >
          {!isMobile && navIndicator.height > 0 && (
            <span
              aria-hidden="true"
              data-ready={navIndicator.ready ? "true" : "false"}
              className="nav-indicator pointer-events-none absolute top-0 left-0 z-0 rounded-[8px] bg-elevated ring-1 ring-white/[0.08]"
              style={{
                width: `${navIndicator.width}px`,
                height: `${navIndicator.height}px`,
                transform: `translate3d(${navIndicator.left}px, ${navIndicator.top}px, 0)`,
              }}
            />
          )}
          <div>{renderNavItem(BACKTEST_ITEM, isMobile, false)}</div>

          {NAV_GROUPS.map((group) => {
            const isOpen = openGroups[group.id];
            if (isCompact) {
              return (
                <div key={group.id} className="space-y-1 border-t border-border-subtle pt-2">
                  {group.items.map((item) => renderNavItem(item, isMobile, false))}
                </div>
              );
            }
            return (
              <div key={group.id} className="space-y-1">
                <button
                  type="button"
                  onClick={() =>
                    setOpenGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
                  }
                  aria-expanded={isOpen}
                  className="tap-press flex w-full items-center gap-1.5 rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-medium text-muted hover:text-foreground cursor-pointer"
                >
                  <span>{group.title}</span>
                  <ChevronDown
                    className={`chevron-rot h-3 w-3 opacity-75 ${isOpen ? "rotate-0" : "-rotate-90"}`}
                    strokeWidth={1.8}
                  />
                </button>
                <div className="collapse-grid" data-open={isOpen ? "true" : "false"}>
                  <div className="collapse-inner">
                    <div className="ml-3.5 border-l border-white/[0.08] py-0.5 pl-2 space-y-0.5">
                      {group.items.map((item) => renderNavItem(item, isMobile, true))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </nav>

        {!isCompact ? (
          <WatchlistRail
            assets={universe}
            watchlists={watchlists}
            selectedSymbol={selectedSymbol}
            onSelect={handleSelectSymbol}
            onAddTicker={handleAddTicker}
            onRemoveCustomTicker={handleRemoveCustomTicker}
            onToggleStar={handleToggleStar}
            loading={bootLoading}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-end pb-4">
            <span
              title={selectedSymbol}
              className="rounded-[6px] bg-elevated px-1.5 py-1 font-mono text-[10px] font-medium text-accent"
            >
              {selectedSymbol.slice(0, 4)}
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-canvas text-foreground">
      <div
        className={`sidebar-rail hidden shrink-0 self-stretch border-r border-border-subtle bg-[var(--bg-sidebar)] lg:block ${
          collapsed ? "w-[68px]" : "w-[256px]"
        }`}
      >
        <aside className="sticky top-0 flex h-[100dvh] flex-col overflow-hidden">
          {renderSidebar(false)}
        </aside>
      </div>

      {mobileRailOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation and market watchlist"
        >
          <div
            className="backdrop-enter fixed inset-0 bg-black/70 backdrop-blur-[2px]"
            onClick={() => setMobileRailOpen(false)}
            aria-hidden="true"
          />
          <aside className="drawer-enter relative z-10 flex h-full w-[288px] max-w-[85vw] flex-col border-r border-border-subtle shadow-2xl">
            {renderSidebar(true)}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border-subtle bg-canvas/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileRailOpen(true)}
              aria-label="Open navigation menu"
              className="tap-press flex h-11 w-11 -ml-2 shrink-0 items-center justify-center rounded-[8px] text-secondary hover:bg-surface hover:text-foreground lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" strokeWidth={1.7} />
            </button>

            <nav key={mode} aria-label="Breadcrumb" className="value-swap flex min-w-0 items-center gap-1.5 text-[13px]">
              <span className="hidden text-muted lg:inline">{activeNav.section}</span>
              <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted/70 lg:inline" strokeWidth={1.7} />
              <h1 className="truncate font-medium tracking-[-0.01em] text-foreground">
                {activeNav.label}
              </h1>
            </nav>

            {selectedAsset ? (
              <>
                <span className="hidden h-3.5 w-px bg-border-strong sm:inline-block" aria-hidden="true" />
                <div key={selectedAsset.symbol} className="value-swap flex shrink-0 items-center gap-2 text-[12.5px]">
                  <span className="font-mono font-medium text-accent">{selectedAsset.symbol}</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {formatPrice(selectedAsset.latest_close, selectedAsset.currency, selectedAsset.symbol)}
                  </span>
                  <span
                    className={`hidden items-center gap-0.5 tabular-nums sm:inline-flex ${
                      chg1d === null
                        ? "text-muted"
                        : chg1d >= 0
                        ? "text-gain"
                        : "text-loss"
                    }`}
                  >
                    {chg1d !== null && chg1d >= 0 ? (
                      <TrendingUp className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                    ) : chg1d !== null ? (
                      <TrendingDown className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                    ) : null}
                    {formatSignedPct(chg1d)}
                  </span>
                </div>
              </>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {lakehouse ? (
              <div
                title={`DuckDB lakehouse updated through ${lakehouse.tables.latest_date ?? "n/a"}`}
                className="mr-1 hidden items-center gap-1.5 text-[12px] text-secondary xl:inline-flex"
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-gain" strokeWidth={1.8} />
                <span className="tabular-nums">
                  {lakehouse.tables.clean_daily_prices.toLocaleString()} DuckDB bars
                </span>
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command palette"
              className="btn-secondary inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap px-2.5 text-[12px] text-secondary hover:text-foreground"
            >
              <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span className="hidden md:inline">Jump</span>
              <kbd className="hidden rounded-[4px] border border-border-subtle bg-canvas px-1 py-0.5 font-mono text-[10px] text-muted md:inline">
                ⌘K
              </kbd>
            </button>

            {mode === "backtest" && result ? (
              <button
                type="button"
                onClick={() =>
                  setBriefPayload({
                    context_type: "backtest",
                    title: `${result.symbol} ${strategies.find((s) => s.id === result.strategy_id)?.name ?? result.strategy_id}`,
                    symbol: result.symbol,
                    currency: result.currency,
                    start_date: result.start_date,
                    end_date: result.end_date,
                    metrics: { ...result.metrics },
                  })
                }
                aria-label="Open grounded research brief"
                className="btn-secondary hidden h-9 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[12px] font-medium sm:inline-flex"
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={1.75} />
                <span className="hidden sm:inline">Brief</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleRefreshMarketData}
              disabled={ingesting}
              aria-busy={ingesting}
              aria-label={ingesting ? "Syncing market data" : "Refresh market data"}
              className="btn-secondary inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[12px] font-medium"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${ingesting ? "animate-spin text-accent" : "text-secondary"}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{ingesting ? "Syncing…" : "Refresh"}</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings and Gemini API key"
              title="Settings & BYOK Gemini key"
              className="btn-secondary inline-flex h-9 w-9 shrink-0 items-center justify-center text-secondary hover:text-foreground"
            >
              <Settings2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            </button>
          </div>
        </header>

        <main key={mode} className="view-enter mx-auto w-full max-w-[1320px] flex-1 space-y-4 px-4 py-6 sm:px-6">
          {bootError ? (
            <div
              role="alert"
              className="surface-panel flex flex-wrap items-center justify-between gap-3 p-5"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-loss" strokeWidth={1.75} />
                <div>
                  <p className="text-[13.5px] font-medium text-foreground">Backend connection failed</p>
                  <p className="mt-0.5 text-[12.5px] text-secondary">{bootError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadBootstrap()}
                className="btn-primary px-3.5 py-2 text-[12.5px] font-medium"
              >
                Retry connection
              </button>
            </div>
          ) : null}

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
                overlays={overlays}
                onOverlaysChange={setOverlays}
                onRun={() => void executeBacktest()}
                running={running}
                isDirty={isBacktestDirty}
              />

              {backtestError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-loss/12 px-4 py-3 text-[12.5px]"
                >
                  <div className="flex items-center gap-2 text-foreground">
                    <AlertCircle className="h-4 w-4 shrink-0 text-loss" />
                    <span>{backtestError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void executeBacktest()}
                    className="btn-secondary px-3 py-1 text-[12px] font-medium"
                  >
                    Retry
                  </button>
                </div>
              ) : null}

              <KpiRibbon
                metrics={result?.metrics ?? null}
                equityCurve={result?.equity_curve ?? []}
                currency={result?.currency ?? selectedAsset?.currency ?? "USD"}
                loading={running || bootLoading}
              />

              <PerformanceCharts result={result} loading={running || bootLoading} />

              <BottomAnalyticsTabs result={result} lakehouse={lakehouse} />
            </>
          ) : null}

          {mode === "risk" ? (
            <RiskPortfolioView
              selectedSymbol={selectedSymbol}
              selectedAsset={selectedAsset}
              universe={universe}
              datePreset={datePreset}
              onOpenBrief={setBriefPayload}
            />
          ) : null}

          {mode === "stress" ? <StressLabView universe={universe} /> : null}

          {mode === "rotation" ? (
            <RotationView
              universe={universe}
              feeBps={feeBps}
              slippageBps={slippageBps}
              initialCapital={initialCapital}
              onOpenBrief={setBriefPayload}
            />
          ) : null}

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

          {mode === "regimes" ? (
            <RegimeView selectedSymbol={selectedSymbol} selectedAsset={selectedAsset} />
          ) : null}

          {mode === "dbt_marts" ? (
            <DbtMartsView onJumpToSymbol={handleJumpToSymbolFromMarts} refreshKey={refreshKey} />
          ) : null}
        </main>
      </div>

      <ResearchBriefDrawer
        open={Boolean(briefPayload)}
        payload={briefPayload}
        onClose={() => setBriefPayload(null)}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        modes={ALL_MODES.map((m) => ({ id: m.id, label: m.label, section: m.section }))}
        universe={universe}
        onSelectMode={(id) => handleModeChange(id as ResearchMode)}
        onSelectSymbol={handleSelectSymbol}
        onOpenBrief={
          mode === "backtest" && result
            ? () =>
                setBriefPayload({
                  context_type: "backtest",
                  title: `${result.symbol} ${strategies.find((s) => s.id === result.strategy_id)?.name ?? result.strategy_id}`,
                  symbol: result.symbol,
                  currency: result.currency,
                  start_date: result.start_date,
                  end_date: result.end_date,
                  metrics: { ...result.metrics },
                })
            : undefined
        }
        onRefreshMarket={() => void handleRefreshMarketData()}
        onOpenSettings={() => setSettingsOpen(true)}
        researchOpsUrl={RESEARCHOPS_URL || undefined}
      />

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onNotify={pushToast}
        onResetWorkspace={handleResetWorkspace}
        selectedSymbol={selectedSymbol}
        researchOpsUrl={RESEARCHOPS_URL || undefined}
      />

      <ToastHost toasts={toasts} onDismiss={dismissToast} />

      {showOnboarding && !bootLoading && !bootError ? (
        <div
          role="region"
          aria-label="Quick orientation tip"
          className="panel-enter fixed bottom-4 left-4 z-30 hidden max-w-[430px] items-center gap-3 rounded-[10px] border border-border-strong bg-elevated/95 px-3.5 py-2.5 text-[12px] text-secondary shadow-xl backdrop-blur-md lg:flex"
          style={{ left: collapsed ? 84 : 272 }}
        >
          <span className="leading-[1.45]">
            Zero-key DuckDB lakehouse ready. Press{" "}
            <kbd className="rounded-[4px] border border-border-subtle bg-canvas px-1 py-0.5 font-mono text-[10.5px] text-foreground">
              ⌘K
            </kbd>{" "}
            to jump tickers or open <span className="font-medium text-foreground">Overlays &amp; compare</span> for causal HMM gating.
          </span>
          <button
            type="button"
            onClick={dismissOnboarding}
            className="btn-secondary shrink-0 px-2.5 py-1 text-[11px] font-medium"
          >
            Got it
          </button>
        </div>
      ) : null}
    </div>
  );
}
