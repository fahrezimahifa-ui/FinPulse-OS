"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCompactCurrency, formatEquity } from "@/lib/format";
import type { BacktestResult, EquityPoint } from "@/lib/types";

interface PerformanceChartsProps {
  result: BacktestResult | null;
  loading: boolean;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: EquityPoint }>;
  label?: string;
  currency: string;
}

function EquityTooltip({ active, payload, label, currency }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  const spread = pt.strategy_equity - pt.benchmark_equity;

  return (
    <div className="rounded-md border border-border-strong bg-overlay/95 px-3 py-2 text-xs shadow-lg backdrop-blur">
      <div className="mb-1.5 flex items-center justify-between gap-4 border-b border-border-subtle pb-1">
        <span className="font-mono font-medium text-foreground">{label}</span>
        <span
          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
            pt.position === 1
              ? "bg-gain/15 text-gain"
              : "bg-elevated text-secondary"
          }`}
        >
          {pt.position === 1 ? "LONG" : "CASH"}
        </span>
      </div>
      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-5">
          <span className="flex items-center gap-1.5 text-secondary">
            <span className="h-2 w-2 rounded-full bg-accent" />
            Strategy
          </span>
          <span className="font-semibold text-foreground">{formatEquity(pt.strategy_equity, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-5">
          <span className="flex items-center gap-1.5 text-secondary">
            <span className="h-2 w-2 rounded-full bg-benchmark" />
            Buy &amp; Hold
          </span>
          <span className="text-foreground">{formatEquity(pt.benchmark_equity, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-5 border-t border-border-subtle pt-1">
          <span className="text-muted">Spread</span>
          <span className={spread >= 0 ? "text-gain" : "text-loss"}>
            {spread >= 0 ? "+" : "-"}
            {formatEquity(Math.abs(spread), currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-5">
          <span className="text-muted">Drawdown</span>
          <span className="text-loss">{pt.strategy_drawdown_pct.toFixed(2)}%</span>
        </div>
      </div>
    </div>
  );
}

export function PerformanceCharts({ result, loading }: PerformanceChartsProps) {
  if (loading && !result) {
    return (
      <section className="surface-panel rounded-lg p-4">
        <div className="h-4 w-52 animate-pulse rounded bg-elevated" />
        <div className="mt-4 h-[300px] animate-pulse rounded bg-elevated/50" />
        <div className="mt-3 h-[120px] animate-pulse rounded bg-elevated/40" />
      </section>
    );
  }

  if (!result || result.equity_curve.length === 0) return null;

  // Downsample only for ultra-dense multi-decade curves while preserving endpoints
  const raw = result.equity_curve;
  const step = raw.length > 900 ? Math.ceil(raw.length / 900) : 1;
  const data =
    step === 1
      ? raw
      : raw.filter((_, idx) => idx % step === 0 || idx === raw.length - 1);

  return (
    <section
      aria-label="Equity curve and underwater drawdown charts"
      className="surface-panel rounded-lg p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Portfolio equity curve vs buy &amp; hold
          </h2>
          <p className="font-mono text-[11px] text-secondary tabular-nums">
            {result.symbol} · {result.start_date} to {result.end_date} ({result.bars_count.toLocaleString()} bars · {result.annualization_days}d/yr)
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs">
          <span className="flex items-center gap-1.5 text-secondary">
            <span className="h-0.5 w-4 bg-accent" />
            Strategy
          </span>
          <span className="flex items-center gap-1.5 text-secondary">
            <span className="h-0.5 w-4 border-t border-dashed border-benchmark" />
            Buy &amp; Hold
          </span>
          <span className="flex items-center gap-1.5 text-secondary">
            <span className="h-2 w-2 rounded-sm bg-loss/70" />
            Drawdown
          </span>
        </div>
      </div>

      {/* Primary Equity Curve */}
      <div className="h-[300px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            syncId="finpulse-sync"
            margin={{ top: 8, right: 24, left: 4, bottom: 0 }}
          >
            <defs>
              <linearGradient id="strategyFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity={0.2} />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(148,163,184,0.09)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="date"
              tick={{ fill: "#64748b", fontSize: 11, fontFamily: "var(--font-mono)" }}
              tickLine={false}
              axisLine={{ stroke: "rgba(148,163,184,0.16)" }}
              minTickGap={52}
              padding={{ left: 6, right: 16 }}
            />
            <YAxis
              tickFormatter={(v: number) => formatCompactCurrency(v, result.currency)}
              tick={{ fill: "#64748b", fontSize: 11, fontFamily: "var(--font-mono)" }}
              tickLine={false}
              axisLine={false}
              width={68}
              domain={["auto", "auto"]}
            />
            <Tooltip content={<EquityTooltip currency={result.currency} />} />
            <ReferenceLine
              y={result.initial_capital}
              stroke="rgba(148,163,184,0.22)"
              strokeDasharray="2 4"
            />
            <Area
              type="monotone"
              dataKey="strategy_equity"
              stroke="#38bdf8"
              strokeWidth={2}
              fill="url(#strategyFill)"
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="benchmark_equity"
              stroke="#f59e0b"
              strokeWidth={1.6}
              strokeDasharray="4 3"
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Synchronized Underwater Drawdown */}
      <div className="mt-3 border-t border-border-subtle pt-3">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-[11px] font-medium text-secondary">Underwater drawdown (%)</span>
          <span className="font-mono text-[11px] text-loss tabular-nums">
            Peak-to-trough max: {result.metrics.max_drawdown_pct.toFixed(2)}%
          </span>
        </div>
        <div className="h-[115px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data}
              syncId="finpulse-sync"
              margin={{ top: 4, right: 24, left: 4, bottom: 0 }}
            >
              <defs>
                <linearGradient id="ddFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#f43f5e" stopOpacity={0.04} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(148,163,184,0.08)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="date" hide padding={{ left: 6, right: 16 }} />
              <YAxis
                tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                tick={{ fill: "#64748b", fontSize: 10, fontFamily: "var(--font-mono)" }}
                tickLine={false}
                axisLine={false}
                width={68}
                domain={["auto", 0]}
              />
              <Tooltip content={<EquityTooltip currency={result.currency} />} />
              <ReferenceLine y={0} stroke="rgba(148,163,184,0.22)" />
              <Area
                type="monotone"
                dataKey="strategy_drawdown_pct"
                stroke="#f43f5e"
                strokeWidth={1.4}
                fill="url(#ddFill)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
