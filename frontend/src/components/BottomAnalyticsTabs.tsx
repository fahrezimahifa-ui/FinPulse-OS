"use client";

import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Database,
  Download,
  XCircle,
} from "lucide-react";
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
  if (val === null) return "bg-canvas/40 text-muted";
  if (val >= 8) return "bg-gain/30 text-foreground font-medium";
  if (val >= 3) return "bg-gain/20 text-gain";
  if (val > 0) return "bg-gain/12 text-gain";
  if (val === 0) return "bg-well text-secondary";
  if (val <= -8) return "bg-loss/30 text-foreground font-medium";
  if (val <= -3) return "bg-loss/20 text-loss";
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
    <section className="surface-panel overflow-hidden">
      {/* FinTrack-Style Segmented Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-6 py-4">
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-[8px] bg-canvas p-1"
          role="tablist"
          aria-label="Analytics views"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "trades"}
            onClick={() => setActiveTab("trades")}
            className={`tap-press rounded-[6px] px-3 py-1.5 text-[12px] font-medium cursor-pointer ${
              activeTab === "trades"
                ? "bg-elevated text-foreground"
                : "text-muted hover:text-foreground"
            }`}
          >
            Trade log{" "}
            <span className="ml-1 text-[11px] text-muted tabular-nums">
              ({result?.trades.length ?? 0})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "monthly"}
            onClick={() => setActiveTab("monthly")}
            className={`tap-press rounded-[6px] px-3 py-1.5 text-[12px] font-medium cursor-pointer ${
              activeTab === "monthly"
                ? "bg-elevated text-foreground"
                : "text-muted hover:text-foreground"
            }`}
          >
            Monthly returns
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "lakehouse"}
            onClick={() => setActiveTab("lakehouse")}
            className={`tap-press inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12px] font-medium cursor-pointer ${
              activeTab === "lakehouse"
                ? "bg-elevated text-foreground"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Database className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span>Lakehouse health</span>
          </button>
        </div>

        {activeTab === "trades" && result && sortedTrades.length > 0 ? (
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `finpulse_trades_${result.symbol}_${result.strategy_id}_${result.end_date}.csv`,
                [
                  "trade_id",
                  "status",
                  "entry_date",
                  "exit_date",
                  "entry_price",
                  "exit_price",
                  "shares",
                  "holding_days",
                  "net_return_pct",
                  "net_pnl",
                  "entry_reason",
                  "exit_reason",
                ],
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
            className="btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[11.5px] font-medium"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        ) : null}

        {activeTab === "lakehouse" && lakehouse ? (
          <div className="inline-flex items-center gap-1 rounded-[8px] bg-canvas p-1 text-[11.5px]">
            {(["ALL", "ISSUES", "PASS"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setCheckFilter(f)}
                className={`tap-press rounded-[6px] px-2.5 py-1 font-medium cursor-pointer ${
                  checkFilter === f
                    ? "bg-elevated text-foreground"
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
            <p className="text-[13px] font-medium text-foreground">No trades executed in this window</p>
            <p className="mt-1 text-[12px] text-muted">
              The active signal stayed flat throughout the selected range. Expand the window or loosen strategy thresholds to observe fills.
            </p>
          </div>
        ) : (
          <div className="panel-enter overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-border-subtle bg-canvas/40 text-[11.5px] font-medium text-muted">
                  <th className="px-6 py-3">#</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort("entry_date")}
                      className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                    >
                      Entry
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3">Exit</th>
                  <th className="px-3 py-3 text-right">Entry fill</th>
                  <th className="px-3 py-3 text-right">Exit fill</th>
                  <th className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort("holding_days")}
                      className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                    >
                      Days
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort("net_return_pct")}
                      className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                    >
                      Net return
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 text-right">Net P&amp;L</th>
                  <th className="px-6 py-3">Signal audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle tabular-nums">
                {sortedTrades.map((t) => {
                  const pnlTone =
                    t.net_pnl > 0 ? "text-gain" : t.net_pnl < 0 ? "text-loss" : "text-secondary";
                  return (
                    <tr key={t.trade_id} className="hover:bg-white/[0.025]">
                      <td className="px-6 py-3 font-mono text-[12px] text-muted">{t.trade_id}</td>
                      <td className="px-3 py-3">
                        <span
                          className={`status-tag ${
                            t.status === "OPEN"
                              ? "bg-accent/16 text-accent"
                              : "bg-well text-secondary"
                          }`}
                        >
                          {t.status === "OPEN" ? "Open" : "Closed"}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono text-[12px] text-foreground">{t.entry_date}</td>
                      <td className="px-3 py-3 font-mono text-[12px] text-muted">{t.exit_date}</td>
                      <td className="px-3 py-3 text-right text-foreground">
                        {formatPrice(t.entry_price, result.currency)}
                      </td>
                      <td className="px-3 py-3 text-right text-foreground">
                        {formatPrice(t.exit_price, result.currency)}
                      </td>
                      <td className="px-3 py-3 text-right text-secondary">{t.holding_days}d</td>
                      <td className={`px-3 py-3 text-right font-medium ${pnlTone}`}>
                        {formatSignedPct(t.net_return_pct)}
                      </td>
                      <td className={`px-3 py-3 text-right ${pnlTone}`}>
                        {t.net_pnl >= 0 ? "+" : "-"}
                        {formatEquity(Math.abs(t.net_pnl), result.currency)}
                      </td>
                      <td
                        className="max-w-[260px] truncate px-6 py-3 text-[12px] text-muted"
                        title={`${t.entry_reason} → ${t.exit_reason}`}
                      >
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
          <div className="px-6 py-10 text-center text-[12.5px] text-muted">
            Not enough monthly bars to construct the calendar return matrix.
          </div>
        ) : (
          <div className="panel-enter overflow-x-auto p-5">
            <table className="w-full border-separate border-spacing-1 text-center text-[11.5px] tabular-nums">
              <thead>
                <tr className="text-muted">
                  <th className="px-2 py-1 text-left font-medium">Year</th>
                  {MONTHS.map((m) => (
                    <th key={m} className="px-1.5 py-1 font-medium">
                      {m}
                    </th>
                  ))}
                  <th className="px-2 py-1 text-right font-medium text-secondary">YTD</th>
                </tr>
              </thead>
              <tbody>
                {result.monthly_returns.map((row) => (
                  <tr key={row.year}>
                    <td className="px-2 py-2 text-left font-medium text-foreground">{row.year}</td>
                    {MONTHS.map((_, idx) => {
                      const rawVal = row.months[String(idx + 1)] ?? null;
                      const val = rawVal !== null && Math.abs(rawVal) < 0.05 ? 0 : rawVal;
                      return (
                        <td key={idx} className={`rounded-[6px] px-1.5 py-2 ${heatmapCellStyle(val)}`}>
                          {val === null ? "—" : `${val > 0 ? "+" : ""}${val.toFixed(1)}%`}
                        </td>
                      );
                    })}
                    <td
                      className={`rounded-[6px] px-2 py-2 text-right font-medium ${
                        row.ytd_pct > 0
                          ? "bg-gain/16 text-gain"
                          : row.ytd_pct < 0
                          ? "bg-loss/16 text-loss"
                          : "bg-well text-secondary"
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

      {/* Tab 3: Lakehouse Health */}
      {activeTab === "lakehouse" ? (
        !lakehouse ? (
          <div className="px-6 py-10 text-center text-[12.5px] text-muted">
            Loading DuckDB lakehouse telemetry…
          </div>
        ) : (
          <div className="panel-enter divide-y divide-border-subtle">
            <div className="grid grid-cols-2 divide-x divide-y divide-border-subtle bg-canvas/35 sm:grid-cols-4 sm:divide-y-0">
              <div className="p-4">
                <div className="text-[11.5px] text-muted">Clean OHLCV rows</div>
                <div className="mt-1 text-[20px] font-normal text-foreground tabular-nums">
                  {lakehouse.tables.clean_daily_prices.toLocaleString()}
                </div>
                <div className="text-[11px] text-muted tabular-nums">
                  Raw {lakehouse.tables.raw_daily_prices.toLocaleString()}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11.5px] text-muted">Universe coverage</div>
                <div className="mt-1 text-[20px] font-normal text-foreground tabular-nums">
                  {lakehouse.tables.assets_ingested} / {lakehouse.tables.assets_total}
                </div>
                <div className="font-mono text-[11px] text-muted">
                  {lakehouse.tables.earliest_date ?? "—"} → {lakehouse.tables.latest_date ?? "—"}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11.5px] text-muted">Latest run</div>
                <div className="mt-1 font-mono text-[14px] font-medium text-accent">
                  {lakehouse.latest_run_id ?? "None"}
                </div>
                <div className="text-[11px] text-muted">
                  {lakehouse.recent_runs[0]?.status ?? "UNINITIALIZED"}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11.5px] text-muted">Quality contracts</div>
                <div className="mt-1.5 flex items-center gap-3 text-[12.5px] font-medium tabular-nums">
                  <span className="text-gain">{lakehouse.quality_summary.PASS} pass</span>
                  <span className="text-warn">{lakehouse.quality_summary.WARN} warn</span>
                  <span className="text-loss">{lakehouse.quality_summary.FAIL} fail</span>
                </div>
              </div>
            </div>

            <div className="max-h-[300px] overflow-auto">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-border-subtle text-[11.5px] font-medium text-muted">
                    <th className="px-6 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Symbol</th>
                    <th className="px-3 py-2.5">Contract check</th>
                    <th className="px-3 py-2.5">Threshold</th>
                    <th className="px-6 py-2.5">Audit detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {filteredChecks.map((chk, i) => (
                    <tr key={`${chk.symbol}-${chk.check_name}-${i}`} className="hover:bg-white/[0.025]">
                      <td className="px-6 py-2">
                        <span
                          className={`status-tag ${
                            chk.status === "PASS"
                              ? "bg-gain/14 text-gain"
                              : chk.status === "WARN"
                              ? "bg-warn/14 text-warn"
                              : "bg-loss/14 text-loss"
                          }`}
                        >
                          {chk.status === "PASS" ? (
                            <CheckCircle2 className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                          ) : chk.status === "WARN" ? (
                            <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                          ) : (
                            <XCircle className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                          )}
                          {chk.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono font-medium text-foreground">{chk.symbol}</td>
                      <td className="px-3 py-2 font-mono text-[12px] text-secondary">{chk.check_name}</td>
                      <td className="px-3 py-2 font-mono text-[12px] text-muted">{chk.threshold}</td>
                      <td className="px-6 py-2 text-secondary">{chk.detail}</td>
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
