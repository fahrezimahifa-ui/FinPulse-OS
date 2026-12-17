"use client";

import { Loader2, Play } from "lucide-react";
import type { StrategyDefinition } from "@/lib/types";

export type DatePreset = "1Y" | "3Y" | "5Y" | "MAX";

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
  onRun: () => void;
  running: boolean;
}

const PRESETS: DatePreset[] = ["1Y", "3Y", "5Y", "MAX"];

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
  onRun,
  running,
}: StrategyControlBarProps) {
  const activeStrategy = strategies.find((s) => s.id === selectedStrategyId);

  return (
    <section
      aria-label="Backtest strategy configuration"
      className="surface-panel rounded-lg p-3"
    >
      <div className="flex flex-wrap items-end gap-3">
        {/* Strategy Selector */}
        <div className="min-w-[200px] flex-1 sm:max-w-[230px]">
          <label
            htmlFor="strategy-select"
            className="mb-1 block text-[11px] font-medium text-secondary"
          >
            Strategy model
          </label>
          <select
            id="strategy-select"
            value={selectedStrategyId}
            onChange={(e) => onStrategyChange(e.target.value)}
            className="h-9 w-full rounded-md border border-border-subtle bg-canvas px-2.5 text-xs font-medium text-foreground focus:border-accent focus:outline-none"
          >
            {strategies.map((s) => (
              <option key={s.id} value={s.id} className="bg-surface text-foreground">
                {s.name} ({s.category})
              </option>
            ))}
          </select>
        </div>

        {/* Date Window Preset */}
        <div>
          <span className="mb-1 block text-[11px] font-medium text-secondary">Window</span>
          <div className="inline-flex h-9 rounded-md border border-border-subtle bg-canvas p-0.5">
            {PRESETS.map((preset) => {
              const active = datePreset === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onDatePresetChange(preset)}
                  className={`rounded px-2.5 font-mono text-xs font-medium transition-colors ${
                    active
                      ? "bg-elevated text-accent ring-1 ring-accent/40"
                      : "text-secondary hover:text-foreground"
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dynamic Strategy Parameters */}
        {activeStrategy?.parameters.map((spec) => {
          const val = params[spec.key] ?? spec.default;
          return (
            <div key={spec.key} className="w-[104px]">
              <label
                htmlFor={`param-${spec.key}`}
                className="mb-1 block truncate text-[11px] font-medium text-secondary"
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
                  const parsed = spec.type === "int" ? parseInt(e.target.value, 10) : parseFloat(e.target.value);
                  if (!Number.isNaN(parsed)) onParamChange(spec.key, parsed);
                }}
                className="h-9 w-full rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-foreground tabular-nums focus:border-accent focus:outline-none"
              />
            </div>
          );
        })}

        {/* Friction & Capital Controls */}
        <div className="w-[108px]">
          <label
            htmlFor="input-capital"
            className="mb-1 block text-[11px] font-medium text-secondary"
          >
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
            className="h-9 w-full rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-foreground tabular-nums focus:border-accent focus:outline-none"
          />
        </div>

        <div className="w-[82px]">
          <label htmlFor="input-fee" className="mb-1 block text-[11px] font-medium text-secondary">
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
            className="h-9 w-full rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-foreground tabular-nums focus:border-accent focus:outline-none"
          />
        </div>

        <div className="w-[90px]">
          <label
            htmlFor="input-slippage"
            className="mb-1 block text-[11px] font-medium text-secondary"
          >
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
            className="h-9 w-full rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-foreground tabular-nums focus:border-accent focus:outline-none"
          />
        </div>

        {/* Execute CTA */}
        <div className="ml-auto">
          <button
            type="button"
            onClick={onRun}
            disabled={running}
            aria-busy={running}
            className="inline-flex h-9 min-w-[132px] items-center justify-center gap-1.5 rounded-md bg-accent px-3.5 text-xs font-semibold text-canvas transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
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

      {activeStrategy ? (
        <p className="mt-2.5 border-t border-border-subtle pt-2 text-[11px] text-secondary">
          {activeStrategy.summary} Signals evaluated at bar{" "}
          <span className="font-mono text-foreground">t</span> close and filled strictly at bar{" "}
          <span className="font-mono text-foreground">t+1</span> open.
        </p>
      ) : null}
    </section>
  );
}
