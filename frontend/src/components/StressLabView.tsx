"use client";

import { AlertCircle, Flame, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchStressTest, isAbortError } from "@/lib/api";
import { formatCompactCurrency, formatEquity, formatSignedPct } from "@/lib/format";
import type { PortfolioWeightingMethod, StressResult, UniverseAsset } from "@/lib/types";
import { SegmentedControl } from "./SegmentedControl";
import { AnimatedNumber, KineticSlider } from "./MotionPrimitives";

interface StressLabViewProps {
  universe: UniverseAsset[];
}

const DEFAULT_BASKET = ["SPY", "BBCA.JK", "GLD", "TLT", "BTC-USD"];

const CURRENCY_OPTIONS = [
  { id: "USD", label: "USD" },
  { id: "IDR", label: "IDR" },
  { id: "LOCAL", label: "Local" },
] as const;

const WEIGHTING_OPTIONS = [
  { id: "erc", label: "ERC Parity" },
  { id: "hrp", label: "HRP" },
  { id: "inverse_vol", label: "Inv-Vol" },
  { id: "equal", label: "Equal" },
] as const;

export function StressLabView({ universe }: StressLabViewProps) {
  const [basket, setBasket] = useState<string[]>(DEFAULT_BASKET);
  const [weighting, setWeighting] = useState<PortfolioWeightingMethod>("erc");
  const [baseCurrency, setBaseCurrency] = useState<"USD" | "IDR" | "LOCAL">("USD");

  const [usShock, setUsShock] = useState(-20);
  const [idxShock, setIdxShock] = useState(-15);
  const [cryptoShock, setCryptoShock] = useState(-40);
  const [defensiveShock, setDefensiveShock] = useState(5);
  const [usdidrShock, setUsdidrShock] = useState(10);

  const [result, setResult] = useState<StressResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const runStress = useCallback(async () => {
    if (basket.length < 2) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const res = await fetchStressTest(
        {
          symbols: basket,
          weighting,
          base_currency: baseCurrency,
          initial_capital: 100_000,
          us_shock_pct: usShock,
          idx_shock_pct: idxShock,
          crypto_shock_pct: cryptoShock,
          defensive_shock_pct: defensiveShock,
          usdidr_shock_pct: usdidrShock,
        },
        controller.signal
      );
      setResult(res);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(err instanceof Error ? err.message : "Failed to run stress test.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [basket, weighting, baseCurrency, usShock, idxShock, cryptoShock, defensiveShock, usdidrShock]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runStress();
    }, 160);
    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [runStress]);

  function toggleSymbol(sym: string) {
    setBasket((prev) => {
      if (prev.includes(sym)) return prev.length <= 2 ? prev : prev.filter((s) => s !== sym);
      return prev.length >= 8 ? prev : [...prev, sym];
    });
  }

  const displayCur = baseCurrency === "IDR" ? "IDR" : "USD";
  const shock = result?.hypothetical_shock;

  return (
    <div className="space-y-4">
      <section className="surface-panel p-6">
        <div className="flex flex-col gap-3 border-b border-border-subtle pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-[15px] font-medium tracking-[-0.015em] text-foreground">
              <Flame className="h-4 w-4 text-warn" strokeWidth={1.75} />
              Crisis stress replay &amp; factor shock lab
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Evaluate portfolio drawdown across real historical crash windows and simulate simultaneous cross-asset + USD/IDR FX shocks.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <SegmentedControl
              options={WEIGHTING_OPTIONS}
              value={(WEIGHTING_OPTIONS.some((o) => o.id === weighting) ? weighting : "erc") as "erc" | "hrp" | "inverse_vol" | "equal"}
              onChange={setWeighting}
              ariaLabel="Stress test portfolio weights"
              size="xs"
            />
            <SegmentedControl
              options={CURRENCY_OPTIONS}
              value={baseCurrency}
              onChange={setBaseCurrency}
              ariaLabel="Base currency"
              size="xs"
            />
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" /> : null}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {universe
            .filter((u) => u.bars_count > 0 && u.symbol !== "^VIX")
            .map((u) => {
              const active = basket.includes(u.symbol);
              return (
                <button
                  key={u.symbol}
                  type="button"
                  onClick={() => toggleSymbol(u.symbol)}
                  className={`tap-press rounded-[6px] border px-2.5 py-1 font-mono text-[11.5px] cursor-pointer ${
                    active
                      ? "border-accent/50 bg-accent/14 text-accent"
                      : "border-border-subtle bg-canvas text-muted hover:border-border-strong hover:text-foreground"
                  }`}
                >
                  {u.symbol}
                </button>
              );
            })}
        </div>
      </section>

      {error ? (
        <div className="flex items-center justify-between rounded-[10px] bg-loss/12 px-4 py-3 text-[12.5px] text-foreground">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-loss" />
            {error}
          </span>
          <button type="button" onClick={() => void runStress()} className="btn-secondary px-3 py-1 text-[12px]">
            Retry
          </button>
        </div>
      ) : null}

      {/* Historical Crisis Replay Cards */}
      {result ? (
        <section className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {result.historical_episodes.map((ep) => (
            <div key={ep.id} className="surface-panel flex flex-col justify-between p-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-foreground">{ep.name}</span>
                </div>
                <p className="mt-1 text-[11px] font-mono text-muted">
                  {ep.start_date} → {ep.end_date} ({ep.trading_days}d)
                </p>
                <div className="mt-3 flex items-baseline gap-2.5 tabular-nums">
                  <span
                    className={`text-[26px] font-normal leading-none tracking-[-0.025em] ${
                      ep.portfolio_return_pct >= 0 ? "text-gain" : "text-loss"
                    }`}
                  >
                    {formatSignedPct(ep.portfolio_return_pct, 1)}
                  </span>
                  <span className="text-[12px] text-secondary">
                    {ep.portfolio_pnl >= 0 ? "+" : "-"}
                    {formatCompactCurrency(Math.abs(ep.portfolio_pnl), displayCur)}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-border-subtle pt-3 text-[11.5px] text-muted tabular-nums">
                <span>Max DD {ep.max_drawdown_pct.toFixed(1)}%</span>
                <span>
                  Worst <span className="font-mono text-loss">{ep.worst_asset}</span>{" "}
                  {ep.worst_asset_return_pct.toFixed(1)}%
                </span>
              </div>
            </div>
          ))}
        </section>
      ) : !error ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton h-[170px]" />
          ))}
        </div>
      ) : null}

      {/* Hypothetical Multi-Factor Shock Simulator */}
      <section className="surface-panel p-6">
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[360px_1fr]">
          <div className="space-y-4">
            <div>
              <h3 className="text-[14px] font-medium text-foreground">Hypothetical shock sliders</h3>
              <p className="mt-0.5 text-[12px] text-muted">
                Test custom simultaneous market and rupiah depreciation shocks.
              </p>
            </div>

            {[
              { label: "US Equities & ETFs", val: usShock, set: setUsShock, min: -60, max: 40, color: "#38BDF8" },
              { label: "IDX Equities (.JK)", val: idxShock, set: setIdxShock, min: -60, max: 40, color: "#38BDF8" },
              { label: "Crypto Assets", val: cryptoShock, set: setCryptoShock, min: -80, max: 80, color: "#FB7185" },
              { label: "Gold / Treasuries", val: defensiveShock, set: setDefensiveShock, min: -30, max: 30, color: "#34D399" },
              { label: "USD/IDR FX (+ = IDR drops)", val: usdidrShock, set: setUsdidrShock, min: -25, max: 40, color: "#F59E0B" },
            ].map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-secondary">{item.label}</span>
                  <span
                    className={`font-medium tabular-nums ${
                      item.val > 0 ? "text-gain" : item.val < 0 ? "text-loss" : "text-foreground"
                    }`}
                  >
                    {formatSignedPct(item.val, 0)}
                  </span>
                </div>
                <KineticSlider
                  min={item.min}
                  max={item.max}
                  step={1}
                  value={item.val}
                  onChange={item.set}
                  fillColor={item.color}
                  ariaLabel={item.label}
                />
              </div>
            ))}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setUsShock(-20);
                  setIdxShock(-15);
                  setCryptoShock(-40);
                  setDefensiveShock(5);
                  setUsdidrShock(10);
                }}
                className="btn-secondary px-2.5 py-1 text-[11.5px]"
              >
                Global Risk-Off
              </button>
              <button
                type="button"
                onClick={() => {
                  setUsShock(-15);
                  setIdxShock(-22);
                  setCryptoShock(-30);
                  setDefensiveShock(-10);
                  setUsdidrShock(18);
                }}
                className="btn-secondary px-2.5 py-1 text-[11.5px]"
              >
                Stagflation + IDR Shock
              </button>
            </div>
          </div>

          {shock ? (
            <div className="space-y-4">
              <div className="inner-well grid grid-cols-1 divide-y divide-border-subtle sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="p-4">
                  <div className="text-[11.5px] text-muted">Simulated impact</div>
                  <div
                    className={`mt-1 text-[26px] font-normal tabular-nums ${
                      shock.portfolio_impact_pct >= 0 ? "text-gain" : "text-loss"
                    }`}
                  >
                    <AnimatedNumber value={shock.portfolio_impact_pct} format={(n) => formatSignedPct(n, 2)} durationMs={200} />
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11.5px] text-muted">Estimated P&amp;L ({displayCur})</div>
                  <div
                    className={`mt-1 text-[22px] font-normal tabular-nums ${
                      shock.portfolio_pnl >= 0 ? "text-gain" : "text-loss"
                    }`}
                  >
                    <AnimatedNumber
                      value={shock.portfolio_pnl}
                      format={(n) => `${n >= 0 ? "+" : "-"}${formatEquity(Math.abs(n), displayCur)}`}
                      durationMs={200}
                    />
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11.5px] text-muted">Post-shock equity</div>
                  <div className="mt-1 text-[22px] font-normal text-foreground tabular-nums">
                    <AnimatedNumber value={shock.post_shock_equity} format={(n) => formatEquity(n, displayCur)} durationMs={200} />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-border-subtle text-[11.5px] font-medium text-muted">
                      <th className="py-2 pr-3">Asset</th>
                      <th className="px-3 py-2">Bucket</th>
                      <th className="px-3 py-2 text-right">Weight</th>
                      <th className="px-3 py-2 text-right">Applied shock</th>
                      <th className="px-3 py-2 text-right">Portfolio contrib</th>
                      <th className="py-2 pl-3 text-right">Impact ({displayCur})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle tabular-nums">
                    {shock.asset_impacts.map((row) => (
                      <tr key={row.symbol} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 pr-3 font-mono font-medium text-foreground">{row.symbol}</td>
                        <td className="px-3 py-2.5 text-[11.5px] text-muted">{row.bucket}</td>
                        <td className="px-3 py-2.5 text-right text-secondary">{row.weight_pct.toFixed(1)}%</td>
                        <td
                          className={`px-3 py-2.5 text-right ${
                            row.applied_shock_pct >= 0 ? "text-gain" : "text-loss"
                          }`}
                        >
                          {formatSignedPct(row.applied_shock_pct, 1)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-medium ${
                            row.pnl_contribution_pct >= 0 ? "text-gain" : "text-loss"
                          }`}
                        >
                          {formatSignedPct(row.pnl_contribution_pct, 2)}
                        </td>
                        <td
                          className={`py-2.5 pl-3 text-right ${
                            row.pnl_amount >= 0 ? "text-gain" : "text-loss"
                          }`}
                        >
                          {row.pnl_amount >= 0 ? "+" : "-"}
                          {formatEquity(Math.abs(row.pnl_amount), displayCur)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="space-y-4" aria-busy="true">
              <div className="skeleton h-[94px] rounded-[10px]" />
              <div className="skeleton h-[236px] rounded-[10px]" />
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
