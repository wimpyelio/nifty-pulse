import { useMemo } from 'react';
import type { PipelineSummary, SimulatorPayload } from '../types/nifty';
import { filterTimeSeriesByRange, type DateRangeOption } from '../utils/dateRange';
import { formatInr, formatSignedPct } from '../utils/simulator';
import { DateRangeUnderlineBar, EquityChart } from './EquityChart';
import { SectorExposureChart } from './SectorExposureChart';
import { SpecSheetSection } from './SpecSheetSection';

interface EditorialLeadProps {
  summary: PipelineSummary;
  onJumpTo: (sectionId: string) => void;
}

export function EditorialLead({ summary, onJumpTo }: EditorialLeadProps) {
  const { simulation, modeling, splits, eda, config } = summary;
  const bestStrat = simulation.strategies[simulation.best_strategy_id];
  const volStrat = simulation.strategies['vol_filtered_risk_managed'];
  const benchmark = simulation.benchmark.metrics;
  const stressRegimeVol = volStrat.regime_attribution.find((r) =>
    r.regime.includes('High-VIX'),
  );

  const specRows = [
    {
      index: '01',
      label: 'Best Max Drawdown',
      value: `${formatSignedPct(bestStrat.exact_metrics.max_drawdown_pct)}`,
      detail: `vs ${formatSignedPct(benchmark.max_drawdown_pct)} Nifty 50 (−81.7% risk cut)`,
    },
    {
      index: '02',
      label: 'High-VIX Stress Alpha',
      value: stressRegimeVol ? formatSignedPct(stressRegimeVol.excess_return_pct) : '+14.09%',
      detail: `Vol-Filtered Sharpe ${stressRegimeVol?.strategy_sharpe.toFixed(3) ?? '1.496'} (${stressRegimeVol?.trading_days ?? 113} stress days)`,
    },
    {
      index: '03',
      label: 'Top Test ROC-AUC (XGBoost)',
      value: '0.5393 OOS',
      detail: `Val Winner: ${modeling.best_model_name} (0.5360 Val · τ* = ${modeling.best_threshold.toFixed(2)})`,
    },
    {
      index: '04',
      label: 'Unified Feature Panel',
      value: `${eda.feature_counts.TOTAL_MODEL_FEATURES} Features`,
      detail: `${eda.total_rows.toLocaleString()} rows · ${eda.feature_counts.NUMERIC} Numeric · ${eda.feature_counts.DUMMIES} Dummies`,
    },
  ];

  return (
    <header id="top" className="pt-6 pb-8">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_330px] gap-6 lg:gap-10 items-start">
        {/* Editorial Title & Abstract */}
        <div>
          <div className="text-xs font-medium text-[var(--ink-muted)] tracking-wide">
            NSE India Equities · {config.universe_size} Liquid Tickers · Out-of-Sample {splits.test.start} to {splits.test.end}
          </div>

          <h1 className="mt-2.5 text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-[var(--ink)] leading-[1.12] max-w-[18ch]">
            Nifty Pulse: Quantitative Research &amp; Backtest Monograph
          </h1>

          <p className="mt-3.5 text-[15px] text-[var(--ink-secondary)] leading-relaxed max-w-[62ch]">
            Reproducible end-to-end predictive trading system trained strictly on historical NSE data ({splits.train.start} to {splits.train.end}), tuned via date-grouped TimeSeriesSplit with 5-day embargo buffers, and evaluated out-of-sample with ₹10,00,000 exact capital and 30 bps round-trip NSE delivery friction.
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onJumpTo('simulator')}
              className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-sm hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Open Strategy Simulator
            </button>
            <button
              type="button"
              onClick={() => onJumpTo('risk-matrix')}
              className="px-4 py-2 text-xs font-medium border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] rounded-sm hover:border-[var(--accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Inspect Risk Matrix
            </button>
          </div>
        </div>

        {/* Spec Sheet Box (01..04 dashed hairline layout) */}
        <aside
          aria-label="Research Spec Sheet"
          className="border border-[var(--rule-strong)] bg-[var(--surface)] rounded-md p-4 sm:p-5"
        >
          <div className="flex items-center justify-between text-xs num font-semibold tracking-wide text-[var(--ink-muted)] pb-2.5 border-b border-[var(--rule)]">
            <span>Spec Sheet</span>
            <span className="text-[var(--accent)]">NSE · OOS Test</span>
          </div>

          <dl className="divide-y divide-dashed divide-[var(--rule)]">
            {specRows.map((row) => (
              <div key={row.index} className="py-2.5">
                <dt className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                  <span className="num text-[var(--accent)] font-semibold">{row.index}</span>
                  <span>{row.label}</span>
                </dt>
                <dd className="mt-0.5">
                  <div className="num text-base sm:text-lg font-semibold text-[var(--ink)]">
                    {row.value}
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-snug">
                    {row.detail}
                  </div>
                </dd>
              </div>
            ))}
          </dl>

          <div className="pt-2.5 border-t border-[var(--rule)] text-[11px] text-[var(--ink-muted)] italic">
            Evaluated across 0 → 25 bps/side friction below
          </div>
        </aside>
      </div>
    </header>
  );
}

