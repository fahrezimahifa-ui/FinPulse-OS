"use client";

import { AlertCircle, BookOpen, Loader2, ShieldAlert, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import type {
  AssetRiskResult,
  FrontierPoint,
  PortfolioRiskResult,
  PortfolioWeightingMethod,
  UniverseAsset,
} from "@/lib/types";
import { SegmentedControl } from "./SegmentedControl";
import { MetricHelp } from "./MetricHelp";
import type { DatePreset } from "./StrategyControlBar";

const HORIZON_OPTIONS = [
  { id: "1Y", label: "1Y" },
  { id: "3Y", label: "3Y" },
  { id: "5Y", label: "5Y" },
  { id: "MAX", label: "MAX" },
] as const;

const CURRENCY_OPTIONS = [
  { id: "LOCAL", label: "Local" },
  { id: "USD", label: "USD" },
  { id: "IDR", label: "IDR" },
] as const;

const WEIGHTING_LABELS: Array<{ id: PortfolioWeightingMethod; label: string }> = [
  { id: "inverse_vol", label: "Inv-Vol" },
  { id: "erc", label: "ERC Parity" },
  { id: "hrp", label: "HRP" },
  { id: "max_sharpe", label: "Max-Sharpe" },
  { id: "min_vol", label: "Min-Vol" },
  { id: "equal", label: "Equal" },
  { id: "custom", label: "Custom" },
];

interface RiskPortfolioViewProps {
  selectedSymbol: string;
  selectedAsset: UniverseAsset | null;
  universe: UniverseAsset[];
  datePreset: DatePreset;
  onOpenBrief?: (payload: {
    context_type: "portfolio";
    title: string;
    currency: string;
    start_date: string;
    end_date: string;
    metrics: Record<string, unknown>;
  }) => void;
}

const DEFAULT_PORTFOLIO = ["SPY", "BBCA.JK", "GLD", "TLT", "BTC-USD"];

function corrCellClass(val: number): string {
  if (val >= 0.85) return "bg-loss/28 text-foreground font-medium";
  if (val >= 0.5) return "bg-loss/14 text-loss";
  if (val >= 0.2) return "bg-warn/12 text-warn";
  if (val <= -0.2) return "bg-accent/20 text-accent font-medium";
  return "bg-well text-secondary";
}

function EfficientFrontierSvg({
  curve,
  anchors,
}: {
  curve: FrontierPoint[];
  anchors: FrontierPoint[];
}) {
  const [hovered, setHovered] = useState<FrontierPoint | null>(null);
  const allPts = [...curve, ...anchors];
  if (allPts.length < 2) return null;

  const W = 420;
  const H = 192;
  const padL = 42;
  const padR = 16;
  const padT = 16;
  const padB = 28;

  const vols = allPts.map((p) => p.annualized_vol_pct);
  const rets = allPts.map((p) => p.annualized_return_pct);
  const minV = Math.max(0, Math.min(...vols) - 1.5);
  const maxV = Math.max(...vols) + 1.5;
  const minR = Math.min(...rets) - 2.0;
  const maxR = Math.max(...rets) + 2.0;

  const x = (v: number) => padL + ((v - minV) / Math.max(maxV - minV, 0.1)) * (W - padL - padR);
  const y = (r: number) => H - padB - ((r - minR) / Math.max(maxR - minR, 0.1)) * (H - padT - padB);

  const pathD = curve
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${x(p.annualized_vol_pct).toFixed(1)},${y(p.annualized_return_pct).toFixed(1)}`)
    .join(" ");

  const anchorColor = (lbl?: string) => {
    if (lbl === "Active") return "#38BDF8";
    if (lbl === "Max-Sharpe") return "#34D399";
    if (lbl === "Min-Vol") return "#F59E0B";
    if (lbl === "HRP") return "#A78BFA";
    return "#E2E8F0";
  };

  const tipX = hovered ? Math.min(220, Math.max(10, ((x(hovered.annualized_vol_pct) - padL) / (W - padL - padR)) * 230)) : 0;

  return (
    <div className="relative" onMouseLeave={() => setHovered(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[192px] w-full select-none" role="img" aria-label="Markowitz efficient frontier">
        {[0, 0.5, 1].map((t) => {
          const yy = padT + t * (H - padT - padB);
          const val = maxR - t * (maxR - minR);
          return (
            <g key={t}>
              <line x1={padL} y1={yy} x2={W - padR} y2={yy} stroke="rgba(255,255,255,0.06)" />
              <text x={padL - 6} y={yy + 3.5} textAnchor="end" fill="#858FA3" fontSize="9.5" className="tabular-nums">
                {val.toFixed(0)}%
              </text>
            </g>
          );
        })}
        {[0, 0.5, 1].map((t) => {
          const xx = padL + t * (W - padL - padR);
          const val = minV + t * (maxV - minV);
          return (
            <text key={t} x={xx} y={H - 8} textAnchor="middle" fill="#858FA3" fontSize="9.5" className="tabular-nums">
              {val.toFixed(0)}% vol
            </text>
          );
        })}
        <path className="chart-line-draw" d={pathD} fill="none" stroke="rgba(180,188,203,0.45)" strokeWidth="1.8" strokeDasharray="4 3" />
        {anchors.map((a, idx) => {
          const cx = x(a.annualized_vol_pct);
          const cy = y(a.annualized_return_pct);
          const isActive = a.label === "Active";
          const isH = hovered?.label === a.label;
          const dimmed = hovered !== null && !isH;
          return (
            <g
              key={a.label}
              onMouseEnter={() => setHovered(a)}
              style={{ cursor: "pointer", opacity: dimmed ? 0.42 : 1, transition: "opacity 130ms ease" }}
            >
              <circle cx={cx} cy={cy} r={12} fill="transparent" />
              <circle
                className="chart-dot-pop"
                style={{ ["--i" as string]: idx }}
                cx={cx}
                cy={cy}
                r={isH ? 7.2 : isActive ? 6 : 4.2}
                fill={anchorColor(a.label)}
                stroke="#090A0D"
                strokeWidth="1.5"
              />
              {isActive || a.label === "Max-Sharpe" || a.label === "Min-Vol" ? (
                <text
                  x={cx + (cx > W - 85 ? -8 : 8)}
                  y={cy + (isActive ? -6 : 3)}
                  textAnchor={cx > W - 85 ? "end" : "start"}
                  fill={anchorColor(a.label)}
                  fontSize="9.5"
                  fontWeight={isActive ? "600" : "500"}
                >
                  {a.label}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {hovered && (
        <div
          className="chart-tooltip-glide pointer-events-none absolute left-2 top-1 z-10 min-w-[164px] rounded-[9px] border border-border-strong bg-elevated/95 px-2.5 py-1.5 text-[11px] shadow-xl backdrop-blur-xs tabular-nums"
          style={{ transform: `translate3d(${tipX}px, 0, 0)` }}
        >
          <div className="font-medium text-foreground">{hovered.label}</div>
          <div className="mt-0.5 flex justify-between gap-3 text-secondary">
            <span>Return / Vol</span>
            <span className="text-foreground">{hovered.annualized_return_pct.toFixed(1)}% / {hovered.annualized_vol_pct.toFixed(1)}%</span>
          </div>
          <div className="flex justify-between gap-3 text-secondary">
            <span>Sharpe</span>
            <span className="font-medium text-accent">{hovered.sharpe_ratio.toFixed(2)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function RiskPortfolioView({
  selectedSymbol,
  selectedAsset,
  universe,
  datePreset,
  onOpenBrief,
}: RiskPortfolioViewProps) {
  const [localPreset, setLocalPreset] = useState<DatePreset>(datePreset);
  const [baseCurrency, setBaseCurrency] = useState<"LOCAL" | "USD" | "IDR">("USD");
  const [assetRisk, setAssetRisk] = useState<AssetRiskResult | null>(null);
  const [assetLoading, setAssetLoading] = useState(false);
  const [assetError, setAssetError] = useState<string | null>(null);

  const [basket, setBasket] = useState<string[]>(DEFAULT_PORTFOLIO);
  const [weighting, setWeighting] = useState<PortfolioWeightingMethod>("erc");
  const [customWeights, setCustomWeights] = useState<Record<string, number>>({
    SPY: 30,
    "BBCA.JK": 20,
    GLD: 20,
    TLT: 20,
    "BTC-USD": 10,
  });
  const [portRisk, setPortRisk] = useState<PortfolioRiskResult | null>(null);
  const [portLoading, setPortLoading] = useState(false);
  const [portError, setPortError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const assetAbortRef = useRef<AbortController | null>(null);
  const portAbortRef = useRef<AbortController | null>(null);

  const loadAssetRisk = useCallback(async () => {
    assetAbortRef.current?.abort();
    const controller = new AbortController();
    assetAbortRef.current = controller;

    setAssetLoading(true);
    setAssetError(null);
    try {
      const startDate = computePresetStartDate(selectedAsset?.latest_date ?? null, localPreset);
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
  }, [selectedSymbol, selectedAsset?.latest_date, localPreset]);

  const loadPortfolioRisk = useCallback(
    async (syms = basket, w = weighting, cw = customWeights, bc = baseCurrency, hp = localPreset) => {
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
        const startDate = computePresetStartDate(selectedAsset?.latest_date ?? null, hp);
        const res = await fetchPortfolioRisk(
          {
            symbols: syms,
            weighting: w,
            custom_weights: w === "custom" ? cw : undefined,
            base_currency: bc,
            calendar_mode: "bday_ffill",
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
    [basket, weighting, customWeights, baseCurrency, localPreset, selectedAsset?.latest_date]
  );

  useEffect(() => {
    void loadAssetRisk();
    return () => assetAbortRef.current?.abort();
  }, [loadAssetRisk]);

  useEffect(() => {
    void loadPortfolioRisk();
    return () => portAbortRef.current?.abort();
    // Only auto-trigger on discrete selector changes; Custom sliders trigger on Recompute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basket, weighting, baseCurrency, localPreset]);

  function toggleBasketSymbol(sym: string) {
    setBasket((prev) => {
      if (prev.includes(sym)) {
        if (prev.length <= 2) return prev;
        return prev.filter((s) => s !== sym);
      }
      if (prev.length >= 8) return prev;
      setCustomWeights((cw) => ({ ...cw, [sym]: cw[sym] ?? 15 }));
      return [...prev, sym];
    });
  }

  function handleCsvHoldingsImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      const validSyms = new Set(universe.map((u) => u.symbol.toUpperCase()));
      const nextWeights: Record<string, number> = {};
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const [rawSym, rawW] = line.split(/[,\t;]/).map((s) => s.trim());
        const sym = rawSym?.toUpperCase();
        const w = parseFloat(rawW);
        if (sym && validSyms.has(sym) && Number.isFinite(w) && w > 0) {
          nextWeights[sym] = w;
        }
      }
      const keys = Object.keys(nextWeights).slice(0, 8);
      if (keys.length >= 2) {
        setBasket(keys);
        setCustomWeights(nextWeights);
        setWeighting("custom");
        void loadPortfolioRisk(keys, "custom", nextWeights, baseCurrency, localPreset);
      } else {
        setPortError("CSV must contain at least 2 valid lakehouse rows formatted as: SYMBOL,WEIGHT (e.g. SPY,40).");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  const displayCur = baseCurrency === "IDR" ? "IDR" : "USD";
  const tail = assetRisk?.tail_risk;
  const customWeightSum = useMemo(
    () => basket.reduce((acc, s) => acc + Math.max(0, customWeights[s] ?? 0), 0),
    [basket, customWeights]
  );

  return (
    <div className="space-y-4">
      {/* Section 1: Single-Asset Tail Risk (VaR / CVaR) */}
      <section className="surface-panel p-6">
        <div className="flex flex-col gap-3 border-b border-border-subtle pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="inline-flex flex-wrap items-center gap-1.5 text-[15px] font-medium tracking-[-0.015em] text-foreground">
              Tail risk &amp; VaR/CVaR audit{" "}
              <span className="font-mono text-accent">{selectedSymbol}</span>
              <MetricHelp
                title="VaR vs CVaR (Expected Shortfall)"
                body="VaR 95% marks the 1-day loss threshold exceeded only 5% of days. CVaR averages the losses strictly worse than VaR, capturing fat-tail crash severity."
                align="left"
              />
            </h2>
            <p className="mt-0.5 text-[12px] text-muted tabular-nums">
              {assetRisk
                ? `${assetRisk.start_date} to ${assetRisk.end_date} (${assetRisk.tail_risk.observations.toLocaleString()} daily returns, 10,000 Student-t Monte Carlo paths)`
                : "Computing Historical, Parametric, Cornish-Fisher, and Monte Carlo tail quantiles…"}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <SegmentedControl
              options={HORIZON_OPTIONS}
              value={localPreset}
              onChange={setLocalPreset}
              ariaLabel="Risk analysis window"
              size="xs"
            />
            {assetLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" /> : null}
          </div>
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
            <div className="skeleton h-[296px] rounded-[10px]" />
            <div className="skeleton h-[296px] rounded-[10px]" />
          </div>
        ) : tail ? (
          <div className="panel-enter mt-4 grid grid-cols-1 gap-5 xl:grid-cols-[1.15fr_1fr]">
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
                    <Bar dataKey="count" radius={[3, 3, 0, 0]} animationDuration={240}>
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

      {/* Section 2: FX-Adjusted Cross-Border Portfolio Optimizer */}
      <section className="surface-panel p-6">
        <div className="flex flex-col gap-3 border-b border-border-subtle pb-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-[15px] font-medium tracking-[-0.015em] text-foreground">
              <ShieldAlert className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
              FX-adjusted portfolio optimizer &amp; diversification lab
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Business-day forward-filled alignment across US, IDX, and Crypto with optional USDIDR=X conversion, ERC/HRP optimization, and efficient frontier.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <SegmentedControl
              options={CURRENCY_OPTIONS}
              value={baseCurrency}
              onChange={setBaseCurrency}
              ariaLabel="Base currency conversion"
              size="xs"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt"
              onChange={handleCsvHoldingsImport}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary inline-flex h-8 items-center gap-1.5 px-2.5 text-[11.5px] font-medium"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Import CSV</span>
            </button>
            {onOpenBrief ? (
              <button
                type="button"
                disabled={!portRisk}
                onClick={() => {
                  if (!portRisk) return;
                  onOpenBrief({
                    context_type: "portfolio",
                    title: `${portRisk.weighting.toUpperCase()} Basket (${portRisk.symbols.join(", ")})`,
                    currency: displayCur,
                    start_date: portRisk.start_date,
                    end_date: portRisk.end_date,
                    metrics: {
                      cagr_pct: portRisk.cagr_pct,
                      sharpe_ratio: portRisk.sharpe_ratio,
                      annualized_volatility_pct: portRisk.tail_risk.annualized_volatility_pct,
                      var_95_pct: portRisk.tail_risk.historical.var_95_pct,
                      cvar_95_pct: portRisk.tail_risk.historical.cvar_95_pct,
                      diversification_benefit_pct: portRisk.diversification_benefit_pct,
                      max_drawdown_pct: portRisk.max_drawdown_pct,
                      overlapping_days: portRisk.overlapping_days,
                      fx_drag_pct: portRisk.fx_drag_pct,
                    },
                  });
                }}
                className="btn-secondary inline-flex h-8 items-center gap-1.5 px-2.5 text-[11.5px] font-medium disabled:opacity-45"
              >
                <BookOpen className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Brief</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Optimizer Method Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap gap-1.5">
            {WEIGHTING_LABELS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setWeighting(opt.id)}
                className={`tap-press rounded-[7px] px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer ${
                  weighting === opt.id
                    ? "bg-elevated text-foreground ring-1 ring-white/[0.12]"
                    : "bg-canvas text-muted hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadPortfolioRisk(basket, weighting, customWeights, baseCurrency, localPreset)}
            disabled={portLoading}
            className="btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-[12px] font-medium"
          >
            {portLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>Recompute</span>
          </button>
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

        {/* Custom Weights Editor */}
        {weighting === "custom" ? (
          <div className="inner-well mt-3 space-y-2 p-4">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="font-medium text-secondary">Custom weights (auto-normalized to 100%)</span>
              <span className="text-muted tabular-nums">Sum: {customWeightSum.toFixed(0)}</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
              {basket.map((sym) => (
                <label key={sym} className="flex items-center justify-between gap-2 rounded-[7px] bg-canvas px-2.5 py-1.5">
                  <span className="font-mono text-[11.5px] text-foreground">{sym}</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={customWeights[sym] ?? 20}
                    onChange={(e) =>
                      setCustomWeights((prev) => ({
                        ...prev,
                        [sym]: Math.max(0, parseFloat(e.target.value) || 0),
                      }))
                    }
                    className="h-7 w-14 rounded-[5px] border border-border-subtle bg-surface px-1.5 text-right text-[12px] text-foreground tabular-nums"
                  />
                </label>
              ))}
            </div>
          </div>
        ) : null}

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
            key={`${portRisk.weighting}-${portRisk.base_currency}-${portRisk.symbols.join(",")}`}
            className={`panel-enter mt-4 space-y-4 transition-opacity duration-150 ${
              portLoading ? "opacity-65" : "opacity-100"
            }`}
          >
            {/* Portfolio KPI Bar */}
            <div className="inner-well grid grid-cols-2 divide-x divide-y divide-border-subtle sm:grid-cols-5 sm:divide-y-0">
              <div className="p-4">
                <div className="text-[11.5px] text-muted">CAGR ({displayCur})</div>
                <div className={`mt-1 text-[20px] font-normal tabular-nums ${portRisk.cagr_pct >= 0 ? "text-gain" : "text-loss"}`}>
                  {formatSignedPct(portRisk.cagr_pct)}
                </div>
                <div className="mt-0.5 text-[11px] text-muted tabular-nums">
                  {portRisk.fx_drag_pct !== null && portRisk.fx_drag_pct !== undefined
                    ? `FX impact ${formatSignedPct(portRisk.fx_drag_pct, 2).replace("%", " pp")}`
                    : `${portRisk.overlapping_days} bdays`}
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
                  +{portRisk.days_recovered ?? 0}d recovered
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

            {/* Growth Curve + Efficient Frontier */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.35fr_1fr]">
              <div className="inner-well p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="font-medium text-secondary">
                    Cumulative portfolio growth ({portRisk.weighting.toUpperCase()}, {baseCurrency})
                  </span>
                  <span className="text-muted tabular-nums">
                    {formatEquity(portRisk.initial_capital, displayCur)} →{" "}
                    <span className={portRisk.ending_equity >= portRisk.initial_capital ? "font-medium text-gain" : "font-medium text-loss"}>
                      {formatEquity(portRisk.ending_equity, displayCur)}
                    </span>
                  </span>
                </div>
                <div className="h-[192px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={portRisk.equity_curve} margin={{ top: 6, right: 12, left: 2, bottom: 0 }}>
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
                      />
                      <YAxis
                        tickFormatter={(v: number) => formatCompactCurrency(v, displayCur)}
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
                        formatter={(val: number) => [formatEquity(val, displayCur), "Portfolio Equity"]}
                      />
                      <Area
                        type="monotone"
                        dataKey="portfolio_equity"
                        stroke="#34D399"
                        strokeWidth={1.9}
                        fill="url(#portEqFill)"
                        animationDuration={220}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {portRisk.efficient_frontier ? (
                <div className="inner-well p-4">
                  <div className="mb-2 flex items-center justify-between text-[12px]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-secondary">
                      Markowitz efficient frontier
                      <MetricHelp
                        title="Efficient Frontier"
                        body="Dashed curve of long-only portfolios with the lowest volatility for each target return. Compare Min-Vol, Max-Sharpe (tangency), and your active allocation."
                        align="left"
                      />
                    </span>
                    <span className="text-[11px] text-muted">Long-only feasible</span>
                  </div>
                  <EfficientFrontierSvg
                    curve={portRisk.efficient_frontier.curve}
                    anchors={portRisk.efficient_frontier.anchors}
                  />
                </div>
              ) : null}
            </div>

            {/* Allocations + Correlation Matrix */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <div className="overflow-x-auto">
                <div className="mb-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                  Weights &amp; Euler risk contributions
                  <MetricHelp
                    title="ERC Parity & HRP"
                    body="Equal Risk Contribution (ERC) balances each asset's Euler share of total volatility (so every row hits ~20% in a 5-asset basket). HRP clusters correlated assets via a dendrogram before recursive bisection."
                    align="left"
                  />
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
                              className={`rounded-[6px] px-1.5 py-1.5 ${corrCellClass(v)}`}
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
