"use client";

import { ArrowUpDown, CheckCircle2, AlertTriangle, XCircle, Database, Download } from "lucide-react";
import { useMemo, useState } from "react";
import { downloadCsv } from "@/lib/csv";
import { formatEquity, formatPrice, formatSignedPct } from "@/lib/format";
import type { BacktestResult, LakehouseHealth } from "@/lib/types";

interface BottomAnalyticsTabsProps {
  result: BacktestResult | null;
  lakehouse: LakehouseHealth | null;
}

type ActiveTab = "trades" | "monthly" | "lakehouse";
type SortField = "entry_date" | "net_return_pct" | "holding_days";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function heatmapCellStyle(val: number | null): string {
  if (val === null) return "bg-canvas/50 text-muted";
  if (val >= 8) return "bg-gain/35 text-foreground font-semibold";
  if (val >= 3) return "bg-gain/22 text-gain";
  if (val > 0) return "bg-gain/12 text-gain";
  if (val === 0) return "bg-elevated/60 text-secondary";
  if (val <= -8) return "bg-loss/35 text-foreground font-semibold";
  if (val <= -3) return "bg-loss/22 text-loss";
  return "bg-loss/12 text-loss";
}

export function BottomAnalyticsTabs({ result, lakehouse }: BottomAnalyticsTabsProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("trades");
  const [sortField, setSortField] = useState<SortField>("entry_date");
  const [sortDesc, setSortDesc] = useState(true);
  const [checkFilter, setCheckFilter] = useState<"ALL" | "ISSUES" | "PASS">("ALL");

  const sortedTrades = useMemo(() => {
    if (!result) return [];
    const copy = [...result.trades];
    copy.sort((a, b) => {
      const mul = sortDesc ? -1 : 1;
      if (sortField === "entry_date") return a.entry_date.localeCompare(b.entry_date) * mul;
      return (a[sortField] - b[sortField]) * mul;
    });
    return copy;
  }, [result, sortField, sortDesc]);

  const filteredChecks = useMemo(() => {
    if (!lakehouse) return [];
    if (checkFilter === "ISSUES") {
      return lakehouse.quality_checks.filter((c) => c.status !== "PASS");
    }
    if (checkFilter === "PASS") {
      return lakehouse.quality_checks.filter((c) => c.status === "PASS");
    }
    return lakehouse.quality_checks;
  }, [lakehouse, checkFilter]);

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortDesc((prev) => !prev);
    } else {
      setSortField(field);
      setSortDesc(true);
    }
  }

  return (
    <section className="surface-panel overflow-hidden rounded-lg">
      {/* Tab Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-3.5 py-2">
        <div className="flex items-center gap-1" role="tablist" aria-label="Analytics views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "trades"}
            onClick={() => setActiveTab("trades")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "trades"
                ? "bg-elevated text-accent ring-1 ring-accent/40"
                : "text-secondary hover:text-foreground"
            }`}
          >
            Trade log{" "}
            <span className="ml-1 font-mono text-[11px] text-muted tabular-nums">
              ({result?.trades.length ?? 0})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "monthly"}
            onClick={() => setActiveTab("monthly")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "monthly"
                ? "bg-elevated text-accent ring-1 ring-accent/40"
                : "text-secondary hover:text-foreground"
            }`}
          >
            Monthly returns
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "lakehouse"}
            onClick={() => setActiveTab("lakehouse")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "lakehouse"
                ? "bg-elevated text-accent ring-1 ring-accent/40"
                : "text-secondary hover:text-foreground"
            }`}
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Lakehouse health</span>
          </button>
        </div>

        {activeTab === "trades" && result && sortedTrades.length > 0 ? (
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `finpulse_trades_${result.symbol}_${result.strategy_id}_${result.end_date}.csv`,
                ["trade_id", "status", "entry_date", "exit_date", "entry_price", "exit_price", "shares", "holding_days", "net_return_pct", "net_pnl", "entry_reason", "exit_reason"],
                sortedTrades.map((t) => [
                  t.trade_id,
                  t.status,
                  t.entry_date,
                  t.exit_date,
                  t.entry_price,
                  t.exit_price,
                  t.shares,
                  t.holding_days,
                  t.net_return_pct,
                  t.net_pnl,
                  t.entry_reason,
                  t.exit_reason,
                ])
              )
            }
            className="inline-flex items-center gap-1.5 rounded border border-border-subtle bg-elevated px-2.5 py-1 text-[11px] font-medium text-secondary transition-colors hover:border-accent hover:text-foreground"
          >
            <Download className="h-3 w-3" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        ) : null}

        {activeTab === "lakehouse" && lakehouse ? (
          <div className="flex items-center gap-1.5 text-[11px]">
            {(["ALL", "ISSUES", "PASS"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setCheckFilter(f)}
                className={`rounded px-2 py-1 font-mono transition-colors ${
                  checkFilter === f
                    ? "bg-elevated text-foreground ring-1 ring-border-strong"
                    : "text-muted hover:text-secondary"
                }`}
              >
                {f === "ALL"
                  ? `All (${lakehouse.quality_checks.length})`
                  : f === "ISSUES"
                    ? `Warn/Fail (${lakehouse.quality_summary.WARN + lakehouse.quality_summary.FAIL})`
                    : `Pass (${lakehouse.quality_summary.PASS})`}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Tab 1: Trade Log */}
      {activeTab === "trades" ? (
        !result || sortedTrades.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-xs font-medium text-foreground">No trades executed in this window</p>
            <p className="mt-1 text-xs text-secondary">
              The active signal stayed flat throughout the selected date range. Expand the window or loosen strategy thresholds to observe entries.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border-subtle bg-canvas/50 text-[11px] text-secondary">
                  <th className="px-3.5 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("entry_date")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      Entry
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2 font-medium">Exit</th>
                  <th className="px-3 py-2 text-right font-medium">Entry fill</th>
                  <th className="px-3 py-2 text-right font-medium">Exit fill</th>
                  <th className="px-3 py-2 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("holding_days")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      Days
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort("net_return_pct")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      Net return
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2 text-right font-medium">Net P&amp;L</th>
                  <th className="px-3.5 py-2 font-medium">Signal audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {sortedTrades.map((t) => {
                  const pnlTone = t.net_pnl > 0 ? "text-gain" : t.net_pnl < 0 ? "text-loss" : "text-secondary";
                  return (
                    <tr key={t.trade_id} className="hover:bg-elevated/45">
                      <td className="px-3.5 py-2 font-mono text-muted tabular-nums">{t.trade_id}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                            t.status === "OPEN"
                              ? "bg-accent/15 text-accent"
                              : "bg-elevated text-secondary"
                          }`}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-foreground tabular-nums">{t.entry_date}</td>
                      <td className="px-3 py-2 font-mono text-secondary tabular-nums">{t.exit_date}</td>
                      <td className="px-3 py-2 text-right font-mono text-foreground tabular-nums">
                        {formatPrice(t.entry_price, result.currency)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-foreground tabular-nums">
                        {formatPrice(t.exit_price, result.currency)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-secondary tabular-nums">
                        {t.holding_days}d
                      </td>
                      <td className={`px-3 py-2 text-right font-mono font-medium tabular-nums ${pnlTone}`}>
                        {formatSignedPct(t.net_return_pct)}
                      </td>
                      <td className={`px-3 py-2 text-right font-mono tabular-nums ${pnlTone}`}>
                        {t.net_pnl >= 0 ? "+" : "-"}
                        {formatEquity(Math.abs(t.net_pnl), result.currency)}
                      </td>
                      <td className="max-w-[260px] truncate px-3.5 py-2 text-[11px] text-secondary" title={`${t.entry_reason} → ${t.exit_reason}`}>
                        {t.entry_reason}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {/* Tab 2: Monthly Returns Heatmap */}
      {activeTab === "monthly" ? (
        !result || result.monthly_returns.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-secondary">
            Not enough monthly bars to construct the calendar return matrix.
          </div>
        ) : (
          <div className="overflow-x-auto p-3.5">
            <table className="w-full border-separate border-spacing-1 text-center font-mono text-[11px] tabular-nums">
              <thead>
                <tr className="text-muted">
                  <th className="px-2 py-1 text-left font-sans font-medium">Year</th>
                  {MONTHS.map((m) => (
                    <th key={m} className="px-1.5 py-1 font-sans font-medium">
                      {m}
                    </th>
                  ))}
                  <th className="px-2 py-1 text-right font-sans font-medium text-secondary">YTD</th>
                </tr>
              </thead>
              <tbody>
                {result.monthly_returns.map((row) => (
                  <tr key={row.year}>
                    <td className="px-2 py-1.5 text-left font-semibold text-foreground">{row.year}</td>
                    {MONTHS.map((_, idx) => {
                      const rawVal = row.months[String(idx + 1)] ?? null;
                      const val = rawVal !== null && Math.abs(rawVal) < 0.05 ? 0 : rawVal;
                      return (
                        <td
                          key={idx}
                          className={`rounded px-1.5 py-1.5 ${heatmapCellStyle(val)}`}
                        >
                          {val === null ? "·" : `${val > 0 ? "+" : ""}${val.toFixed(1)}%`}
                        </td>
                      );
                    })}
                    <td
                      className={`rounded px-2 py-1.5 text-right font-semibold ${
                        row.ytd_pct > 0
                          ? "bg-gain/15 text-gain"
                          : row.ytd_pct < 0
                            ? "bg-loss/15 text-loss"
                            : "bg-elevated text-secondary"
                      }`}
                    >
                      {formatSignedPct(row.ytd_pct, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {/* Tab 3: DuckDB Lakehouse Health & Data Quality Contracts */}
      {activeTab === "lakehouse" ? (
        !lakehouse ? (
          <div className="px-6 py-10 text-center text-xs text-secondary">
            Loading DuckDB lakehouse telemetry…
          </div>
        ) : (
          <div className="divide-y divide-border-subtle">
            <div className="grid grid-cols-2 divide-x divide-y divide-border-subtle bg-canvas/40 sm:grid-cols-4 sm:divide-y-0">
              <div className="p-3.5">
                <div className="text-[11px] text-secondary">Clean OHLCV rows</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-foreground tabular-nums">
                  {lakehouse.tables.clean_daily_prices.toLocaleString()}
                </div>
                <div className="font-mono text-[10px] text-muted tabular-nums">
                  Raw: {lakehouse.tables.raw_daily_prices.toLocaleString()}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-secondary">Universe coverage</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-foreground tabular-nums">
                  {lakehouse.tables.assets_ingested} / {lakehouse.tables.assets_total}
                </div>
                <div className="font-mono text-[10px] text-muted">
                  {lakehouse.tables.earliest_date ?? "—"} → {lakehouse.tables.latest_date ?? "—"}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-secondary">Latest run</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-accent">
                  {lakehouse.latest_run_id ?? "None"}
                </div>
                <div className="font-mono text-[10px] text-muted">
                  {lakehouse.recent_runs[0]?.status ?? "UNINITIALIZED"}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-secondary">Quality contracts</div>
                <div className="mt-1 flex items-center gap-2.5 font-mono text-xs tabular-nums">
                  <span className="text-gain">{lakehouse.quality_summary.PASS} pass</span>
                  <span className="text-warn">{lakehouse.quality_summary.WARN} warn</span>
                  <span className="text-loss">{lakehouse.quality_summary.FAIL} fail</span>
                </div>
              </div>
            </div>

            <div className="max-h-[300px] overflow-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-border-subtle text-[11px] text-secondary">
                    <th className="px-3.5 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Symbol</th>
                    <th className="px-3 py-2 font-medium">Contract check</th>
                    <th className="px-3 py-2 font-medium">Threshold</th>
                    <th className="px-3.5 py-2 font-medium">Audit detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {filteredChecks.map((chk, i) => (
                    <tr key={`${chk.symbol}-${chk.check_name}-${i}`} className="hover:bg-elevated/40">
                      <td className="px-3.5 py-1.5">
                        <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                          {chk.status === "PASS" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-gain" />
                          ) : chk.status === "WARN" ? (
                            <AlertTriangle className="h-3.5 w-3.5 text-warn" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-loss" />
                          )}
                          <span
                            className={
                              chk.status === "PASS"
                                ? "text-gain"
                                : chk.status === "WARN"
                                  ? "text-warn"
                                  : "text-loss"
                            }
                          >
                            {chk.status}
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-1.5 font-mono font-medium text-foreground">{chk.symbol}</td>
                      <td className="px-3 py-1.5 font-mono text-secondary">{chk.check_name}</td>
                      <td className="px-3 py-1.5 font-mono text-muted">{chk.threshold}</td>
                      <td className="px-3.5 py-1.5 text-secondary">{chk.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}
    </section>
  );
}
