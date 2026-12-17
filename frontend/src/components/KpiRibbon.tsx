"use client";

import { formatCompactCurrency, formatRatio, formatSignedPct } from "@/lib/format";
import type { BacktestMetrics } from "@/lib/types";

interface KpiRibbonProps {
  metrics: BacktestMetrics | null;
  currency?: string;
  loading: boolean;
}

export function KpiRibbon({ metrics, currency = "USD", loading }: KpiRibbonProps) {
  if (loading && !metrics) {
    return (
      <div className="surface-panel grid grid-cols-2 divide-x divide-y divide-border-subtle rounded-lg sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="p-3">
            <div className="h-3 w-20 animate-pulse rounded bg-elevated" />
            <div className="mt-2 h-6 w-24 animate-pulse rounded bg-elevated" />
            <div className="mt-1.5 h-3 w-28 animate-pulse rounded bg-elevated/60" />
          </div>
        ))}
      </div>
    );
  }

  if (!metrics) return null;

  const items = [
    {
      label: "Total return",
      value: formatSignedPct(metrics.total_return_pct),
      valueTone:
        metrics.total_return_pct > 0
          ? "text-gain"
          : metrics.total_return_pct < 0
            ? "text-loss"
            : "text-foreground",
      sub: `B&H ${formatSignedPct(metrics.benchmark_return_pct, 1)} · Δ ${formatSignedPct(metrics.excess_return_pct, 1)}`,
    },
    {
      label: "CAGR",
      value: formatSignedPct(metrics.cagr_pct),
      valueTone: metrics.cagr_pct >= 0 ? "text-foreground" : "text-loss",
      sub: `B&H ${formatSignedPct(metrics.benchmark_cagr_pct, 1)} · End ${formatCompactCurrency(metrics.ending_equity, currency)}`,
    },
    {
      label: "Sharpe ratio",
      value: formatRatio(metrics.sharpe_ratio),
      valueTone:
        metrics.sharpe_ratio >= 1.0
          ? "text-gain"
          : metrics.sharpe_ratio < 0
            ? "text-loss"
            : "text-foreground",
      sub: `Sortino ${formatRatio(metrics.sortino_ratio)} · B&H ${formatRatio(metrics.benchmark_sharpe_ratio)}`,
    },
    {
      label: "Max drawdown",
      value: `${metrics.max_drawdown_pct.toFixed(2)}%`,
      valueTone: "text-loss",
      sub: `B&H ${metrics.benchmark_max_drawdown_pct.toFixed(1)}% · Calmar ${formatRatio(metrics.calmar_ratio)}`,
    },
    {
      label: "Win rate",
      value: metrics.total_trades > 0 ? `${metrics.win_rate_pct.toFixed(1)}%` : "—",
      valueTone: "text-foreground",
      sub: `${metrics.total_trades} trades · PF ${formatRatio(metrics.profit_factor)}`,
    },
    {
      label: "Exposure & fees",
      value: `${metrics.exposure_pct.toFixed(1)}%`,
      valueTone: "text-foreground",
      sub: `Vol ${metrics.annualized_volatility_pct.toFixed(1)}% · Fees ${formatCompactCurrency(metrics.total_fees_paid, currency)}`,
    },
  ];

  return (
    <section
      aria-label="Backtest performance summary"
      className="surface-panel grid grid-cols-2 divide-x divide-y divide-border-subtle rounded-lg sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0"
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0 px-3.5 py-3">
          <div className="text-[11px] font-medium text-secondary">{item.label}</div>
          <div className={`mt-1 font-mono text-lg font-semibold tracking-tight tabular-nums ${item.valueTone}`}>
            {item.value}
          </div>
          <div className="mt-1 font-mono text-[10px] leading-snug text-muted tabular-nums">
            {item.sub}
          </div>
        </div>
      ))}
    </section>
  );
}
