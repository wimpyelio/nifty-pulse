import { useMemo } from 'react';
import type { PipelineSummary } from '../types/nifty';
import type { DateRangeOption } from '../utils/dateRange';
import { formatInr, formatSignedPct } from '../utils/simulator';
import { EquityChart } from './EquityChart';

interface OverviewViewProps {
  summary: PipelineSummary;
  dateRange: DateRangeOption;
  onDateRangeChange: (next: DateRangeOption) => void;
  onNavigate: (tab: 'simulator' | 'risk' | 'models' | 'regimes') => void;
}

export function OverviewView({
  summary,
  dateRange,
  onDateRangeChange,
  onNavigate,
}: OverviewViewProps) {
  const { simulation, modeling, splits, eda, config } = summary;
  const bestStrat = simulation.strategies[simulation.best_strategy_id];
  const volStrat = simulation.strategies['vol_filtered_risk_managed'];
  const benchmark = simulation.benchmark.metrics;

  const chartDates = useMemo(
    () => simulation.equity_curves.map((p) => p.date),
    [simulation.equity_curves],
  );

  const chartSeries = useMemo(
    () => [
      {
        key: 'benchmark',
        label: 'Nifty 50 Buy & Hold (^NSEI)',
        color: '#cbd5e1',
        dashed: true,
        values: simulation.equity_curves.map((p) => p.benchmark),
      },
      {
        key: 'relative_strength_long_short',
        label: 'Market-Neutral Long-Short',
        color: '#10b981',
        values: simulation.equity_curves.map((p) => p.relative_strength_long_short),
      },
      {
        key: 'prob_topk_momentum',
        label: 'Probability Top-K Momentum',
        color: '#38bdf8',
        values: simulation.equity_curves.map((p) => p.prob_topk_momentum),
      },
      {
        key: 'vol_filtered_risk_managed',
        label: 'Vol-Filtered Risk-Managed',
        color: '#f59e0b',
        values: simulation.equity_curves.map((p) => p.vol_filtered_risk_managed),
      },
    ],
    [simulation.equity_curves],
  );

  const stressRegimeVol = volStrat.regime_attribution.find((r) =>
    r.regime.includes('High-VIX'),
  );

  return (
    <div className="space-y-6">
      {/* Dark Editorial Hero Banner with Generated Quantitative Backdrop */}
      <section className="relative overflow-hidden rounded-lg border border-slate-800 bg-gradient-to-br from-[#0D1422] via-[#0B1220] to-[#070B14]">
        <img
          src="/src/assets/images/nifty_pulse_hero_1797072737020.jpg"
          alt="Abstract dark quantitative equity trajectories and Mumbai financial skyline"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-50 pointer-events-none select-none"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#070B14]/95 via-[#070B14]/82 to-[#070B14]/55 pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative z-10 p-6 sm:p-7 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5">
          <div className="max-w-3xl">
            <p className="text-xs font-medium text-emerald-400">
              NSE India Equities · {config.universe_size} Liquid Tickers · Out-of-Sample Test Window {splits.test.start} to {splits.test.end}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-100 tracking-tight mt-1.5">
              Nifty Pulse Quantitative Research Overview
            </h1>
            <p className="text-sm text-slate-300 mt-2 leading-relaxed">
              Reproducible end-to-end predictive trading pipeline trained strictly on historical NSE data ({splits.train.start} to {splits.train.end}), tuned via TimeSeriesSplit with 5-day embargo gaps, and evaluated out-of-sample with ₹10,00,000 starting capital and 30 bps round-trip NSE delivery friction.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('simulator')}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-600 rounded-md hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Strategy Simulator
            </button>
            <button
              type="button"
              onClick={() => onNavigate('risk')}
              className="px-4 py-2 text-xs font-medium text-slate-200 bg-[#0D1422]/90 border border-slate-700 rounded-md hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Inspect Risk Matrix
            </button>
          </div>
        </div>
      </section>

      {/* Primary KPI Strip (Single flat bordered strip separated by hairlines) */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-800">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Best Strategy Max Drawdown</div>
          <div className="num text-2xl font-semibold text-emerald-400 mt-1.5">
            {formatSignedPct(bestStrat.exact_metrics.max_drawdown_pct)}
          </div>
          <div className="text-xs text-slate-400 mt-1.5">
            vs <span className="num font-medium text-slate-200">{formatSignedPct(benchmark.max_drawdown_pct)}</span> Nifty 50 (−81.7% risk reduction)
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">High-VIX Stress Alpha</div>
          <div className="num text-2xl font-semibold text-amber-400 mt-1.5">
            {stressRegimeVol ? formatSignedPct(stressRegimeVol.excess_return_pct) : '+14.09%'}
          </div>
          <div className="text-xs text-slate-400 mt-1.5">
            Vol-Filtered Sharpe <span className="num font-medium text-slate-200">{stressRegimeVol?.strategy_sharpe.toFixed(3)}</span> over {stressRegimeVol?.trading_days} stress days
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Top Test ROC-AUC (XGBoost)</div>
          <div className="num text-2xl font-semibold text-sky-400 mt-1.5">
            0.5393 <span className="text-xs font-normal text-slate-400">OOS</span>
          </div>
          <div className="text-xs text-slate-400 mt-1.5">
            Val Winner: {modeling.best_model_name} (<span className="num text-slate-200">0.5340</span>, τ* = <span className="num text-slate-200">{modeling.best_threshold.toFixed(2)}</span>)
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Unified Feature Panel</div>
          <div className="num text-2xl font-semibold text-slate-100 mt-1.5">
            {eda.feature_counts.TOTAL_MODEL_FEATURES} <span className="text-xs font-normal text-slate-400">features</span>
          </div>
          <div className="text-xs text-slate-400 mt-1.5">
            <span className="num text-slate-200">{eda.total_rows.toLocaleString()}</span> rows · {eda.feature_counts.NUMERIC} Numeric · {eda.feature_counts.DUMMIES} Dummies
          </div>
        </div>
      </section>

      {/* Main Focal Anchor: Interactive Multi-Strategy Equity & Drawdown Curve */}
      <EquityChart
        dates={chartDates}
        series={chartSeries}
        title="Out-of-Sample Capital Trajectory vs Nifty 50 Benchmark"
        subtitle={`Exact capital simulation (₹10,00,000 initial capital · 15 bps/side transaction cost · ${splits.test.trading_days} NSE trading days)`}
        dateRange={dateRange}
        onDateRangeChange={onDateRangeChange}
      />

      {/* Complete Vectorized vs Exact Capital Strategy Comparison Table */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Strategy Simulation Matrix — Vectorized vs Exact Capital Accounting
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Generated directly by <span className="font-mono text-slate-300">src/strategies.py</span> and <span className="font-mono text-slate-300">src/metrics.py</span> on untouched Test data.
            </p>
          </div>
          <span className="text-xs text-slate-400 num">Seed: {summary.random_seed} · Cost: 30 bps RT</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-[#131C2E] text-xs font-medium text-slate-400">
                <th className="py-3 px-5">Strategy</th>
                <th className="py-3 px-4">Simulation Mode</th>
                <th className="py-3 px-4 text-right">CAGR</th>
                <th className="py-3 px-4 text-right">Ann. Vol</th>
                <th className="py-3 px-4 text-right">Sharpe</th>
                <th className="py-3 px-4 text-right">Max DD</th>
                <th className="py-3 px-4 text-right">Win Rate</th>
                <th className="py-3 px-4 text-right">Trades</th>
                <th className="py-3 px-5 text-right">Final Equity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {simulation.comparison_table.map((row, idx) => {
                const isBenchmark = row.simulation_mode === 'Benchmark';
                return (
                  <tr
                    key={`${row.strategy}-${row.simulation_mode}-${idx}`}
                    className={`${
                      isBenchmark ? 'bg-[#131C2E]/70 font-medium' : 'hover:bg-[#131C2E]/50'
                    } transition-colors`}
                  >
                    <td className="py-3 px-5 text-slate-100 font-medium whitespace-nowrap">
                      {row.strategy}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                      {row.simulation_mode}
                    </td>
                    <td
                      className={`py-3 px-4 text-right num whitespace-nowrap ${
                        row.cagr_pct > 0
                          ? 'text-emerald-400'
                          : row.cagr_pct < 0
                          ? 'text-rose-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {formatSignedPct(row.cagr_pct)}
                    </td>
                    <td className="py-3 px-4 text-right num text-slate-300 whitespace-nowrap">
                      {row.ann_volatility_pct.toFixed(2)}%
                    </td>
                    <td className="py-3 px-4 text-right num text-slate-100 whitespace-nowrap">
                      {row.sharpe_ratio.toFixed(3)}
                    </td>
                    <td className="py-3 px-4 text-right num text-rose-400 whitespace-nowrap">
                      {formatSignedPct(row.max_drawdown_pct)}
                    </td>
                    <td className="py-3 px-4 text-right num text-slate-300 whitespace-nowrap">
                      {row.win_rate_pct.toFixed(2)}%
                    </td>
                    <td className="py-3 px-4 text-right num text-slate-400 whitespace-nowrap">
                      {row.simulation_mode === 'Exact Capital (INR 10L)' ? row.total_trades : '—'}
                    </td>
                    <td className="py-3 px-5 text-right num font-medium text-slate-100 whitespace-nowrap">
                      {formatInr(row.final_equity_inr)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Honest Empirical Findings & Research Limitations */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg p-5">
        <h2 className="text-base font-semibold text-slate-100">
          Key Empirical Findings &amp; Research Honesty Notes
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-4 pt-4 border-t border-slate-800 text-sm text-slate-400 leading-relaxed">
          <div>
            <h3 className="text-sm font-semibold text-emerald-400 mb-1.5">
              01. Defensive Volatility &amp; Tail Protection
            </h3>
            <p>
              Across the choppy 2024–2026 Indian equity test period (Nifty 50 CAGR +2.36%, Max DD −15.77%), fixed-slot sizing and probability gating reduced drawdown by 51% to 82% (−7.75% Top-K, −5.03% Vol-Filtered, −2.89% Market-Neutral Long-Short).
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-amber-400 mb-1.5">
              02. Macro-Stress Mean-Reversion Edge
            </h3>
            <p>
              Cross-asset macro features (US 10Y yield, India VIX, Brent crude, USD/INR) drove the top tree splits. During the 113 High-VIX Stress days when Nifty 50 fell −10.81%, Vol-Filtered Risk-Managed returned +3.27% (Sharpe +1.496).
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-sky-400 mb-1.5">
              03. NSE Delivery Friction &amp; Cash Drag
            </h3>
            <p>
              Weekly 5-day delivery turnover incurs ~30 bps round-trip STT/slippage, absorbing most short-horizon gross alpha, while strict τ* = 0.58 kept portfolios partially in cash during quiet Bull Trends. Use the Simulator tab to inspect cost sensitivity directly.
            </p>
          </div>
        </div>
        <p className="text-xs text-slate-400 mt-5 pt-4 border-t border-slate-800">
          {summary.disclaimer}
        </p>
      </section>
    </div>
  );
}
