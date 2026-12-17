"use client";

import { AlertCircle, Layers, Loader2 } from "lucide-react";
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
import type { DatePreset } from "./StrategyControlBar";

interface RegimeViewProps {
  selectedSymbol: string;
  selectedAsset: UniverseAsset | null;
}

function regimeBadgeTone(stateId: number, nStates: number): string {
  if (stateId === 0) return "border-gain/40 bg-gain/15 text-gain";
  if (stateId === nStates - 1) return "border-loss/40 bg-loss/15 text-loss";
  return "border-warn/40 bg-warn/15 text-warn";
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

  return (
    <div className="space-y-3.5">
      {/* HMM Controls & Current Active State Banner */}
      <section className="surface-panel rounded-lg p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-foreground">
              <Layers className="h-4 w-4 shrink-0 text-accent" />
              <span>Gaussian Hidden Markov Model regimes —</span>
              <span className="whitespace-nowrap font-mono text-accent">{selectedSymbol}</span>
            </h2>
            <p className="mt-0.5 text-[11px] text-secondary">
              Baum-Welch EM + Viterbi decoding over daily return &amp; 10-day realized volatility observations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex h-8 rounded-md border border-border-subtle bg-canvas p-0.5 text-xs">
              {([3, 2] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setNStates(k)}
                  className={`rounded px-2.5 font-medium ${
                    nStates === k
                      ? "bg-elevated text-accent ring-1 ring-accent/40"
                      : "text-secondary hover:text-foreground"
                  }`}
                >
                  {k}-State HMM
                </button>
              ))}
            </div>

            <div className="inline-flex h-8 rounded-md border border-border-subtle bg-canvas p-0.5 text-xs">
              {(["3Y", "5Y", "MAX"] as DatePreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setWindowPreset(p)}
                  className={`rounded px-2 font-mono font-medium ${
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
        </div>

        {result ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-secondary">Current regime ({result.current_regime.as_of_date}):</span>
              <span
                className={`whitespace-nowrap rounded-md border px-2.5 py-1 font-mono text-xs font-semibold ${regimeBadgeTone(
                  result.current_regime.state_id,
                  result.n_states
                )}`}
              >
                {result.current_regime.label}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
              {Object.entries(result.current_regime.probabilities).map(([lbl, prob]) => (
                <span key={lbl} className="text-secondary">
                  {lbl}: <span className="font-semibold text-foreground">{prob.toFixed(1)}%</span>
                </span>
              ))}
            </div>
          </div>
        ) : loading ? (
          <div className="mt-3 flex items-center gap-2 border-t border-border-subtle pt-3 text-xs text-secondary">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
            Fitting Gaussian HMM via Baum-Welch EM…
          </div>
        ) : null}
      </section>

      {error ? (
        <div className="flex items-center justify-between rounded-lg border border-loss/40 bg-loss/10 px-3.5 py-2.5 text-xs text-foreground">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-loss" />
            {error}
          </span>
          <button type="button" onClick={() => void loadRegimes()} className="rounded border border-loss/50 px-2.5 py-1">
            Retry
          </button>
        </div>
      ) : null}

      {result ? (
        <>
          {/* Price + High-Vol Stress Probability Dual Chart */}
          <section className="surface-panel rounded-lg p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">
                Price path &amp; HMM stress posterior probability
              </span>
              <span className="font-mono text-[11px] text-muted tabular-nums">
                {result.start_date} → {result.end_date} ({result.bars_count} bars)
              </span>
            </div>

            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={result.timeline} syncId="hmm-sync" margin={{ top: 6, right: 24, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke="rgba(148,163,184,0.08)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#64748b", fontSize: 10, fontFamily: "var(--font-mono)" }}
                    tickLine={false}
                    minTickGap={52}
                    padding={{ left: 6, right: 16 }}
                  />
                  <YAxis
                    tickFormatter={(v: number) => formatPrice(v, currency)}
                    tick={{ fill: "#64748b", fontSize: 10, fontFamily: "var(--font-mono)" }}
                    tickLine={false}
                    axisLine={false}
                    width={72}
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
                    formatter={(val: number) => [formatPrice(val, currency), "Adjusted Close"]}
                  />
                  <Line
                    type="monotone"
                    dataKey="close"
                    name="Adjusted Close"
                    stroke="#38bdf8"
                    strokeWidth={1.8}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-3 border-t border-border-subtle pt-3">
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="font-medium text-secondary">
                  Posterior probability of Stress / High-Vol regime (%)
                </span>
                <span className="font-mono text-loss">0% – 100%</span>
              </div>
              <div className="h-[115px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={result.timeline} syncId="hmm-sync" margin={{ top: 4, right: 24, left: 4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="stressFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.45} />
                        <stop offset="100%" stopColor="#f43f5e" stopOpacity={0.04} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(148,163,184,0.08)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="date" hide padding={{ left: 6, right: 16 }} />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(v: number) => `${v}%`}
                      tick={{ fill: "#64748b", fontSize: 10, fontFamily: "var(--font-mono)" }}
                      tickLine={false}
                      axisLine={false}
                      width={72}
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
                      formatter={(val: number) => [`${val.toFixed(1)}%`, "Stress Prob"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="prob_high_vol"
                      name="Stress Prob (%)"
                      stroke="#f43f5e"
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
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.25fr_1fr]">
            <section className="surface-panel overflow-hidden rounded-lg">
              <div className="border-b border-border-subtle px-3.5 py-2.5 text-xs font-semibold text-foreground">
                Regime performance &amp; persistence profile
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle bg-canvas/50 text-[11px] text-secondary">
                      <th className="px-3.5 py-2 font-medium">Regime</th>
                      <th className="px-3 py-2 text-right font-medium">Share</th>
                      <th className="px-3 py-2 text-right font-medium">Ann. ret</th>
                      <th className="px-3 py-2 text-right font-medium">Ann. vol</th>
                      <th className="px-3 py-2 text-right font-medium">Sharpe</th>
                      <th className="px-3.5 py-2 text-right font-medium">Avg dur.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle font-mono tabular-nums">
                    {result.regime_stats.map((st) => (
                      <tr key={st.state_id} className="hover:bg-elevated/40">
                        <td className="px-3.5 py-2">
                          <span
                            className={`inline-block rounded border px-2 py-0.5 text-[11px] font-medium ${regimeBadgeTone(
                              st.state_id,
                              result.n_states
                            )}`}
                          >
                            {st.label}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right text-foreground">
                          {st.share_pct.toFixed(1)}% ({st.days_count}d)
                        </td>
                        <td className={`px-3 py-2 text-right font-medium ${st.annualized_return_pct >= 0 ? "text-gain" : "text-loss"}`}>
                          {formatSignedPct(st.annualized_return_pct)}
                        </td>
                        <td className="px-3 py-2 text-right text-secondary">
                          {st.annualized_vol_pct.toFixed(1)}%
                        </td>
                        <td className="px-3 py-2 text-right text-foreground">
                          {st.sharpe_ratio.toFixed(2)}
                        </td>
                        <td className="px-3.5 py-2 text-right text-secondary">
                          {st.expected_duration_days.toFixed(1)}d
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="surface-panel overflow-hidden rounded-lg">
              <div className="border-b border-border-subtle px-3.5 py-2.5 text-xs font-semibold text-foreground">
                Daily Markov transition probabilities (%)
              </div>
              <div className="overflow-x-auto p-3">
                <table className="w-full border-separate border-spacing-1 text-center font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="text-muted">
                      <th className="px-2 py-1 text-left font-sans font-medium">From \ To</th>
                      {result.regime_stats.map((st) => (
                        <th key={st.label} className="px-2 py-1 font-sans font-medium text-secondary">
                          {st.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.transition_matrix.map((row) => (
                      <tr key={row.from_regime}>
                        <td className="px-2 py-2 text-left font-sans font-medium text-foreground">
                          {row.from_regime}
                        </td>
                        {result.regime_stats.map((col) => {
                          const p = row.probabilities[col.label] ?? 0;
                          const isDiag = row.from_regime === col.label;
                          return (
                            <td
                              key={col.label}
                              className={`rounded px-2 py-2 ${
                                isDiag
                                  ? "bg-accent/20 font-semibold text-accent"
                                  : p >= 5
                                    ? "bg-warn/15 text-warn"
                                    : "bg-canvas/70 text-secondary"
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
        </>
      ) : null}
    </div>
  );
}
