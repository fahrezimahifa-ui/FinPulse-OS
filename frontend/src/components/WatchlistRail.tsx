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
    <aside
      aria-label="Market universe watchlist"
      className="flex h-full flex-col border-r border-border-subtle bg-surface"
    >
      <div className="border-b border-border-subtle p-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter ticker or name"
            aria-label="Filter market watchlist"
            className="h-8 w-full rounded-md border border-border-subtle bg-canvas pr-7 pl-8 text-xs text-foreground placeholder:text-muted focus:border-accent focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="mt-2.5 grid grid-cols-4 gap-1" role="tablist" aria-label="Asset class filter">
          {GROUP_FILTERS.map((f) => {
            const active = groupFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setGroupFilter(f.id)}
                className={`h-7 rounded text-[11px] font-medium transition-colors ${
                  active
                    ? "bg-elevated text-accent ring-1 ring-accent/40"
                    : "text-secondary hover:bg-elevated/60 hover:text-foreground"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading && assets.length === 0 ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div
                key={idx}
                className="h-11 animate-pulse rounded bg-elevated/70"
              />
            ))}
          </div>
        ) : grouped.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <p className="text-xs font-medium text-foreground">No matching instruments</p>
            <p className="mt-1 text-[11px] text-secondary">
              No symbols match {query ? `"${query}"` : "the selected filter"}.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setGroupFilter("ALL");
              }}
              className="mt-3 rounded-md border border-border-strong bg-elevated px-2.5 py-1 text-xs font-medium text-foreground hover:border-accent"
            >
              Clear filters
            </button>
          </div>
        ) : (
          grouped.map(([groupName, items]) => (
            <div key={groupName} className="border-b border-border-subtle last:border-b-0">
              <div className="sticky top-0 z-10 flex items-center justify-between bg-surface/95 px-3 py-1.5 backdrop-blur">
                <span className="text-[11px] font-medium text-muted">{groupName}</span>
                <span className="font-mono text-[10px] text-muted tabular-nums">{items.length}</span>
              </div>
              <ul>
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
                        className={`flex w-full items-center justify-between gap-2 border-l-2 px-3 py-2 text-left transition-colors ${
                          isSelected
                            ? "border-l-accent bg-elevated text-foreground"
                            : "border-l-transparent hover:bg-elevated/55"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-foreground">
                              {asset.symbol}
                            </span>
                            <span className="text-[10px] text-muted">{asset.currency}</span>
                          </div>
                          <p className="truncate text-[11px] text-secondary">{asset.name}</p>
                        </div>
                        <div className="shrink-0 text-right font-mono tabular-nums">
                          <div className="text-xs font-medium text-foreground">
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
          ))
        )}
      </div>
    </aside>
  );
}
