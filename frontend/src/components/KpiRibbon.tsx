"use client";

import React, { useMemo } from "react";
import { ShieldCheck, TrendingDown, TrendingUp } from "lucide-react";
import { formatCompactCurrency, formatRatio, formatSignedPct } from "@/lib/format";
import type { BacktestMetrics, EquityPoint } from "@/lib/types";
import {
  DotMatrixSparkline,
  DottedHeroBarChart,
  HatchedProgressBar,
  MicroTickSparkline,
} from "./MicroCharts";
import { MetricHelp } from "./MetricHelp";
import { AnimatedNumber } from "./MotionPrimitives";

interface KpiRibbonProps {
  metrics: BacktestMetrics | null;
  equityCurve: EquityPoint[];
  currency?: string;
  loading: boolean;
}

function sampleSeries<T>(arr: T[], count: number): T[] {
  if (arr.length <= count) return arr;
  const out: T[] = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.min(arr.length - 1, Math.round((i / (count - 1)) * (arr.length - 1)));
    out.push(arr[idx]);
  }
  return out;
}

export const KpiRibbon = React.memo(function KpiRibbon({
  metrics,
  equityCurve,
  currency = "USD",
  loading,
}: KpiRibbonProps) {
  const heroSample = useMemo(() => sampleSeries(equityCurve, 18), [equityCurve]);
  const heroValues = useMemo(
    () => heroSample.map((pt) => pt.strategy_equity),
    [heroSample]
  );
  const heroLabels = useMemo(
    () => heroSample.map((pt) => `${pt.date}: ${formatCompactCurrency(pt.strategy_equity, currency)}`),
    [heroSample, currency]
  );

  const drawdownSample = useMemo(
    () => sampleSeries(equityCurve, 16).map((pt) => Math.abs(pt.strategy_drawdown_pct)),
    [equityCurve]
  );

  if (loading && !metrics) {
    return (
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-12" aria-busy="true">
        <div className="skeleton h-[252px] lg:h-[268px] lg:col-span-5" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-7">
          <div className="skeleton h-[132px]" />
          <div className="skeleton h-[132px]" />
          <div className="skeleton h-[194px] sm:h-[124px] sm:col-span-2" />
        </div>
      </section>
    );
  }

  if (!metrics) return null;

  const beatBenchmark = metrics.excess_return_pct >= 0;
  // Drawdowns are negative (e.g. -9.47% > -18.80% means shallower drawdown than Buy & Hold)
  const lowerDrawdown = metrics.max_drawdown_pct > metrics.benchmark_max_drawdown_pct;
  const exposedRatio = Math.max(0.05, Math.min(0.95, metrics.exposure_pct / 100));
  const metricKey = `${metrics.total_return_pct.toFixed(2)}-${metrics.sharpe_ratio.toFixed(2)}-${metrics.total_trades}`;

  return (
    <section
      aria-label="Backtest performance summary"
      className={`grid grid-cols-1 gap-3 lg:grid-cols-12 transition-opacity duration-150 ${
        loading ? "opacity-65" : "opacity-100"
      }`}
    >
      {/* Dominant Focal Hero Card: Luminous Deep-Cobalt Quant Performance */}
      <div className="hero-quant-card flex flex-col justify-between p-6 lg:col-span-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] text-white/80">Strategy total return</span>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[6px] bg-white/14 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
              {beatBenchmark ? (
                <>
                  <TrendingUp className="h-3.5 w-3.5 shrink-0 text-emerald-300" strokeWidth={1.8} />
                  Outperforming B&amp;H
                </>
              ) : lowerDrawdown ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-sky-200" strokeWidth={1.8} />
                  Lower drawdown
                </>
              ) : (
                <>
                  <TrendingDown className="h-3.5 w-3.5 shrink-0 text-amber-200" strokeWidth={1.8} />
                  Trailing B&amp;H
                </>
              )}
            </span>
          </div>

          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <AnimatedNumber
              value={metrics.total_return_pct}
              format={(n) => formatSignedPct(n)}
              className="text-[34px] font-light leading-none tracking-[-0.035em] text-white tabular-nums sm:text-[40px]"
            />
            <span className="text-[12.5px] text-white/75 tabular-nums">
              End <AnimatedNumber value={metrics.ending_equity} format={(n) => formatCompactCurrency(n, currency)} />
            </span>
          </div>
        </div>

        <div className="mt-5">
          <DottedHeroBarChart
            values={heroValues}
            labels={heroLabels}
            highlightIndex={heroValues.length - 1}
            rows={7}
          />
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/75 tabular-nums">
            <span>Buy &amp; Hold {formatSignedPct(metrics.benchmark_return_pct, 1)}</span>
            {metrics.alpha_pct !== undefined && metrics.beta !== undefined ? (
              <span>
                Alpha {formatSignedPct(metrics.alpha_pct, 1)} / Beta {metrics.beta.toFixed(2)}
              </span>
            ) : (
              <span>Spread {formatSignedPct(metrics.excess_return_pct, 1)}</span>
            )}
          </div>
        </div>
      </div>

      {/* Right Asymmetric Companion Stack (3 calm carbon cards) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-7">
        {/* Card 2: CAGR & Risk-Adjusted Ratios + Micro-Tick Sparkline */}
        <div className="surface-panel flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[12px] font-medium text-muted">
                CAGR &amp; Sharpe
                <MetricHelp
                  title="Sharpe & Probabilistic Sharpe (PSR)"
                  body="Sharpe measures excess annualized return per unit of total volatility. PSR estimates the statistical confidence that the true Sharpe beats zero after adjusting for skewness, fat tails, and sample length."
                  align="left"
                />
              </span>
              <span className="text-[11.5px] text-secondary tabular-nums">
                Sharpe {formatRatio(metrics.sharpe_ratio)}
                {metrics.probabilistic_sharpe_pct !== undefined
                  ? ` (PSR ${metrics.probabilistic_sharpe_pct.toFixed(0)}%)`
                  : ""}
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2.5">
              <AnimatedNumber
                value={metrics.cagr_pct}
                format={(n) => formatSignedPct(n)}
                className="text-[24px] font-normal leading-tight tracking-[-0.025em] text-foreground tabular-nums"
              />
              <span className="text-[12px] text-muted tabular-nums">
                Sortino {formatRatio(metrics.sortino_ratio)}
              </span>
            </div>
          </div>

          <div className="mt-4">
            <MicroTickSparkline values={heroValues} accentColor="#38BDF8" height={26} />
          </div>
        </div>

        {/* Card 3: Max Drawdown & Volatility + Dot-Matrix Drawdown Profile */}
        <div className="surface-panel flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[12px] font-medium text-muted">
                Max drawdown
                <MetricHelp
                  title="Max drawdown & duration"
                  body="The deepest peak-to-trough percentage drop over the selected window, alongside recovery duration in calendar days and annualized return volatility."
                  align="left"
                />
              </span>
              <span className="status-tag bg-loss/14 text-loss tabular-nums">
                <TrendingDown className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                B&amp;H {metrics.benchmark_max_drawdown_pct.toFixed(1)}%
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2.5">
              <AnimatedNumber
                value={metrics.max_drawdown_pct}
                format={(n) => `${n.toFixed(2)}%`}
                className="text-[24px] font-normal leading-tight tracking-[-0.025em] text-foreground tabular-nums"
              />
              <span className="text-[12px] text-muted tabular-nums">
                Vol {metrics.annualized_volatility_pct.toFixed(1)}%
                {metrics.max_drawdown_duration_days !== undefined
                  ? `, ${metrics.max_drawdown_duration_days}d dur`
                  : ""}
              </span>
            </div>
          </div>

          <div className="mt-4">
            <DotMatrixSparkline values={drawdownSample} spotlightColor="#FB7185" rows={5} />
          </div>
        </div>

        {/* Card 4: Full-Width Win Rate & Market Exposure + Hatched Exposure Bar */}
        <div className="surface-panel flex flex-col justify-between p-5 sm:col-span-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <div>
                <span className="text-[12px] font-medium text-muted">Win rate</span>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[24px] font-normal leading-tight tracking-[-0.025em] text-foreground tabular-nums">
                    {metrics.total_trades > 0 ? `${metrics.win_rate_pct.toFixed(1)}%` : "—"}
                  </span>
                  <span className="text-[12px] text-muted tabular-nums">
                    {metrics.total_trades} trades, PF {formatRatio(metrics.profit_factor)}
                  </span>
                </div>
              </div>

              <span className="hidden h-7 w-px bg-border-subtle sm:inline-block" aria-hidden="true" />

              <div>
                <span className="text-[12px] font-medium text-muted">Market exposure</span>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[20px] font-normal leading-tight text-foreground tabular-nums">
                    {metrics.exposure_pct.toFixed(1)}%
                  </span>
                  <span className="text-[12px] text-muted tabular-nums">
                    Fees {formatCompactCurrency(metrics.total_fees_paid, currency)}
                    {metrics.annualized_turnover_pct !== undefined
                      ? `, ${metrics.annualized_turnover_pct.toFixed(0)}% turn/yr`
                      : ""}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px] bg-[#38BDF8]" />
                Long market
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-[2px] border border-white/25"
                  style={{
                    backgroundImage:
                      "repeating-linear-gradient(45deg, rgba(255,255,255,0.06), rgba(255,255,255,0.06) 2px, rgba(180,188,203,0.5) 2px, rgba(180,188,203,0.5) 3px)",
                  }}
                />
                Cash flat
              </span>
            </div>
          </div>

          <div className="mt-3">
            <HatchedProgressBar
              segments={[
                { ratio: exposedRatio, tone: "sky", label: "Time invested" },
                { ratio: 1 - exposedRatio, tone: "hatched-muted", label: "Time in cash" },
              ]}
              height={7}
            />
          </div>
        </div>
      </div>
    </section>
  );
});
