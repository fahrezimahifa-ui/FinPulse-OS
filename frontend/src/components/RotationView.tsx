"use client";

import {
  AreaSeries,
  ColorType,
  createChart,
  LineSeries,
  LineStyle,
  type Time,
} from "lightweight-charts";
import { AlertCircle, BookOpen, Download, Loader2, Play, Repeat2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchRotationBacktest, isAbortError } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import {
  computePresetStartDate,
  formatCompactCurrency,
  formatEquity,
  formatRatio,
  formatSignedPct,
} from "@/lib/format";
import type { RotationResult, UniverseAsset } from "@/lib/types";
import { SegmentedControl } from "./SegmentedControl";

interface RotationViewProps {
  universe: UniverseAsset[];
  feeBps: number;
  slippageBps: number;
  initialCapital: number;
  onOpenBrief?: (payload: {
    context_type: "rotation";
    title: string;
    currency: string;
    start_date: string;
    end_date: string;
    metrics: Record<string, unknown>;
  }) => void;
}

const PRESET_BASKETS = {
  core: ["SPY", "QQQ", "IWM", "BBCA.JK", "BBRI.JK", "GLD", "TLT", "BTC-USD"],
  us: ["SPY", "QQQ", "IWM", "AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "JPM"],
  idx: ["^JKSE", "BBCA.JK", "BBRI.JK", "BMRI.JK", "TLKM.JK", "ASII.JK", "ICBP.JK", "UNVR.JK"],
} as const;

const HORIZON_OPTIONS = [
  { id: "3Y", label: "3Y" },
  { id: "5Y", label: "5Y" },
  { id: "MAX", label: "MAX" },
] as const;

const CURRENCY_OPTIONS = [
  { id: "USD", label: "USD" },
  { id: "IDR", label: "IDR" },
] as const;

export function RotationView({
  universe,
  feeBps,
  slippageBps,
  initialCapital,
  onOpenBrief,
}: RotationViewProps) {
  const [presetKey, setPresetKey] = useState<keyof typeof PRESET_BASKETS>("core");
  const [factor, setFactor] = useState<"momentum_3m" | "momentum_6m" | "sharpe_63d" | "inv_vol_mom">(
    "momentum_3m"
  );
  const [topK, setTopK] = useState(3);
  const [rebalanceDays, setRebalanceDays] = useState(21);
  const [trendFilter, setTrendFilter] = useState(true);
  const [baseCurrency, setBaseCurrency] = useState<"USD" | "IDR">("USD");
  const [horizon, setHorizon] = useState<"3Y" | "5Y" | "MAX">("5Y");

  const [result, setResult] = useState<RotationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chartElRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const latestDate = universe.find((u) => u.symbol === "SPY")?.latest_date ?? null;

  const runRotation = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const startDate = computePresetStartDate(latestDate, horizon);
      const validSet = new Set(universe.map((u) => u.symbol));
      const syms = PRESET_BASKETS[presetKey].filter((s) => validSet.size === 0 || validSet.has(s));
      const res = await fetchRotationBacktest(
        {
          symbols: [...syms],
          factor,
          top_k: topK,
          rebalance_days: rebalanceDays,
          trend_filter_200d: trendFilter,
          base_currency: baseCurrency,
          start_date: startDate,
          initial_capital: initialCapital,
          fee_bps: feeBps,
          slippage_bps: slippageBps,
        },
        controller.signal
      );
      setResult(res);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(err instanceof Error ? err.message : "Rotation backtest failed.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [presetKey, factor, topK, rebalanceDays, trendFilter, baseCurrency, horizon, latestDate, universe, initialCapital, feeBps, slippageBps]);

  useEffect(() => {
    void runRotation();
    return () => abortRef.current?.abort();
  }, [runRotation]);

  useEffect(() => {
    const el = chartElRef.current;
    if (!el || !result || result.equity_curve.length === 0) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#858FA3",
        fontFamily: "var(--font-inter), system-ui, sans-serif",
        fontSize: 11,
        attributionLogo: true,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "rgba(255,255,255,0.05)" },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderColor: "rgba(255,255,255,0.08)", timeVisible: false },
      width: el.clientWidth,
      height: 292,
    });

    const strat = chart.addSeries(AreaSeries, {
      lineColor: "#38BDF8",
      lineWidth: 2,
      topColor: "rgba(56,189,248,0.22)",
      bottomColor: "rgba(56,189,248,0.00)",
      priceFormat: {
        type: "custom",
        formatter: (v: number) => formatCompactCurrency(v, baseCurrency),
      },
    });
    strat.setData(result.equity_curve.map((p) => ({ time: p.date as Time, value: p.strategy_equity })));

    const ew = chart.addSeries(LineSeries, {
      color: "#F59E0B",
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      priceFormat: {
        type: "custom",
        formatter: (v: number) => formatCompactCurrency(v, baseCurrency),
      },
    });
    ew.setData(result.equity_curve.map((p) => ({ time: p.date as Time, value: p.benchmark_equity })));
    const nPts = result.equity_curve.length;
    const leftPad = Math.max(8, Math.round(nPts * 0.032));
    const rightPad = Math.max(6, Math.round(nPts * 0.02));
    chart.timeScale().setVisibleLogicalRange({
      from: -leftPad,
      to: nPts - 1 + rightPad,
    });

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) chart.applyOptions({ width: Math.floor(w) });
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [result, baseCurrency]);

  return (
    <div className="space-y-4">
      <section className="surface-panel p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <span className="mb-1.5 block text-[11.5px] font-medium text-muted">Universe preset</span>
            <SegmentedControl
              options={[
                { id: "core", label: "Cross-Border" },
                { id: "us", label: "US Tech & ETF" },
                { id: "idx", label: "IDX Blue-Chips" },
              ] as const}
              value={presetKey}
              onChange={setPresetKey}
              ariaLabel="Rotation universe preset"
              size="sm"
            />
          </div>

          <div className="min-w-[168px]">
            <label htmlFor="rot-factor" className="mb-1.5 block text-[11.5px] font-medium text-muted">
              Ranking factor
            </label>
            <select
              id="rot-factor"
              value={factor}
              onChange={(e) => setFactor(e.target.value as typeof factor)}
              className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-2.5 text-[12px] font-medium text-foreground"
            >
              <option value="momentum_3m">3M Momentum</option>
              <option value="momentum_6m">6M Momentum</option>
              <option value="sharpe_63d">63D Sharpe</option>
              <option value="inv_vol_mom">Vol-Adjusted Mom</option>
            </select>
          </div>

          <div className="w-[74px]">
            <label htmlFor="rot-topk" className="mb-1.5 block text-[11.5px] font-medium text-muted">
              Top K
            </label>
            <input
              id="rot-topk"
              type="number"
              min={1}
              max={6}
              value={topK}
              onChange={(e) => setTopK(Math.min(6, Math.max(1, parseInt(e.target.value, 10) || 3)))}
              className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-2.5 text-[12.5px] text-foreground tabular-nums"
            />
          </div>

          <div className="w-[116px]">
            <label htmlFor="rot-reb" className="mb-1.5 block text-[11.5px] font-medium text-muted">
              Rebalance
            </label>
            <select
              id="rot-reb"
              value={rebalanceDays}
              onChange={(e) => setRebalanceDays(Number(e.target.value))}
              className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-2 text-[12px] text-foreground"
            >
              <option value={21}>Monthly (21d)</option>
              <option value={63}>Quarterly (63d)</option>
            </select>
          </div>

          <div>
            <span className="mb-1.5 block text-[11.5px] font-medium text-muted">Base FX</span>
            <SegmentedControl
              options={CURRENCY_OPTIONS}
              value={baseCurrency}
              onChange={setBaseCurrency}
              ariaLabel="Rotation base currency"
              size="sm"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-[11.5px] font-medium text-muted">Horizon</span>
            <SegmentedControl
              options={HORIZON_OPTIONS}
              value={horizon}
              onChange={setHorizon}
              ariaLabel="Rotation horizon"
              size="sm"
            />
          </div>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => void runRotation()}
              disabled={loading}
              className="btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-[12.5px] font-medium"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              <span>Run</span>
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-[12px] text-muted">
          <span>
            Ranks assets strictly at rebalance close, rotates into Top-{topK} at next-bar open with full fee &amp; slippage accounting.
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-secondary hover:text-foreground">
              <input
                type="checkbox"
                checked={trendFilter}
                onChange={(e) => setTrendFilter(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#38BDF8]"
              />
              200D SMA cash filter
            </label>
            {onOpenBrief ? (
              <button
                type="button"
                disabled={!result}
                onClick={() => {
                  if (!result) return;
                  onOpenBrief({
                    context_type: "rotation",
                    title: `Top-${result.top_k} ${result.factor} Rotation (${presetKey.toUpperCase()})`,
                    currency: result.base_currency,
                    start_date: result.start_date,
                    end_date: result.end_date,
                    metrics: { ...result.metrics },
                  });
                }}
                className="btn-secondary inline-flex h-7 items-center gap-1.5 px-2.5 text-[11.5px] font-medium disabled:opacity-45"
              >
                <BookOpen className="h-3 w-3" strokeWidth={1.7} />
                <span>Brief</span>
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {error ? (
        <div className="flex items-center justify-between rounded-[10px] bg-loss/12 px-4 py-3 text-[12.5px] text-foreground">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-loss" />
            {error}
          </span>
          <button type="button" onClick={() => void runRotation()} className="btn-secondary px-3 py-1 text-[12px]">
            Retry
          </button>
        </div>
      ) : null}

      {result ? (
        <div className={`space-y-4 transition-opacity duration-150 ${loading ? "opacity-65" : "opacity-100"}`}>
          <section className="surface-panel grid grid-cols-2 divide-x divide-y divide-border-subtle sm:grid-cols-5 sm:divide-y-0">
            <div className="p-5">
              <div className="text-[11.5px] text-muted">Rotation return</div>
              <div className={`mt-1 text-[22px] font-normal tabular-nums ${result.metrics.total_return_pct >= 0 ? "text-gain" : "text-loss"}`}>
                {formatSignedPct(result.metrics.total_return_pct)}
              </div>
              <div className="text-[11px] text-muted tabular-nums">
                EW {formatSignedPct(result.metrics.benchmark_return_pct, 1)}
              </div>
            </div>
            <div className="p-5">
              <div className="text-[11.5px] text-muted">CAGR</div>
              <div className="mt-1 text-[22px] font-normal text-foreground tabular-nums">
                {formatSignedPct(result.metrics.cagr_pct)}
              </div>
              <div className="text-[11px] text-muted tabular-nums">
                End {formatCompactCurrency(result.metrics.ending_equity, baseCurrency)}
              </div>
            </div>
            <div className="p-5">
              <div className="text-[11.5px] text-muted">Sharpe / Sortino</div>
              <div className="mt-1 text-[22px] font-normal text-foreground tabular-nums">
                {formatRatio(result.metrics.sharpe_ratio)}
              </div>
              <div className="text-[11px] text-muted tabular-nums">
                Sortino {formatRatio(result.metrics.sortino_ratio)}
              </div>
            </div>
            <div className="p-5">
              <div className="text-[11.5px] text-muted">Max drawdown</div>
              <div className="mt-1 text-[22px] font-normal text-loss tabular-nums">
                {result.metrics.max_drawdown_pct.toFixed(2)}%
              </div>
              <div className="text-[11px] text-muted tabular-nums">
                {result.metrics.max_drawdown_duration_days ?? 0}d dur
              </div>
            </div>
            <div className="col-span-2 p-5 sm:col-span-1">
              <div className="text-[11.5px] text-muted">Rebalances &amp; fees</div>
              <div className="mt-1 text-[22px] font-normal text-foreground tabular-nums">
                {result.rebalances_count}
              </div>
              <div className="text-[11px] text-muted tabular-nums">
                Fees {formatCompactCurrency(result.metrics.total_fees_paid, baseCurrency)}
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1.55fr_1fr]">
            <section className="surface-panel p-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-[15px] font-medium text-foreground">
                  <Repeat2 className="h-4 w-4 text-accent" strokeWidth={1.75} />
                  Rotation equity vs equal-weight universe
                </h3>
                <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-secondary">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-[2px] w-3.5 rounded-full bg-accent" />
                    Rotation
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0 w-3.5 border-t-[1.5px] border-dashed border-benchmark" />
                    Equal-weight
                  </span>
                  <span className="text-muted tabular-nums">
                    {result.start_date} → {result.end_date} ({result.base_currency})
                  </span>
                </div>
              </div>
              <div ref={chartElRef} className="h-[292px] w-full overflow-hidden rounded-[10px] border border-border-subtle bg-canvas/40" />
            </section>

            {/* Live Ranked Signal Table */}
            <section className="surface-panel overflow-hidden">
              <div className="border-b border-border-subtle px-5 py-4">
                <h3 className="text-[14px] font-medium text-foreground">Current live signal ranking</h3>
                <p className="mt-0.5 text-[11.5px] text-muted">
                  Next-open target weights as of {result.end_date}
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-border-subtle bg-canvas/35 text-[11px] font-medium text-muted">
                      <th className="px-5 py-2.5">Asset</th>
                      <th className="px-3 py-2.5 text-right">Score</th>
                      <th className="px-3 py-2.5">200D</th>
                      <th className="px-5 py-2.5 text-right">Target</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle tabular-nums">
                    {result.latest_signal.map((row) => (
                      <tr key={row.symbol} className={row.target_weight_pct > 0 ? "bg-accent/[0.06]" : ""}>
                        <td className="px-5 py-2 font-mono font-medium text-foreground">{row.symbol}</td>
                        <td className={`px-3 py-2 text-right ${row.score >= 0 ? "text-gain" : "text-loss"}`}>
                          {factor.includes("momentum") ? formatSignedPct(row.score, 1) : row.score.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-[11px]">
                          <span className={row.above_200d ? "text-gain" : "text-loss"}>
                            {row.above_200d ? "Above" : "Below"}
                          </span>
                        </td>
                        <td className="px-5 py-2 text-right font-medium text-accent">
                          {row.target_weight_pct > 0 ? `${row.target_weight_pct.toFixed(1)}%` : "Cash"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Rebalance Audit Log */}
          <section className="surface-panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-border-subtle px-6 py-4">
              <h3 className="text-[14px] font-medium text-foreground">
                Recent rebalance log ({result.rebalance_log.length} shown)
              </h3>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `finpulse_rotation_${presetKey}_${factor}_${result.end_date}.csv`,
                    ["date", "equity", "cash_weight_pct", "holdings"],
                    result.rebalance_log.map((r) => [
                      r.date,
                      r.equity_at_rebalance,
                      r.cash_weight_pct,
                      r.holdings.map((h) => `${h.symbol}:${h.weight_pct}%`).join(" | "),
                    ])
                  )
                }
                className="btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[11.5px] font-medium"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Export CSV</span>
              </button>
            </div>
            <div className="max-h-[260px] overflow-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-[12.5px]">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-border-subtle text-[11.5px] font-medium text-muted">
                    <th className="px-6 py-2.5">Rebalance date</th>
                    <th className="px-3 py-2.5 text-right">Portfolio equity</th>
                    <th className="px-3 py-2.5 text-right">Cash</th>
                    <th className="px-6 py-2.5">Allocated holdings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle tabular-nums">
                  {result.rebalance_log.map((r) => (
                    <tr key={r.date} className="hover:bg-white/[0.025]">
                      <td className="px-6 py-2 font-mono text-[12px] text-foreground">{r.date}</td>
                      <td className="px-3 py-2 text-right text-foreground">
                        {formatEquity(r.equity_at_rebalance, baseCurrency)}
                      </td>
                      <td className="px-3 py-2 text-right text-secondary">{r.cash_weight_pct.toFixed(1)}%</td>
                      <td className="px-6 py-2 font-mono text-[11.5px] text-accent">
                        {r.holdings.length > 0
                          ? r.holdings.map((h) => `${h.symbol} (${h.weight_pct.toFixed(0)}%)`).join(", ")
                          : "100% Cash (200D filter)"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : !error ? (
        <div className="space-y-4" aria-busy="true">
          <div className="skeleton h-[106px]" />
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1.55fr_1fr]">
            <div className="skeleton h-[358px]" />
            <div className="skeleton h-[358px]" />
          </div>
          <div className="skeleton h-[260px]" />
        </div>
      ) : null}
    </div>
  );
}
