"use client";

import { AlertCircle, CheckCircle2, Download, GitBranch, Loader2, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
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
import { fetchWalkForward, isAbortError } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import {
  computePresetStartDate,
  formatCompactCurrency,
  formatEquity,
  formatRatio,
  formatSignedPct,
} from "@/lib/format";
import type { StrategyDefinition, UniverseAsset, WalkForwardResult } from "@/lib/types";
import { HatchedProgressBar } from "./MicroCharts";
import { SegmentedControl } from "./SegmentedControl";
import { MetricHelp } from "./MetricHelp";
import type { DatePreset } from "./StrategyControlBar";

const HORIZON_OPTIONS = [
  { id: "3Y", label: "3Y" },
  { id: "5Y", label: "5Y" },
  { id: "MAX", label: "MAX" },
] as const;

const WINDOW_MODE_OPTIONS = [
  { id: "rolling", label: "Rolling" },
  { id: "expanding", label: "Expanding" },
] as const;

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
  const [trainBarsInput, setTrainBarsInput] = useState("252");
  const [testBarsInput, setTestBarsInput] = useState("63");
  const [appliedTrain, setAppliedTrain] = useState(252);
  const [appliedTest, setAppliedTest] = useState(63);
  const [windowMode, setWindowMode] = useState<"rolling" | "expanding">("rolling");
  const [windowPreset, setWindowPreset] = useState<DatePreset>("5Y");
  const [result, setResult] = useState<WalkForwardResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const runWfo = useCallback(
    async (trainOverride?: number, testOverride?: number) => {
      const train = Math.min(756, Math.max(60, trainOverride ?? appliedTrain));
      const test = Math.min(252, Math.max(20, testOverride ?? appliedTest));
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      try {
        const startDate = computePresetStartDate(selectedAsset?.latest_date ?? null, windowPreset);
        const res = await fetchWalkForward(
          {
            symbol: selectedSymbol,
            strategy_id: strategyId,
            train_bars: train,
            test_bars: test,
            window_mode: windowMode,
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
        setError(err instanceof Error ? err.message : "Walk-forward optimization failed.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [
      selectedSymbol,
      selectedAsset?.latest_date,
      strategyId,
      appliedTrain,
      appliedTest,
      windowMode,
      windowPreset,
      initialCapital,
      feeBps,
      slippageBps,
    ]
  );

  useEffect(() => {
    void runWfo();
    return () => abortRef.current?.abort();
  }, [runWfo]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsedTrain = Math.min(756, Math.max(60, parseInt(trainBarsInput, 10) || 252));
    const parsedTest = Math.min(252, Math.max(20, parseInt(testBarsInput, 10) || 63));
    setTrainBarsInput(String(parsedTrain));
    setTestBarsInput(String(parsedTest));
    if (parsedTrain !== appliedTrain || parsedTest !== appliedTest) {
      setAppliedTrain(parsedTrain);
      setAppliedTest(parsedTest);
    } else {
      void runWfo(parsedTrain, parsedTest);
    }
  }

  const isDirty =
    Number(trainBarsInput) !== appliedTrain || Number(testBarsInput) !== appliedTest;
  const currency = result?.currency ?? selectedAsset?.currency ?? "USD";
  const posFoldRatio = result
    ? Math.max(0.05, Math.min(0.95, result.summary.positive_oos_folds_pct / 100))
    : 0.5;

  return (
    <div className="space-y-4">
      <section className="surface-panel p-5">
        <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[190px] flex-1 sm:max-w-[230px]">
            <label htmlFor="wfo-strategy" className="mb-1.5 block text-[11.5px] font-medium text-muted">
              Strategy to optimize
            </label>
            <select
              id="wfo-strategy"
              value={strategyId}
              onChange={(e) => onStrategyChange(e.target.value)}
              className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-3 text-[12.5px] font-medium text-foreground focus:border-border-strong focus:outline-none"
            >
              {strategies.map((s) => (
                <option key={s.id} value={s.id} className="bg-surface text-foreground">
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="w-[104px]">
            <label htmlFor="wfo-train" className="mb-1.5 block text-[11.5px] font-medium text-muted">
              In-sample (bars)
            </label>
            <input
              id="wfo-train"
              type="number"
              min={60}
              max={756}
              step={21}
              value={trainBarsInput}
              onChange={(e) => setTrainBarsInput(e.target.value)}
              className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-2.5 text-[12.5px] text-foreground tabular-nums focus:border-border-strong focus:outline-none"
            />
          </div>

          <div className="w-[104px]">
            <label htmlFor="wfo-test" className="mb-1.5 block text-[11.5px] font-medium text-muted">
              Out-of-sample
            </label>
            <input
              id="wfo-test"
              type="number"
              min={20}
              max={252}
              step={21}
              value={testBarsInput}
              onChange={(e) => setTestBarsInput(e.target.value)}
              className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-2.5 text-[12.5px] text-foreground tabular-nums focus:border-border-strong focus:outline-none"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-[11.5px] font-medium text-muted">Window mode</span>
            <SegmentedControl
              options={WINDOW_MODE_OPTIONS}
              value={windowMode}
              onChange={setWindowMode}
              ariaLabel="Walk-forward window mode"
              size="sm"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-[11.5px] font-medium text-muted">Horizon</span>
            <SegmentedControl
              options={HORIZON_OPTIONS}
              value={windowPreset === "1Y" ? "3Y" : windowPreset}
              onChange={(p) => setWindowPreset(p)}
              ariaLabel="Walk-forward horizon"
              size="sm"
            />
          </div>

          <div className="ml-auto flex items-center gap-2">
            {isDirty ? (
              <span className="text-[11px] font-medium text-warn">Unsaved bars</span>
            ) : null}
            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="btn-primary inline-flex h-9 min-w-[148px] items-center justify-center gap-1.5 px-4 text-[12.5px] font-medium"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
              <span>{loading ? "Optimizing…" : "Run walk-forward"}</span>
            </button>
          </div>
        </form>
        <p className="mt-3 border-t border-border-subtle pt-3 text-[12px] text-muted">
          {windowMode === "expanding"
            ? "Expanding anchored grid search fits parameters on all history up to each fold boundary, then compounds unseen out-of-sample bars with cross-fold switch friction."
            : "Rolling grid search fits parameters strictly on each in-sample window, then compounds unseen out-of-sample bars with cross-fold switch friction to measure overfitting decay."}
        </p>
      </section>

      {error ? (
        <div className="flex items-center justify-between rounded-[10px] bg-loss/12 px-4 py-3 text-[12.5px] text-foreground">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-loss" />
            {error}
          </span>
          <button type="button" onClick={() => void runWfo()} className="btn-secondary px-3 py-1 text-[12px]">
            Retry
          </button>
        </div>
      ) : null}

      {!result && loading ? (
        <div className="space-y-4" aria-busy="true">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="skeleton h-[156px] lg:col-span-5" />
            <div className="skeleton h-[156px] lg:col-span-7" />
          </div>
          <div className="skeleton h-[340px]" />
          <div className="skeleton h-[260px]" />
        </div>
      ) : result ? (
        <div
          key={`${result.symbol}-${result.strategy_id}-${result.folds_count}-${result.window_mode ?? "rolling"}`}
          className={`panel-enter space-y-4 transition-opacity duration-150 ${
            loading ? "opacity-65" : "opacity-100"
          }`}
        >
          {/* Asymmetric OOS Summary Bento */}
          <section className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="surface-panel flex flex-col justify-between p-6 lg:col-span-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[12px] font-medium text-muted">Stitched OOS total return</span>
                  <div className="mt-1.5 flex items-baseline gap-2.5">
                    <span
                      className={`text-[34px] font-light leading-none tracking-[-0.03em] tabular-nums ${
                        result.summary.oos_total_return_pct >= 0 ? "text-gain" : "text-loss"
                      }`}
                    >
                      {formatSignedPct(result.summary.oos_total_return_pct)}
                    </span>
                    <span className="text-[12px] text-muted tabular-nums">
                      B&amp;H {formatSignedPct(result.summary.benchmark_total_return_pct, 1)}
                    </span>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1">
                  <span className="status-tag bg-accent/14 text-accent tabular-nums">
                    <CheckCircle2 className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                    WFE {formatRatio(result.summary.walk_forward_efficiency)}x
                  </span>
                  <MetricHelp
                    title="Walk-Forward Efficiency (WFE)"
                    body="Ratio of out-of-sample Sharpe to average in-sample Sharpe. Values near 1.0x indicate strong parameter robustness rather than curve-fitting; below 0.5x suggests overfitting decay."
                    align="right"
                  />
                </span>
              </div>

              <div className="mt-4 space-y-1.5">
                <HatchedProgressBar
                  segments={[
                    { ratio: posFoldRatio, tone: "gain", label: "Positive OOS folds" },
                    { ratio: 1 - posFoldRatio, tone: "hatched-muted", label: "Flat/negative folds" },
                  ]}
                  height={6}
                />
                <div className="flex items-center justify-between text-[11.5px] text-muted tabular-nums">
                  <span>{result.summary.positive_oos_folds_pct.toFixed(1)}% positive folds</span>
                  <span>{result.folds_count} stitched windows</span>
                </div>
              </div>
            </div>

            <div className="surface-panel grid grid-cols-2 divide-x divide-y divide-border-subtle sm:grid-cols-3 sm:divide-y-0 lg:col-span-7">
              <div className="p-5">
                <div className="text-[12px] text-muted">OOS CAGR</div>
                <div className="mt-1.5 text-[24px] font-normal text-foreground tabular-nums">
                  {formatSignedPct(result.summary.oos_cagr_pct)}
                </div>
                <div className="mt-1 text-[11.5px] text-muted tabular-nums">
                  End {formatCompactCurrency(result.summary.oos_ending_equity, currency)}
                </div>
              </div>
              <div className="p-5">
                <div className="text-[12px] text-muted">OOS Sharpe</div>
                <div
                  className={`mt-1.5 text-[24px] font-normal tabular-nums ${
                    result.summary.oos_sharpe >= 0.8 ? "text-gain" : "text-foreground"
                  }`}
                >
                  {formatRatio(result.summary.oos_sharpe)}
                </div>
                <div className="mt-1 text-[11.5px] text-muted tabular-nums">
                  Avg IS {formatRatio(result.summary.avg_is_sharpe)}
                </div>
              </div>
              <div className="col-span-2 p-5 sm:col-span-1">
                <div className="text-[12px] text-muted">OOS max drawdown</div>
                <div className="mt-1.5 text-[24px] font-normal text-loss tabular-nums">
                  {result.summary.oos_max_drawdown_pct.toFixed(2)}%
                </div>
                <div className="mt-1 text-[11.5px] text-muted tabular-nums">
                  {result.train_bars}d IS / {result.test_bars}d OOS
                </div>
              </div>
            </div>
          </section>

          {/* Stitched OOS Equity Curve */}
          <section className="surface-panel p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-[15px] font-medium tracking-[-0.015em] text-foreground">
                  <GitBranch className="h-4 w-4 text-accent" strokeWidth={1.75} />
                  Stitched out-of-sample equity curve{" "}
                  <span className="font-mono text-accent">{result.symbol}</span>
                </h2>
                <p className="mt-0.5 text-[12px] text-muted tabular-nums">
                  OOS window {result.oos_start_date} to {result.oos_end_date} across {result.folds_count}{" "}
                  {result.window_mode ?? "rolling"} folds
                </p>
              </div>
            </div>
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={result.oos_equity_curve} margin={{ top: 8, right: 20, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="wfoFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#34D399" stopOpacity={0.24} />
                      <stop offset="100%" stopColor="#34D399" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#858FA3", fontSize: 11 }}
                    tickLine={false}
                    axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
                    minTickGap={52}
                    padding={{ left: 6, right: 14 }}
                  />
                  <YAxis
                    tickFormatter={(v: number) => formatCompactCurrency(v, currency)}
                    tick={{ fill: "#858FA3", fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    width={66}
                    domain={["auto", "auto"]}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#242A38",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: 10,
                      fontSize: 12,
                      color: "#F4F6FA",
                    }}
                    labelStyle={{ color: "#B4BCCB", marginBottom: 4 }}
                    formatter={(val: number, name: string) => [formatEquity(val, currency), name]}
                  />
                  <Area
                    type="monotone"
                    dataKey="oos_equity"
                    name="Stitched OOS"
                    stroke="#34D399"
                    strokeWidth={2}
                    fill="url(#wfoFill)"
                    animationDuration={260}
                    animationEasing="ease-out"
                  />
                  <Line
                    type="monotone"
                    dataKey="benchmark_equity"
                    name="Buy & Hold"
                    stroke="#F59E0B"
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                    dot={false}
                    animationDuration={260}
                    animationEasing="ease-out"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Fold Audit Table */}
          <section className="surface-panel overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-6 py-4">
              <h2 className="text-[14px] font-medium text-foreground">
                Walk-forward fold audit ({result.folds.length} folds)
              </h2>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `finpulse_wfo_${result.symbol}_${result.strategy_id}_${result.oos_end_date}.csv`,
                    [
                      "fold_id",
                      "train_start",
                      "train_end",
                      "test_start",
                      "test_end",
                      "selected_params",
                      "is_sharpe",
                      "is_return_pct",
                      "oos_sharpe",
                      "oos_return_pct",
                      "benchmark_return_pct",
                    ],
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
                className="btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[11.5px] font-medium"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                <span>Export CSV</span>
              </button>
            </div>
            <div className="max-h-[320px] overflow-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-[12.5px]">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-border-subtle text-[11.5px] font-medium text-muted">
                    <th className="px-6 py-3">Fold</th>
                    <th className="px-3 py-3">In-sample train</th>
                    <th className="px-3 py-3">Out-of-sample test</th>
                    <th className="px-3 py-3">Selected parameters</th>
                    <th className="px-3 py-3 text-right">IS Sharpe</th>
                    <th className="px-3 py-3 text-right">OOS Sharpe</th>
                    <th className="px-3 py-3 text-right">OOS ret</th>
                    <th className="px-6 py-3 text-right">B&amp;H ret</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle tabular-nums">
                  {result.folds.map((f) => (
                    <tr key={f.fold_id} className="hover:bg-white/[0.025]">
                      <td className="px-6 py-2.5 font-mono text-muted">#{f.fold_id}</td>
                      <td className="px-3 py-2.5 font-mono text-[12px] text-secondary">
                        {f.train_start} → {f.train_end}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[12px] text-foreground">
                        {f.test_start} → {f.test_end}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11.5px] text-accent">
                        {Object.entries(f.selected_params)
                          .map(([k, v]) => `${k}=${v}`)
                          .join(", ")}
                      </td>
                      <td className="px-3 py-2.5 text-right text-secondary">{f.is_sharpe.toFixed(2)}</td>
                      <td
                        className={`px-3 py-2.5 text-right font-medium ${
                          f.oos_sharpe >= 0 ? "text-gain" : "text-loss"
                        }`}
                      >
                        {f.oos_sharpe.toFixed(2)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-medium ${
                          f.oos_return_pct >= 0 ? "text-gain" : "text-loss"
                        }`}
                      >
                        {formatSignedPct(f.oos_return_pct)}
                      </td>
                      <td className="px-6 py-2.5 text-right text-secondary">
                        {formatSignedPct(f.benchmark_return_pct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
