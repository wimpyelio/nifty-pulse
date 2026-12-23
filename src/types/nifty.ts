export interface EquityMetrics {
  total_return_pct: number;
  cagr_pct: number;
  ann_volatility_pct: number;
  sharpe_ratio: number;
  sharpe_excess_inr: number;
  sortino_ratio: number;
  max_drawdown_pct: number;
  calmar_ratio: number;
  win_rate_pct: number;
  avg_win_pct: number;
  avg_loss_pct: number;
  profit_factor: number;
  total_trades: number;
  final_equity_inr: number;
  avg_open_positions?: number;
}

export interface TickerAttribution {
  ticker: string;
  sector: string;
  trades: number;
  win_rate_pct: number;
  avg_net_ret_pct: number;
  total_pnl_inr: number;
}

export interface SectorAttribution {
  sector: string;
  tickers: number;
  trades: number;
  win_rate_pct: number;
  avg_net_ret_pct: number;
  total_pnl_inr: number;
}

export interface RegimeAttribution {
  regime: string;
  trading_days: number;
  strategy_cum_return_pct: number;
  benchmark_cum_return_pct: number;
  excess_return_pct: number;
  strategy_sharpe: number;
  win_days_pct: number;
}

export interface MonthlyReturn {
  month: string;
  strategy_return_pct: number;
  benchmark_return_pct: number;
  excess_return_pct: number;
}

export interface TradeRecord {
  entry_date: string;
  exit_date: string;
  Ticker: string;
  Sector: string;
  side: string;
  entry_prob: number;
  entry_price: number;
  exit_price: number;
  notional_inr: number;
  pnl_inr: number;
  net_return: number;
  bars_held: number;
  exit_reason: string;
}

export interface StrategyReport {
  id: string;
  name: string;
  description: string;
  vectorized_metrics: EquityMetrics;
  exact_metrics: EquityMetrics;
  ticker_attribution: TickerAttribution[];
  sector_attribution: SectorAttribution[];
  regime_attribution: RegimeAttribution[];
  monthly_returns: MonthlyReturn[];
  sample_trades: TradeRecord[];
}

export interface EquityPoint {
  date: string;
  benchmark: number;
  prob_topk_momentum: number;
  vol_filtered_risk_managed: number;
  relative_strength_long_short: number;
}

export interface ComparisonRow extends EquityMetrics {
  strategy: string;
  simulation_mode: string;
}

export interface ModelMetrics {
  roc_auc: number;
  pr_auc: number;
  brier_score: number;
  precision_at_top10_pct: number;
  signal_precision_pct: number;
  signal_mean_5d_ret_pct: number;
  signal_coverage_pct: number;
}

export interface ModelEntry {
  name: string;
  family: string;
  best_params: Record<string, unknown>;
  cv_roc_auc: number;
  optimal_threshold: number;
  validation: ModelMetrics;
  test: ModelMetrics;
}

export interface FeatureCorrelation {
  feature: string;
  group: string;
  description: string;
  corr_target_binary: number;
  corr_target_return: number;
  mean: number;
  std: number;
  missing_pct: number;
}

export interface LatestSignal {
  Date: string;
  Ticker: string;
  Sector: string;
  Close: number;
  ret_5d: number;
  ret_20d: number;
  rsi_14: number;
  realized_vol_20d: number;
  india_vix_regime_z: number;
  rel_strength_nifty_20d: number;
  pred_prob: number;
  signal: string;
}

export interface PipelineSummary {
  generated_at_utc: string;
  run_mode: string;
  incremental: boolean;
  random_seed: number;
  disclaimer: string;
  config: {
    initial_capital_inr: number;
    transaction_cost_bps_per_side: number;
    holding_period_days: number;
    universe_size: number;
    benchmark: string;
  };
  feature_groups: {
    TO_PREDICT: string[];
    NUMERIC: string[];
    DUMMIES: string[];
  };
  eda: {
    total_rows: number;
    labeled_rows: number;
    unlabeled_live_rows: number;
    unique_tickers: number;
    date_start: string;
    date_end: string;
    feature_counts: {
      NUMERIC: number;
      DUMMIES: number;
      TO_PREDICT: number;
      TOTAL_MODEL_FEATURES: number;
    };
    target_distribution: {
      positive_growth_5d_pct: number;
      negative_or_flat_5d_pct: number;
      beats_nifty_5d_pct: number;
      target_ret_5d_mean_pct: number;
      target_ret_5d_median_pct: number;
      target_ret_5d_std_pct: number;
      target_ret_5d_p05_pct: number;
      target_ret_5d_p95_pct: number;
    };
    delivery_coverage?: {
      observed_rows: number;
      observed_trading_days: number;
      coverage_pct: number;
      status: string;
    };
    feature_correlations: FeatureCorrelation[];
    sector_summary: Array<{
      sector: string;
      tickers: number;
      rows: number;
      positive_rate_pct: number;
      mean_5d_ret_pct: number;
    }>;
  };
  splits: {
    train: { start: string; end: string; rows: number; trading_days: number };
    validation: { start: string; end: string; rows: number; trading_days: number };
    test: { start: string; end: string; rows: number; trading_days: number };
  };
  modeling: {
    best_model_name: string;
    best_threshold: number;
    model_artifact_path: string;
    models: ModelEntry[];
    feature_importances: Array<{ feature: string; importance: number }>;
  };
  simulation: {
    best_strategy_id: string;
    benchmark: { name: string; metrics: EquityMetrics };
    strategies: Record<string, StrategyReport>;
    equity_curves: EquityPoint[];
    comparison_table: ComparisonRow[];
  };
  latest_signals_date: string;
  latest_signals: LatestSignal[];
}

export interface SimulatorCandidate {
  t: string; // Ticker without .NS
  s: string; // Sector
  p: number; // Predicted probability
  r: number; // Realized 5-day forward return
  m: number; // Worst 5-day intraday drawdown (for stop-loss check)
  v: number; // 20-day realized annualized vol
}

export interface SimulatorPeriod {
  d: string;  // Entry rebalance date
  ed: string; // Exit date
  vz: number; // India VIX 60-day z-score
  bm: number; // Nifty 50 5-day forward return
  c: SimulatorCandidate[];
}

export interface SimulatorPayload {
  holding_period_days: number;
  initial_capital_inr: number;
  rebalance_periods: SimulatorPeriod[];
}

export interface RepoFileEntry {
  path: string;
  sizeBytes: number;
  lines: number;
  content: string;
}
