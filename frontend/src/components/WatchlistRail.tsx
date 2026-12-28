"use client";

import { Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { formatPrice, formatSignedPct } from "@/lib/format";
import type { UniverseAsset } from "@/lib/types";

interface WatchlistRailProps {
  assets: UniverseAsset[];
  selectedSymbol: string;
  onSelect: (symbol: string) => void;
  loading: boolean;
}

const GROUP_FILTERS = [
  { id: "ALL", label: "All" },
  { id: "US Equities & ETFs", label: "US" },
  { id: "IDX Blue-Chips", label: "IDX" },
  { id: "Crypto & Macro", label: "Macro" },
] as const;

export function WatchlistRail({
  assets,
  selectedSymbol,
  onSelect,
  loading,
}: WatchlistRailProps) {
  const [query, setQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState<string>("ALL");

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = assets.filter((a) => {
      if (groupFilter !== "ALL" && a.asset_class !== groupFilter) return false;
      if (!q) return true;
      return (
        a.symbol.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.exchange.toLowerCase().includes(q)
      );
    });

    const buckets = new Map<string, UniverseAsset[]>();
    for (const item of filtered) {
      const list = buckets.get(item.asset_class) ?? [];
      list.push(item);
      buckets.set(item.asset_class, list);
    }
    return Array.from(buckets.entries());
  }, [assets, query, groupFilter]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search + Concentric Filter Strip */}
      <div className="shrink-0 space-y-2 px-3 pb-2.5 pt-3">
        <div className="flex items-center justify-between px-0.5">
          <span className="text-[11.5px] font-medium text-muted">Market universe</span>
          <span className="text-[11px] text-muted tabular-nums">{assets.length}</span>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter ticker…"
            aria-label="Filter market watchlist"
            className="h-8 w-full rounded-[8px] border border-border-subtle bg-canvas pr-7 pl-8 text-[12px] text-foreground placeholder:text-muted focus:border-border-strong focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div
          className="grid grid-cols-4 gap-0.5 rounded-[8px] bg-canvas p-0.5"
          role="tablist"
          aria-label="Asset class filter"
        >
          {GROUP_FILTERS.map((f) => {
            const active = groupFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setGroupFilter(f.id)}
                className={`tap-press h-7 rounded-[6px] text-[11px] font-medium cursor-pointer ${
                  active
                    ? "bg-elevated text-foreground"
                    : "text-muted hover:text-secondary"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Instrument Rows */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {loading && assets.length === 0 ? (
          <div className="space-y-1.5 px-1">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="skeleton h-10 rounded-[8px]" />
            ))}
          </div>
        ) : grouped.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-3 py-8 text-center">
            <p className="text-[12px] font-medium text-foreground">No matching instruments</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setGroupFilter("ALL");
              }}
              className="btn-secondary mt-2.5 px-2.5 py-1 text-[11.5px] font-medium"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {grouped.map(([groupName, items]) => (
              <div key={groupName}>
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-[11px] font-medium text-muted">{groupName}</span>
                  <span className="text-[10.5px] text-muted tabular-nums">{items.length}</span>
                </div>
                <ul className="space-y-0.5">
                  {items.map((asset) => {
                    const isSelected = asset.symbol === selectedSymbol;
                    const chg = asset.change_1d_pct;
                    const chgColor =
                      chg === null
                        ? "text-muted"
                        : chg > 0
                        ? "text-gain"
                        : chg < 0
                        ? "text-loss"
                        : "text-secondary";
                    return (
                      <li key={asset.symbol}>
                        <button
                          type="button"
                          onClick={() => onSelect(asset.symbol)}
                          className={`tap-press flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left cursor-pointer ${
                            isSelected
                              ? "bg-elevated text-foreground ring-1 ring-white/[0.08]"
                              : "text-secondary hover:bg-white/[0.04] hover:text-foreground"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[12px] font-medium text-foreground">
                                {asset.symbol}
                              </span>
                              <span className="text-[10px] text-muted">{asset.currency}</span>
                            </div>
                            <p className="truncate text-[11px] text-muted">{asset.name}</p>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <div className="text-[12px] font-medium text-foreground">
                              {formatPrice(asset.latest_close, asset.currency)}
                            </div>
                            <div className={`text-[11px] ${chgColor}`}>
                              {formatSignedPct(chg)}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
