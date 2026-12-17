import type {
  AssetRiskResult,
  BacktestPayload,
  BacktestResult,
  DbtMartsResponse,
  LakehouseHealth,
  PortfolioRiskResult,
  RegimeResult,
  StrategyDefinition,
  UniverseAsset,
  WalkForwardResult,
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

export function fetchUniverse(): Promise<UniverseAsset[]> {
  return requestJson<UniverseAsset[]>("/api/universe");
}

export function fetchStrategies(): Promise<StrategyDefinition[]> {
  return requestJson<StrategyDefinition[]>("/api/strategies");
}

export function fetchLakehouseHealth(): Promise<LakehouseHealth> {
  return requestJson<LakehouseHealth>("/api/lakehouse/health");
}

export function runBacktestRequest(payload: BacktestPayload): Promise<BacktestResult> {
  return requestJson<BacktestResult>("/api/backtest", {
    method: "POST",
    body: JSON.stringify(payload),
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

export function fetchAssetRisk(payload: {
  symbol: string;
  start_date?: string | null;
  mc_simulations?: number;
}): Promise<AssetRiskResult> {
  return requestJson<AssetRiskResult>("/api/risk/asset", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchPortfolioRisk(payload: {
  symbols: string[];
  weighting: "equal" | "inverse_vol" | "custom";
  start_date?: string | null;
  initial_capital?: number;
}): Promise<PortfolioRiskResult> {
  return requestJson<PortfolioRiskResult>("/api/risk/portfolio", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchWalkForward(payload: {
  symbol: string;
  strategy_id: string;
  train_bars: number;
  test_bars: number;
  start_date?: string | null;
  initial_capital: number;
  fee_bps: number;
  slippage_bps: number;
}): Promise<WalkForwardResult> {
  return requestJson<WalkForwardResult>("/api/walk-forward", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchRegimes(payload: {
  symbol: string;
  n_states: number;
  start_date?: string | null;
}): Promise<RegimeResult> {
  return requestJson<RegimeResult>("/api/regimes", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchDbtMarts(): Promise<DbtMartsResponse> {
  return requestJson<DbtMartsResponse>("/api/warehouse/marts");
}
