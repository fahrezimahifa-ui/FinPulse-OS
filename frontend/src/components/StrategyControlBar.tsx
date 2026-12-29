"use client";

import { Loader2, Play } from "lucide-react";
import type { StrategyDefinition } from "@/lib/types";
import { SegmentedControl } from "./SegmentedControl";

export type DatePreset = "1Y" | "3Y" | "5Y" | "MAX";

const PRESET_OPTIONS = [
  { id: "1Y", label: "1Y" },
  { id: "3Y", label: "3Y" },
  { id: "5Y", label: "5Y" },
  { id: "MAX", label: "MAX" },
] as const;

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
  isDirty?: boolean;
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
  isDirty = false,
}: StrategyControlBarProps) {
  const activeStrategy = strategies.find((s) => s.id === selectedStrategyId);

  return (
    <section aria-label="Backtest strategy configuration" className="surface-panel p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onRun();
        }}
        className="flex flex-wrap items-end gap-2.5"
      >
        {/* Strategy Selector */}
        <div className="min-w-[230px] flex-1 xl:max-w-[258px]">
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

        {/* Dynamic Strategy Parameters (identical wrapper in skeleton & loaded state -> 0.00 mobile CLS) */}
        {activeStrategy ? (
          <div key={selectedStrategyId} className="panel-enter flex flex-wrap items-end gap-2.5">
            {activeStrategy.parameters.map((spec) => {
              const val = params[spec.key] ?? spec.default;
              return (
                <div key={spec.key} className="w-[88px]">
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
            <div className="w-[88px]">
              <span className="mb-1.5 block truncate text-[11.5px] font-medium text-muted">Fast SMA (days)</span>
              <div className="skeleton h-9 w-full rounded-[8px]" />
            </div>
            <div className="w-[88px]">
              <span className="mb-1.5 block truncate text-[11.5px] font-medium text-muted">Slow SMA (days)</span>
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

        <div className="w-[70px]">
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

        <div className="w-[70px]">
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
      </form>

      <div className="mt-3 min-h-[58px] border-t border-border-subtle pt-3 text-[12px] text-muted sm:min-h-[29px]">
        {activeStrategy ? (
          <p key={activeStrategy.id} className="value-swap">
            {activeStrategy.summary} Signals evaluate at bar{" "}
            <span className="font-mono text-secondary">t</span> close and fill strictly at bar{" "}
            <span className="font-mono text-secondary">t+1</span> open.
          </p>
        ) : (
          <div className="skeleton h-4 w-3/4 rounded-[4px]" />
        )}
      </div>
    </section>
  );
}