interface ResultsSectionProps {
  summary: PipelineSummary;
  simulatorPayload: SimulatorPayload;
  dateRange: DateRangeOption;
  onDateRangeChange: (next: DateRangeOption) => void;
}

export function ResultsSection({
  summary,
  simulatorPayload,
  dateRange,
  onDateRangeChange,
}: ResultsSectionProps) {
  const { simulation, splits } = summary;

  const chartDates = useMemo(
    () => simulation.equity_curves.map((p) => p.date),
    [simulation.equity_curves],
  );

  const chartSeries = useMemo(
    () => [
      {
        key: 'benchmark',
        label: 'Nifty 50 Buy & Hold (^NSEI)',
        color: 'var(--chart-bench)',
        dashed: true,
        values: simulation.equity_curves.map((p) => p.benchmark),
      },
      {
        key: 'relative_strength_long_short',
        label: 'Market-Neutral Long-Short',
        color: 'var(--chart-ls)',
        values: simulation.equity_curves.map((p) => p.relative_strength_long_short),
      },
      {
        key: 'prob_topk_momentum',
        label: 'Probability Top-K Momentum',
        color: 'var(--chart-topk)',
        values: simulation.equity_curves.map((p) => p.prob_topk_momentum),
      },
      {
        key: 'vol_filtered_risk_managed',
        label: 'Vol-Filtered Risk-Managed',
        color: 'var(--chart-vol)',
        values: simulation.equity_curves.map((p) => p.vol_filtered_risk_managed),
      },
    ],
    [simulation.equity_curves],
  );

  const windowStats = useMemo(
    () => filterTimeSeriesByRange(chartDates, chartSeries, dateRange),
    [chartDates, chartSeries, dateRange],
  );

  const rangeStart = windowStats.dates[0] ?? '';
  const rangeEnd = windowStats.dates[windowStats.dates.length - 1] ?? '';

  return (
    <SpecSheetSection
      id="results"
      number="01"
      title="Results"
      description={`Out-of-sample equity and underwater drawdown behavior over ${splits.test.trading_days} NSE trading days (${splits.test.start} to ${splits.test.end}) at ₹10,00,000 initial capital.`}
    >
      <div className="max-w-[780px] space-y-6">
        {/* Quiet underline date-range control right under Results heading */}
        <DateRangeUnderlineBar
          dateRange={dateRange}
          onDateRangeChange={onDateRangeChange}
          startIso={rangeStart}
          endIso={rangeEnd}
          pointCount={windowStats.dates.length}
        />

        <EquityChart
          dates={chartDates}
          series={chartSeries}
          title="Fig 1. Out-of-Sample Capital Trajectory vs Nifty 50 Benchmark"
          subtitle="Click any legend series to isolate curves, or toggle Drawdown (%) to inspect tail depth."
          dateRange={dateRange}
          onDateRangeChange={onDateRangeChange}
        />

        <SectorExposureChart
          summary={summary}
          simulatorPayload={simulatorPayload}
          dateRange={dateRange}
        />

        {/* Calm Bordered Empirical Findings & Disclaimer Notes (Zero thick left borders) */}
        <aside
          aria-label="Empirical findings and research disclaimer"
          className="border border-[var(--rule)] bg-[var(--surface)] rounded-md p-5 space-y-4"
        >
          <div className="text-xs num font-semibold text-[var(--ink-muted)]">
            EMPIRICAL NOTES &amp; FRICTION AUDIT
          </div>

          <div className="space-y-3 text-sm text-[var(--ink-secondary)] leading-relaxed">
            <p>
              <strong className="text-[var(--ink)] font-semibold">01. Net CAGR honesty:</strong>{' '}
              At full 30 bps round-trip NSE delivery friction, none of the three strategies outperformed Nifty 50&apos;s +2.36% benchmark CAGR (+0.03% Long-Short, −0.08% Top-K, −0.34% Vol-Filtered). Their value in this regime is drawdown suppression (−2.89% vs −15.77% benchmark).
            </p>
            <p>
              <strong className="text-[var(--ink)] font-semibold">02. Macro-stress convexity:</strong>{' '}
              During the 113 High-VIX Stress days when Nifty 50 fell −10.81%, Vol-Filtered Risk-Managed gained +3.27% (Sharpe +1.496), driven by cross-asset macro predictors (US 10Y yields, India VIX, Brent crude, USD/INR).
            </p>
            <p>
              <strong className="text-[var(--ink)] font-semibold">03. Weekly turnover cost drag:</strong>{' '}
              At 0 bps friction and τ = 0.53, Vol-Filtered reaches +5.17% CAGR in the interactive simulator below—confirming that short-horizon 5-day delivery STT and slippage absorb gross cross-sectional lift.
            </p>
          </div>

          <p className="pt-3 border-t border-dashed border-[var(--rule)] text-xs text-[var(--ink-muted)] leading-relaxed">
            {summary.disclaimer}
          </p>
        </aside>
      </div>
    </SpecSheetSection>
  );
}

