"use client";

import { AlertCircle, Loader2, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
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
import { fetchAssetRisk, fetchPortfolioRisk } from "@/lib/api";
import { computePresetStartDate, formatCompactCurrency, formatEquity, formatRatio, formatSignedPct } from "@/lib/format";
import type { AssetRiskResult, PortfolioRiskResult, UniverseAsset } from "@/lib/types";
import type { DatePreset } from "./StrategyControlBar";

interface RiskPortfolioViewProps {
  selectedSymbol: string;
  selectedAsset: UniverseAsset | null;
  universe: UniverseAsset[];
  datePreset: DatePreset;
}

const DEFAULT_PORTFOLIO = ["SPY", "BBCA.JK", "GLD", "TLT", "BTC-USD"];

function corrCellClass(val: number): string {
  if (val >= 0.85) return "bg-loss/30 text-foreground font-semibold";
  if (val >= 0.5) return "bg-loss/15 text-loss";
  if (val >= 0.2) return "bg-warn/12 text-warn";
  if (val <= -0.2) return "bg-accent/25 text-accent font-medium";
  return "bg-elevated/70 text-secondary";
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

  const loadAssetRisk = useCallback(async () => {
    setAssetLoading(true);
    setAssetError(null);
    try {
      const startDate = computePresetStartDate(selectedAsset?.latest_date ?? null, datePreset);
      const res = await fetchAssetRisk({
        symbol: selectedSymbol,
        start_date: startDate,
        mc_simulations: 10_000,
      });
      setAssetRisk(res);
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : "Failed to compute asset risk.");
    } finally {
      setAssetLoading(false);
    }
  }, [selectedSymbol, selectedAsset?.latest_date, datePreset]);

  const loadPortfolioRisk = useCallback(
    async (syms = basket, w = weighting) => {
      if (syms.length < 2) {
        setPortError("Select at least 2 symbols for portfolio risk analysis.");
        return;
      }
      setPortLoading(true);
      setPortError(null);
      try {
        const startDate = computePresetStartDate(selectedAsset?.latest_date ?? null, datePreset);
        const res = await fetchPortfolioRisk({
          symbols: syms,
          weighting: w,
          start_date: startDate,
          initial_capital: 100_000,
        });
        setPortRisk(res);
      } catch (err) {
        setPortError(err instanceof Error ? err.message : "Failed to compute portfolio risk.");
      } finally {
        setPortLoading(false);
      }
    },
    [basket, weighting, selectedAsset?.latest_date, datePreset]
  );

  useEffect(() => {
    void loadAssetRisk();
  }, [loadAssetRisk]);

  useEffect(() => {
    void loadPortfolioRisk();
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
      <section className="surface-panel rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Tail risk &amp; VaR/CVaR audit — <span className="font-mono text-accent">{selectedSymbol}</span>
            </h2>
            <p className="font-mono text-[11px] text-secondary tabular-nums">
              {assetRisk
                ? `${assetRisk.start_date} to ${assetRisk.end_date} · ${assetRisk.tail_risk.observations.toLocaleString()} daily returns · 10,000 Student-t Monte Carlo paths`
                : "Computing Historical, Parametric, Cornish-Fisher, and Monte Carlo tail quantiles…"}
            </p>
          </div>
          {assetLoading ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-secondary">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
              Updating…
            </span>
          ) : null}
        </div>

        {assetError ? (
          <div className="mt-3 flex items-center justify-between rounded-md border border-loss/40 bg-loss/10 px-3 py-2 text-xs text-foreground">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-loss" />
              {assetError}
            </span>
            <button
              type="button"
              onClick={() => void loadAssetRisk()}
              className="rounded border border-loss/50 px-2 py-1 text-xs hover:bg-loss/20"
            >
              Retry
            </button>
          </div>
        ) : null}

        {tail ? (
          <div className="mt-3.5 grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_1fr]">
            {/* 4-Method VaR/CVaR Table */}
            <div className="space-y-3">
              <div className="overflow-x-auto rounded-md border border-border-subtle">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle bg-canvas/60 text-[11px] text-secondary">
                      <th className="px-3 py-2 font-medium">Methodology (1-Day)</th>
                      <th className="px-3 py-2 text-right font-medium">VaR 95%</th>
                      <th className="px-3 py-2 text-right font-medium">CVaR 95%</th>
                      <th className="px-3 py-2 text-right font-medium">VaR 99%</th>
                      <th className="px-3 py-2 text-right font-medium">CVaR 99%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle font-mono tabular-nums">
                    <tr className="hover:bg-elevated/40">
                      <td className="px-3 py-2 font-sans font-medium text-foreground">Historical empirical</td>
                      <td className="px-3 py-2 text-right text-warn">{tail.historical.var_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right font-semibold text-loss">{tail.historical.cvar_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right text-warn">{tail.historical.var_99_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right font-semibold text-loss">{tail.historical.cvar_99_pct.toFixed(2)}%</td>
                    </tr>
                    <tr className="hover:bg-elevated/40">
                      <td className="px-3 py-2 font-sans text-secondary">Parametric Gaussian</td>
                      <td className="px-3 py-2 text-right text-secondary">{tail.parametric.var_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right text-loss">{tail.parametric.cvar_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right text-secondary">{tail.parametric.var_99_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right text-loss">{tail.parametric.cvar_99_pct.toFixed(2)}%</td>
                    </tr>
                    <tr className="hover:bg-elevated/40">
                      <td className="px-3 py-2 font-sans text-secondary">Cornish-Fisher (fat-tail)</td>
                      <td className="px-3 py-2 text-right text-warn">{tail.cornish_fisher.var_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right text-muted">—</td>
                      <td className="px-3 py-2 text-right text-warn">{tail.cornish_fisher.var_99_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right text-muted">—</td>
                    </tr>
                    <tr className="hover:bg-elevated/40">
                      <td className="px-3 py-2 font-sans font-medium text-foreground">Monte Carlo (Student-t)</td>
                      <td className="px-3 py-2 text-right text-warn">{tail.monte_carlo.var_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right font-semibold text-loss">{tail.monte_carlo.cvar_95_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right text-warn">{tail.monte_carlo.var_99_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right font-semibold text-loss">{tail.monte_carlo.cvar_99_pct.toFixed(2)}%</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-3 divide-x divide-border-subtle rounded-md border border-border-subtle bg-canvas/50 text-xs sm:grid-cols-6">
                <div className="p-2.5">
                  <div className="text-[10px] text-muted">Ann. vol</div>
                  <div className="mt-0.5 font-mono font-semibold text-foreground tabular-nums">
                    {tail.annualized_volatility_pct.toFixed(1)}%
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-muted">Skewness</div>
                  <div className={`mt-0.5 font-mono font-semibold tabular-nums ${tail.skewness < 0 ? "text-loss" : "text-gain"}`}>
                    {tail.skewness.toFixed(2)}
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-muted">Ex. kurtosis</div>
                  <div className="mt-0.5 font-mono font-semibold text-warn tabular-nums">
                    {tail.excess_kurtosis.toFixed(2)}
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-muted">Tail ratio</div>
                  <div className="mt-0.5 font-mono font-semibold text-foreground tabular-nums">
                    {tail.tail_ratio.toFixed(2)}x
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-muted">Worst day</div>
                  <div className="mt-0.5 font-mono font-semibold text-loss tabular-nums">
                    {tail.worst_day_pct.toFixed(2)}%
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-muted">Best day</div>
                  <div className="mt-0.5 font-mono font-semibold text-gain tabular-nums">
                    +{tail.best_day_pct.toFixed(2)}%
                  </div>
                </div>
              </div>
            </div>

            {/* Return Distribution Histogram with 95% Tail Highlighting */}
            <div className="rounded-md border border-border-subtle bg-canvas/40 p-3">
              <div className="mb-2 flex items-center justify-between text-[11px]">
                <span className="font-medium text-secondary">Daily return distribution (%)</span>
                <span className="font-mono text-loss tabular-nums">
                  Left 5% tail ≤ {tail.historical.var_95_pct.toFixed(2)}%
                </span>
              </div>
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={tail.histogram} margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke="rgba(148,163,184,0.08)" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="bin_mid"
                      tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                      tick={{ fill: "#64748b", fontSize: 10, fontFamily: "var(--font-mono)" }}
                      tickLine={false}
                      interval={4}
                    />
                    <YAxis
                      tick={{ fill: "#64748b", fontSize: 10, fontFamily: "var(--font-mono)" }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#1c2533",
                        border: "1px solid rgba(148,163,184,0.28)",
                        borderRadius: 6,
                        fontSize: 11,
                        color: "#f1f5f9",
                      }}
                      labelStyle={{ color: "#94a3b8", fontFamily: "var(--font-mono)", marginBottom: 4 }}
                      formatter={(val: number) => [`${val} days`, "Frequency"]}
                      labelFormatter={(lbl) => `Return bin ~${lbl}%`}
                    />
                    <ReferenceLine x={0} stroke="rgba(148,163,184,0.28)" />
                    <Bar dataKey="count" radius={[2, 2, 0, 0]} isAnimationActive={false}>
                      {tail.histogram.map((bin, idx) => (
                        <Cell
                          key={idx}
                          fill={bin.is_tail_95 ? "#f43f5e" : "#38bdf8"}
                          fillOpacity={bin.is_tail_95 ? 0.85 : 0.65}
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
      <section className="surface-panel rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <ShieldAlert className="h-4 w-4 text-accent" />
              Multi-asset portfolio risk &amp; diversification lab
            </h2>
            <p className="mt-0.5 text-[11px] text-secondary">
              Select 2–8 instruments across US, IDX, and Macro to compute Euler risk contributions, diversification VaR benefit, and pairwise correlation.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex h-8 rounded-md border border-border-subtle bg-canvas p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setWeighting("inverse_vol")}
                className={`rounded px-2.5 font-medium ${
                  weighting === "inverse_vol"
                    ? "bg-elevated text-accent ring-1 ring-accent/40"
                    : "text-secondary hover:text-foreground"
                }`}
              >
                Inverse-Vol
              </button>
              <button
                type="button"
                onClick={() => setWeighting("equal")}
                className={`rounded px-2.5 font-medium ${
                  weighting === "equal"
                    ? "bg-elevated text-accent ring-1 ring-accent/40"
                    : "text-secondary hover:text-foreground"
                }`}
              >
                Equal Weight
              </button>
            </div>
            <button
              type="button"
              onClick={() => void loadPortfolioRisk(basket, weighting)}
              disabled={portLoading}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-semibold text-canvas hover:opacity-90 disabled:opacity-60"
            >
              {portLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>Recompute</span>
            </button>
          </div>
        </div>

        {/* Interactive Ticker Basket Chips */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {universe
            .filter((u) => u.bars_count > 0 && u.symbol !== "^VIX")
            .map((u) => {
              const active = basket.includes(u.symbol);
              return (
                <button
                  key={u.symbol}
                  type="button"
                  onClick={() => toggleBasketSymbol(u.symbol)}
                  className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                    active
                      ? "border-accent/60 bg-accent/15 text-accent"
                      : "border-border-subtle bg-canvas text-secondary hover:border-border-strong hover:text-foreground"
                  }`}
                >
                  {u.symbol}
                </button>
              );
            })}
        </div>

        {portError ? (
          <div className="mt-3 rounded-md border border-loss/40 bg-loss/10 px-3 py-2 text-xs text-foreground">
            {portError}
          </div>
        ) : null}

        {portRisk ? (
          <div className="mt-4 space-y-4">
            {/* Portfolio Risk KPI Bar */}
            <div className="grid grid-cols-2 divide-x divide-y divide-border-subtle rounded-md border border-border-subtle bg-canvas/50 sm:grid-cols-5 sm:divide-y-0">
              <div className="p-3">
                <div className="text-[11px] text-secondary">Portfolio CAGR</div>
                <div className={`mt-0.5 font-mono text-base font-semibold tabular-nums ${portRisk.cagr_pct >= 0 ? "text-gain" : "text-loss"}`}>
                  {formatSignedPct(portRisk.cagr_pct)}
                </div>
                <div className="font-mono text-[10px] text-muted tabular-nums">
                  End {formatCompactCurrency(portRisk.ending_equity)} · {portRisk.overlapping_days}d
                </div>
              </div>
              <div className="p-3">
                <div className="text-[11px] text-secondary">Portfolio Sharpe</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-foreground tabular-nums">
                  {formatRatio(portRisk.sharpe_ratio)}
                </div>
                <div className="font-mono text-[10px] text-muted tabular-nums">
                  Vol {portRisk.tail_risk.annualized_volatility_pct.toFixed(1)}%
                </div>
              </div>
              <div className="p-3">
                <div className="text-[11px] text-secondary">Portfolio VaR 95%</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-warn tabular-nums">
                  {portRisk.tail_risk.historical.var_95_pct.toFixed(2)}%
                </div>
                <div className="font-mono text-[10px] text-muted tabular-nums">
                  CVaR {portRisk.tail_risk.historical.cvar_95_pct.toFixed(2)}%
                </div>
              </div>
              <div className="p-3">
                <div className="text-[11px] text-secondary">Diversification benefit</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-accent tabular-nums">
                  +{portRisk.diversification_benefit_pct.toFixed(1)}%
                </div>
                <div className="font-mono text-[10px] text-muted tabular-nums">
                  Undiv VaR {portRisk.undiversified_var_95_pct.toFixed(2)}%
                </div>
              </div>
              <div className="p-3">
                <div className="text-[11px] text-secondary">Max drawdown</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-loss tabular-nums">
                  {portRisk.max_drawdown_pct.toFixed(2)}%
                </div>
                <div className="font-mono text-[10px] text-muted tabular-nums">
                  {portRisk.start_date} → {portRisk.end_date}
                </div>
              </div>
            </div>

            {/* Portfolio Cumulative Equity Curve */}
            {portRisk.equity_curve.length > 1 ? (
              <div className="rounded-md border border-border-subtle bg-canvas/40 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-secondary">
                    Cumulative portfolio growth ({portRisk.weighting === "inverse_vol" ? "Inverse-Vol" : "Equal Weight"} · {portRisk.symbols.length} assets)
                  </span>
                  <span className="font-mono text-muted tabular-nums">
                    Start {formatEquity(portRisk.initial_capital)} → End{" "}
                    <span className={portRisk.ending_equity >= portRisk.initial_capital ? "text-gain" : "text-loss"}>
                      {formatEquity(portRisk.ending_equity)}
                    </span>
                  </span>
                </div>
                <div className="h-[180px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={portRisk.equity_curve} margin={{ top: 6, right: 20, left: 4, bottom: 0 }}>
                      <defs>
                        <linearGradient id="portEqFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#10b981" stopOpacity={0.22} />
                          <stop offset="100%" stopColor="#10b981" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(148,163,184,0.08)" strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fill: "#64748b", fontSize: 10, fontFamily: "var(--font-mono)" }}
                        tickLine={false}
                        minTickGap={52}
                        padding={{ left: 6, right: 16 }}
                      />
                      <YAxis
                        tickFormatter={(v: number) => formatCompactCurrency(v)}
                        tick={{ fill: "#64748b", fontSize: 10, fontFamily: "var(--font-mono)" }}
                        tickLine={false}
                        axisLine={false}
                        width={62}
                        domain={["auto", "auto"]}
                      />
                      <ReferenceLine y={portRisk.initial_capital} stroke="rgba(148,163,184,0.22)" strokeDasharray="2 4" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#1c2533",
                          border: "1px solid rgba(148,163,184,0.28)",
                          borderRadius: 6,
                          fontSize: 11,
                          color: "#f1f5f9",
                        }}
                        labelStyle={{ color: "#94a3b8", fontFamily: "var(--font-mono)", marginBottom: 4 }}
                        formatter={(val: number) => [formatEquity(val), "Portfolio Equity"]}
                      />
                      <Area
                        type="monotone"
                        dataKey="portfolio_equity"
                        stroke="#10b981"
                        strokeWidth={1.8}
                        fill="url(#portEqFill)"
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : null}

            {/* Allocations + Correlation Matrix */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <div className="overflow-x-auto rounded-md border border-border-subtle">
                <div className="border-b border-border-subtle bg-canvas/60 px-3 py-2 text-xs font-medium text-foreground">
                  Weights &amp; Euler risk contributions
                </div>
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-[11px] text-secondary">
                      <th className="px-3 py-2 font-medium">Asset</th>
                      <th className="px-3 py-2 text-right font-medium">Weight</th>
                      <th className="px-3 py-2 text-right font-medium">Risk contrib</th>
                      <th className="px-3 py-2 text-right font-medium">Ann. vol</th>
                      <th className="px-3 py-2 text-right font-medium">VaR 95%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle font-mono tabular-nums">
                    {portRisk.allocations.map((a) => (
                      <tr key={a.symbol} className="hover:bg-elevated/40">
                        <td className="px-3 py-2 font-semibold text-foreground">{a.symbol}</td>
                        <td className="px-3 py-2 text-right text-accent">{a.weight_pct.toFixed(1)}%</td>
                        <td className="px-3 py-2 text-right text-foreground">{a.risk_contribution_pct.toFixed(1)}%</td>
                        <td className="px-3 py-2 text-right text-secondary">{a.standalone_vol_pct.toFixed(1)}%</td>
                        <td className="px-3 py-2 text-right text-loss">{a.standalone_var_95_pct.toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto rounded-md border border-border-subtle">
                <div className="border-b border-border-subtle bg-canvas/60 px-3 py-2 text-xs font-medium text-foreground">
                  Pairwise daily return correlation matrix
                </div>
                <div className="p-2.5">
                  <table className="w-full border-separate border-spacing-1 text-center font-mono text-[11px] tabular-nums">
                    <thead>
                      <tr className="text-muted">
                        <th className="px-2 py-1 text-left" />
                        {portRisk.symbols.map((s) => (
                          <th key={s} className="px-1.5 py-1 font-medium text-secondary">
                            {s}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {portRisk.correlation_matrix.map((row) => (
                        <tr key={row.symbol}>
                          <td className="px-2 py-1.5 text-left font-semibold text-foreground">
                            {row.symbol}
                          </td>
                          {portRisk.symbols.map((col) => {
                            const v = row.values[col];
                            return (
                              <td
                                key={col}
                                className={`rounded px-1.5 py-1.5 ${
                                  row.symbol === col
                                    ? "bg-elevated text-muted"
                                    : corrCellClass(v)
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
          </div>
        ) : null}
      </section>
    </div>
  );
}
