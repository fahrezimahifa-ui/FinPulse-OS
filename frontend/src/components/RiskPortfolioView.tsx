"use client";

import { AlertCircle, Loader2, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchAssetRisk, fetchPortfolioRisk, isAbortError } from "@/lib/api";
import {
  computePresetStartDate,
  formatCompactCurrency,
  formatEquity,
  formatRatio,
  formatSignedPct,
} from "@/lib/format";
import type { AssetRiskResult, PortfolioRiskResult, UniverseAsset } from "@/lib/types";
import { SegmentedControl } from "./SegmentedControl";
import type { DatePreset } from "./StrategyControlBar";

const WEIGHTING_OPTIONS = [
  { id: "inverse_vol", label: "Inverse-Vol" },
  { id: "equal", label: "Equal Weight" },
] as const;

interface RiskPortfolioViewProps {
  selectedSymbol: string;
  selectedAsset: UniverseAsset | null;
  universe: UniverseAsset[];
  datePreset: DatePreset;
}

const DEFAULT_PORTFOLIO = ["SPY", "BBCA.JK", "GLD", "TLT", "BTC-USD"];

function corrCellClass(val: number): string {
  if (val >= 0.85) return "bg-loss/28 text-foreground font-medium";
  if (val >= 0.5) return "bg-loss/14 text-loss";
  if (val >= 0.2) return "bg-warn/12 text-warn";
  if (val <= -0.2) return "bg-accent/20 text-accent font-medium";
  return "bg-well text-secondary";
}

