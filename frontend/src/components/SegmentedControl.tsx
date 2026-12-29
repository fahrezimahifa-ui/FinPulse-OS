"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: "sm" | "xs";
  fullWidth?: boolean;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = "xs",
  fullWidth = false,
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = useState<{ x: number; w: number; ready: boolean }>({
    x: 0,
    w: 0,
    ready: false,
  });

  const measure = useCallback(
    (animate: boolean) => {
      const activeEl = btnRefs.current[value];
      if (!activeEl) return;
      setPill((prev) => ({
        x: activeEl.offsetLeft,
        w: activeEl.offsetWidth,
        ready: animate ? prev.ready || true : prev.ready,
      }));
    },
    [value]
  );

  useLayoutEffect(() => {
    measure(false);
    const id = requestAnimationFrame(() => {
      setPill((prev) => ({ ...prev, ready: true }));
    });
    return () => cancelAnimationFrame(id);
  }, [measure]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const padCls =
    size === "xs"
      ? "h-7 px-2.5 text-[11.5px]"
      : "h-8 px-3 text-[12px]";

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative items-center rounded-[8px] border border-border-subtle bg-canvas p-0.5 select-none ${
        fullWidth ? "grid w-full" : "inline-flex"
      }`}
      style={fullWidth ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined}
    >
      {pill.w > 0 && (
        <span
          aria-hidden="true"
          data-ready={pill.ready ? "true" : "false"}
          className="seg-pill pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-[6px] bg-elevated ring-1 ring-white/[0.08]"
          style={{
            width: `${pill.w}px`,
            transform: `translateX(${pill.x}px)`,
          }}
        />
      )}
      {options.map((opt) => {
        const selected = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(node) => {
              btnRefs.current[opt.id] = node;
            }}
            role="tab"
            type="button"
            aria-selected={selected}
            onClick={() => onChange(opt.id)}
            className={`tap-press relative z-10 inline-flex items-center justify-center rounded-[6px] font-medium whitespace-nowrap tabular-nums cursor-pointer ${padCls} ${
              selected ? "text-foreground" : "text-muted hover:text-foreground"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