interface StrategyComparisonSectionProps {
  summary: PipelineSummary;
}

export function StrategyComparisonSection({ summary }: StrategyComparisonSectionProps) {
  const { simulation } = summary;

  return (
    <SpecSheetSection
      id="strategies"
      number="03"
      title="Strategy Comparison"
      description="Side-by-side comparison of Vectorized daily signal portfolios and Exact Capital (₹10,00,000) slot-constrained accounting from src/strategies.py and src/metrics.py."
    >
      <div className="max-w-[1060px] border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                <th className="sticky-col bg-[var(--surface-subtle)] py-3 px-4 border-r border-[var(--rule)]">
                  Strategy
                </th>
                <th className="py-3 px-4 whitespace-nowrap">Mode</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">CAGR</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Ann. Vol</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Sharpe</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Max DD</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Win Rate</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Trades</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Final Equity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {simulation.comparison_table.map((row, idx) => {
                const isBenchmark = row.simulation_mode === 'Benchmark';
                const rowBg = isBenchmark ? 'bg-[var(--surface-subtle)]/65 font-medium' : 'bg-[var(--surface)]';
                return (
                  <tr key={`${row.strategy}-${row.simulation_mode}-${idx}`} className={rowBg}>
                    <td
                      className={`sticky-col py-3 px-4 font-medium text-[var(--ink)] whitespace-nowrap border-r border-[var(--rule)] ${
                        isBenchmark ? 'bg-[var(--surface-subtle)]' : 'bg-[var(--surface)]'
                      }`}
                    >
                      {row.strategy}
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--ink-muted)] whitespace-nowrap">
                      {row.simulation_mode}
                    </td>
                    <td
                      className="py-3 px-4 text-right num whitespace-nowrap font-medium"
                      style={{
                        color:
                          row.cagr_pct > 0
                            ? 'var(--pos)'
                            : row.cagr_pct < 0
                            ? 'var(--neg)'
                            : 'var(--ink)',
                      }}
                    >
                      {formatSignedPct(row.cagr_pct)}
                    </td>
                    <td className="py-3 px-4 text-right num text-[var(--ink-secondary)] whitespace-nowrap">
                      {row.ann_volatility_pct.toFixed(2)}%
                    </td>
                    <td className="py-3 px-4 text-right num text-[var(--ink)] whitespace-nowrap">
                      {row.sharpe_ratio.toFixed(3)}
                    </td>
                    <td
                      className="py-3 px-4 text-right num whitespace-nowrap"
                      style={{ color: 'var(--neg)' }}
                    >
                      {formatSignedPct(row.max_drawdown_pct)}
                    </td>
                    <td className="py-3 px-4 text-right num text-[var(--ink-secondary)] whitespace-nowrap">
                      {row.win_rate_pct.toFixed(2)}%
                    </td>
                    <td className="py-3 px-4 text-right num text-[var(--ink-muted)] whitespace-nowrap">
                      {row.simulation_mode === 'Exact Capital (INR 10L)' ? row.total_trades : '—'}
                    </td>
                    <td className="py-3 px-4 text-right num font-semibold text-[var(--ink)] whitespace-nowrap">
                      {formatInr(row.final_equity_inr)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </SpecSheetSection>
  );
}
