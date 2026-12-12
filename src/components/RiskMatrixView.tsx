import { useMemo, useState } from 'react';
import type { PipelineSummary } from '../types/nifty';
import {
  DATE_RANGE_OPTIONS,
  filterTimeSeriesByRange,
  type DateRangeOption,
} from '../utils/dateRange';
import {
  computeMonthlyReturnsCalendar,
  computePairwiseCorrelationMatrix,
  computeTailRiskMetrics,
} from '../utils/riskAnalytics';
import { formatSignedPct } from '../utils/simulator';

interface RiskMatrixViewProps {
  summary: PipelineSummary;
  dateRange: DateRangeOption;
  onDateRangeChange: (next: DateRangeOption) => void;
}

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

type SeriesKey =
  | 'relative_strength_long_short'
  | 'prob_topk_momentum'
  | 'vol_filtered_risk_managed'
  | 'benchmark';

const SERIES_META: Array<{ key: SeriesKey; label: string; shortLabel: string }> = [
  {
    key: 'relative_strength_long_short',
    label: 'Market-Neutral Long-Short',
    shortLabel: 'Long-Short',
  },
  {
    key: 'prob_topk_momentum',
    label: 'Probability Top-K Momentum',
    shortLabel: 'Top-K Long',
  },
  {
    key: 'vol_filtered_risk_managed',
    label: 'Vol-Filtered Risk-Managed',
    shortLabel: 'Vol-Filtered',
  },
  {
    key: 'benchmark',
    label: 'Nifty 50 Buy & Hold (^NSEI)',
    shortLabel: 'Nifty 50',
  },
];

function correlationCellStyle(val: number, isDiagonal: boolean): string {
  if (isDiagonal) return 'bg-[#131C2E] text-slate-400';
  const abs = Math.abs(val);
  if (abs < 0.2) return 'bg-emerald-500/15 text-emerald-300';
  if (abs < 0.5) return 'bg-sky-500/15 text-sky-300';
  if (abs < 0.75) return 'bg-amber-500/15 text-amber-300';
  return 'bg-rose-500/18 text-rose-300';
}

function monthlyCellStyle(val: number | null): string {
  if (val === null) return 'bg-[#0A101C] text-slate-600';
  if (val >= 3.0) return 'bg-emerald-500/28 text-emerald-200 font-semibold';
  if (val >= 0.75) return 'bg-emerald-500/16 text-emerald-300';
  if (val > 0.01) return 'bg-emerald-500/8 text-emerald-300';
  if (val <= -3.0) return 'bg-rose-500/28 text-rose-200 font-semibold';
  if (val <= -0.75) return 'bg-rose-500/16 text-rose-300';
  if (val < -0.01) return 'bg-rose-500/8 text-rose-300';
  return 'bg-[#131C2E] text-slate-400';
}

