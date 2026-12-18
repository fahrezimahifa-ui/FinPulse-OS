"use client";

import { AlertCircle, Download, GitBranch, Loader2, Play } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { downloadCsv } from "@/lib/csv";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchWalkForward } from "@/lib/api";
import { computePresetStartDate, formatCompactCurrency, formatEquity, formatRatio, formatSignedPct } from "@/lib/format";
import type { StrategyDefinition, UniverseAsset, WalkForwardResult } from "@/lib/types";
import type { DatePreset } from "./StrategyControlBar";

interface WalkForwardViewProps {
  selectedSymbol: string;
  selectedAsset: UniverseAsset | null;
  strategies: StrategyDefinition[];
  strategyId: string;
  onStrategyChange: (id: string) => void;
  feeBps: number;
  slippageBps: number;
  initialCapital: number;
}

export function WalkForwardView({
  selectedSymbol,
  selectedAsset,
  strategies,
  strategyId,
  onStrategyChange,
  feeBps,
  slippageBps,
  initialCapital,
}: WalkForwardViewProps) {
  const [trainBars, setTrainBars] = useState(252);
  const [testBars, setTestBars] = useState(63);
  const [windowPreset, setWindowPreset] = useState<DatePreset>("5Y");
  const [result, setResult] = useState<WalkForwardResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runWfo = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const startDate = computePresetStartDate(selectedAsset?.latest_date ?? null, windowPreset);
      const res = await fetchWalkForward({
        symbol: selectedSymbol,
        strategy_id: strategyId,
        train_bars: trainBars,
        test_bars: testBars,
        start_date: startDate,
        initial_capital: initialCapital,
        fee_bps: feeBps,
        slippage_bps: slippageBps,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Walk-forward optimization failed.");
    } finally {
      setLoading(false);
    }
  }, [selectedSymbol, selectedAsset?.latest_date, strategyId, trainBars, testBars, windowPreset, initialCapital, feeBps, slippageBps]);

  useEffect(() => {
    void runWfo();
  }, [runWfo]);

  const currency = result?.currency ?? selectedAsset?.currency ?? "USD";

  return (
    <div className="space-y-3.5">
      <section className="surface-panel rounded-lg p-3.5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[200px] flex-1 sm:max-w-[240px]">
            <label htmlFor="wfo-strategy" className="mb-1 block text-[11px] font-medium text-secondary">
              Strategy to optimize
            </label>
            <select
              id="wfo-strategy"
              value={strategyId}
              onChange={(e) => onStrategyChange(e.target.value)}
              className="h-9 w-full rounded-md border border-border-subtle bg-canvas px-2.5 text-xs font-medium text-foreground focus:border-accent focus:outline-none"
            >
              {strategies.map((s) => (
                <option key={s.id} value={s.id} className="bg-surface text-foreground">
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="w-[115px]">
            <label htmlFor="wfo-train" className="mb-1 block text-[11px] font-medium text-secondary">
              In-sample (bars)
            </label>
            <input
              id="wfo-train"
              type="number"
              min={60}
              max={756}
              step={21}
              value={trainBars}
              onChange={(e) => setTrainBars(Math.max(60, parseInt(e.target.value, 10) || 252))}
              className="h-9 w-full rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-foreground tabular-nums"
            />
          </div>

          <div className="w-[115px]">
            <label htmlFor="wfo-test" className="mb-1 block text-[11px] font-medium text-secondary">
              Out-of-sample
            </label>
            <input
              id="wfo-test"
              type="number"
              min={20}
              max={252}
              step={21}
              value={testBars}
              onChange={(e) => setTestBars(Math.max(20, parseInt(e.target.value, 10) || 63))}
              className="h-9 w-full rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-foreground tabular-nums"
            />
          </div>

          <div>
            <span className="mb-1 block text-[11px] font-medium text-secondary">Horizon</span>
            <div className="inline-flex h-9 rounded-md border border-border-subtle bg-canvas p-0.5">
              {(["3Y", "5Y", "MAX"] as DatePreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setWindowPreset(p)}
                  className={`rounded px-2.5 font-mono text-xs font-medium ${
                    windowPreset === p
                      ? "bg-elevated text-accent ring-1 ring-accent/40"
                      : "text-secondary hover:text-foreground"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="ml-auto">
            <button
              type="button"
              onClick={() => void runWfo()}
              disabled={loading}
              className="inline-flex h-9 min-w-[148px] items-center justify-center gap-1.5 rounded-md bg-accent px-3.5 text-xs font-semibold text-canvas hover:opacity-90 disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              <span>{loading ? "Optimizing…" : "Run walk-forward"}</span>
            </button>
          </div>
        </div>
        <p className="mt-2.5 border-t border-border-subtle pt-2 text-[11px] text-secondary">
          Rolling grid search fits parameters strictly on each in-sample window, then compounds performance strictly on unseen out-of-sample bars to quantify overfitting decay.
        </p>
      </section>

      {error ? (
        <div className="flex items-center justify-between rounded-lg border border-loss/40 bg-loss/10 px-3.5 py-2.5 text-xs text-foreground">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-loss" />
            {error}
          </span>
          <button type="button" onClick={() => void runWfo()} className="rounded border border-loss/50 px-2.5 py-1">
            Retry
          </button>
        </div>
      ) : null}

      {result ? (
        <>
          <section className="surface-panel grid grid-cols-2 divide-x divide-y divide-border-subtle rounded-lg sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
            <div className="p-3.5">
              <div className="text-[11px] text-secondary">OOS total return</div>
              <div className={`mt-1 font-mono text-lg font-semibold tabular-nums ${result.summary.oos_total_return_pct >= 0 ? "text-gain" : "text-loss"}`}>
                {formatSignedPct(result.summary.oos_total_return_pct)}
              </div>
              <div className="mt-1 font-mono text-[10px] text-muted tabular-nums">
                B&amp;H {formatSignedPct(result.summary.benchmark_total_return_pct, 1)}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] text-secondary">OOS CAGR</div>
              <div className="mt-1 font-mono text-lg font-semibold text-foreground tabular-nums">
                {formatSignedPct(result.summary.oos_cagr_pct)}
              </div>
              <div className="mt-1 font-mono text-[10px] text-muted tabular-nums">
                End {formatCompactCurrency(result.summary.oos_ending_equity, currency)}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] text-secondary">OOS Sharpe</div>
              <div className={`mt-1 font-mono text-lg font-semibold tabular-nums ${result.summary.oos_sharpe >= 0.8 ? "text-gain" : "text-foreground"}`}>
                {formatRatio(result.summary.oos_sharpe)}
              </div>
              <div className="mt-1 font-mono text-[10px] text-muted tabular-nums">
                Avg IS {formatRatio(result.summary.avg_is_sharpe)}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] text-secondary">WF efficiency</div>
              <div className={`mt-1 font-mono text-lg font-semibold tabular-nums ${result.summary.walk_forward_efficiency >= 0.5 ? "text-accent" : "text-warn"}`}>
                {formatRatio(result.summary.walk_forward_efficiency)}x
              </div>
              <div className="mt-1 font-mono text-[10px] text-muted">OOS / IS Sharpe</div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] text-secondary">OOS max drawdown</div>
              <div className="mt-1 font-mono text-lg font-semibold text-loss tabular-nums">
                {result.summary.oos_max_drawdown_pct.toFixed(2)}%
              </div>
              <div className="mt-1 font-mono text-[10px] text-muted tabular-nums">
                {result.folds_count} stitched folds
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] text-secondary">Positive folds</div>
              <div className="mt-1 font-mono text-lg font-semibold text-foreground tabular-nums">
                {result.summary.positive_oos_folds_pct.toFixed(1)}%
              </div>
              <div className="mt-1 font-mono text-[10px] text-muted">
                {result.train_bars}d IS / {result.test_bars}d OOS
              </div>
            </div>
          </section>

          <section className="surface-panel rounded-lg p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <GitBranch className="h-4 w-4 text-accent" />
                  Stitched out-of-sample equity curve — {result.symbol}
                </h2>
                <p className="font-mono text-[11px] text-secondary tabular-nums">
                  OOS window {result.oos_start_date} to {result.oos_end_date} across {result.folds_count} rolling folds
                </p>
              </div>
            </div>
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={result.oos_equity_curve} margin={{ top: 8, right: 24, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="wfoFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="#10b981" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(148,163,184,0.09)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#64748b", fontSize: 11, fontFamily: "var(--font-mono)" }}
                    tickLine={false}
                    minTickGap={52}
                    padding={{ left: 6, right: 16 }}
                  />
                  <YAxis
                    tickFormatter={(v: number) => formatCompactCurrency(v, currency)}
                    tick={{ fill: "#64748b", fontSize: 11, fontFamily: "var(--font-mono)" }}
                    tickLine={false}
                    axisLine={false}
                    width={68}
                    domain={["auto", "auto"]}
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
                    formatter={(val: number, name: string) => [formatEquity(val, currency), name]}
                  />
                  <Area
                    type="monotone"
                    dataKey="oos_equity"
                    name="Stitched OOS"
                    stroke="#10b981"
                    strokeWidth={2}
                    fill="url(#wfoFill)"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="benchmark_equity"
                    name="Buy & Hold"
                    stroke="#f59e0b"
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="surface-panel overflow-hidden rounded-lg">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-3.5 py-2 text-xs font-semibold text-foreground">
              <span>Walk-forward fold audit ({result.folds.length} folds)</span>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `finpulse_wfo_${result.symbol}_${result.strategy_id}_${result.oos_end_date}.csv`,
                    ["fold_id", "train_start", "train_end", "test_start", "test_end", "selected_params", "is_sharpe", "is_return_pct", "oos_sharpe", "oos_return_pct", "benchmark_return_pct"],
                    result.folds.map((f) => [
                      f.fold_id,
                      f.train_start,
                      f.train_end,
                      f.test_start,
                      f.test_end,
                      JSON.stringify(f.selected_params),
                      f.is_sharpe,
                      f.is_return_pct,
                      f.oos_sharpe,
                      f.oos_return_pct,
                      f.benchmark_return_pct,
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 rounded border border-border-subtle bg-elevated px-2.5 py-1 text-[11px] font-medium text-secondary transition-colors hover:border-accent hover:text-foreground"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
            </div>
            <div className="max-h-[300px] overflow-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-border-subtle text-[11px] text-secondary">
                    <th className="px-3.5 py-2 font-medium">Fold</th>
                    <th className="px-3 py-2 font-medium">In-sample train</th>
                    <th className="px-3 py-2 font-medium">Out-of-sample test</th>
                    <th className="px-3 py-2 font-medium">Selected IS parameters</th>
                    <th className="px-3 py-2 text-right font-medium">IS Sharpe</th>
                    <th className="px-3 py-2 text-right font-medium">OOS Sharpe</th>
                    <th className="px-3 py-2 text-right font-medium">OOS ret</th>
                    <th className="px-3.5 py-2 text-right font-medium">B&amp;H ret</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle font-mono tabular-nums">
                  {result.folds.map((f) => (
                    <tr key={f.fold_id} className="hover:bg-elevated/40">
                      <td className="px-3.5 py-2 text-muted">#{f.fold_id}</td>
                      <td className="px-3 py-2 text-secondary">
                        {f.train_start} → {f.train_end}
                      </td>
                      <td className="px-3 py-2 text-foreground">
                        {f.test_start} → {f.test_end}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-accent">
                        {Object.entries(f.selected_params)
                          .map(([k, v]) => `${k}=${v}`)
                          .join(", ")}
                      </td>
                      <td className="px-3 py-2 text-right text-secondary">{f.is_sharpe.toFixed(2)}</td>
                      <td className={`px-3 py-2 text-right font-medium ${f.oos_sharpe >= 0 ? "text-gain" : "text-loss"}`}>
                        {f.oos_sharpe.toFixed(2)}
                      </td>
                      <td className={`px-3 py-2 text-right font-medium ${f.oos_return_pct >= 0 ? "text-gain" : "text-loss"}`}>
                        {formatSignedPct(f.oos_return_pct)}
                      </td>
                      <td className="px-3.5 py-2 text-right text-secondary">
                        {formatSignedPct(f.benchmark_return_pct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
