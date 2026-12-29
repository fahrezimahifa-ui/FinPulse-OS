"use client";

import {
  AreaSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  type IChartApi,
  LineSeries,
  LineStyle,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import React, { useEffect, useRef, useState } from "react";
import { formatCompactCurrency, formatEquity, formatPrice } from "@/lib/format";
import type { BacktestResult } from "@/lib/types";
import { SegmentedControl } from "./SegmentedControl";

interface PerformanceChartsProps {
  result: BacktestResult | null;
  loading: boolean;
}

const CHART_MODE_OPTIONS = [
  { id: "equity", label: "Equity & DD" },
  { id: "price", label: "Price & signals" },
] as const;

type ChartViewMode = (typeof CHART_MODE_OPTIONS)[number]["id"];

export const PerformanceCharts = React.memo(function PerformanceCharts({
  result,
  loading,
}: PerformanceChartsProps) {
  const [viewMode, setViewMode] = useState<ChartViewMode>("equity");
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const readoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !result || result.equity_curve.length === 0) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#858FA3",
        fontFamily: "var(--font-inter), system-ui, sans-serif",
        fontSize: 11,
        attributionLogo: true,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "rgba(255,255,255,0.05)" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "rgba(56,189,248,0.35)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#242A38",
        },
        horzLine: {
          color: "rgba(255,255,255,0.18)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#242A38",
        },
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.08, bottom: 0.12 },
      },
      timeScale: {
        borderColor: "rgba(255,255,255,0.08)",
        timeVisible: false,
        rightOffset: 4,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
      width: el.clientWidth,
      height: 416,
    });
    chartRef.current = chart;

    const pts = result.equity_curve;
    const validDates = new Set(pts.map((p) => p.date));
    const hasCompare = pts.some((p) => typeof p.compare_equity === "number");
    const hasCausalProb = pts.some((p) => typeof p.causal_stress_prob === "number");

    if (viewMode === "equity") {
      // Pane 0: Strategy vs Benchmark vs Optional Compare Strategy
      const stratSeries = chart.addSeries(
        AreaSeries,
        {
          lineColor: "#38BDF8",
          lineWidth: 2,
          topColor: "rgba(56,189,248,0.22)",
          bottomColor: "rgba(56,189,248,0.00)",
          priceFormat: {
            type: "custom",
            formatter: (v: number) => formatCompactCurrency(v, result.currency),
          },
          lastValueVisible: true,
          priceLineVisible: false,
        },
        0
      );
      stratSeries.setData(pts.map((p) => ({ time: p.date as Time, value: p.strategy_equity })));

      const benchSeries = chart.addSeries(
        LineSeries,
        {
          color: "#F59E0B",
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          priceFormat: {
            type: "custom",
            formatter: (v: number) => formatCompactCurrency(v, result.currency),
          },
          lastValueVisible: true,
          priceLineVisible: false,
        },
        0
      );
      benchSeries.setData(pts.map((p) => ({ time: p.date as Time, value: p.benchmark_equity })));

      if (hasCompare) {
        const cmpSeries = chart.addSeries(
          LineSeries,
          {
            color: "#34D399",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceFormat: {
              type: "custom",
              formatter: (v: number) => formatCompactCurrency(v, result.currency),
            },
            lastValueVisible: true,
            priceLineVisible: false,
          },
          0
        );
        cmpSeries.setData(
          pts
            .filter((p) => typeof p.compare_equity === "number")
            .map((p) => ({ time: p.date as Time, value: p.compare_equity as number }))
        );
      }

      // Pane 1: Underwater Drawdown (BaselineSeries anchors fill up to 0%)
      const ddSeries = chart.addSeries(
        BaselineSeries,
        {
          baseValue: { type: "price", price: 0 },
          topLineColor: "rgba(0,0,0,0)",
          topFillColor1: "rgba(0,0,0,0)",
          topFillColor2: "rgba(0,0,0,0)",
          bottomLineColor: "#FB7185",
          bottomFillColor1: "rgba(251,113,133,0.06)",
          bottomFillColor2: "rgba(251,113,133,0.34)",
          lineWidth: 1,
          priceFormat: {
            type: "custom",
            formatter: (v: number) => `${v.toFixed(1)}%`,
          },
          lastValueVisible: true,
          priceLineVisible: false,
        },
        1
      );
      ddSeries.setData(pts.map((p) => ({ time: p.date as Time, value: p.strategy_drawdown_pct })));

      // Size panes cleanly (approx 72% equity / 28% drawdown)
      try {
        const panes = chart.panes();
        if (panes.length >= 2) {
          panes[0].setStretchFactor(0.72);
          panes[1].setStretchFactor(0.28);
        }
      } catch {
        // fallback gracefully
      }

      const byDate = new Map(pts.map((p) => [p.date, p]));
      chart.subscribeCrosshairMove((param) => {
        const node = readoutRef.current;
        if (!node) return;
        const d = typeof param.time === "string" ? param.time : null;
        const pt = d ? byDate.get(d) : pts[pts.length - 1];
        if (!pt) return;
        const spread = pt.strategy_equity - pt.benchmark_equity;
        const spreadSign = spread >= 0 ? "+" : "-";
        const cmpTxt =
          typeof pt.compare_equity === "number"
            ? `  Compare ${formatEquity(pt.compare_equity, result.currency)}`
            : "";
        node.textContent = `${pt.date}   Strategy ${formatEquity(pt.strategy_equity, result.currency)}   ${
          result.benchmark_symbol ?? "B&H"
        } ${formatEquity(pt.benchmark_equity, result.currency)} (${spreadSign}${formatEquity(
          Math.abs(spread),
          result.currency
        )})${cmpTxt}   DD ${pt.strategy_drawdown_pct.toFixed(2)}%`;
      });
    } else {
      // Price, Strategy Indicator Overlays & Exact t+1 Execution Markers
      const hasOhlc = pts.every(
        (p) => typeof p.open === "number" && typeof p.high === "number" && typeof p.low === "number"
      );
      const priceSeries = hasOhlc
        ? chart.addSeries(
            CandlestickSeries,
            {
              upColor: "#34D399",
              downColor: "#FB7185",
              borderVisible: false,
              wickUpColor: "#34D399",
              wickDownColor: "#FB7185",
              priceFormat: {
                type: "custom",
                formatter: (v: number) => formatPrice(v, result.currency, result.symbol),
              },
            },
            0
          )
        : chart.addSeries(
            LineSeries,
            {
              color: "#F4F6FA",
              lineWidth: 2,
              priceFormat: {
                type: "custom",
                formatter: (v: number) => formatPrice(v, result.currency, result.symbol),
              },
            },
            0
          );

      if (hasOhlc) {
        priceSeries.setData(
          pts.map((p) => ({
            time: p.date as Time,
            open: p.open as number,
            high: p.high as number,
            low: p.low as number,
            close: p.close,
          }))
        );
      } else {
        priceSeries.setData(pts.map((p) => ({ time: p.date as Time, value: p.close })));
      }

      // Exact strategy indicator overlays
      const addIndicator = (
        key: "sma_fast" | "sma_slow" | "bb_upper" | "bb_mid" | "bb_lower",
        color: string,
        lineStyle: LineStyle = LineStyle.Solid
      ) => {
        const filtered = pts.filter((p) => typeof p[key] === "number" && Number.isFinite(p[key] as number));
        if (filtered.length < 2) return;
        const s = chart.addSeries(
          LineSeries,
          {
            color,
            lineWidth: 1,
            lineStyle,
            priceLineVisible: false,
            lastValueVisible: false,
          },
          0
        );
        s.setData(filtered.map((p) => ({ time: p.date as Time, value: p[key] as number })));
      };

      addIndicator("sma_fast", "#38BDF8", LineStyle.Solid);
      addIndicator("sma_slow", "#F59E0B", LineStyle.Solid);
      addIndicator("bb_upper", "rgba(180,188,203,0.65)", LineStyle.Dashed);
      addIndicator("bb_mid", "#38BDF8", LineStyle.Solid);
      addIndicator("bb_lower", "rgba(180,188,203,0.65)", LineStyle.Dashed);

      // t+1 Execution markers sorted chronologically
      const markers: SeriesMarker<Time>[] = [];
      for (const tr of result.trades) {
        if (validDates.has(tr.entry_date)) {
          const isShort = tr.side === "SHORT";
          markers.push({
            time: tr.entry_date as Time,
            position: isShort ? "aboveBar" : "belowBar",
            color: isShort ? "#FBBF24" : "#34D399",
            shape: isShort ? "arrowDown" : "arrowUp",
            text: isShort ? "SHORT" : "BUY",
          });
        }
        if (tr.status === "CLOSED" && validDates.has(tr.exit_date)) {
          const isShort = tr.side === "SHORT";
          markers.push({
            time: tr.exit_date as Time,
            position: isShort ? "belowBar" : "aboveBar",
            color: "#FB7185",
            shape: isShort ? "arrowUp" : "arrowDown",
            text: isShort ? "COV" : "SELL",
          });
        }
      }
      markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
      createSeriesMarkers(priceSeries, markers);

      // Optional causal HMM stress posterior subplot in Pane 1
      if (hasCausalProb) {
        const probSeries = chart.addSeries(
          AreaSeries,
          {
            lineColor: "#FB7185",
            lineWidth: 1,
            topColor: "rgba(251,113,133,0.34)",
            bottomColor: "rgba(251,113,133,0.02)",
            priceFormat: {
              type: "custom",
              formatter: (v: number) => `${v.toFixed(0)}%`,
            },
            lastValueVisible: true,
            priceLineVisible: false,
          },
          1
        );
        probSeries.setData(
          pts
            .filter((p) => typeof p.causal_stress_prob === "number")
            .map((p) => ({ time: p.date as Time, value: p.causal_stress_prob as number }))
        );
        try {
          const panes = chart.panes();
          if (panes.length >= 2) {
            panes[0].setStretchFactor(0.75);
            panes[1].setStretchFactor(0.25);
          }
        } catch {
          // ignore
        }
      }

      const byDate = new Map(pts.map((p) => [p.date, p]));
      chart.subscribeCrosshairMove((param) => {
        const node = readoutRef.current;
        if (!node) return;
        const d = typeof param.time === "string" ? param.time : null;
        const pt = d ? byDate.get(d) : pts[pts.length - 1];
        if (!pt) return;
        const posLabel =
          pt.position > 0 ? `Long ${(pt.position * 100).toFixed(0)}%` : pt.position < 0 ? `Short ${Math.abs(pt.position * 100).toFixed(0)}%` : "Cash";
        const hmmTxt =
          typeof pt.causal_stress_prob === "number"
            ? `   Causal P(Stress) ${pt.causal_stress_prob.toFixed(0)}%`
            : "";
        node.textContent = `${pt.date}   Close ${formatPrice(pt.close, result.currency, result.symbol)}   Position ${posLabel}${hmmTxt}`;
      });
    }

    const leftPad = Math.max(8, Math.round(pts.length * 0.032));
    const rightPad = Math.max(6, Math.round(pts.length * 0.02));
    chart.timeScale().setVisibleLogicalRange({
      from: -leftPad,
      to: pts.length - 1 + rightPad,
    });

    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width && width > 0) {
        chart.applyOptions({ width: Math.floor(width) });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [result, viewMode]);

  if (loading && !result) {
    return (
      <section className="surface-panel min-h-[540px] p-6" aria-busy="true">
        <div className="skeleton h-5 w-56 rounded-[6px]" />
        <div className="skeleton mt-1.5 h-4 w-72 rounded-[4px]" />
        <div className="skeleton mt-4 h-[20px] w-64 rounded-[4px]" />
        <div className="skeleton mt-2 h-[416px] rounded-[10px]" />
      </section>
    );
  }

  if (!result || result.equity_curve.length === 0) return null;

  const latest = result.equity_curve[result.equity_curve.length - 1];
  const benchName = result.benchmark_symbol && result.benchmark_symbol !== result.symbol
    ? result.benchmark_symbol
    : "Buy & Hold";

  return (
    <section
      aria-label="Equity curve, price overlays, and trade execution chart"
      className={`surface-panel min-h-[540px] p-6 transition-opacity duration-150 ${
        loading ? "opacity-65" : "opacity-100"
      }`}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-medium tracking-[-0.015em] text-foreground">
            {viewMode === "equity"
              ? `Portfolio equity curve vs ${benchName}`
              : `Price action, indicators & t+1 trade fills`}
          </h2>
          <p className="mt-0.5 text-[12px] text-muted tabular-nums">
            <span className="font-mono text-secondary">{result.symbol}</span> from {result.start_date} to{" "}
            {result.end_date} ({result.bars_count.toLocaleString()} bars, {result.annualization_days}d/yr)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {viewMode === "equity" ? (
            <div className="hidden flex-wrap items-center gap-3.5 text-[11.5px] text-secondary sm:flex">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-[2px] w-3.5 rounded-full bg-accent" />
                Strategy
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0 w-3.5 border-t-[1.5px] border-dashed border-benchmark" />
                {benchName}
              </span>
              {result.compare_summary ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-[2px] w-3.5 rounded-full bg-gain" />
                  {result.compare_summary.strategy_id.replace("_", " ")}
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px] bg-loss/80" />
                Drawdown
              </span>
            </div>
          ) : (
            <div className="hidden flex-wrap items-center gap-3.5 text-[11.5px] text-secondary sm:flex">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-gain" />
                Buy
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-loss" />
                Sell
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-[2px] w-3.5 rounded-full bg-accent" />
                Fast / Mid
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-[2px] w-3.5 rounded-full bg-benchmark" />
                Slow
              </span>
            </div>
          )}

          <SegmentedControl
            options={CHART_MODE_OPTIONS}
            value={viewMode}
            onChange={setViewMode}
            ariaLabel="Chart display mode"
            size="xs"
          />
        </div>
      </div>

      {/* Live Crosshair Readout Strip */}
      <div
        ref={readoutRef}
        className="mb-2 min-h-[20px] truncate text-[11.5px] text-secondary tabular-nums"
      >
        {viewMode === "equity"
          ? `${latest.date}   Strategy ${formatEquity(latest.strategy_equity, result.currency)}   ${benchName} ${formatEquity(
              latest.benchmark_equity,
              result.currency
            )}   DD ${latest.strategy_drawdown_pct.toFixed(2)}%`
          : `${latest.date}   Close ${formatPrice(latest.close, result.currency, result.symbol)}   ${
              result.trades.length
            } trade fills mapped (scroll or pinch to zoom)`}
      </div>

      {/* TradingView Lightweight Charts Canvas */}
      <div
        ref={containerRef}
        className="h-[416px] w-full overflow-hidden rounded-[10px] border border-border-subtle bg-canvas/40"
      />
    </section>
  );
});