export function RiskPortfolioView({
  selectedSymbol,
  selectedAsset,
  universe,
  datePreset,
}: RiskPortfolioViewProps) {
  const [assetRisk, setAssetRisk] = useState<AssetRiskResult | null>(null);
  const [assetLoading, setAssetLoading] = useState(false);
  const [assetError, setAssetError] = useState<string | null>(null);

  const [basket, setBasket] = useState<string[]>(DEFAULT_PORTFOLIO);
  const [weighting, setWeighting] = useState<"inverse_vol" | "equal">("inverse_vol");
  const [portRisk, setPortRisk] = useState<PortfolioRiskResult | null>(null);
  const [portLoading, setPortLoading] = useState(false);
  const [portError, setPortError] = useState<string | null>(null);

  const assetAbortRef = useRef<AbortController | null>(null);
  const portAbortRef = useRef<AbortController | null>(null);

  const loadAssetRisk = useCallback(async () => {
    assetAbortRef.current?.abort();
    const controller = new AbortController();
    assetAbortRef.current = controller;

    setAssetLoading(true);
    setAssetError(null);
    try {
      const startDate = computePresetStartDate(selectedAsset?.latest_date ?? null, datePreset);
      const res = await fetchAssetRisk(
        {
          symbol: selectedSymbol,
          start_date: startDate,
          mc_simulations: 10_000,
        },
        controller.signal
      );
      setAssetRisk(res);
    } catch (err) {
      if (isAbortError(err)) return;
      setAssetError(err instanceof Error ? err.message : "Failed to compute asset risk.");
    } finally {
      if (!controller.signal.aborted) setAssetLoading(false);
    }
  }, [selectedSymbol, selectedAsset?.latest_date, datePreset]);

  const loadPortfolioRisk = useCallback(
    async (syms = basket, w = weighting) => {
      if (syms.length < 2) {
        setPortError("Select at least 2 symbols for portfolio risk analysis.");
        return;
      }
      portAbortRef.current?.abort();
      const controller = new AbortController();
      portAbortRef.current = controller;

      setPortLoading(true);
      setPortError(null);
      try {
        const startDate = computePresetStartDate(selectedAsset?.latest_date ?? null, datePreset);
        const res = await fetchPortfolioRisk(
          {
            symbols: syms,
            weighting: w,
            start_date: startDate,
            initial_capital: 100_000,
          },
          controller.signal
        );
        setPortRisk(res);
      } catch (err) {
        if (isAbortError(err)) return;
        setPortError(err instanceof Error ? err.message : "Failed to compute portfolio risk.");
      } finally {
        if (!controller.signal.aborted) setPortLoading(false);
      }
    },
    [basket, weighting, selectedAsset?.latest_date, datePreset]
  );

  useEffect(() => {
    void loadAssetRisk();
    return () => assetAbortRef.current?.abort();
  }, [loadAssetRisk]);

  useEffect(() => {
    void loadPortfolioRisk();
    return () => portAbortRef.current?.abort();
  }, [loadPortfolioRisk]);

  function toggleBasketSymbol(sym: string) {
    setBasket((prev) => {
      if (prev.includes(sym)) {
        if (prev.length <= 2) return prev;
        return prev.filter((s) => s !== sym);
      }
      if (prev.length >= 8) return prev;
      return [...prev, sym];
    });
  }

  const tail = assetRisk?.tail_risk;

  return (
    <div className="space-y-4">
      {/* Section 1: Single-Asset Tail Risk (VaR / CVaR) */}
      <section className="surface-panel p-6">
        <div className="flex flex-col gap-2 border-b border-border-subtle pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-[15px] font-medium tracking-[-0.015em] text-foreground">
              Tail risk &amp; VaR/CVaR audit{" "}
              <span className="ml-1 font-mono text-accent">{selectedSymbol}</span>
            </h2>
            <p className="mt-0.5 text-[12px] text-muted tabular-nums">
              {assetRisk
                ? `${assetRisk.start_date} to ${assetRisk.end_date} (${assetRisk.tail_risk.observations.toLocaleString()} daily returns, 10,000 Student-t Monte Carlo paths)`
                : "Computing Historical, Parametric, Cornish-Fisher, and Monte Carlo tail quantiles…"}
            </p>
          </div>
          {assetLoading ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-secondary">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
              Updating…
            </span>
          ) : null}
        </div>

        {assetError ? (
          <div className="mt-4 flex items-center justify-between rounded-[10px] bg-loss/12 px-4 py-3 text-[12.5px] text-foreground">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-loss" />
              {assetError}
            </span>
            <button type="button" onClick={() => void loadAssetRisk()} className="btn-secondary px-3 py-1 text-[12px]">
              Retry
            </button>
          </div>
        ) : null}

        {!tail && assetLoading ? (
          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_1fr]" aria-busy="true">
            <div className="skeleton h-[250px] rounded-[10px]" />
            <div className="skeleton h-[250px] rounded-[10px]" />
          </div>
        ) : tail ? (
          <div className="panel-enter mt-4 grid grid-cols-1 gap-5 xl:grid-cols-[1.15fr_1fr]">
            {/* 4-Method VaR/CVaR Table + Clean Hairline Moments Strip */}
            <div className="space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-border-subtle text-[11.5px] font-medium text-muted">
                      <th className="py-2.5 pr-3">Methodology (1-Day)</th>
                      <th className="px-3 py-2.5 text-right">VaR 95%</th>
                      <th className="px-3 py-2.5 text-right">CVaR 95%</th>
                      <th className="px-3 py-2.5 text-right">VaR 99%</th>
                      <th className="py-2.5 pl-3 text-right">CVaR 99%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle tabular-nums">
                    <tr className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3 font-medium text-foreground">Historical empirical</td>
                      <td className="px-3 py-2.5 text-right text-warn">{tail.historical.var_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2.5 text-right font-medium text-loss">{tail.historical.cvar_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2.5 text-right text-warn">{tail.historical.var_99_pct.toFixed(2)}%</td>
                      <td className="py-2.5 pl-3 text-right font-medium text-loss">{tail.historical.cvar_99_pct.toFixed(2)}%</td>
                    </tr>
                    <tr className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3 text-secondary">Parametric Gaussian</td>
                      <td className="px-3 py-2.5 text-right text-secondary">{tail.parametric.var_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2.5 text-right text-loss">{tail.parametric.cvar_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2.5 text-right text-secondary">{tail.parametric.var_99_pct.toFixed(2)}%</td>
                      <td className="py-2.5 pl-3 text-right text-loss">{tail.parametric.cvar_99_pct.toFixed(2)}%</td>
                    </tr>
                    <tr className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3 text-secondary">Cornish-Fisher (fat-tail)</td>
                      <td className="px-3 py-2.5 text-right text-warn">{tail.cornish_fisher.var_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2.5 text-right text-muted">—</td>
                      <td className="px-3 py-2.5 text-right text-warn">{tail.cornish_fisher.var_99_pct.toFixed(2)}%</td>
                      <td className="py-2.5 pl-3 text-right text-muted">—</td>
                    </tr>
                    <tr className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3 font-medium text-foreground">Monte Carlo (Student-t)</td>
                      <td className="px-3 py-2.5 text-right text-warn">{tail.monte_carlo.var_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2.5 text-right font-medium text-loss">{tail.monte_carlo.cvar_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2.5 text-right text-warn">{tail.monte_carlo.var_99_pct.toFixed(2)}%</td>
                      <td className="py-2.5 pl-3 text-right font-medium text-loss">{tail.monte_carlo.cvar_99_pct.toFixed(2)}%</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="inner-well grid grid-cols-3 divide-x divide-y divide-border-subtle sm:grid-cols-6 sm:divide-y-0">
                <div className="p-3">
                  <div className="text-[11px] text-muted">Ann. vol</div>
                  <div className="mt-0.5 text-[14px] font-medium text-foreground tabular-nums">
                    {tail.annualized_volatility_pct.toFixed(1)}%
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[11px] text-muted">Skewness</div>
                  <div className={`mt-0.5 text-[14px] font-medium tabular-nums ${tail.skewness < 0 ? "text-loss" : "text-gain"}`}>
                    {tail.skewness.toFixed(2)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[11px] text-muted">Ex. kurt</div>
                  <div className="mt-0.5 text-[14px] font-medium text-warn tabular-nums">
                    {tail.excess_kurtosis.toFixed(2)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[11px] text-muted">Tail ratio</div>
                  <div className="mt-0.5 text-[14px] font-medium text-foreground tabular-nums">
                    {tail.tail_ratio.toFixed(2)}x
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[11px] text-muted">Worst day</div>
                  <div className="mt-0.5 text-[14px] font-medium text-loss tabular-nums">
                    {tail.worst_day_pct.toFixed(2)}%
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[11px] text-muted">Best day</div>
                  <div className="mt-0.5 text-[14px] font-medium text-gain tabular-nums">
                    +{tail.best_day_pct.toFixed(2)}%
                  </div>
                </div>
              </div>
            </div>

            {/* Return Distribution Histogram */}
            <div className="inner-well p-4">
              <div className="mb-2.5 flex items-center justify-between text-[12px]">
                <span className="font-medium text-secondary">Daily return distribution (%)</span>
                <span className="text-loss tabular-nums">
                  Left 5% tail ≤ {tail.historical.var_95_pct.toFixed(2)}%
                </span>
              </div>
              <div className="h-[212px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={tail.histogram} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis
                      dataKey="bin_mid"
                      tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                      tick={{ fill: "#858FA3", fontSize: 10.5 }}
                      tickLine={false}
                      axisLine={false}
                      interval={4}
                    />
                    <YAxis tick={{ fill: "#858FA3", fontSize: 10.5 }} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#242A38",
                        border: "1px solid rgba(255,255,255,0.12)",
                        borderRadius: 10,
                        fontSize: 12,
                        color: "#F4F6FA",
                      }}
                      labelStyle={{ color: "#B4BCCB", marginBottom: 4 }}
                      formatter={(val: number) => [`${val} days`, "Frequency"]}
                      labelFormatter={(lbl) => `Return bin ~${lbl}%`}
                    />
                    <ReferenceLine x={0} stroke="rgba(255,255,255,0.18)" />
                    <Bar dataKey="count" radius={[3, 3, 0, 0]} animationDuration={260} animationEasing="ease-out">
                      {tail.histogram.map((bin, idx) => (
                        <Cell
                          key={idx}
                          fill={bin.is_tail_95 ? "#FB7185" : "#38BDF8"}
                          fillOpacity={bin.is_tail_95 ? 0.88 : 0.72}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Section 2: Multi-Asset Portfolio Risk & Correlation Matrix */}
      <section className="surface-panel p-6">
        <div className="flex flex-col gap-3 border-b border-border-subtle pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-[15px] font-medium tracking-[-0.015em] text-foreground">
              <ShieldAlert className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
              Multi-asset portfolio risk &amp; diversification lab
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Select 2–8 instruments across US, IDX, and Macro to compute Euler risk contributions, diversification VaR benefit, and pairwise correlation.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <SegmentedControl
              options={WEIGHTING_OPTIONS}
              value={weighting}
              onChange={setWeighting}
              ariaLabel="Portfolio weighting method"
              size="sm"
            />
            <button
              type="button"
              onClick={() => void loadPortfolioRisk(basket, weighting)}
              disabled={portLoading}
              className="btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-[12.5px] font-medium"
            >
              {portLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>Recompute</span>
            </button>
          </div>
        </div>

        {/* Interactive Ticker Basket Chips */}
        <div className="mt-4 flex flex-wrap gap-1.5">
          {universe
            .filter((u) => u.bars_count > 0 && u.symbol !== "^VIX")
            .map((u) => {
              const active = basket.includes(u.symbol);
              return (
                <button
                  key={u.symbol}
                  type="button"
                  onClick={() => toggleBasketSymbol(u.symbol)}
                  className={`tap-press rounded-[6px] border px-2.5 py-1 font-mono text-[11.5px] cursor-pointer ${
                    active
                      ? "border-accent/50 bg-accent/14 text-accent"
                      : "border-border-subtle bg-canvas text-muted hover:border-border-strong hover:text-foreground"
                  }`}
                >
                  {u.symbol}
                </button>
              );
            })}
        </div>

        {portError ? (
          <div className="mt-4 rounded-[10px] bg-loss/12 px-4 py-3 text-[12.5px] text-foreground">
            {portError}
          </div>
        ) : null}

        {!portRisk && portLoading ? (
          <div className="mt-4 space-y-4" aria-busy="true">
            <div className="skeleton h-[84px] rounded-[10px]" />
            <div className="skeleton h-[210px] rounded-[10px]" />
          </div>
        ) : portRisk ? (
          <div
            key={`${portRisk.weighting}-${portRisk.symbols.join(",")}`}
            className={`panel-enter mt-4 space-y-4 transition-opacity duration-150 ${
              portLoading ? "opacity-65" : "opacity-100"
            }`}
          >
            {/* Portfolio Risk Hairline KPI Bar */}
            <div className="inner-well grid grid-cols-2 divide-x divide-y divide-border-subtle sm:grid-cols-5 sm:divide-y-0">
              <div className="p-4">
                <div className="text-[11.5px] text-muted">Portfolio CAGR</div>
                <div className={`mt-1 text-[20px] font-normal tabular-nums ${portRisk.cagr_pct >= 0 ? "text-gain" : "text-loss"}`}>
                  {formatSignedPct(portRisk.cagr_pct)}
                </div>
                <div className="mt-0.5 text-[11px] text-muted tabular-nums">
                  End {formatCompactCurrency(portRisk.ending_equity)}, {portRisk.overlapping_days}d
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11.5px] text-muted">Portfolio Sharpe</div>
                <div className="mt-1 text-[20px] font-normal text-foreground tabular-nums">
                  {formatRatio(portRisk.sharpe_ratio)}
                </div>
                <div className="mt-0.5 text-[11px] text-muted tabular-nums">
                  Vol {portRisk.tail_risk.annualized_volatility_pct.toFixed(1)}%
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11.5px] text-muted">Portfolio VaR 95%</div>
                <div className="mt-1 text-[20px] font-normal text-warn tabular-nums">
                  {portRisk.tail_risk.historical.var_95_pct.toFixed(2)}%
                </div>
                <div className="mt-0.5 text-[11px] text-muted tabular-nums">
                  CVaR {portRisk.tail_risk.historical.cvar_95_pct.toFixed(2)}%
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11.5px] text-muted">Diversification lift</div>
                <div className="mt-1 text-[20px] font-normal text-accent tabular-nums">
                  +{portRisk.diversification_benefit_pct.toFixed(1)}%
                </div>
                <div className="mt-0.5 text-[11px] text-muted tabular-nums">
                  Undiv VaR {portRisk.undiversified_var_95_pct.toFixed(2)}%
                </div>
              </div>
              <div className="col-span-2 p-4 sm:col-span-1">
                <div className="text-[11.5px] text-muted">Max drawdown</div>
                <div className="mt-1 text-[20px] font-normal text-loss tabular-nums">
                  {portRisk.max_drawdown_pct.toFixed(2)}%
                </div>
                <div className="mt-0.5 font-mono text-[10.5px] text-muted tabular-nums">
                  {portRisk.start_date} → {portRisk.end_date}
                </div>
              </div>
            </div>

            {/* Portfolio Cumulative Equity Curve */}
            {portRisk.equity_curve.length > 1 ? (
              <div className="inner-well p-4">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="font-medium text-secondary">
                    Cumulative portfolio growth ({portRisk.weighting === "inverse_vol" ? "Inverse-Vol" : "Equal Weight"},{" "}
                    {portRisk.symbols.length} assets)
                  </span>
                  <span className="text-muted tabular-nums">
                    Start {formatEquity(portRisk.initial_capital)} → End{" "}
                    <span className={portRisk.ending_equity >= portRisk.initial_capital ? "font-medium text-gain" : "font-medium text-loss"}>
                      {formatEquity(portRisk.ending_equity)}
                    </span>
                  </span>
                </div>
                <div className="h-[184px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={portRisk.equity_curve} margin={{ top: 6, right: 16, left: 4, bottom: 0 }}>
                      <defs>
                        <linearGradient id="portEqFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#34D399" stopOpacity={0.24} />
                          <stop offset="100%" stopColor="#34D399" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fill: "#858FA3", fontSize: 10.5 }}
                        tickLine={false}
                        axisLine={false}
                        minTickGap={52}
                        padding={{ left: 6, right: 14 }}
                      />
                      <YAxis
                        tickFormatter={(v: number) => formatCompactCurrency(v)}
                        tick={{ fill: "#858FA3", fontSize: 10.5 }}
                        tickLine={false}
                        axisLine={false}
                        width={62}
                        domain={["auto", "auto"]}
                      />
                      <ReferenceLine y={portRisk.initial_capital} stroke="rgba(255,255,255,0.14)" strokeDasharray="3 4" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#242A38",
                          border: "1px solid rgba(255,255,255,0.12)",
                          borderRadius: 10,
                          fontSize: 12,
                          color: "#F4F6FA",
                        }}
                        labelStyle={{ color: "#B4BCCB", marginBottom: 4 }}
                        formatter={(val: number) => [formatEquity(val), "Portfolio Equity"]}
                      />
                      <Area
                        type="monotone"
                        dataKey="portfolio_equity"
                        stroke="#34D399"
                        strokeWidth={1.9}
                        fill="url(#portEqFill)"
                        animationDuration={260}
                        animationEasing="ease-out"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : null}

            {/* Allocations + Correlation Matrix */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <div className="overflow-x-auto">
                <div className="mb-2 text-[13px] font-medium text-foreground">
                  Weights &amp; Euler risk contributions
                </div>
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-border-subtle text-[11.5px] font-medium text-muted">
                      <th className="py-2 pr-3">Asset</th>
                      <th className="px-3 py-2 text-right">Weight</th>
                      <th className="px-3 py-2 text-right">Risk contrib</th>
                      <th className="px-3 py-2 text-right">Ann. vol</th>
                      <th className="py-2 pl-3 text-right">VaR 95%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle tabular-nums">
                    {portRisk.allocations.map((a) => (
                      <tr key={a.symbol} className="hover:bg-white/[0.02]">
                        <td className="py-2 pr-3 font-mono font-medium text-foreground">{a.symbol}</td>
                        <td className="px-3 py-2 text-right text-accent">{a.weight_pct.toFixed(1)}%</td>
                        <td className="px-3 py-2 text-right text-foreground">{a.risk_contribution_pct.toFixed(1)}%</td>
                        <td className="px-3 py-2 text-right text-secondary">{a.standalone_vol_pct.toFixed(1)}%</td>
                        <td className="py-2 pl-3 text-right text-loss">{a.standalone_var_95_pct.toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto">
                <div className="mb-2 text-[13px] font-medium text-foreground">
                  Pairwise daily return correlation
                </div>
                <table className="w-full border-separate border-spacing-1 text-center text-[11.5px] tabular-nums">
                  <thead>
                    <tr className="text-muted">
                      <th className="px-2 py-1 text-left" />
                      {portRisk.symbols.map((s) => (
                        <th key={s} className="px-1.5 py-1 font-mono font-medium text-secondary">
                          {s}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {portRisk.correlation_matrix.map((row) => (
                      <tr key={row.symbol}>
                        <td className="px-2 py-1.5 text-left font-mono font-medium text-foreground">
                          {row.symbol}
                        </td>
                        {portRisk.symbols.map((col) => {
                          const v = row.values[col];
                          return (
                            <td
                              key={col}
                              className={`rounded-[6px] px-1.5 py-1.5 ${
                                row.symbol === col ? "bg-elevated text-muted" : corrCellClass(v)
                              }`}
                            >
                              {v.toFixed(2)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
