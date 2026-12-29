"use client";

import React, { useId, useState } from "react";

/**
 * Orbelo-inspired vertical dotted column chart for Precision Dark luminous hero cards.
 * Guaranteed 1:1 round dots across Computer, Tablet, and Phone viewports.
 */
interface DottedHeroBarChartProps {
  values: number[];
  labels?: string[];
  highlightIndex?: number;
  rows?: number;
}

export const DottedHeroBarChart = React.memo(function DottedHeroBarChart({
  values,
  labels = [],
  highlightIndex,
  rows = 7,
}: DottedHeroBarChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const safeValues = values.length > 0 ? values : [1, 1, 1, 1, 1, 1];
  const minVal = Math.min(...safeValues);
  const maxVal = Math.max(...safeValues);
  const span = Math.max(maxVal - minVal, 0.0001);
  const cols = safeValues.length;
  const activeIdx = highlightIndex ?? cols - 1;

  return (
    <div
      className="relative flex w-full items-end justify-between gap-1.5 pt-2"
      role="img"
      aria-label="Equity curve cadence"
      onMouseLeave={() => setHoverIdx(null)}
    >
      {hoverIdx !== null && labels[hoverIdx] && (
        <div
          className="chart-tooltip-glide pointer-events-none absolute -top-7 left-0 z-10 whitespace-nowrap rounded-[6px] bg-canvas/95 px-2 py-0.5 text-[10.5px] font-medium text-white ring-1 ring-white/15 shadow-lg backdrop-blur-xs tabular-nums"
          style={{
            transform: `translate3d(${Math.min(70, Math.max(0, (hoverIdx / Math.max(cols - 1, 1)) * 70))}%, 0, 0)`,
          }}
        >
          {labels[hoverIdx]}
        </div>
      )}
      {safeValues.map((v, colIdx) => {
        const ratio = (v - minVal) / span;
        const litDots = Math.max(2, Math.min(rows, Math.round(0.2 + ratio * (rows - 1.2))));
        const isPeak = colIdx === activeIdx;
        const isHovered = colIdx === hoverIdx;
        const isDimmed = hoverIdx !== null && !isHovered;
        const opacity = isHovered
          ? 1
          : isPeak
          ? 0.98
          : 0.36 + (colIdx / Math.max(cols - 1, 1)) * 0.48;

        return (
          <div
            key={colIdx}
            onMouseEnter={() => setHoverIdx(colIdx)}
            className="flex cursor-pointer flex-col-reverse items-center gap-[4px] py-0.5"
            style={{ opacity: isDimmed ? 0.45 : 1, transition: "opacity 130ms ease" }}
          >
            {Array.from({ length: rows }).map((_, rIdx) => {
              const active = rIdx < litDots;
              return (
                <span
                  key={rIdx}
                  className="micro-dot block h-[5px] w-[5px] rounded-full"
                  style={{
                    transform: isHovered && active ? "scale(1.22)" : "scale(1)",
                    backgroundColor: active
                      ? `rgba(255, 255, 255, ${opacity.toFixed(2)})`
                      : "rgba(255, 255, 255, 0.14)",
                  }}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
});

/**
 * Orbelo-inspired thin vertical micro-tick sparkline tuned for Precision Dark surfaces.
 */
interface MicroTickSparklineProps {
  values: number[];
  accentColor?: string;
  mutedColor?: string;
  height?: number;
}

export const MicroTickSparkline = React.memo(function MicroTickSparkline({
  values,
  accentColor = "#38BDF8",
  mutedColor = "rgba(180, 188, 203, 0.28)",
  height = 28,
}: MicroTickSparklineProps) {
  const series = values.length > 0 ? values : [1, 1, 1, 1, 1, 1];
  const minVal = Math.min(...series);
  const maxVal = Math.max(...series);
  const span = Math.max(maxVal - minVal, 0.0001);
  const count = series.length;

  return (
    <div
      className="flex w-full items-end justify-between gap-[3px]"
      style={{ height }}
      aria-hidden="true"
    >
      {series.map((v, i) => {
        const normalized = 0.22 + ((v - minVal) / span) * 0.78;
        const h = Math.max(5, Math.round(normalized * height));
        const isRecent = i >= count - 3;
        return (
          <span
            key={i}
            className="micro-bar block w-[3px] shrink-0 rounded-full"
            style={{
              height: h,
              backgroundColor: isRecent ? accentColor : mutedColor,
              opacity: isRecent ? 0.94 - (count - 1 - i) * 0.14 : 0.85,
            }}
          />
        );
      })}
    </div>
  );
});

/**
 * FinTrack-inspired dot-matrix spotlight sparkline for dark drawdown / volatility profiles.
 */
interface DotMatrixSparklineProps {
  values: number[];
  spotlightColor?: string;
  mutedColor?: string;
  rows?: number;
}

export const DotMatrixSparkline = React.memo(function DotMatrixSparkline({
  values,
  spotlightColor = "#FB7185",
  mutedColor = "rgba(148, 163, 184, 0.22)",
  rows = 5,
}: DotMatrixSparklineProps) {
  const series = values.length > 0 ? values : [1, 2, 1, 3, 2, 1];
  const maxVal = Math.max(...series, 0.001);
  const peakIdx = series.indexOf(maxVal);

  return (
    <div className="flex w-full items-end justify-between gap-1" aria-hidden="true">
      {series.map((v, colIdx) => {
        const lit = Math.max(1, Math.min(rows, Math.round((v / maxVal) * rows)));
        const isHot = Math.abs(colIdx - peakIdx) <= 1 && v > 0;

        return (
          <div key={colIdx} className="flex flex-col-reverse items-center gap-[3px]">
            {Array.from({ length: rows }).map((_, rIdx) => {
              const active = rIdx < lit;
              return (
                <span
                  key={rIdx}
                  className="micro-dot block h-[4px] w-[4px] rounded-full"
                  style={{
                    backgroundColor: active
                      ? isHot
                        ? spotlightColor
                        : "rgba(180, 188, 203, 0.55)"
                      : mutedColor,
                  }}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
});

/**
 * Orbelo-inspired segmented capsule bar with SVG diagonal hatch pattern for Dark mode
 * (Rule 21: distinguish states with pattern + label, never color alone).
 */
interface HatchedProgressBarProps {
  segments: Array<{
    ratio: number;
    tone: "sky" | "gain" | "white" | "hatched-muted" | "hatched-loss" | "hatched-warn";
    label?: string;
  }>;
  height?: number;
}

export const HatchedProgressBar = React.memo(function HatchedProgressBar({ segments, height = 7 }: HatchedProgressBarProps) {
  const rawId = useId().replace(/:/g, "");
  const mutedPat = `dk-hatch-muted-${rawId}`;
  const lossPat = `dk-hatch-loss-${rawId}`;
  const warnPat = `dk-hatch-warn-${rawId}`;
  const total = Math.max(
    segments.reduce((acc, s) => acc + Math.max(0, s.ratio), 0),
    0.001
  );

  let cursor = 0;
  const width = 320;
  const gap = 4;
  const usableW = width - Math.max(0, segments.length - 1) * gap;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full"
      style={{ height }}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <pattern
          id={mutedPat}
          width="6"
          height="6"
          patternTransform="rotate(45 0 0)"
          patternUnits="userSpaceOnUse"
        >
          <rect width="6" height="6" fill="rgba(255,255,255,0.06)" />
          <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(180,188,203,0.45)" strokeWidth="2.2" />
        </pattern>
        <pattern
          id={lossPat}
          width="6"
          height="6"
          patternTransform="rotate(45 0 0)"
          patternUnits="userSpaceOnUse"
        >
          <rect width="6" height="6" fill="rgba(251,113,133,0.18)" />
          <line x1="0" y1="0" x2="0" y2="6" stroke="#FB7185" strokeWidth="2.2" />
        </pattern>
        <pattern
          id={warnPat}
          width="6"
          height="6"
          patternTransform="rotate(45 0 0)"
          patternUnits="userSpaceOnUse"
        >
          <rect width="6" height="6" fill="rgba(251,191,36,0.18)" />
          <line x1="0" y1="0" x2="0" y2="6" stroke="#FBBF24" strokeWidth="2.2" />
        </pattern>
      </defs>

      {segments.map((seg, i) => {
        const segW = Math.max(10, (Math.max(0, seg.ratio) / total) * usableW);
        const x = cursor;
        cursor += segW + gap;

        const fill =
          seg.tone === "sky"
            ? "#38BDF8"
            : seg.tone === "gain"
            ? "#34D399"
            : seg.tone === "white"
            ? "#E2E8F0"
            : seg.tone === "hatched-loss"
            ? `url(#${lossPat})`
            : seg.tone === "hatched-warn"
            ? `url(#${warnPat})`
            : `url(#${mutedPat})`;

        return (
          <rect
            key={i}
            className="hatch-seg"
            x={x}
            y={0}
            width={Math.max(6, Math.min(segW, width - x))}
            height={height}
            rx={height / 2}
            fill={fill}
          >
            {seg.label && <title>{seg.label}</title>}
          </rect>
        );
      })}
    </svg>
  );
});