export function RiskMatrixView({
  summary,
  dateRange,
  onDateRangeChange,
}: RiskMatrixViewProps) {
  const [windowScope, setWindowScope] = useState<'full' | 'filtered'>('full');
  const [calendarSeriesKey, setCalendarSeriesKey] = useState<SeriesKey>(
    'relative_strength_long_short',
  );
  const [calendarMode, setCalendarMode] = useState<'absolute' | 'excess'>('absolute');

  const rawCurves = summary.simulation.equity_curves;

  const fullDates = useMemo(() => rawCurves.map((p) => p.date), [rawCurves]);
  const fullSeries = useMemo(
    () =>
      SERIES_META.map((m) => ({
        key: m.key,
        label: m.label,
        shortLabel: m.shortLabel,
        values: rawCurves.map((p) => p[m.key]),
      })),
    [rawCurves],
  );

  const scopedData = useMemo(() => {
    if (windowScope === 'full') {
      return { dates: fullDates, series: fullSeries };
    }
    const filtered = filterTimeSeriesByRange(fullDates, fullSeries, dateRange);
    return { dates: filtered.dates, series: filtered.series };
  }, [windowScope, fullDates, fullSeries, dateRange]);

  const tailRiskRows = useMemo(() => {
    const bench =
      scopedData.series.find((s) => s.key === 'benchmark')?.values ?? [];
    return scopedData.series.map((s) =>
      computeTailRiskMetrics(s.key, s.label, s.values, bench),
    );
  }, [scopedData]);

  const corrMatrix = useMemo(
    () =>
      computePairwiseCorrelationMatrix(
        scopedData.series.map((s) => ({
          key: s.key,
          label: s.shortLabel,
          values: s.values,
        })),
      ),
    [scopedData],
  );

  const calendarRows = useMemo(() => {
    const target =
      fullSeries.find((s) => s.key === calendarSeriesKey)?.values ?? [];
    const bench =
      fullSeries.find((s) => s.key === 'benchmark')?.values ?? [];
    return computeMonthlyReturnsCalendar(fullDates, target, bench);
  }, [fullDates, fullSeries, calendarSeriesKey]);

  const regimeNames = useMemo(() => {
    const first =
      summary.simulation.strategies['relative_strength_long_short']
        ?.regime_attribution ?? [];
    return first.map((r) => r.regime);
  }, [summary.simulation.strategies]);

  const activeRangeLabel =
    DATE_RANGE_OPTIONS.find((o) => o.id === dateRange)?.label ?? 'Last 1 year';

  return (
    <div className="space-y-6">
      {/* Header & Scope Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-400">
            Client-Side Quantitative Risk Engine · Zero External APIs · Real 597-Day Out-of-Sample Returns
          </p>
          <h1 className="text-2xl font-bold text-slate-100 tracking-tight mt-1">
            Risk Matrix, Strategy Correlations &amp; Monthly Returns
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center p-1 bg-[#131C2E] border border-slate-800 rounded-md"
            role="group"
            aria-label="Risk calculation window scope"
          >
            <button
              type="button"
              data-testid="risk-scope-full"
              onClick={() => setWindowScope('full')}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                windowScope === 'full'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Full OOS ({fullDates.length}d)
            </button>
            <button
              type="button"
              data-testid="risk-scope-filtered"
              onClick={() => setWindowScope('filtered')}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                windowScope === 'filtered'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Active Filter ({activeRangeLabel})
            </button>
          </div>
        </div>
      </div>

      {/* Synced Date-Range Strip when Active Filter Scope is selected */}
      {windowScope === 'filtered' && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0D1422] border border-slate-800 rounded-lg px-4 py-3">
          <div
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#131C2E] border border-slate-800 rounded-md"
            role="group"
            aria-label="Risk matrix date range filter"
          >
            {DATE_RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onDateRangeChange(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                  dateRange === opt.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="num text-xs text-slate-400">
            Computing over {scopedData.dates[0]} →{' '}
            {scopedData.dates[scopedData.dates.length - 1]} ({scopedData.dates.length}{' '}
            trading days)
          </span>
        </div>
      )}

      {/* 1. Tail Risk & Drawdown Matrix */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Quantitative Tail-Risk &amp; Drawdown Matrix
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Historical 95% daily Value-at-Risk (VaR), Conditional VaR (Expected Shortfall), Sortino, Calmar, Beta vs Nifty 50, and longest underwater duration.
            </p>
          </div>
          <span className="num text-xs text-slate-400 whitespace-nowrap">
            {scopedData.dates.length} observations
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-[#131C2E] text-xs font-medium text-slate-400">
                <th className="py-3 px-5">Strategy / Benchmark</th>
                <th className="py-3 px-3 text-right">95% Daily VaR</th>
                <th className="py-3 px-3 text-right">95% CVaR (ES)</th>
                <th className="py-3 px-3 text-right">Sortino</th>
                <th className="py-3 px-3 text-right">Calmar</th>
                <th className="py-3 px-3 text-right">Max DD</th>
                <th className="py-3 px-3 text-right">DD Streak</th>
                <th className="py-3 px-3 text-right">Beta (^NSEI)</th>
                <th className="py-3 px-5 text-right">Risk Tier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {tailRiskRows.map((row) => {
                const isBench = row.key === 'benchmark';
                const tierColor =
                  row.riskTier === 'Low'
                    ? 'text-emerald-400'
                    : row.riskTier === 'Moderate'
                    ? 'text-amber-400'
                    : 'text-rose-400';
                return (
                  <tr
                    key={row.key}
                    className={
                      isBench
                        ? 'bg-[#131C2E]/70 font-medium'
                        : 'hover:bg-[#131C2E]/50'
                    }
                  >
                    <td className="py-3 px-5 text-slate-100 font-medium whitespace-nowrap">
                      {row.label}
                    </td>
                    <td className="py-3 px-3 text-right num text-amber-300 whitespace-nowrap">
                      {formatSignedPct(row.var95Pct, 2)}
                    </td>
                    <td className="py-3 px-3 text-right num text-rose-400 whitespace-nowrap">
                      {formatSignedPct(row.cvar95Pct, 2)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right num whitespace-nowrap ${
                        row.sortinoRatio >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {row.sortinoRatio.toFixed(3)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right num whitespace-nowrap ${
                        row.calmarRatio >= 0 ? 'text-sky-400' : 'text-rose-400'
                      }`}
                    >
                      {row.calmarRatio.toFixed(3)}
                    </td>
                    <td className="py-3 px-3 text-right num text-rose-400 whitespace-nowrap">
                      {formatSignedPct(row.maxDdPct, 2)}
                    </td>
                    <td className="py-3 px-3 text-right num text-slate-300 whitespace-nowrap">
                      {row.maxDdDurationDays}d
                    </td>
                    <td className="py-3 px-3 text-right num text-slate-200 whitespace-nowrap">
                      {row.betaVsBenchmark.toFixed(2)}
                    </td>
                    <td className={`py-3 px-5 text-right text-xs font-semibold whitespace-nowrap ${tierColor}`}>
                      {row.riskTier}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Pairwise Strategy Correlation Matrix + Regime Risk-Reward Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-6 bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-800">
            <h2 className="text-base font-semibold text-slate-100">
              Pairwise Strategy Correlation Matrix
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Daily return Pearson correlation (|r| &lt; 0.20 shaded emerald to highlight low benchmark beta &amp; diversification).
            </p>
          </div>
          <div className="p-4 overflow-x-auto flex-1">
            <table className="w-full border-separate border-spacing-1 text-xs">
              <thead>
                <tr className="text-slate-400">
                  <th className="py-1.5 px-2 text-left font-medium">Series</th>
                  {corrMatrix.labels.map((lbl) => (
                    <th key={lbl} className="py-1.5 px-2 text-center font-medium whitespace-nowrap">
                      {lbl}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {corrMatrix.labels.map((rowLabel, i) => (
                  <tr key={rowLabel}>
                    <td className="py-2 px-2 text-slate-200 font-medium whitespace-nowrap">
                      {rowLabel}
                    </td>
                    {corrMatrix.matrix[i].map((val, j) => (
                      <td
                        key={`${i}-${j}`}
                        className={`py-2.5 px-2 text-center num rounded font-medium ${correlationCellStyle(
                          val,
                          i === j,
                        )}`}
                      >
                        {val >= 0 && i !== j ? `+${val.toFixed(2)}` : val.toFixed(2)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-6 bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-800">
            <h2 className="text-base font-semibold text-slate-100">
              Strategy × Market Regime Excess Alpha Matrix
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Out-of-sample excess return vs Nifty 50 (top) and regime Sharpe (bottom) across observable NSE regimes.
            </p>
          </div>
          <div className="p-4 overflow-x-auto flex-1">
            <table className="w-full border-separate border-spacing-1 text-xs">
              <thead>
                <tr className="text-slate-400">
                  <th className="py-1.5 px-2 text-left font-medium">Market Regime</th>
                  <th className="py-1.5 px-2 text-center font-medium">Long-Short</th>
                  <th className="py-1.5 px-2 text-center font-medium">Top-K Long</th>
                  <th className="py-1.5 px-2 text-center font-medium">Vol-Filtered</th>
                </tr>
              </thead>
              <tbody>
                {regimeNames.map((regName) => {
                  const stratIds: Array<
                    | 'relative_strength_long_short'
                    | 'prob_topk_momentum'
                    | 'vol_filtered_risk_managed'
                  > = [
                    'relative_strength_long_short',
                    'prob_topk_momentum',
                    'vol_filtered_risk_managed',
                  ];
                  return (
                    <tr key={regName}>
                      <td className="py-2 px-2 text-slate-200 font-medium whitespace-nowrap">
                        {regName}
                      </td>
                      {stratIds.map((sid) => {
                        const rec = summary.simulation.strategies[
                          sid
                        ]?.regime_attribution.find((r) => r.regime === regName);
                        const ex = rec?.excess_return_pct ?? 0;
                        const sh = rec?.strategy_sharpe ?? 0;
                        return (
                          <td
                            key={sid}
                            className={`py-2 px-2 text-center rounded ${
                              ex >= 2
                                ? 'bg-emerald-500/18 text-emerald-300'
                                : ex >= 0
                                ? 'bg-emerald-500/8 text-emerald-300'
                                : ex <= -5
                                ? 'bg-rose-500/18 text-rose-300'
                                : 'bg-rose-500/8 text-rose-300'
                            }`}
                          >
                            <div className="num font-semibold">
                              {formatSignedPct(ex, 2)}
                            </div>
                            <div className="num text-[10px] text-slate-300 mt-0.5">
                              SR {sh.toFixed(2)}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* 3. Monthly Returns Calendar Heatmap */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Monthly Returns Calendar Heatmap (Year × Month)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Institutional tearsheet view of exact monthly compounding and annual YTD returns across the 2024–2026 out-of-sample period.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex flex-wrap items-center p-1 bg-[#131C2E] border border-slate-800 rounded-md"
              role="group"
              aria-label="Select strategy for monthly calendar"
            >
              {SERIES_META.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  data-testid={`cal-series-${m.key}`}
                  onClick={() => setCalendarSeriesKey(m.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                    calendarSeriesKey === m.key
                      ? 'bg-[#1E293B] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.shortLabel}
                </button>
              ))}
            </div>

            {calendarSeriesKey !== 'benchmark' && (
              <div
                className="inline-flex items-center p-1 bg-[#131C2E] border border-slate-800 rounded-md"
                role="group"
                aria-label="Monthly return display mode"
              >
                <button
                  type="button"
                  onClick={() => setCalendarMode('absolute')}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                    calendarMode === 'absolute'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Return (%)
                </button>
                <button
                  type="button"
                  data-testid="cal-mode-excess"
                  onClick={() => setCalendarMode('excess')}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                    calendarMode === 'excess'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  vs Nifty 50
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="p-4 overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-xs">
            <thead>
              <tr className="text-slate-400">
                <th className="py-1.5 px-2 text-left font-semibold">Year</th>
                {MONTH_LABELS.map((m) => (
                  <th key={m} className="py-1.5 px-1.5 text-center font-medium">
                    {m}
                  </th>
                ))}
                <th className="py-1.5 px-2 text-right font-semibold text-slate-200">
                  YTD
                </th>
              </tr>
            </thead>
            <tbody>
              {calendarRows.map((yr) => {
                const showExcess =
                  calendarMode === 'excess' && calendarSeriesKey !== 'benchmark';
                const ytdVal = showExcess ? yr.ytdExcessPct : yr.ytdPct;
                return (
                  <tr key={yr.year}>
                    <td className="py-2.5 px-2 num font-semibold text-slate-100">
                      {yr.year}
                    </td>
                    {yr.months.map((cell) => {
                      const val = showExcess ? cell.excessPct : cell.returnPct;
                      return (
                        <td
                          key={cell.month}
                          className={`py-2.5 px-1.5 text-center num rounded whitespace-nowrap ${monthlyCellStyle(
                            val,
                          )}`}
                        >
                          {val === null ? '—' : formatSignedPct(val, 1)}
                        </td>
                      );
                    })}
                    <td
                      className={`py-2.5 px-2 text-right num font-semibold rounded whitespace-nowrap ${monthlyCellStyle(
                        ytdVal,
                      )}`}
                    >
                      {formatSignedPct(ytdVal, 2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
