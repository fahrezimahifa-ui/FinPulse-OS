"use client";

import { HelpCircle } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

interface MetricHelpProps {
  title: string;
  body: string;
  align?: "left" | "right" | "center";
  className?: string;
}

export function MetricHelp({ title, body, align = "center", className = "" }: MetricHelpProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const posClass =
    align === "left"
      ? "left-0"
      : align === "right"
      ? "right-0"
      : "left-1/2 -translate-x-1/2";

  return (
    <span ref={rootRef} className={`relative inline-flex items-center align-middle ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Explain ${title}`}
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:text-foreground focus-visible:outline-1 focus-visible:outline-accent cursor-pointer"
      >
        <HelpCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
      </button>

      {open ? (
        <div
          id={id}
          role="tooltip"
          className={`popover-enter absolute top-full z-40 mt-2 w-[264px] max-w-[80vw] rounded-[10px] border border-border-strong bg-elevated p-3 text-left shadow-xl ${posClass}`}
        >
          <div className="text-[12px] font-medium text-foreground">{title}</div>
          <p className="mt-1 text-[11.5px] font-normal leading-[1.55] text-secondary">{body}</p>
        </div>
      ) : null}
    </span>
  );
}
