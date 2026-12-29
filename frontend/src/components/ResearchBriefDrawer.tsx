"use client";

import { BookOpen, Check, Copy, Download, Loader2, Printer, X } from "lucide-react";
import { useEffect, useState } from "react";
import { generateBrief } from "@/lib/api";
import type { BriefResult } from "@/lib/types";

export interface BriefRequestPayload {
  context_type: "backtest" | "portfolio" | "rotation";
  title: string;
  symbol?: string;
  currency: string;
  start_date?: string | null;
  end_date?: string | null;
  metrics: Record<string, unknown>;
}

interface ResearchBriefDrawerProps {
  open: boolean;
  payload: BriefRequestPayload | null;
  onClose: () => void;
}

export function ResearchBriefDrawer({ open, payload, onClose }: ResearchBriefDrawerProps) {
  const [brief, setBrief] = useState<BriefResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !payload) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setBrief(null);
    generateBrief(payload, controller.signal)
      .then((res) => setBrief(res))
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to generate research brief.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, payload]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !payload) return null;

  async function handleCopy() {
    if (!brief) return;
    try {
      await navigator.clipboard.writeText(brief.markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  function handleDownloadMd() {
    if (!brief) return;
    const blob = new Blob([brief.markdown], { type: "text/markdown;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `finpulse_brief_${(payload?.symbol ?? payload?.context_type ?? "report").toLowerCase()}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Quantitative research brief"
    >
      <div
        className="backdrop-enter fixed inset-0 bg-black/65 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="drawer-enter-right relative z-10 flex h-full w-full max-w-[520px] flex-col border-l border-border-strong bg-[var(--bg-sidebar)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-border-subtle px-6 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
            <div className="min-w-0">
              <h2 className="truncate text-[14.5px] font-medium text-foreground">
                Research tear-sheet brief
              </h2>
              <p className="truncate text-[11.5px] text-muted">{payload.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close research brief"
            className="flex h-8 w-8 items-center justify-center rounded-[7px] text-muted hover:bg-well hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {loading ? (
            <div className="space-y-4" aria-busy="true">
              <div className="flex items-center gap-2 text-[12.5px] text-secondary">
                <Loader2 className="h-4 w-4 animate-spin text-accent" />
                Synthesizing memo strictly from computed metrics…
              </div>
              <div className="skeleton h-24 rounded-[10px]" />
              <div className="skeleton h-24 rounded-[10px]" />
              <div className="skeleton h-20 rounded-[10px]" />
            </div>
          ) : error ? (
            <div className="rounded-[10px] bg-loss/14 p-4 text-[12.5px] text-foreground">{error}</div>
          ) : brief ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`status-tag ${
                    brief.mode === "gemini_live"
                      ? "bg-gain/14 text-gain"
                      : "bg-accent/14 text-accent"
                  }`}
                >
                  {brief.mode === "gemini_live" ? "Gemini 2.5 Flash (grounded)" : "Deterministic local engine"}
                </span>
                <span className="text-[11px] font-mono text-muted">
                  {payload.start_date} → {payload.end_date}
                </span>
              </div>

              {brief.fallback_note ? (
                <p className="rounded-[8px] bg-warn/12 px-3 py-2 text-[11.5px] text-warn">
                  {brief.fallback_note}
                </p>
              ) : null}

              <div className="space-y-4 text-[13.5px] leading-[1.68] text-secondary">
                {brief.sections.map((sec) => (
                  <div key={sec.heading} className="space-y-1.5">
                    <h3 className="text-[13px] font-medium text-foreground">{sec.heading}</h3>
                    <p>{sec.body}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-[10px] border border-border-subtle bg-canvas p-3">
                <div className="mb-1.5 text-[11px] font-medium text-muted">Markdown preview</div>
                <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap font-mono text-[11px] text-secondary">
                  {brief.markdown}
                </pre>
              </div>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle px-6 py-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              disabled={!brief}
              className="btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[12px] font-medium"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-gain" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadMd}
              disabled={!brief}
              className="btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[12px] font-medium"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export .md</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!brief}
            className="btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-[12px] font-medium"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / PDF</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
