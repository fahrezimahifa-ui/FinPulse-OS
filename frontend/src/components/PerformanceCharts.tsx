"use client";

import React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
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
    <div className="rounded-[10px] border border-border-strong bg-overlay/95 px-3.5 py-2.5 text-[12px] shadow-xl backdrop-blur">
      <div className="mb-2 flex items-center justify-between gap-4 border-b border-border-subtle pb-1.5">
        <span className="font-mono text-[11.5px] font-medium text-foreground">{label}</span>
        <span
          className={`status-tag ${
            pt.position === 1 ? "bg-gain/16 text-gain" : "bg-well text-secondary"
          }`}
        >
          {pt.position === 1 ? "Long" : "Cash"}
        </span>
      </div>
      <div className="space-y-1 tabular-nums">
        <div className="flex items-center justify-between gap-6">
          <span className="flex items-center gap-1.5 text-secondary">
            <span className="h-2 w-2 rounded-full bg-accent" />
            Strategy
          </span>
          <span className="font-medium text-foreground">{formatEquity(pt.strategy_equity, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="flex items-center gap-1.5 text-secondary">
            <span className="h-2 w-2 rounded-full bg-benchmark" />
            Buy &amp; Hold
          </span>
          <span className="text-foreground">{formatEquity(pt.benchmark_equity, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-6 border-t border-border-subtle pt-1">
          <span className="text-muted">Spread</span>
          <span className={spread >= 0 ? "text-gain" : "text-loss"}>
            {spread >= 0 ? "+" : "-"}
            {formatEquity(Math.abs(spread), currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-muted">Drawdown</span>
          <span className="text-loss">{pt.strategy_drawdown_pct.toFixed(2)}%</span>
        </div>
      </div>
    </div>
  );
}

export const PerformanceCharts = React.memo(function PerformanceCharts({ result, loading }: PerformanceChartsProps) {
  if (loading && !result) {
    return (
      <section className="surface-panel p-6" aria-busy="true">
        <div className="skeleton h-4 w-56 rounded-[6px]" />
        <div className="skeleton mt-4 h-[300px] rounded-[10px]" />
        <div className="skeleton mt-4 h-[116px] rounded-[10px]" />
      </section>
    );
  }

  if (!result || result.equity_curve.length === 0) return null;

  const raw = result.equity_curve;
  const step = raw.length > 900 ? Math.ceil(raw.length / 900) : 1;
  const data =
    step === 1
      ? raw
      : raw.filter((_, idx) => idx % step === 0 || idx === raw.length - 1);

  return (
    <section
      aria-label="Equity curve and underwater drawdown charts"
      className={`surface-panel p-6 transition-opacity duration-150 ${
        loading ? "opacity-65" : "opacity-100"
      }`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-medium tracking-[-0.015em] text-foreground">
            Portfolio equity curve vs buy &amp; hold
          </h2>
          <p className="mt-0.5 text-[12px] text-muted tabular-nums">
            <span className="font-mono text-secondary">{result.symbol}</span> from {result.start_date} to{" "}
            {result.end_date} ({result.bars_count.toLocaleString()} bars, {result.annualization_days}d/yr)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[12px] text-secondary">
          <span className="inline-flex items-center gap-2">
            <span className="h-[2px] w-4 rounded-full bg-accent" />
            Strategy
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-0 w-4 border-t-[1.5px] border-dashed border-benchmark" />
            Buy &amp; Hold
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-2 w-2 rounded-[2px] bg-loss/80" />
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
            margin={{ top: 8, right: 20, left: 4, bottom: 0 }}
          >
            <defs>
              <linearGradient id="strategyFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity={0.22} />
                <stop offset="100%" stopColor="#38BDF8" stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
            <XAxis
              dataKey="date"
              tick={{ fill: "#858FA3", fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
              minTickGap={56}
              padding={{ left: 6, right: 14 }}
            />
            <YAxis
              tickFormatter={(v: number) => formatCompactCurrency(v, result.currency)}
              tick={{ fill: "#858FA3", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={66}
              domain={["auto", "auto"]}
            />
            <Tooltip content={<EquityTooltip currency={result.currency} />} />
            <ReferenceLine
              y={result.initial_capital}
              stroke="rgba(255,255,255,0.14)"
              strokeDasharray="3 4"
            />
            <Area
              type="monotone"
              dataKey="strategy_equity"
              stroke="#38BDF8"
              strokeWidth={2}
              fill="url(#strategyFill)"
              animationDuration={260}
              animationEasing="ease-out"
            />
            <Line
              type="monotone"
              dataKey="benchmark_equity"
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

      {/* Synchronized Underwater Drawdown */}
      <div className="mt-4 border-t border-border-subtle pt-4">
        <div className="mb-1.5 flex items-center justify-between text-[12px]">
          <span className="font-medium text-secondary">Underwater drawdown (%)</span>
          <span className="font-medium text-loss tabular-nums">
            Max drawdown {result.metrics.max_drawdown_pct.toFixed(2)}%
          </span>
        </div>
        <div className="h-[112px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data}
              syncId="finpulse-sync"
              margin={{ top: 4, right: 20, left: 4, bottom: 0 }}
            >
              <defs>
                <linearGradient id="ddFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FB7185" stopOpacity={0.34} />
                  <stop offset="100%" stopColor="#FB7185" stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
              <XAxis dataKey="date" hide padding={{ left: 6, right: 14 }} />
              <YAxis
                tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                tick={{ fill: "#858FA3", fontSize: 10.5 }}
                tickLine={false}
                axisLine={false}
                width={66}
                domain={["auto", 0]}
              />
              <Tooltip content={<EquityTooltip currency={result.currency} />} />
              <ReferenceLine y={0} stroke="rgba(255,255,255,0.14)" />
              <Area
                type="monotone"
                dataKey="strategy_drawdown_pct"
                stroke="#FB7185"
                strokeWidth={1.4}
                fill="url(#ddFill)"
                animationDuration={260}
                animationEasing="ease-out"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
});
