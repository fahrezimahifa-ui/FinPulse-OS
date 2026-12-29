import type {
  AssetRiskResult,
  BacktestPayload,
  BacktestResult,
  DbtMartsResponse,
  LakehouseHealth,
  PortfolioRiskResult,
  RegimeResult,
  StrategyDefinition,
  TickerSearchItem,
  UniverseAsset,
  WalkForwardResult,
  WatchlistRecord,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const errBody = (await response.json()) as { detail?: string };
      if (typeof errBody.detail === "string") {
        detail = errBody.detail;
      }
    } catch {
      // keep fallback detail
    }
    throw new ApiError(detail, response.status);
  }

  return (await response.json()) as T;
}

export function fetchUniverse(signal?: AbortSignal): Promise<UniverseAsset[]> {
  return requestJson<UniverseAsset[]>("/api/universe", { signal });
}

export function searchTickers(q: string, signal?: AbortSignal): Promise<TickerSearchItem[]> {
  const params = new URLSearchParams({ q });
  return requestJson<TickerSearchItem[]>(`/api/universe/search?${params.toString()}`, { signal });
}

export function addTickerToUniverse(
  symbol: string,
  period = "10y"
): Promise<{
  asset: UniverseAsset | null;
  ingest: {
    run_id: string;
    rows_upserted: number;
    quality_passed: boolean;
    dbt_refreshed: boolean;
    dbt_note: string | null;
  };
}> {
  return requestJson("/api/universe/add", {
    method: "POST",
    body: JSON.stringify({ symbol, period, refresh_dbt: true }),
  });
}

export function removeCustomTicker(symbol: string): Promise<{ deleted: string }> {
  return requestJson(`/api/universe/${encodeURIComponent(symbol)}`, {
    method: "DELETE",
  });
}

export function fetchWatchlists(signal?: AbortSignal): Promise<WatchlistRecord[]> {
  return requestJson<WatchlistRecord[]>("/api/watchlists", { signal });
}

export function upsertWatchlist(payload: {
  id?: string;
  name: string;
  symbols: string[];
}): Promise<WatchlistRecord> {
  return requestJson<WatchlistRecord>("/api/watchlists", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteWatchlist(id: string): Promise<{ deleted: string }> {
  return requestJson(`/api/watchlists/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchStrategies(signal?: AbortSignal): Promise<StrategyDefinition[]> {
  return requestJson<StrategyDefinition[]>("/api/strategies", { signal });
}

export function fetchLakehouseHealth(signal?: AbortSignal): Promise<LakehouseHealth> {
  return requestJson<LakehouseHealth>("/api/lakehouse/health", { signal });
}

export function runBacktestRequest(
  payload: BacktestPayload,
  signal?: AbortSignal
): Promise<BacktestResult> {
  return requestJson<BacktestResult>("/api/backtest", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export function triggerMarketIngest(period = "10y"): Promise<{
  run_id: string;
  status: string;
  tickers_succeeded: number;
  tickers_requested: number;
  rows_upserted: number;
  quality_passed: boolean;
  dbt_refreshed?: boolean;
  dbt_note?: string | null;
}> {
  return requestJson("/api/ingest", {
    method: "POST",
    body: JSON.stringify({ period, refresh_dbt: true }),
  });
}

export function fetchAssetRisk(
  payload: {
    symbol: string;
    start_date?: string | null;
    mc_simulations?: number;
  },
  signal?: AbortSignal
): Promise<AssetRiskResult> {
  return requestJson<AssetRiskResult>("/api/risk/asset", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export function fetchPortfolioRisk(
  payload: {
    symbols: string[];
    weighting: "equal" | "inverse_vol" | "custom";
    custom_weights?: Record<string, number>;
    start_date?: string | null;
    initial_capital?: number;
  },
  signal?: AbortSignal
): Promise<PortfolioRiskResult> {
  return requestJson<PortfolioRiskResult>("/api/risk/portfolio", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export function fetchWalkForward(
  payload: {
    symbol: string;
    strategy_id: string;
    train_bars: number;
    test_bars: number;
    window_mode?: "rolling" | "expanding";
    start_date?: string | null;
    initial_capital: number;
    fee_bps: number;
    slippage_bps: number;
    risk_free_rate_pct?: number;
  },
  signal?: AbortSignal
): Promise<WalkForwardResult> {
  return requestJson<WalkForwardResult>("/api/walk-forward", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export function fetchRegimes(
  payload: {
    symbol: string;
    n_states: number;
    start_date?: string | null;
  },
  signal?: AbortSignal
): Promise<RegimeResult> {
  return requestJson<RegimeResult>("/api/regimes", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export function fetchDbtMarts(signal?: AbortSignal): Promise<DbtMartsResponse> {
  return requestJson<DbtMartsResponse>("/api/warehouse/marts", { signal });
}
