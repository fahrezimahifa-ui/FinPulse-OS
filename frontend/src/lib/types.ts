export interface UniverseAsset {
  symbol: string;
  name: string;
  asset_class: string;
  exchange: string;
  currency: string;
  annualization_days: number;
  benchmark_symbol: string;
  is_custom?: boolean;
  is_index?: boolean;
  latest_date: string | null;
  earliest_date: string | null;
  bars_count: number;
  latest_close: number | null;
  change_1d_pct: number | null;
  change_1y_pct: number | null;
}

export interface TickerSearchItem {
  symbol: string;
  name: string;
  exchange: string;
  asset_class: string;
  currency: string;
  already_loaded: boolean;
}

export interface WatchlistRecord {
  id: string;
  name: string;
  symbols: string[];
  updated_at: string;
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
  alpha_pct?: number;
  beta?: number;
  information_ratio?: number;
  probabilistic_sharpe_pct?: number;
  max_drawdown_pct: number;
  benchmark_max_drawdown_pct: number;
  max_drawdown_duration_days?: number;
  calmar_ratio: number;
  annualized_turnover_pct?: number;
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
  risk_free_rate_pct?: number;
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
  risk_free_rate_pct?: number;
}

/* Phase 2: VaR/CVaR & Portfolio Risk */
export interface HistogramBin {
  bin_start: number;
  bin_end: number;
  bin_mid: number;
  count: number;
  is_tail_95: boolean;
}

export interface TailRiskMetrics {
  observations: number;
  annualized_return_pct: number;
  annualized_volatility_pct: number;
  skewness: number;
  excess_kurtosis: number;
  tail_ratio: number;
  worst_day_pct: number;
  best_day_pct: number;
  historical: { var_95_pct: number; cvar_95_pct: number; var_99_pct: number; cvar_99_pct: number };
  parametric: { var_95_pct: number; cvar_95_pct: number; var_99_pct: number; cvar_99_pct: number };
  cornish_fisher: { var_95_pct: number; var_99_pct: number };
  monte_carlo: {
    simulations: number;
    var_95_pct: number;
    cvar_95_pct: number;
    var_99_pct: number;
    cvar_99_pct: number;
  };
  histogram: HistogramBin[];
}

export interface AssetRiskResult {
  symbol: string;
  asset_name: string;
  asset_class: string;
  currency: string;
  annualization_days: number;
  start_date: string;
  end_date: string;
  tail_risk: TailRiskMetrics;
}

export interface PortfolioAllocation {
  symbol: string;
  weight_pct: number;
  risk_contribution_pct: number;
  standalone_vol_pct: number;
  standalone_var_95_pct: number;
}

export interface PortfolioRiskResult {
  symbols: string[];
  weighting: string;
  start_date: string;
  end_date: string;
  overlapping_days: number;
  initial_capital: number;
  ending_equity: number;
  cagr_pct: number;
  sharpe_ratio: number;
  max_drawdown_pct: number;
  diversification_benefit_pct: number;
  undiversified_var_95_pct: number;
  tail_risk: TailRiskMetrics;
  allocations: PortfolioAllocation[];
  correlation_matrix: Array<{ symbol: string; values: Record<string, number> }>;
  equity_curve: Array<{ date: string; portfolio_equity: number; drawdown_pct: number }>;
}

/* Phase 3: Walk-Forward Optimization */
export interface WalkForwardFold {
  fold_id: number;
  train_start: string;
  train_end: string;
  test_start: string;
  test_end: string;
  selected_params: Record<string, number>;
  is_sharpe: number;
  is_return_pct: number;
  oos_sharpe: number;
  oos_return_pct: number;
  benchmark_return_pct: number;
}

export interface WalkForwardResult {
  symbol: string;
  asset_name: string;
  currency: string;
  strategy_id: string;
  window_mode?: "rolling" | "expanding";
  train_bars: number;
  test_bars: number;
  folds_count: number;
  oos_start_date: string;
  oos_end_date: string;
  summary: {
    oos_total_return_pct: number;
    benchmark_total_return_pct: number;
    oos_cagr_pct: number;
    benchmark_cagr_pct: number;
    oos_sharpe: number;
    avg_is_sharpe: number;
    walk_forward_efficiency: number;
    oos_max_drawdown_pct: number;
    positive_oos_folds_pct: number;
    oos_ending_equity: number;
  };
  folds: WalkForwardFold[];
  oos_equity_curve: Array<{
    date: string;
    oos_equity: number;
    benchmark_equity: number;
    oos_drawdown_pct: number;
    fold_id: number;
    position: number;
  }>;
}

/* Phase 3: HMM Market Regimes */
export interface RegimeStat {
  state_id: number;
  label: string;
  days_count: number;
  share_pct: number;
  annualized_return_pct: number;
  annualized_vol_pct: number;
  sharpe_ratio: number;
  expected_duration_days: number;
}

export interface RegimeResult {
  symbol: string;
  asset_name: string;
  currency: string;
  n_states: number;
  start_date: string;
  end_date: string;
  bars_count: number;
  current_regime: {
    state_id: number;
    label: string;
    as_of_date: string;
    probabilities: Record<string, number>;
    filtered_probabilities?: Record<string, number>;
  };
  regime_stats: RegimeStat[];
  transition_matrix: Array<{
    from_regime: string;
    probabilities: Record<string, number>;
  }>;
  timeline: Array<{
    date: string;
    close: number;
    daily_return_pct: number;
    realized_vol_21d_pct: number;
    state_id: number;
    regime: string;
    prob_low_vol: number;
    prob_mid_vol?: number;
    prob_high_vol: number;
    filtered_prob_high_vol?: number;
  }>;
}

/* Phase 2: dbt Gold Marts */
export interface DbtScorecardRow {
  symbol: string;
  asset_name: string;
  asset_class: string;
  exchange: string;
  currency: string;
  annualization_days: number;
  as_of_date: string;
  latest_close: number;
  mom_1m_pct: number | null;
  mom_3m_pct: number | null;
  mom_1y_pct: number | null;
  vol_21d_pct: number | null;
  vol_63d_pct: number | null;
  drawdown_52w_pct: number | null;
  sharpe_1y: number | null;
  hist_var_95_pct: number | null;
  hist_cvar_95_pct: number | null;
  hist_var_99_pct: number | null;
  hist_cvar_99_pct: number | null;
  trend_regime: string;
}

export interface DbtAssetClassSummary {
  asset_class: string;
  asset_count: number;
  avg_mom_1m_pct: number | null;
  avg_mom_3m_pct: number | null;
  avg_mom_1y_pct: number | null;
  avg_vol_63d_pct: number | null;
  avg_sharpe_1y: number | null;
  avg_var_95_pct: number | null;
  avg_cvar_95_pct: number | null;
  assets_above_200d: number;
}

export interface DbtMartsResponse {
  dbt_ready: boolean;
  gold_schema?: string;
  scorecard: DbtScorecardRow[];
  asset_class_summary: DbtAssetClassSummary[];
}
