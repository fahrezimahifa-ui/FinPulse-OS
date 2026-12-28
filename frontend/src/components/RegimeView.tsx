"use client";

import { AlertCircle, AlertTriangle, CheckCircle2, Layers, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchRegimes } from "@/lib/api";
import { computePresetStartDate, formatPrice, formatSignedPct } from "@/lib/format";
import type { RegimeResult, UniverseAsset } from "@/lib/types";
import { HatchedProgressBar } from "./MicroCharts";
import type { DatePreset } from "./StrategyControlBar";

interface RegimeViewProps {
  selectedSymbol: string;
  selectedAsset: UniverseAsset | null;
}

function regimeBadgeTone(stateId: number, nStates: number): string {
  if (stateId === 0) return "bg-gain/15 text-gain";
  if (stateId === nStates - 1) return "bg-loss/15 text-loss";
  return "bg-warn/15 text-warn";
}

export function RegimeView({ selectedSymbol, selectedAsset }: RegimeViewProps) {
  const [nStates, setNStates] = useState<2 | 3>(3);
  const [windowPreset, setWindowPreset] = useState<DatePreset>("5Y");
  const [result, setResult] = useState<RegimeResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRegimes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const startDate = computePresetStartDate(selectedAsset?.latest_date ?? null, windowPreset);
      const res = await fetchRegimes({
        symbol: selectedSymbol,
        n_states: nStates,
        start_date: startDate,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fit Gaussian HMM.");
    } finally {
      setLoading(false);
    }
  }, [selectedSymbol, selectedAsset?.latest_date, nStates, windowPreset]);

  useEffect(() => {
    void loadRegimes();
  }, [loadRegimes]);

  const currency = result?.currency ?? selectedAsset?.currency ?? "USD";

  const probSegments = result
    ? Object.entries(result.current_regime.probabilities).map(([lbl, prob], i, arr) => ({
        ratio: Math.max(0.5, prob),
        tone:
          i === 0
            ? ("gain" as const)
            : i === arr.length - 1
            ? ("hatched-loss" as const)
            : ("hatched-warn" as const),
        label: `${lbl}: ${prob.toFixed(1)}%`,
      }))
    : [];

  return (
    <div className="space-y-4">
      {/* HMM Controls & Current Active State Banner */}
      <section className="surface-panel p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-start gap-2 text-[15px] font-medium tracking-[-0.015em] text-foreground">
              <Layers className="mt-0.5 h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
              <span>
                Gaussian Hidden Markov Model regimes{" "}
                <span className="ml-1 inline-block font-mono text-accent">{selectedSymbol}</span>
              </span>
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Baum-Welch EM + Viterbi decoding over daily return and 10-day realized volatility observations.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="inline-flex h-9 items-center gap-0.5 rounded-[8px] border border-border-subtle bg-canvas p-0.5 text-[12px]">
              {([3, 2] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setNStates(k)}
                  className={`tap-press h-full rounded-[6px] px-2.5 font-medium cursor-pointer ${
                    nStates === k ? "bg-elevated text-foreground" : "text-muted hover:text-foreground"
                  }`}
                >
                  {k}-State HMM
                </button>
              ))}
            </div>

            <div className="inline-flex h-9 items-center gap-0.5 rounded-[8px] border border-border-subtle bg-canvas p-0.5 text-[12px]">
              {(["3Y", "5Y", "MAX"] as DatePreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setWindowPreset(p)}
                  className={`tap-press h-full rounded-[6px] px-2.5 font-medium tabular-nums cursor-pointer ${
                    windowPreset === p ? "bg-elevated text-foreground" : "text-muted hover:text-foreground"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>

        {result ? (
          <div className="mt-4 space-y-3 border-t border-border-subtle pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-[12.5px] text-muted">
                  Active Viterbi regime ({result.current_regime.as_of_date})
                </span>
                <span
                  className={`status-tag ${regimeBadgeTone(
                    result.current_regime.state_id,
                    result.n_states
                  )}`}
                >
                  {result.current_regime.state_id === 0 ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                  ) : result.current_regime.state_id === result.n_states - 1 ? (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                  )}
                  {result.current_regime.label}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[12px] tabular-nums">
                {Object.entries(result.current_regime.probabilities).map(([lbl, prob]) => (
                  <span key={lbl} className="text-muted">
                    {lbl} <span className="ml-1 font-medium text-foreground">{prob.toFixed(1)}%</span>
                  </span>
                ))}
              </div>
            </div>
            <HatchedProgressBar segments={probSegments} height={6} />
          </div>
        ) : (
          <div className="mt-4 min-h-[56px] space-y-3 border-t border-border-subtle pt-4" aria-busy="true">
            <div className="skeleton h-6 w-2/3 rounded-[6px]" />
            <div className="skeleton h-1.5 w-full rounded-full" />
          </div>
        )}
      </section>

      {error ? (
        <div className="flex items-center justify-between rounded-[10px] bg-loss/12 px-4 py-3 text-[12.5px] text-foreground">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-loss" />
            {error}
          </span>
          <button type="button" onClick={() => void loadRegimes()} className="btn-secondary px-3 py-1 text-[12px]">
            Retry
          </button>
        </div>
      ) : null}

      {!result && loading ? (
        <div className="space-y-4" aria-busy="true">
          <div className="skeleton h-[410px]" />
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <div className="skeleton h-[220px]" />
            <div className="skeleton h-[220px]" />
          </div>
        </div>
      ) : result ? (
        <div className="panel-enter space-y-4">
          {/* Price + High-Vol Stress Probability Dual Chart */}
          <section className="surface-panel p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[15px] font-medium tracking-[-0.015em] text-foreground">
                Price path &amp; HMM stress posterior probability
              </span>
              <span className="text-[12px] text-muted tabular-nums">
                {result.start_date} to {result.end_date} ({result.bars_count} bars)
              </span>
            </div>

            <div className="h-[224px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={result.timeline} syncId="hmm-sync" margin={{ top: 6, right: 20, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#858FA3", fontSize: 10.5 }}
                    tickLine={false}
                    axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
                    minTickGap={52}
                    padding={{ left: 6, right: 14 }}
                  />
                  <YAxis
                    tickFormatter={(v: number) => formatPrice(v, currency)}
                    tick={{ fill: "#858FA3", fontSize: 10.5 }}
                    tickLine={false}
                    axisLine={false}
                    width={72}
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
                    formatter={(val: number) => [formatPrice(val, currency), "Adjusted Close"]}
                  />
                  <Line
                    type="monotone"
                    dataKey="close"
                    name="Adjusted Close"
                    stroke="#38BDF8"
                    strokeWidth={1.9}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-4 border-t border-border-subtle pt-4">
              <div className="mb-1.5 flex items-center justify-between text-[12px]">
                <span className="font-medium text-secondary">
                  Posterior probability of Stress / High-Vol regime (%)
                </span>
                <span className="text-loss tabular-nums">0% – 100%</span>
              </div>
              <div className="h-[112px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={result.timeline} syncId="hmm-sync" margin={{ top: 4, right: 20, left: 4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="stressFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FB7185" stopOpacity={0.4} />
                        <stop offset="100%" stopColor="#FB7185" stopOpacity={0.03} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis dataKey="date" hide padding={{ left: 6, right: 14 }} />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(v: number) => `${v}%`}
                      tick={{ fill: "#858FA3", fontSize: 10.5 }}
                      tickLine={false}
                      axisLine={false}
                      width={72}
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
                      formatter={(val: number) => [`${val.toFixed(1)}%`, "Stress Prob"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="prob_high_vol"
                      name="Stress Prob (%)"
                      stroke="#FB7185"
                      strokeWidth={1.4}
                      fill="url(#stressFill)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          {/* Per-Regime Breakdown + Markov Transition Matrix */}
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1.25fr_1fr]">
            <section className="surface-panel overflow-hidden">
              <div className="border-b border-border-subtle px-6 py-4 text-[14px] font-medium text-foreground">
                Regime performance &amp; persistence profile
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-border-subtle bg-canvas/35 text-[11.5px] font-medium text-muted">
                      <th className="px-6 py-3">Regime</th>
                      <th className="px-3 py-3 text-right">Share</th>
                      <th className="px-3 py-3 text-right">Ann. ret</th>
                      <th className="px-3 py-3 text-right">Ann. vol</th>
                      <th className="px-3 py-3 text-right">Sharpe</th>
                      <th className="px-6 py-3 text-right">Avg dur.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle tabular-nums">
                    {result.regime_stats.map((st) => (
                      <tr key={st.state_id} className="hover:bg-white/[0.025]">
                        <td className="px-6 py-2.5">
                          <span className={`status-tag ${regimeBadgeTone(st.state_id, result.n_states)}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right text-foreground">
                          {st.share_pct.toFixed(1)}% ({st.days_count}d)
                        </td>
                        <td className={`px-3 py-2.5 text-right font-medium ${st.annualized_return_pct >= 0 ? "text-gain" : "text-loss"}`}>
                          {formatSignedPct(st.annualized_return_pct)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-secondary">
                          {st.annualized_vol_pct.toFixed(1)}%
                        </td>
                        <td className="px-3 py-2.5 text-right text-foreground">
                          {st.sharpe_ratio.toFixed(2)}
                        </td>
                        <td className="px-6 py-2.5 text-right text-secondary">
                          {st.expected_duration_days.toFixed(1)}d
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="surface-panel overflow-hidden">
              <div className="border-b border-border-subtle px-6 py-4 text-[14px] font-medium text-foreground">
                Daily Markov transition probabilities (%)
              </div>
              <div className="overflow-x-auto p-4">
                <table className="w-full border-separate border-spacing-1 text-center text-[11.5px] tabular-nums">
                  <thead>
                    <tr className="text-muted">
                      <th className="px-2 py-1 text-left font-medium">From \ To</th>
                      {result.regime_stats.map((st) => (
                        <th key={st.label} className="px-2 py-1 font-medium text-secondary">
                          {st.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.transition_matrix.map((row) => (
                      <tr key={row.from_regime}>
                        <td className="px-2 py-2 text-left font-medium text-foreground">
                          {row.from_regime}
                        </td>
                        {result.regime_stats.map((col) => {
                          const p = row.probabilities[col.label] ?? 0;
                          const isDiag = row.from_regime === col.label;
                          return (
                            <td
                              key={col.label}
                              className={`rounded-[6px] px-2 py-2 ${
                                isDiag
                                  ? "bg-accent/18 font-medium text-accent"
                                  : p >= 5
                                  ? "bg-warn/14 text-warn"
                                  : "bg-well text-secondary"
                              }`}
                            >
                              {p.toFixed(1)}%
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}
