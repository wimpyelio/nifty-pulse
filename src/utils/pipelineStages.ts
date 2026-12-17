import type { PipelineSummary } from '../types/nifty';
import { formatInr, formatSignedPct } from './simulator';

export interface PipelineStageMetric {
  index: string;
  label: string;
  value: string;
  detail: string;
}

export interface PipelineStage {
  id: 'loading' | 'features' | 'models' | 'strategies' | 'metrics';
  stepNumber: string;
  title: string;
  modulePath: string;
  summary: string;
  inputLabel: string;
  outputLabel: string;
  metrics: [PipelineStageMetric, PipelineStageMetric, PipelineStageMetric, PipelineStageMetric];
}

export function buildPipelineStages(summary: PipelineSummary): PipelineStage[] {
  const { eda, config, splits, modeling, simulation } = summary;
  const bestStrat =
    simulation.strategies[simulation.best_strategy_id] ??
    Object.values(simulation.strategies)[0];
  const winnerModel =
    modeling.models.find((m) => m.name === modeling.best_model_name) ?? modeling.models[0];
  const topFeature = modeling.feature_importances[0];

  return [
    {
      id: 'loading',
      stepNumber: '01',
      title: 'Loading',
      modulePath: 'src/data_download.py',
      summary:
        'Ingests daily OHLCV bars for 55 liquid NSE equities and Nifty 50 (^NSEI) alongside US 10Y yields, India VIX, Brent crude, USD/INR, and lagged World Bank macro series, normalizing splits and dividends via total-return Adj Close scaling.',
      inputLabel: 'Yahoo Finance · World Bank API · Parquet cache',
      outputLabel: `${eda.total_rows.toLocaleString()} clean (Date, Ticker) bars`,
      metrics: [
        {
          index: '01',
          label: 'NSE Equity Universe',
          value: `${eda.unique_tickers} Tickers`,
          detail: '45 Nifty 50 + 10 liquid Midcap 150 constituents',
        },
        {
          index: '02',
          label: 'Historical Span',
          value: `${eda.date_start.slice(0, 4)}–${eda.date_end.slice(0, 4)}`,
          detail: `${eda.date_start} through ${eda.date_end}`,
        },
        {
          index: '03',
          label: 'Panel Observations',
          value: eda.total_rows.toLocaleString(),
          detail: `${eda.labeled_rows.toLocaleString()} labeled · ${eda.unlabeled_live_rows} live tail`,
        },
        {
          index: '04',
          label: 'Adjustment Basis',
          value: 'Total-Return OHLC',
          detail: 'Zero artificial split/dividend return discontinuities',
        },
      ],
    },
    {
      id: 'features',
      stepNumber: '02',
      title: 'Features',
      modulePath: 'src/features.py',
      summary:
        'Constructs a strict backward-looking panel partitioned into NUMERIC predictors, DUMMIES calendar/sector flags, and TO_PREDICT forward targets—verified by automated future-mutation invariance tests with 0.0% post-warmup missingness.',
      inputLabel: 'Adjusted OHLCV + Benchmark + Macro',
      outputLabel: `${eda.feature_counts.TOTAL_MODEL_FEATURES} model features + ${eda.feature_counts.TO_PREDICT} targets`,
      metrics: [
        {
          index: '01',
          label: 'Numeric Predictors',
          value: `${eda.feature_counts.NUMERIC}`,
          detail: 'Returns, pure-pandas technicals, 7 NSE relative & macro series',
        },
        {
          index: '02',
          label: 'Structural Dummies',
          value: `${eda.feature_counts.DUMMIES}`,
          detail: 'NSE F&O expiry week, Nifty 50 tier, sector & calendar',
        },
        {
          index: '03',
          label: '5-Day Positive Base Rate',
          value: `${eda.target_distribution.positive_growth_5d_pct}%`,
          detail: `Mean 5d return +${eda.target_distribution.target_ret_5d_mean_pct}% (p05/p95: ${eda.target_distribution.target_ret_5d_p05_pct}% / +${eda.target_distribution.target_ret_5d_p95_pct}%)`,
        },
        {
          index: '04',
          label: 'Top Split Signal',
          value: topFeature ? topFeature.feature : 'us10y_chg_10d',
          detail: topFeature
            ? `${(topFeature.importance * 100).toFixed(2)}% Gini share in ${modeling.best_model_name}`
            : 'Cross-asset macro driver',
        },
      ],
    },
    {
      id: 'models',
      stepNumber: '03',
      title: 'Models',
      modulePath: 'src/models.py',
      summary:
        'Tunes five tree/ensemble classifiers strictly inside the Train split via date-grouped 4-fold TimeSeriesSplit with 5-day embargo gaps, then selects the winning classifier and operating probability threshold τ* solely on Validation.',
      inputLabel: `${splits.train.rows.toLocaleString()} train rows · 5d embargo`,
      outputLabel: `${modeling.best_model_name} (τ* = ${modeling.best_threshold.toFixed(2)})`,
      metrics: [
        {
          index: '01',
          label: 'Validation Winner',
          value: modeling.best_model_name,
          detail: `${modeling.models.length} candidates evaluated (Seed ${summary.random_seed})`,
        },
        {
          index: '02',
          label: 'Validation ROC-AUC',
          value: winnerModel ? winnerModel.validation.roc_auc.toFixed(4) : '0.5360',
          detail: `CV AUC ${winnerModel ? winnerModel.cv_roc_auc.toFixed(4) : '0.4971'} across 4 folds`,
        },
        {
          index: '03',
          label: 'Frozen Probability τ*',
          value: modeling.best_threshold.toFixed(2),
          detail: 'Selected on Validation; never tuned on Test data',
        },
        {
          index: '04',
          label: 'Out-of-Sample AUC',
          value: winnerModel ? winnerModel.test.roc_auc.toFixed(4) : '0.5340',
          detail: `Top-10% signal precision ${winnerModel ? winnerModel.test.precision_at_top10_pct.toFixed(2) : '49.89'}%`,
        },
      ],
    },
    {
      id: 'strategies',
      stepNumber: '04',
      title: 'Strategies',
      modulePath: 'src/strategies.py',
      summary:
        'Translates frozen out-of-sample predictions into three portfolio architectures evaluated across untouched Test bars using exact ₹10,00,000 capital accounting, fixed-slot position sizing, and 30 bps round-trip NSE delivery friction.',
      inputLabel: `${splits.test.trading_days} OOS days · τ* = ${modeling.best_threshold.toFixed(2)}`,
      outputLabel: '3 equity curves + exact trade ledger',
      metrics: [
        {
          index: '01',
          label: 'Initial Capital',
          value: formatInr(config.initial_capital_inr),
          detail: `Exact cash-and-slot accounting (${config.holding_period_days}d hold)`,
        },
        {
          index: '02',
          label: 'NSE Delivery Friction',
          value: `${config.transaction_cost_bps_per_side * 2} bps RT`,
          detail: `${config.transaction_cost_bps_per_side} bps per side (STT, brokerage & slippage)`,
        },
        {
          index: '03',
          label: 'Strategy Roster',
          value: `${Object.keys(simulation.strategies).length} Modes`,
          detail: 'Top-K Momentum · Vol-Filtered · Market-Neutral L/S',
        },
        {
          index: '04',
          label: 'Out-of-Sample Window',
          value: `${splits.test.trading_days} Days`,
          detail: `${splits.test.start} → ${splits.test.end}`,
        },
      ],
    },
    {
      id: 'metrics',
      stepNumber: '05',
      title: 'Metrics',
      modulePath: 'src/metrics.py',
      summary:
        'Computes portfolio-level CAGR, Sharpe, Sortino, Calmar, historical 95% VaR/CVaR, drawdown streaks, and NSE regime/sector/ticker attribution, explicitly separating zero-trade cash periods from executed trade statistics.',
      inputLabel: 'Daily equity curves + realized trade log',
      outputLabel: `${bestStrat.name} · DD ${formatSignedPct(bestStrat.exact_metrics.max_drawdown_pct)}`,
      metrics: [
        {
          index: '01',
          label: 'Top Exact-Capital Strategy',
          value: bestStrat.name,
          detail: `Ending equity ${formatInr(bestStrat.exact_metrics.final_equity_inr)}`,
        },
        {
          index: '02',
          label: 'Net CAGR vs Benchmark',
          value: formatSignedPct(bestStrat.exact_metrics.cagr_pct),
          detail: `Nifty 50 benchmark ${formatSignedPct(simulation.benchmark.metrics.cagr_pct)} CAGR`,
        },
        {
          index: '03',
          label: 'Max Drawdown Cut',
          value: formatSignedPct(bestStrat.exact_metrics.max_drawdown_pct),
          detail: `vs ${formatSignedPct(simulation.benchmark.metrics.max_drawdown_pct)} Nifty 50 max DD`,
        },
        {
          index: '04',
          label: 'Executed OOS Trades',
          value: `${bestStrat.exact_metrics.total_trades}`,
          detail: `Win rate ${bestStrat.exact_metrics.win_rate_pct.toFixed(2)}% · PF ${bestStrat.exact_metrics.profit_factor.toFixed(2)}`,
        },
      ],
    },
  ];
}

export function clampStageIndex(idx: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(total - 1, idx));
}

export function stepStageIndex(currentIdx: number, delta: 1 | -1, total: number): number {
  return clampStageIndex(currentIdx + delta, total);
}
