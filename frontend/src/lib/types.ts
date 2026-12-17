export interface UniverseAsset {
  symbol: string;
  name: string;
  asset_class: string;
  exchange: string;
  currency: string;
  annualization_days: number;
  benchmark_symbol: string;
  latest_date: string | null;
  earliest_date: string | null;
  bars_count: number;
  latest_close: number | null;
  change_1d_pct: number | null;
  change_1y_pct: number | null;
}

export interface StrategyParamSpec {
  key: string;
  label: string;
  type: "int" | "float";
  default: number;
  min: number;
  max: number;
  step: number;
}

export interface StrategyDefinition {
  id: "sma_crossover" | "ts_momentum" | "rsi_bollinger";
  name: string;
  category: string;
  summary: string;
  parameters: StrategyParamSpec[];
}

export interface BacktestMetrics {
  total_return_pct: number;
  benchmark_return_pct: number;
  excess_return_pct: number;
  cagr_pct: number;
  benchmark_cagr_pct: number;
  annualized_volatility_pct: number;
  benchmark_volatility_pct: number;
  sharpe_ratio: number;
  benchmark_sharpe_ratio: number;
  sortino_ratio: number;
  max_drawdown_pct: number;
  benchmark_max_drawdown_pct: number;
  calmar_ratio: number;
  win_rate_pct: number;
  profit_factor: number;
  avg_trade_return_pct: number;
  avg_holding_days: number;
  total_trades: number;
  exposure_pct: number;
  total_fees_paid: number;
  ending_equity: number;
  benchmark_ending_equity: number;
}

export interface EquityPoint {
  date: string;
  close: number;
  strategy_equity: number;
  benchmark_equity: number;
  strategy_drawdown_pct: number;
  benchmark_drawdown_pct: number;
  position: number;
}

export interface MonthlyReturnRow {
  year: number;
  months: Record<string, number | null>;
  ytd_pct: number;
}

export interface TradeRecord {
  trade_id: number;
  status: "CLOSED" | "OPEN";
  entry_date: string;
  exit_date: string;
  entry_price: number;
  exit_price: number;
  shares: number;
  net_pnl: number;
  net_return_pct: number;
  holding_days: number;
  entry_reason: string;
  exit_reason: string;
}

export interface BacktestResult {
  symbol: string;
  asset_name: string;
  asset_class: string;
  currency: string;
  annualization_days: number;
  strategy_id: string;
  params: Record<string, number>;
  initial_capital: number;
  fee_bps: number;
  slippage_bps: number;
  start_date: string;
  end_date: string;
  bars_count: number;
  metrics: BacktestMetrics;
  equity_curve: EquityPoint[];
  monthly_returns: MonthlyReturnRow[];
  trades: TradeRecord[];
}

export interface IngestionRunRecord {
  run_id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  tickers_requested: number;
  tickers_succeeded: number;
  rows_upserted: number;
  quality_passed: boolean;
  notes: string | null;
}

export interface QualityCheckRecord {
  check_name: string;
  symbol: string;
  status: "PASS" | "WARN" | "FAIL";
  metric_value: number | null;
  threshold: string;
  detail: string;
  checked_at: string;
}

export interface LakehouseHealth {
  tables: {
    raw_daily_prices: number;
    clean_daily_prices: number;
    assets_total: number;
    assets_ingested: number;
    earliest_date: string | null;
    latest_date: string | null;
  };
  latest_run_id: string | null;
  quality_summary: {
    PASS: number;
    WARN: number;
    FAIL: number;
  };
  recent_runs: IngestionRunRecord[];
  quality_checks: QualityCheckRecord[];
}

export interface BacktestPayload {
  symbol: string;
  strategy_id: string;
  params: Record<string, number>;
  start_date?: string | null;
  end_date?: string | null;
  initial_capital: number;
  fee_bps: number;
  slippage_bps: number;
}
