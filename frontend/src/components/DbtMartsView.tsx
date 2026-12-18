"use client";

import { ArrowUpDown, Database, Download, Loader2, TrendingDown, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { fetchDbtMarts } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { formatPrice, formatSignedPct } from "@/lib/format";
import type { DbtMartsResponse } from "@/lib/types";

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
      <div className="surface-panel flex items-center gap-2 rounded-lg p-8 text-xs text-secondary">
        <Loader2 className="h-4 w-4 animate-spin text-accent" />
        Querying dbt Gold Medallion marts from DuckDB…
      </div>
    );
  }

  if (!data || !data.dbt_ready) {
    return (
      <div className="surface-panel rounded-lg p-6">
        <h2 className="text-sm font-semibold text-foreground">dbt Gold marts not materialized yet</h2>
        <p className="mt-1 text-xs text-secondary">
          Run <code className="rounded bg-elevated px-1.5 py-0.5 font-mono text-accent">dbt run --profiles-dir .</code> inside{" "}
          <code className="rounded bg-elevated px-1.5 py-0.5 font-mono">warehouse/</code> to build the Bronze → Silver → Gold analytics marts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Asset-Class Executive Rollup (mart_asset_class_summary) */}
      <section className="surface-panel rounded-lg p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Database className="h-4 w-4 text-accent" />
              dbt Medallion Gold layer — Cross-asset factor &amp; risk marts
            </h2>
            <p className="font-mono text-[11px] text-secondary">
              Schema: {data.gold_schema ?? "main_gold"} · Tables: mart_asset_class_summary &amp; mart_asset_scorecard (25 dbt tests verified)
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {data.asset_class_summary.map((grp) => (
            <div
              key={grp.asset_class}
              className="rounded-md border border-border-subtle bg-canvas/55 p-3.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">{grp.asset_class}</span>
                <span className="font-mono text-[11px] text-muted tabular-nums">
                  {grp.assets_above_200d}/{grp.asset_count} &gt; 200D
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono tabular-nums">
                <div>
                  <div className="text-[10px] text-muted">Avg 1Y</div>
                  <div className={`text-sm font-semibold ${(grp.avg_mom_1y_pct ?? 0) >= 0 ? "text-gain" : "text-loss"}`}>
                    {formatSignedPct(grp.avg_mom_1y_pct, 1)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted">Avg 63D vol</div>
                  <div className="text-sm font-semibold text-foreground">
                    {grp.avg_vol_63d_pct?.toFixed(1) ?? "—"}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted">Avg CVaR95</div>
                  <div className="text-sm font-semibold text-loss">
                    {grp.avg_cvar_95_pct?.toFixed(2) ?? "—"}%
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Full 25-Asset Gold Factor Scorecard (mart_asset_scorecard) */}
      <section className="surface-panel overflow-hidden rounded-lg">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-3.5 py-2 text-xs font-semibold text-foreground">
          <span>Gold factor &amp; risk scorecard ({sortedRows.length} instruments — click any symbol to backtest)</span>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `finpulse_dbt_gold_scorecard_${sortedRows[0]?.as_of_date ?? "latest"}.csv`,
                ["symbol", "asset_name", "asset_class", "exchange", "currency", "as_of_date", "latest_close", "mom_1m_pct", "mom_3m_pct", "mom_1y_pct", "vol_21d_pct", "vol_63d_pct", "drawdown_52w_pct", "sharpe_1y", "hist_var_95_pct", "hist_cvar_95_pct", "hist_var_99_pct", "hist_cvar_99_pct", "trend_regime"],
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
            className="inline-flex items-center gap-1.5 rounded border border-border-subtle bg-elevated px-2.5 py-1 text-[11px] font-medium text-secondary transition-colors hover:border-accent hover:text-foreground"
          >
            <Download className="h-3 w-3" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border-subtle bg-canvas/50 text-[11px] text-secondary">
                <th className="px-3.5 py-2 font-medium">
                  <button type="button" onClick={() => toggleSort("symbol")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Symbol <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-2 font-medium">Asset class</th>
                <th className="px-3 py-2 text-right font-medium">Close</th>
                <th className="px-3 py-2 text-right font-medium">
                  <button type="button" onClick={() => toggleSort("mom_3m_pct")} className="inline-flex items-center gap-1 hover:text-foreground">
                    3M Mom <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-2 text-right font-medium">
                  <button type="button" onClick={() => toggleSort("mom_1y_pct")} className="inline-flex items-center gap-1 hover:text-foreground">
                    1Y Mom <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-2 text-right font-medium">
                  <button type="button" onClick={() => toggleSort("vol_63d_pct")} className="inline-flex items-center gap-1 hover:text-foreground">
                    63D Vol <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-2 text-right font-medium">
                  <button type="button" onClick={() => toggleSort("sharpe_1y")} className="inline-flex items-center gap-1 hover:text-foreground">
                    1Y Sharpe <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-2 text-right font-medium">VaR 95%</th>
                <th className="px-3 py-2 text-right font-medium">
                  <button type="button" onClick={() => toggleSort("hist_cvar_95_pct")} className="inline-flex items-center gap-1 hover:text-foreground">
                    CVaR 95% <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3.5 py-2 font-medium">200D Trend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle font-mono tabular-nums">
              {sortedRows.map((r) => (
                <tr
                  key={r.symbol}
                  onClick={() => onJumpToSymbol(r.symbol)}
                  className="cursor-pointer hover:bg-elevated/50"
                >
                  <td className="px-3.5 py-2 font-semibold text-accent">{r.symbol}</td>
                  <td className="px-3 py-2 font-sans text-[11px] text-secondary">{r.asset_class}</td>
                  <td className="px-3 py-2 text-right text-foreground">
                    {formatPrice(r.latest_close, r.currency)}
                  </td>
                  <td className={`px-3 py-2 text-right ${(r.mom_3m_pct ?? 0) >= 0 ? "text-gain" : "text-loss"}`}>
                    {formatSignedPct(r.mom_3m_pct, 1)}
                  </td>
                  <td className={`px-3 py-2 text-right font-medium ${(r.mom_1y_pct ?? 0) >= 0 ? "text-gain" : "text-loss"}`}>
                    {formatSignedPct(r.mom_1y_pct, 1)}
                  </td>
                  <td className="px-3 py-2 text-right text-secondary">
                    {r.vol_63d_pct?.toFixed(1) ?? "—"}%
                  </td>
                  <td className={`px-3 py-2 text-right font-medium ${(r.sharpe_1y ?? 0) >= 1 ? "text-gain" : (r.sharpe_1y ?? 0) < 0 ? "text-loss" : "text-foreground"}`}>
                    {r.sharpe_1y?.toFixed(2) ?? "—"}
                  </td>
                  <td className="px-3 py-2 text-right text-warn">
                    {r.hist_var_95_pct?.toFixed(2) ?? "—"}%
                  </td>
                  <td className="px-3 py-2 text-right text-loss">
                    {r.hist_cvar_95_pct?.toFixed(2) ?? "—"}%
                  </td>
                  <td className="px-3.5 py-2 font-sans">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        r.trend_regime === "Above 200D SMA"
                          ? "bg-gain/15 text-gain"
                          : "bg-loss/15 text-loss"
                      }`}
                    >
                      {r.trend_regime === "Above 200D SMA" ? (
                        <TrendingUp className="h-3 w-3" />
                      ) : (
                        <TrendingDown className="h-3 w-3" />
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
