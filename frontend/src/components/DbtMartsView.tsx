"use client";

import { ArrowUpDown, Database, Download, TrendingDown, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { fetchDbtMarts } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { formatPrice, formatSignedPct } from "@/lib/format";
import type { DbtMartsResponse } from "@/lib/types";
import { HatchedProgressBar } from "./MicroCharts";

interface DbtMartsViewProps {
  onJumpToSymbol: (symbol: string) => void;
  refreshKey?: number;
}

type SortCol = "symbol" | "mom_3m_pct" | "mom_1y_pct" | "vol_63d_pct" | "sharpe_1y" | "hist_cvar_95_pct";

export function DbtMartsView({ onJumpToSymbol, refreshKey = 0 }: DbtMartsViewProps) {
  const [data, setData] = useState<DbtMartsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [sortCol, setSortCol] = useState<SortCol>("sharpe_1y");
  const [sortDesc, setSortDesc] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchDbtMarts()
      .then((res) => {
        if (active) setData(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const sortedRows = useMemo(() => {
    if (!data) return [];
    const copy = [...data.scorecard];
    copy.sort((a, b) => {
      const mul = sortDesc ? -1 : 1;
      if (sortCol === "symbol") return a.symbol.localeCompare(b.symbol) * mul;
      const av = a[sortCol] ?? -9999;
      const bv = b[sortCol] ?? -9999;
      return (av - bv) * mul;
    });
    return copy;
  }, [data, sortCol, sortDesc]);

  function toggleSort(col: SortCol) {
    if (sortCol === col) {
      setSortDesc((prev) => !prev);
    } else {
      setSortCol(col);
      setSortDesc(true);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="skeleton h-[156px]" />
          <div className="skeleton h-[156px]" />
          <div className="skeleton h-[156px]" />
        </div>
        <div className="skeleton h-[460px]" />
      </div>
    );
  }

  if (!data || !data.dbt_ready) {
    return (
      <div className="surface-panel p-6">
        <h2 className="text-[15px] font-medium text-foreground">dbt Gold marts not materialized yet</h2>
        <p className="mt-1 text-[12.5px] text-secondary">
          Run <code className="rounded bg-well px-1.5 py-0.5 font-mono text-accent">dbt run --profiles-dir .</code> inside{" "}
          <code className="rounded bg-well px-1.5 py-0.5 font-mono">warehouse/</code> to build the Bronze → Silver → Gold analytics marts.
        </p>
      </div>
    );
  }

  return (
    <div className="panel-enter space-y-4">
      {/* Executive Asset-Class Rollup Cards */}
      <section className="space-y-3">
        <div className="flex flex-col gap-0.5 px-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <Database className="mt-0.5 h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
            <h2 className="text-[15px] font-medium tracking-[-0.015em] text-foreground">
              dbt Medallion Gold layer: Cross-asset factor &amp; risk marts
            </h2>
          </div>
          <span className="font-mono text-[11.5px] text-muted">
            {data.gold_schema ?? "main_gold"} (25 dbt tests verified)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {data.asset_class_summary.map((grp) => {
            const breadth =
              grp.asset_count > 0 ? grp.assets_above_200d / grp.asset_count : 0;
            return (
              <div key={grp.asset_class} className="surface-panel flex flex-col justify-between p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-medium text-foreground">{grp.asset_class}</span>
                  <span className="shrink-0 text-[11.5px] text-muted tabular-nums">
                    {grp.assets_above_200d}/{grp.asset_count} &gt; 200D
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-3 tabular-nums">
                  <div className="min-w-0">
                    <div className="text-[11px] text-muted">Avg 1Y</div>
                    <div className={`mt-0.5 text-[18px] font-normal xl:text-[20px] ${(grp.avg_mom_1y_pct ?? 0) >= 0 ? "text-gain" : "text-loss"}`}>
                      {formatSignedPct(grp.avg_mom_1y_pct, 1)}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-muted">63D vol</div>
                    <div className="mt-0.5 text-[17px] font-normal text-foreground xl:text-[18px]">
                      {grp.avg_vol_63d_pct?.toFixed(1) ?? "—"}%
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-muted">CVaR 95%</div>
                    <div className="mt-0.5 text-[17px] font-normal text-loss xl:text-[18px]">
                      {grp.avg_cvar_95_pct?.toFixed(2) ?? "—"}%
                    </div>
                  </div>
                </div>

                <div className="mt-4">
                  <HatchedProgressBar
                    segments={[
                      { ratio: Math.max(0.05, breadth), tone: "gain", label: "Above 200D SMA" },
                      { ratio: Math.max(0.05, 1 - breadth), tone: "hatched-muted", label: "Below 200D SMA" },
                    ]}
                    height={6}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Full 25-Asset Gold Factor Scorecard */}
      <section className="surface-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-6 py-4">
          <div>
            <h2 className="text-[15px] font-medium tracking-[-0.015em] text-foreground">
              Gold factor &amp; risk scorecard
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              {sortedRows.length} instruments (select any row to launch a backtest)
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `finpulse_dbt_gold_scorecard_${sortedRows[0]?.as_of_date ?? "latest"}.csv`,
                [
                  "symbol",
                  "asset_name",
                  "asset_class",
                  "exchange",
                  "currency",
                  "as_of_date",
                  "latest_close",
                  "mom_1m_pct",
                  "mom_3m_pct",
                  "mom_1y_pct",
                  "vol_21d_pct",
                  "vol_63d_pct",
                  "drawdown_52w_pct",
                  "sharpe_1y",
                  "hist_var_95_pct",
                  "hist_cvar_95_pct",
                  "hist_var_99_pct",
                  "hist_cvar_99_pct",
                  "trend_regime",
                ],
                sortedRows.map((r) => [
                  r.symbol,
                  r.asset_name,
                  r.asset_class,
                  r.exchange,
                  r.currency,
                  r.as_of_date,
                  r.latest_close,
                  r.mom_1m_pct,
                  r.mom_3m_pct,
                  r.mom_1y_pct,
                  r.vol_21d_pct,
                  r.vol_63d_pct,
                  r.drawdown_52w_pct,
                  r.sharpe_1y,
                  r.hist_var_95_pct,
                  r.hist_cvar_95_pct,
                  r.hist_var_99_pct,
                  r.hist_cvar_99_pct,
                  r.trend_regime,
                ])
              )
            }
            className="btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[11.5px] font-medium"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-border-subtle bg-canvas/35 text-[11.5px] font-medium text-muted">
                <th className="px-6 py-3">
                  <button type="button" onClick={() => toggleSort("symbol")} className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer">
                    Symbol <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3">Asset class</th>
                <th className="px-3 py-3 text-right">Close</th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort("mom_3m_pct")} className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer">
                    3M Mom <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort("mom_1y_pct")} className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer">
                    1Y Mom <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort("vol_63d_pct")} className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer">
                    63D Vol <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort("sharpe_1y")} className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer">
                    1Y Sharpe <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">VaR 95%</th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort("hist_cvar_95_pct")} className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer">
                    CVaR 95% <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-6 py-3">200D Trend</th>
              </tr>
            </thead>
            <tbody key={`${sortCol}-${sortDesc}`} className="panel-enter divide-y divide-border-subtle tabular-nums">
              {sortedRows.map((r) => (
                <tr
                  key={r.symbol}
                  onClick={() => onJumpToSymbol(r.symbol)}
                  className="interactive-row cursor-pointer hover:bg-white/[0.03]"
                >
                  <td className="px-6 py-2.5 font-mono font-medium text-accent">{r.symbol}</td>
                  <td className="px-3 py-2.5 text-[12px] text-secondary">{r.asset_class}</td>
                  <td className="px-3 py-2.5 text-right text-foreground">
                    {formatPrice(r.latest_close, r.currency)}
                  </td>
                  <td className={`px-3 py-2.5 text-right ${(r.mom_3m_pct ?? 0) >= 0 ? "text-gain" : "text-loss"}`}>
                    {formatSignedPct(r.mom_3m_pct, 1)}
                  </td>
                  <td className={`px-3 py-2.5 text-right font-medium ${(r.mom_1y_pct ?? 0) >= 0 ? "text-gain" : "text-loss"}`}>
                    {formatSignedPct(r.mom_1y_pct, 1)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-secondary">
                    {r.vol_63d_pct?.toFixed(1) ?? "—"}%
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-medium ${
                      (r.sharpe_1y ?? 0) >= 1
                        ? "text-gain"
                        : (r.sharpe_1y ?? 0) < 0
                        ? "text-loss"
                        : "text-foreground"
                    }`}
                  >
                    {r.sharpe_1y?.toFixed(2) ?? "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right text-warn">
                    {r.hist_var_95_pct?.toFixed(2) ?? "—"}%
                  </td>
                  <td className="px-3 py-2.5 text-right text-loss">
                    {r.hist_cvar_95_pct?.toFixed(2) ?? "—"}%
                  </td>
                  <td className="px-6 py-2.5">
                    <span
                      className={`status-tag ${
                        r.trend_regime === "Above 200D SMA"
                          ? "bg-gain/14 text-gain"
                          : "bg-loss/14 text-loss"
                      }`}
                    >
                      {r.trend_regime === "Above 200D SMA" ? (
                        <TrendingUp className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                      ) : (
                        <TrendingDown className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                      )}
                      {r.trend_regime === "Above 200D SMA" ? "Bullish" : "Bearish"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
