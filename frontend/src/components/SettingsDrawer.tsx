"use client";

import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  RotateCcw,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { getSessionGeminiKey, setSessionGeminiKey } from "@/lib/api";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  onNotify: (tone: "success" | "info", message: string) => void;
  onResetWorkspace: () => void;
  selectedSymbol: string;
  researchOpsUrl?: string;
}

export function SettingsDrawer({
  open,
  onClose,
  onNotify,
  onResetWorkspace,
  selectedSymbol,
  researchOpsUrl,
}: SettingsDrawerProps) {
  const [draftKey, setDraftKey] = useState("");
  const [savedPresent, setSavedPresent] = useState(false);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (!open) return;
    const existing = getSessionGeminiKey();
    setDraftKey(existing);
    setSavedPresent(Boolean(existing));
    setShowKey(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function handleSaveKey(e: React.FormEvent) {
    e.preventDefault();
    setSessionGeminiKey(draftKey);
    const hasKey = Boolean(draftKey.trim());
    setSavedPresent(hasKey);
    onNotify(
      hasKey ? "success" : "info",
      hasKey
        ? "Gemini API key saved for this browser tab session only."
        : "Cleared session Gemini key. Research briefs use the local deterministic engine."
    );
  }

  function handleClearKey() {
    setSessionGeminiKey("");
    setDraftKey("");
    setSavedPresent(false);
    onNotify("info", "Cleared session Gemini key.");
  }

  const deepLinkHref = researchOpsUrl
    ? `${researchOpsUrl.replace(/\/$/, "")}/?ticker=${encodeURIComponent(selectedSymbol)}`
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Settings and integrations"
    >
      <div
        className="backdrop-enter fixed inset-0 bg-black/65 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="drawer-enter-right relative z-10 flex h-full w-full max-w-[440px] flex-col border-l border-border-strong bg-[var(--bg-sidebar)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-border-subtle px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Settings2 className="h-4 w-4 text-accent" strokeWidth={1.75} />
            <h2 className="text-[14.5px] font-medium text-foreground">
              Settings &amp; integrations
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 items-center justify-center rounded-[7px] text-muted hover:bg-well hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* BYOK Gemini API Key */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                <KeyRound className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
                <span>Optional Gemini BYOK key</span>
              </div>
              <span
                className={`status-tag ${
                  savedPresent ? "bg-gain/14 text-gain" : "bg-well text-muted"
                }`}
              >
                {savedPresent ? "Session active" : "Zero-key local"}
              </span>
            </div>

            <p className="text-[12px] leading-[1.6] text-secondary">
              FinPulse OS works completely without API keys using the deterministic memo engine. Optionally paste your Gemini key to upgrade Research Briefs to{" "}
              <span className="font-mono text-foreground">gemini-2.5-flash</span>.
            </p>

            <form onSubmit={handleSaveKey} className="space-y-2.5">
              <div className="relative">
                <input
                  type={showKey ? "text" : "password"}
                  autoComplete="off"
                  spellCheck={false}
                  value={draftKey}
                  onChange={(e) => setDraftKey(e.target.value)}
                  placeholder="AIza..."
                  className="h-9 w-full rounded-[8px] border border-border-subtle bg-canvas pl-3 pr-10 font-mono text-[12px] text-foreground placeholder:text-muted focus:border-border-strong focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? "Hide API key" : "Show API key"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[5px] p-1 text-muted hover:text-foreground cursor-pointer"
                >
                  {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button type="submit" className="btn-primary h-8 px-3 text-[12px] font-medium">
                  Save for this tab
                </button>
                {savedPresent ? (
                  <button
                    type="button"
                    onClick={handleClearKey}
                    className="btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[12px]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear</span>
                  </button>
                ) : null}
              </div>
            </form>

            <div className="inner-well flex items-start gap-2 p-3 text-[11.5px] leading-[1.55] text-muted">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gain" strokeWidth={1.75} />
              <span>
                Stored strictly in browser <span className="font-mono text-secondary">sessionStorage</span> and cleared automatically when this tab closes. Sent only in the{" "}
                <span className="font-mono text-secondary">X-Gemini-Api-Key</span> header; never written to disk or server logs.
              </span>
            </div>
          </section>

          {/* Optional Ecosystem Deep Link */}
          {deepLinkHref ? (
            <section className="space-y-2.5 border-t border-border-subtle pt-5">
              <h3 className="text-[13px] font-medium text-foreground">Ecosystem bridge</h3>
              <p className="text-[12px] text-secondary">
                Inspect SEC and IDX earnings filings for{" "}
                <span className="font-mono text-accent">{selectedSymbol}</span> inside AI-ResearchOps.
              </p>
              <a
                href={deepLinkHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[12px] font-medium"
              >
                <ExternalLink className="h-3.5 w-3.5 text-accent" />
                <span>Open filings in ResearchOps</span>
              </a>
            </section>
          ) : null}

          {/* Keyboard Shortcuts & Workspace Reset */}
          <section className="space-y-3 border-t border-border-subtle pt-5">
            <h3 className="text-[13px] font-medium text-foreground">Keyboard shortcuts</h3>
            <div className="divide-y divide-border-subtle rounded-[10px] border border-border-subtle bg-canvas text-[12px]">
              {[
                { label: "Command palette & ticker jump", keys: "Ctrl+K / Cmd+K" },
                { label: "Close active drawer or dialog", keys: "Esc" },
                { label: "Navigate palette suggestions", keys: "Arrow Up / Down" },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between px-3 py-2">
                  <span className="text-secondary">{row.label}</span>
                  <kbd className="rounded-[5px] border border-border-subtle bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-muted">
                    {row.keys}
                  </kbd>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                onResetWorkspace();
                onClose();
              }}
              className="btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[12px]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset workspace defaults</span>
            </button>
          </section>
        </div>

        <div className="border-t border-border-subtle px-6 py-3 text-[11px] text-muted">
          Local DuckDB lakehouse, zero external tracking. Charts by TradingView Lightweight Charts (Apache 2.0).
        </div>
      </aside>
    </div>
  );
}
