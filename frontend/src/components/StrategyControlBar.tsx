"use client";

import { ChevronDown, Loader2, Play, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import type { StrategyDefinition } from "@/lib/types";
import { SegmentedControl } from "./SegmentedControl";

export type DatePreset = "1Y" | "3Y" | "5Y" | "MAX";

const PRESET_OPTIONS = [
  { id: "1Y", label: "1Y" },
  { id: "3Y", label: "3Y" },
  { id: "5Y", label: "5Y" },
  { id: "MAX", label: "MAX" },
] as const;

export interface OverlayConfig {
  regimeGateEnabled: boolean;
  regimeStressThreshold: number;
  regimeDefensiveWeight: number;
  volTargetPct: string;
  stopLossPct: string;
  trailingStopPct: string;
  riskFreeRatePct: string;
  allowShort: boolean;
  benchmarkSymbol: string;
  compareStrategyId: string;
}

interface StrategyControlBarProps {
  strategies: StrategyDefinition[];
  selectedStrategyId: string;
  onStrategyChange: (strategyId: string) => void;
  params: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  datePreset: DatePreset;
  onDatePresetChange: (preset: DatePreset) => void;
  currency: string;
  initialCapital: number;
  onInitialCapitalChange: (val: number) => void;
  feeBps: number;
  onFeeBpsChange: (val: number) => void;
  slippageBps: number;
  onSlippageBpsChange: (val: number) => void;
  overlays: OverlayConfig;
  onOverlaysChange: (next: OverlayConfig) => void;
  onRun: () => void;
  running: boolean;
  isDirty?: boolean;
}

export function StrategyControlBar({
  strategies,
  selectedStrategyId,
  onStrategyChange,
  params,
  onParamChange,
  datePreset,
  onDatePresetChange,
  currency,
  initialCapital,
  onInitialCapitalChange,
  feeBps,
  onFeeBpsChange,
  slippageBps,
  onSlippageBpsChange,
  overlays,
  onOverlaysChange,
  onRun,
  running,
  isDirty = false,
}: StrategyControlBarProps) {
  const [overlaysOpen, setOverlaysOpen] = useState(false);
  const activeStrategy = strategies.find((s) => s.id === selectedStrategyId);

  const activeOverlayCount = [
    overlays.regimeGateEnabled,
    Boolean(overlays.volTargetPct.trim()),
    Boolean(overlays.stopLossPct.trim()),
    Boolean(overlays.trailingStopPct.trim()),
    overlays.allowShort,
    overlays.benchmarkSymbol !== "SAME",
    overlays.compareStrategyId !== "NONE",
    Number(overlays.riskFreeRatePct) > 0,
  ].filter(Boolean).length;

  return (
    <section aria-label="Backtest strategy configuration" className="surface-panel p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onRun();
        }}
        className="space-y-3"
      >
        <div className="flex flex-wrap items-end gap-2.5">
          {/* Strategy Selector */}
          <div className="min-w-[218px] flex-1 xl:max-w-[252px]">
            <label
              htmlFor="strategy-select"
              className="mb-1.5 block text-[11.5px] font-medium text-muted"
            >
              Strategy model
            </label>
            <select
              id="strategy-select"
              value={selectedStrategyId}
              onChange={(e) => onStrategyChange(e.target.value)}
              className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-2.5 pr-6 text-[12px] font-medium text-foreground focus:border-border-strong focus:outline-none"
            >
              {strategies.length === 0 ? (
                <option value={selectedStrategyId}>Loading strategy…</option>
              ) : (
                strategies.map((s) => (
                  <option key={s.id} value={s.id} className="bg-surface text-foreground">
                    {s.name} ({s.category})
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Date Window Preset */}
          <div>
            <span className="mb-1.5 block text-[11.5px] font-medium text-muted">Window</span>
            <SegmentedControl
              options={PRESET_OPTIONS}
              value={datePreset}
              onChange={onDatePresetChange}
              ariaLabel="Backtest window"
              size="sm"
            />
          </div>

          {/* Dynamic Strategy Parameters (identical wrapper in skeleton & loaded state -> low CLS) */}
          {activeStrategy ? (
            <div key={selectedStrategyId} className="panel-enter flex flex-wrap items-end gap-2.5">
              {activeStrategy.parameters.map((spec) => {
                const val = params[spec.key] ?? spec.default;
                return (
                  <div key={spec.key} className="w-[96px]">
                    <label
                      htmlFor={`param-${spec.key}`}
                      className="mb-1.5 block truncate text-[11.5px] font-medium text-muted"
                    >
                      {spec.label}
                    </label>
                    <input
                      id={`param-${spec.key}`}
                      type="number"
                      min={spec.min}
                      max={spec.max}
                      step={spec.step}
                      value={Number.isNaN(val) ? "" : val}
                      onChange={(e) => {
                        const parsed =
                          spec.type === "int" ? parseInt(e.target.value, 10) : parseFloat(e.target.value);
                        if (!Number.isNaN(parsed)) onParamChange(spec.key, parsed);
                      }}
                      className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-2.5 text-[12.5px] text-foreground tabular-nums focus:border-border-strong focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-2.5">
              <div className="w-[96px]">
                <span className="mb-1.5 block truncate text-[11.5px] font-medium text-muted">Fast SMA (d)</span>
                <div className="skeleton h-9 w-full rounded-[8px]" />
              </div>
              <div className="w-[96px]">
                <span className="mb-1.5 block truncate text-[11.5px] font-medium text-muted">Slow SMA (d)</span>
                <div className="skeleton h-9 w-full rounded-[8px]" />
              </div>
            </div>
          )}

          {/* Capital & Friction */}
          <div className="w-[96px]">
            <label htmlFor="input-capital" className="mb-1.5 block text-[11.5px] font-medium text-muted">
              Capital ({currency})
            </label>
            <input
              id="input-capital"
              type="number"
              min={1000}
              step={10000}
              value={initialCapital}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v) && v > 0) onInitialCapitalChange(v);
              }}
              className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-2.5 text-[12.5px] text-foreground tabular-nums focus:border-border-strong focus:outline-none"
            />
          </div>

          <div className="w-[68px]">
            <label htmlFor="input-fee" className="mb-1.5 block text-[11.5px] font-medium text-muted">
              Fee (bps)
            </label>
            <input
              id="input-fee"
              type="number"
              min={0}
              max={200}
              step={1}
              value={feeBps}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v) && v >= 0) onFeeBpsChange(v);
              }}
              className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-2.5 text-[12.5px] text-foreground tabular-nums focus:border-border-strong focus:outline-none"
            />
          </div>

          <div className="w-[68px]">
            <label htmlFor="input-slippage" className="mb-1.5 block text-[11.5px] font-medium text-muted">
              Slip (bps)
            </label>
            <input
              id="input-slippage"
              type="number"
              min={0}
              max={200}
              step={1}
              value={slippageBps}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v) && v >= 0) onSlippageBpsChange(v);
              }}
              className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas px-2.5 text-[12.5px] text-foreground tabular-nums focus:border-border-strong focus:outline-none"
            />
          </div>

          {/* Crisp White Monochrome Execute CTA */}
          <div className="ml-auto flex items-center gap-2">
            {isDirty ? (
              <span className="text-[11px] font-medium text-warn">Unsaved edits</span>
            ) : null}
            <button
              type="submit"
              disabled={running}
              aria-busy={running}
              className="btn-primary inline-flex h-9 min-w-[124px] items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-[12.5px] font-medium"
            >
              {running ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Running…</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Run backtest</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Progressive-disclosure Risk Overlays & Benchmark Compare Row */}
        <div className="border-t border-border-subtle pt-3">
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-h-[38px] w-full flex-1 text-[12px] text-muted sm:w-auto">
              {activeStrategy ? (
                <p key={activeStrategy.id} className="value-swap">
                  {activeStrategy.summary} Signals evaluate at bar{" "}
                  <span className="font-mono text-secondary">t</span> close and fill strictly at bar{" "}
                  <span className="font-mono text-secondary">t+1</span> open.
                </p>
              ) : (
                <div className="space-y-1.5 py-0.5">
                  <div className="skeleton h-3.5 w-4/5 rounded-[4px]" />
                  <div className="skeleton h-3.5 w-2/5 rounded-[4px]" />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setOverlaysOpen((v) => !v)}
              aria-expanded={overlaysOpen}
              className={`tap-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[7px] border px-2.5 text-[11.5px] font-medium cursor-pointer ${
                overlaysOpen || activeOverlayCount > 0
                  ? "border-accent/40 bg-accent/12 text-accent"
                  : "border-border-subtle bg-well text-secondary hover:border-border-strong hover:text-foreground"
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" strokeWidth={1.8} />
              <span>
                Overlays &amp; compare{activeOverlayCount > 0 ? ` (${activeOverlayCount})` : ""}
              </span>
              <ChevronDown
                className={`chevron-rot h-3 w-3 ${overlaysOpen ? "rotate-180" : "rotate-0"}`}
                strokeWidth={1.8}
              />
            </button>
          </div>

          <div className="collapse-grid" data-open={overlaysOpen ? "true" : "false"}>
            <div className="collapse-inner">
              <div className="inner-well mt-3 grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 xl:grid-cols-8">
                {/* Causal HMM Gate */}
                <label className="col-span-2 flex cursor-pointer items-center justify-between gap-2 rounded-[8px] border border-border-subtle bg-canvas px-3 py-2 text-[12px]">
                  <div>
                    <div className="font-medium text-foreground">Causal HMM gate</div>
                    <div className="text-[10.5px] text-muted">De-risk when P(Stress) ≥ {(overlays.regimeStressThreshold * 100).toFixed(0)}%</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={overlays.regimeGateEnabled}
                    onChange={(e) =>
                      onOverlaysChange({ ...overlays, regimeGateEnabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#38BDF8]"
                  />
                </label>

                <div>
                  <label htmlFor="ov-hmm-th" className="mb-1 block text-[11px] font-medium text-muted">
                    Stress gate (%)
                  </label>
                  <input
                    id="ov-hmm-th"
                    type="number"
                    min={20}
                    max={95}
                    step={5}
                    disabled={!overlays.regimeGateEnabled}
                    value={Math.round(overlays.regimeStressThreshold * 100)}
                    onChange={(e) =>
                      onOverlaysChange({
                        ...overlays,
                        regimeStressThreshold: Math.min(0.95, Math.max(0.2, (parseFloat(e.target.value) || 60) / 100)),
                      })
                    }
                    className="h-8 w-full rounded-[7px] border border-border-subtle bg-canvas px-2 text-[12px] text-foreground tabular-nums disabled:opacity-45"
                  />
                </div>

                <div>
                  <label htmlFor="ov-vol" className="mb-1 block text-[11px] font-medium text-muted">
                    Vol target (%)
                  </label>
                  <input
                    id="ov-vol"
                    type="number"
                    min={2}
                    max={100}
                    placeholder="Off"
                    value={overlays.volTargetPct}
                    onChange={(e) => onOverlaysChange({ ...overlays, volTargetPct: e.target.value })}
                    className="h-8 w-full rounded-[7px] border border-border-subtle bg-canvas px-2 text-[12px] text-foreground placeholder:text-muted tabular-nums"
                  />
                </div>

                <div>
                  <label htmlFor="ov-sl" className="mb-1 block text-[11px] font-medium text-muted">
                    Stop loss (%)
                  </label>
                  <input
                    id="ov-sl"
                    type="number"
                    min={1}
                    max={60}
                    placeholder="Off"
                    value={overlays.stopLossPct}
                    onChange={(e) => onOverlaysChange({ ...overlays, stopLossPct: e.target.value })}
                    className="h-8 w-full rounded-[7px] border border-border-subtle bg-canvas px-2 text-[12px] text-foreground placeholder:text-muted tabular-nums"
                  />
                </div>

                <div>
                  <label htmlFor="ov-ts" className="mb-1 block text-[11px] font-medium text-muted">
                    Trail stop (%)
                  </label>
                  <input
                    id="ov-ts"
                    type="number"
                    min={1}
                    max={60}
                    placeholder="Off"
                    value={overlays.trailingStopPct}
                    onChange={(e) =>
                      onOverlaysChange({ ...overlays, trailingStopPct: e.target.value })
                    }
                    className="h-8 w-full rounded-[7px] border border-border-subtle bg-canvas px-2 text-[12px] text-foreground placeholder:text-muted tabular-nums"
                  />
                </div>

                <div>
                  <label htmlFor="ov-rf" className="mb-1 block text-[11px] font-medium text-muted">
                    Cash yield (%)
                  </label>
                  <input
                    id="ov-rf"
                    type="number"
                    min={0}
                    max={20}
                    step={0.5}
                    value={overlays.riskFreeRatePct}
                    onChange={(e) =>
                      onOverlaysChange({ ...overlays, riskFreeRatePct: e.target.value })
                    }
                    className="h-8 w-full rounded-[7px] border border-border-subtle bg-canvas px-2 text-[12px] text-foreground tabular-nums"
                  />
                </div>

                <div>
                  <label htmlFor="ov-bench" className="mb-1 block text-[11px] font-medium text-muted">
                    Benchmark
                  </label>
                  <select
                    id="ov-bench"
                    value={overlays.benchmarkSymbol}
                    onChange={(e) =>
                      onOverlaysChange({ ...overlays, benchmarkSymbol: e.target.value })
                    }
                    className="h-8 w-full rounded-[7px] border border-border-subtle bg-canvas px-2 text-[11.5px] text-foreground"
                  >
                    <option value="SAME">Same asset B&amp;H</option>
                    <option value="SPY">SPY (S&amp;P 500)</option>
                    <option value="^JKSE">^JKSE (IHSG)</option>
                    <option value="QQQ">QQQ (Nasdaq)</option>
                    <option value="GLD">GLD (Gold)</option>
                    <option value="BTC-USD">BTC-USD</option>
                  </select>
                </div>

                <div className="col-span-2 flex flex-wrap items-center gap-3 sm:col-span-4 xl:col-span-8">
                  <div className="w-[210px]">
                    <label htmlFor="ov-cmp" className="mb-1 block text-[11px] font-medium text-muted">
                      Compare second strategy
                    </label>
                    <select
                      id="ov-cmp"
                      value={overlays.compareStrategyId}
                      onChange={(e) =>
                        onOverlaysChange({ ...overlays, compareStrategyId: e.target.value })
                      }
                      className="h-8 w-full rounded-[7px] border border-border-subtle bg-canvas px-2 text-[11.5px] text-foreground"
                    >
                      <option value="NONE">None</option>
                      {strategies
                        .filter((s) => s.id !== selectedStrategyId)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  <label className="mt-4 flex cursor-pointer items-center gap-2 text-[12px] text-secondary hover:text-foreground">
                    <input
                      type="checkbox"
                      checked={overlays.allowShort}
                      onChange={(e) =>
                        onOverlaysChange({ ...overlays, allowShort: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#38BDF8]"
                    />
                    Allow short selling (-100% bearish)
                  </label>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>
    </section>
  );
}
