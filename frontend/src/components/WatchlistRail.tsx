"use client";

import { Check, Loader2, Plus, Search, Star, Trash2, X } from "lucide-react";
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { isAbortError, searchTickers } from "@/lib/api";
import { formatPrice, formatSignedPct } from "@/lib/format";
import type { TickerSearchItem, UniverseAsset, WatchlistRecord } from "@/lib/types";
import { SegmentedControl } from "./SegmentedControl";

interface WatchlistRailProps {
  assets: UniverseAsset[];
  watchlists: WatchlistRecord[];
  selectedSymbol: string;
  onSelect: (symbol: string) => void;
  onAddTicker: (symbol: string) => Promise<void>;
  onRemoveCustomTicker: (symbol: string) => Promise<void>;
  onToggleStar: (symbol: string) => Promise<void>;
  loading: boolean;
}

const GROUP_FILTERS = [
  { id: "ALL", label: "All" },
  { id: "STARRED", label: "Watch" },
  { id: "US Equities & ETFs", label: "US" },
  { id: "IDX Blue-Chips", label: "IDX" },
  { id: "Crypto & Macro", label: "Macro" },
] as const;

export const WatchlistRail = React.memo(function WatchlistRail({
  assets,
  watchlists,
  selectedSymbol,
  onSelect,
  onAddTicker,
  onRemoveCustomTicker,
  onToggleStar,
  loading,
}: WatchlistRailProps) {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [groupFilter, setGroupFilter] = useState<(typeof GROUP_FILTERS)[number]["id"]>("ALL");

  // "+ Add Ticker" inline drawer state
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [searchResults, setSearchResults] = useState<TickerSearchItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [addingSymbol, setAddingSymbol] = useState<string | null>(null);
  const [removingSymbol, setRemovingSymbol] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const addInputRef = useRef<HTMLInputElement>(null);

  const primaryWatchlist = watchlists[0] ?? null;
  const starredSet = useMemo(
    () => new Set(primaryWatchlist?.symbols ?? []),
    [primaryWatchlist]
  );

  useEffect(() => {
    if (!addOpen) return;
    addInputRef.current?.focus();
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const items = await searchTickers(addQuery.trim(), controller.signal);
        setSearchResults(items);
      } catch (err) {
        if (!isAbortError(err)) {
          setSearchResults([]);
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, addQuery.trim() ? 220 : 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [addOpen, addQuery]);

  async function handleConfirmAdd(symbol: string) {
    setAddingSymbol(symbol);
    setAddError(null);
    try {
      await onAddTicker(symbol);
      setAddOpen(false);
      setAddQuery("");
    } catch (err) {
      setAddError(err instanceof Error ? err.message : `Unable to ingest ${symbol}.`);
    } finally {
      setAddingSymbol(null);
    }
  }

  async function handleRemove(e: React.MouseEvent, symbol: string) {
    e.stopPropagation();
    setRemovingSymbol(symbol);
    try {
      await onRemoveCustomTicker(symbol);
    } finally {
      setRemovingSymbol(null);
    }
  }

  const grouped = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const filtered = assets.filter((a) => {
      if (groupFilter === "STARRED") {
        if (!starredSet.has(a.symbol)) return false;
      } else if (groupFilter !== "ALL" && a.asset_class !== groupFilter) {
        return false;
      }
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
  }, [assets, deferredQuery, groupFilter, starredSet]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search + Add Any Ticker + Concentric Filter Strip */}
      <div className="shrink-0 space-y-2 px-3 pb-2.5 pt-3">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[11.5px] font-medium text-muted">Market universe</span>
            <span className="text-[11px] text-muted tabular-nums">{assets.length}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setAddOpen((v) => !v);
              setAddError(null);
            }}
            aria-expanded={addOpen}
            className={`tap-press inline-flex h-6 items-center gap-1 rounded-[6px] px-2 text-[11px] font-medium cursor-pointer ${
              addOpen
                ? "bg-accent/18 text-accent"
                : "border border-border-subtle bg-surface text-secondary hover:border-border-strong hover:text-foreground"
            }`}
          >
            {addOpen ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" strokeWidth={2} />}
            <span>{addOpen ? "Close" : "Add"}</span>
          </button>
        </div>

        {/* Inline Open-Universe Ticker Discovery & Ingestion Panel */}
        {addOpen ? (
          <div className="panel-enter rounded-[10px] border border-border-strong bg-surface p-2.5 space-y-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const sym = addQuery.trim().toUpperCase();
                if (sym) void handleConfirmAdd(sym);
              }}
              className="relative"
            >
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                ref={addInputRef}
                type="text"
                value={addQuery}
                onChange={(e) => setAddQuery(e.target.value)}
                placeholder="Any ticker (TSLA, BBNI.JK, SOL-USD)"
                aria-label="Search Yahoo Finance ticker to add"
                className="h-8 w-full rounded-[7px] border border-border-strong bg-canvas pr-7 pl-8 text-[11.5px] text-foreground placeholder:text-muted focus:border-accent focus:outline-none"
              />
              {searching ? (
                <Loader2 className="absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-accent" />
              ) : addQuery ? (
                <button
                  type="button"
                  onClick={() => setAddQuery("")}
                  aria-label="Clear ticker search"
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-muted hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </form>

            {addError ? (
              <p className="rounded-[6px] bg-loss/14 px-2 py-1.5 text-[11px] text-loss">
                {addError}
              </p>
            ) : null}

            <div className="max-h-[188px] space-y-1 overflow-y-auto pr-0.5">
              {searchResults.map((item) => {
                const isBusy = addingSymbol === item.symbol;
                return (
                  <button
                    key={item.symbol}
                    type="button"
                    disabled={addingSymbol !== null}
                    onClick={() => {
                      if (item.already_loaded) {
                        onSelect(item.symbol);
                        setAddOpen(false);
                      } else {
                        void handleConfirmAdd(item.symbol);
                      }
                    }}
                    className="tap-press flex w-full items-center justify-between gap-2 rounded-[7px] px-2 py-1.5 text-left hover:bg-white/[0.05] disabled:opacity-55 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11.5px] font-medium text-foreground">
                          {item.symbol}
                        </span>
                        <span className="text-[10px] text-muted">{item.exchange}</span>
                      </div>
                      <p className="truncate text-[10.5px] text-muted">{item.name}</p>
                    </div>
                    {isBusy ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] text-accent">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Sync
                      </span>
                    ) : item.already_loaded ? (
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-[10.5px] text-gain">
                        <Check className="h-3 w-3" />
                        Open
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-[5px] bg-well px-1.5 py-0.5 text-[10.5px] font-medium text-foreground">
                        + Ingest
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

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

        <SegmentedControl
          options={GROUP_FILTERS}
          value={groupFilter}
          onChange={setGroupFilter}
          ariaLabel="Asset class filter"
          size="xs"
          fullWidth
        />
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
            <p className="text-[12px] font-medium text-foreground">
              {groupFilter === "STARRED" ? "No starred instruments" : "No matching instruments"}
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setGroupFilter("ALL");
                }}
                className="btn-secondary px-2.5 py-1 text-[11.5px] font-medium"
              >
                Show all
              </button>
              {query.trim() ? (
                <button
                  type="button"
                  onClick={() => {
                    setAddOpen(true);
                    setAddQuery(query.trim().toUpperCase());
                  }}
                  className="btn-primary px-2.5 py-1 text-[11.5px] font-medium"
                >
                  Add {query.trim().toUpperCase()}
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div key={groupFilter} className="panel-enter space-y-3">
            {grouped.map(([groupName, items]) => (
              <div key={groupName}>
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-[11px] font-medium text-muted">{groupName}</span>
                  <span className="text-[10.5px] text-muted tabular-nums">{items.length}</span>
                </div>
                <ul className="space-y-0.5">
                  {items.map((asset) => {
                    const isSelected = asset.symbol === selectedSymbol;
                    const isStarred = starredSet.has(asset.symbol);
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
                      <li key={asset.symbol} className="group/row relative flex items-center">
                        <button
                          type="button"
                          onClick={() => onSelect(asset.symbol)}
                          className={`tap-press flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left cursor-pointer ${
                            isSelected
                              ? "bg-elevated text-foreground ring-1 ring-white/[0.08]"
                              : "text-secondary hover:bg-white/[0.04] hover:text-foreground"
                          }`}
                        >
                          <div className="min-w-0 flex-1 pr-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[12px] font-medium text-foreground">
                                {asset.symbol}
                              </span>
                              <span className="text-[10px] text-muted">
                                {asset.is_index ? "IDX" : asset.currency}
                              </span>
                              <span
                                role="button"
                                tabIndex={0}
                                title={isStarred ? "Remove from watchlist" : "Pin to watchlist"}
                                aria-label={`${isStarred ? "Unstar" : "Star"} ${asset.symbol}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void onToggleStar(asset.symbol);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    void onToggleStar(asset.symbol);
                                  }
                                }}
                                className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded transition-opacity ${
                                  isStarred
                                    ? "text-warn opacity-100"
                                    : "text-muted opacity-0 group-hover/row:opacity-80 focus:opacity-100 hover:text-foreground"
                                }`}
                              >
                                <Star
                                  className={`h-3 w-3 ${isStarred ? "fill-current" : ""}`}
                                  strokeWidth={1.75}
                                />
                              </span>
                              {asset.is_custom ? (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  title={`Remove custom ticker ${asset.symbol}`}
                                  aria-label={`Remove ${asset.symbol}`}
                                  onClick={(e) => void handleRemove(e, asset.symbol)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                      e.preventDefault();
                                      void handleRemove(e as unknown as React.MouseEvent, asset.symbol);
                                    }
                                  }}
                                  className="inline-flex h-4 w-4 items-center justify-center rounded text-muted opacity-0 transition-opacity group-hover/row:opacity-100 hover:text-loss focus:opacity-100"
                                >
                                  {removingSymbol === asset.symbol ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3 w-3" />
                                  )}
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate text-[11px] text-muted">{asset.name}</p>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <div className="text-[12px] font-medium text-foreground">
                              {formatPrice(asset.latest_close, asset.currency, asset.symbol)}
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
});
