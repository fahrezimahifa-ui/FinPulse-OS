"use client";

import {
  ArrowRight,
  BookOpen,
  CornerDownLeft,
  ExternalLink,
  RefreshCw,
  Search,
  Settings2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatPrice, formatSignedPct } from "@/lib/format";
import type { UniverseAsset } from "@/lib/types";

export interface PaletteModeItem {
  id: string;
  label: string;
  section: string;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  modes: PaletteModeItem[];
  universe: UniverseAsset[];
  onSelectMode: (id: string) => void;
  onSelectSymbol: (symbol: string) => void;
  onOpenBrief?: () => void;
  onRefreshMarket: () => void;
  onOpenSettings: () => void;
  researchOpsUrl?: string;
}

interface PaletteEntry {
  key: string;
  group: "Modules" | "Actions" | "Tickers";
  label: string;
  subtitle?: string;
  meta?: string;
  metaTone?: "gain" | "loss" | "muted";
  keywords: string;
  icon: typeof ArrowRight;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  modes,
  universe,
  onSelectMode,
  onSelectSymbol,
  onOpenBrief,
  onRefreshMarket,
  onOpenSettings,
  researchOpsUrl,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const items: PaletteEntry[] = [];

    for (const m of modes) {
      items.push({
        key: `mode-${m.id}`,
        group: "Modules",
        label: m.label,
        subtitle: m.section,
        keywords: `${m.label} ${m.section} ${m.id}`.toLowerCase(),
        icon: ArrowRight,
        run: () => {
          onSelectMode(m.id);
          onClose();
        },
      });
    }

    if (onOpenBrief) {
      items.push({
        key: "act-brief",
        group: "Actions",
        label: "Open research brief memo",
        subtitle: "Export markdown or PDF tear-sheet",
        keywords: "brief memo report pdf markdown summary gemini",
        icon: BookOpen,
        run: () => {
          onClose();
          onOpenBrief();
        },
      });
    }

    items.push({
      key: "act-refresh",
      group: "Actions",
      label: "Sync market lakehouse",
      subtitle: "Pull latest Yahoo Finance bars & rebuild dbt Gold marts",
      keywords: "refresh sync ingest yahoo dbt update",
      icon: RefreshCw,
      run: () => {
        onClose();
        onRefreshMarket();
      },
    });

    items.push({
      key: "act-settings",
      group: "Actions",
      label: "Settings & Gemini BYOK key",
      subtitle: "Configure session-only AI key and ecosystem links",
      keywords: "settings api key gemini byok config preferences",
      icon: Settings2,
      run: () => {
        onClose();
        onOpenSettings();
      },
    });

    if (researchOpsUrl) {
      items.push({
        key: "act-researchops",
        group: "Actions",
        label: "Open filings in AI-ResearchOps",
        subtitle: researchOpsUrl,
        keywords: "filings rag sec idx researchops cross app link",
        icon: ExternalLink,
        run: () => {
          window.open(researchOpsUrl, "_blank", "noopener,noreferrer");
          onClose();
        },
      });
    }

    for (const asset of universe) {
      const chg = asset.change_1d_pct;
      items.push({
        key: `sym-${asset.symbol}`,
        group: "Tickers",
        label: asset.symbol,
        subtitle: asset.name,
        meta:
          asset.latest_close !== null
            ? `${formatPrice(asset.latest_close, asset.currency, asset.symbol)} ${formatSignedPct(chg, 1)}`
            : asset.asset_class,
        metaTone: chg === null ? "muted" : chg >= 0 ? "gain" : "loss",
        keywords: `${asset.symbol} ${asset.name} ${asset.asset_class} ${asset.currency}`.toLowerCase(),
        icon: ArrowRight,
        run: () => {
          onSelectSymbol(asset.symbol);
          onClose();
        },
      });
    }

    return items;
  }, [modes, universe, onSelectMode, onSelectSymbol, onOpenBrief, onRefreshMarket, onOpenSettings, researchOpsUrl, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show all modules, actions, and top 8 tickers initially
      return [
        ...entries.filter((e) => e.group !== "Tickers"),
        ...entries.filter((e) => e.group === "Tickers").slice(0, 8),
      ];
    }
    return entries.filter((e) => e.keywords.includes(q));
  }, [entries, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((idx) => (filtered.length > 0 ? (idx + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((idx) => (filtered.length > 0 ? (idx - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === "Enter" && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].run();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, filtered, activeIndex, onClose]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector(`[data-idx="${activeIndex}"]`);
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex]);

  if (!open) return null;

  const grouped: Array<{ name: string; items: Array<{ item: PaletteEntry; idx: number }> }> = [];
  filtered.forEach((item, idx) => {
    let g = grouped.find((grp) => grp.name === item.group);
    if (!g) {
      g = { name: item.group, items: [] };
      grouped.push(g);
    }
    g.items.push({ item, idx });
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="backdrop-enter fixed inset-0 bg-black/70 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="panel-enter relative z-10 flex max-h-[72vh] w-full max-w-[560px] flex-col overflow-hidden rounded-[12px] border border-border-strong bg-[var(--bg-sidebar)] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-border-subtle px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a module, ticker, or action..."
            className="w-full bg-transparent text-[13.5px] text-foreground placeholder:text-muted focus:outline-none focus-visible:outline-none"
          />
          <kbd className="rounded-[5px] border border-border-subtle bg-canvas px-1.5 py-0.5 text-[10.5px] text-muted">
            Esc
          </kbd>
        </div>

        <div ref={listRef} className="flex-1 overflow-y-auto p-2">
          {grouped.length === 0 ? (
            <div className="py-10 text-center text-[12.5px] text-muted">
              No matching module, ticker, or action for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            grouped.map((grp) => (
              <div key={grp.name} className="mb-2 last:mb-0">
                <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium text-muted">
                  {grp.name}
                </div>
                {grp.items.map(({ item, idx }) => {
                  const Icon = item.icon;
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      data-idx={idx}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={item.run}
                      className={`flex w-full items-center justify-between gap-3 rounded-[8px] px-2.5 py-2 text-left text-[12.5px] cursor-pointer ${
                        active ? "bg-elevated text-foreground" : "text-secondary hover:text-foreground"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            active ? "text-accent" : "text-muted"
                          }`}
                          strokeWidth={1.75}
                        />
                        <div className="min-w-0 truncate">
                          <span
                            className={`font-medium ${
                              item.group === "Tickers" ? "font-mono text-foreground" : ""
                            }`}
                          >
                            {item.label}
                          </span>
                          {item.subtitle ? (
                            <span className="ml-2 text-[11.5px] text-muted">{item.subtitle}</span>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {item.meta ? (
                          <span
                            className={`text-[11.5px] tabular-nums ${
                              item.metaTone === "gain"
                                ? "text-gain"
                                : item.metaTone === "loss"
                                ? "text-loss"
                                : "text-muted"
                            }`}
                          >
                            {item.meta}
                          </span>
                        ) : null}
                        {active ? (
                          <CornerDownLeft className="h-3 w-3 text-muted" strokeWidth={1.75} />
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border-subtle bg-canvas/50 px-4 py-2 text-[11px] text-muted">
          <span>Use arrow keys to navigate, Enter to run</span>
          <span className="font-mono text-[10.5px]">FinPulse OS v2.0</span>
        </div>
      </div>
    </div>
  );
}
