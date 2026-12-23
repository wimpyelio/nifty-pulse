import { useMemo, useState, type CSSProperties } from 'react';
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
import { DateRangeUnderlineBar } from './EquityChart';
import { SpecSheetSection } from './SpecSheetSection';

interface RiskMatrixViewProps {
  summary: PipelineSummary;
  dateRange: DateRangeOption;
  onDateRangeChange: (next: DateRangeOption) => void;
  favorites?: ReadonlyArray<string>;
  onTogglePin?: (sectionId: string) => void;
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

function correlationInlineStyle(val: number, isDiagonal: boolean): CSSProperties {
  if (isDiagonal) {
    return { backgroundColor: 'var(--surface-subtle)', color: 'var(--ink-muted)' };
  }
  const abs = Math.abs(val);
  if (abs < 0.2) {
    return { backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' };
  }
  if (abs < 0.6) {
    return { backgroundColor: 'var(--surface)', color: 'var(--ink)' };
  }
  return { backgroundColor: 'var(--surface-subtle)', color: 'var(--ink)' };
}

function monthlyHeatInlineStyle(val: number | null): CSSProperties {
  if (val === null) {
    return { backgroundColor: 'var(--surface)', color: 'var(--ink-muted)' };
  }
  if (val >= 3.0) {
    return { backgroundColor: 'var(--pos-heat-3)', color: 'var(--pos)', fontWeight: 600 };
  }
  if (val >= 0.75) {
    return { backgroundColor: 'var(--pos-heat-2)', color: 'var(--pos)' };
  }
  if (val > 0.01) {
    return { backgroundColor: 'var(--pos-heat-1)', color: 'var(--pos)' };
  }
  if (val <= -3.0) {
    return { backgroundColor: 'var(--neg-heat-3)', color: 'var(--neg)', fontWeight: 600 };
  }
  if (val <= -0.75) {
    return { backgroundColor: 'var(--neg-heat-2)', color: 'var(--neg)' };
  }
  if (val < -0.01) {
    return { backgroundColor: 'var(--neg-heat-1)', color: 'var(--neg)' };
  }
  return { backgroundColor: 'var(--surface-subtle)', color: 'var(--ink-muted)' };
}

export function RiskMatrixView({
  summary,
  dateRange,
  onDateRangeChange,
  favorites = [],
  onTogglePin,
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
    <>
      <SpecSheetSection
        id="risk-matrix"
        number="04"
        title="Risk Matrix & Correlations"
        description="Client-side historical 95% Daily VaR, Conditional VaR (Expected Shortfall), Sortino, Calmar, drawdown streaks, market beta, and pairwise daily return correlations computed over the executed out-of-sample equity series."
        isPinned={favorites.includes('risk-matrix')}
        onTogglePin={onTogglePin}
      >
        <div className="max-w-[1060px] space-y-6">
          {/* Scope Selector */}
          <div className="max-w-[780px] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className="inline-flex items-center p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm"
                role="group"
                aria-label="Risk calculation window scope"
              >
                <button
                  type="button"
                  data-testid="risk-scope-full"
                  onClick={() => setWindowScope('full')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-xs whitespace-nowrap cursor-pointer transition-colors ${
                    windowScope === 'full'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Full OOS ({fullDates.length}d)
                </button>
                <button
                  type="button"
                  data-testid="risk-scope-filtered"
                  onClick={() => setWindowScope('filtered')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-xs whitespace-nowrap cursor-pointer transition-colors ${
                    windowScope === 'filtered'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Active Filter ({activeRangeLabel})
                </button>
              </div>

              <span className="num text-xs text-[var(--ink-muted)]">
                {scopedData.dates[0]} → {scopedData.dates[scopedData.dates.length - 1]} ({scopedData.dates.length} obs)
              </span>
            </div>

            {windowScope === 'filtered' && (
              <DateRangeUnderlineBar
                dateRange={dateRange}
                onDateRangeChange={onDateRangeChange}
              />
            )}
          </div>

          {/* 4.1 Tail Risk & Drawdown Matrix Table */}
          <div className="border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    <th className="sticky-col bg-[var(--surface-subtle)] py-3 px-4 border-r border-[var(--rule)]">
                      Strategy / Benchmark
                    </th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">95% VaR</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">95% CVaR</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Sortino</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Calmar</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Max DD</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">DD Streak</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Beta</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Risk Tier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rule)]">
                  {tailRiskRows.map((row) => {
                    const isBench = row.key === 'benchmark';
                    return (
                      <tr
                        key={row.key}
                        className={isBench ? 'bg-[var(--surface-subtle)]/65 font-medium' : 'bg-[var(--surface)]'}
                      >
                        <td
                          className={`sticky-col py-3 px-4 text-[var(--ink)] font-medium whitespace-nowrap border-r border-[var(--rule)] ${
                            isBench ? 'bg-[var(--surface-subtle)]' : 'bg-[var(--surface)]'
                          }`}
                        >
                          {row.label}
                        </td>
                        <td
                          className="py-3 px-3 text-right num whitespace-nowrap"
                          style={{ color: 'var(--neg)' }}
                        >
                          {formatSignedPct(row.var95Pct, 2)}
                        </td>
                        <td
                          className="py-3 px-3 text-right num whitespace-nowrap"
                          style={{ color: 'var(--neg)' }}
                        >
                          {formatSignedPct(row.cvar95Pct, 2)}
                        </td>
                        <td
                          className="py-3 px-3 text-right num whitespace-nowrap"
                          style={{ color: row.sortinoRatio >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                        >
                          {row.sortinoRatio.toFixed(3)}
                        </td>
                        <td
                          className="py-3 px-3 text-right num whitespace-nowrap"
                          style={{ color: row.calmarRatio >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                        >
                          {row.calmarRatio.toFixed(3)}
                        </td>
                        <td
                          className="py-3 px-3 text-right num whitespace-nowrap"
                          style={{ color: 'var(--neg)' }}
                        >
                          {formatSignedPct(row.maxDdPct, 2)}
                        </td>
                        <td className="py-3 px-3 text-right num text-[var(--ink-secondary)] whitespace-nowrap">
                          {row.maxDdDurationDays}d
                        </td>
                        <td className="py-3 px-3 text-right num text-[var(--ink)] whitespace-nowrap">
                          {row.betaVsBenchmark.toFixed(2)}
                        </td>
                        <td
                          className="py-3 px-4 text-right text-xs font-semibold whitespace-nowrap"
                          style={{
                            color:
                              row.riskTier === 'Low'
                                ? 'var(--pos)'
                                : row.riskTier === 'Elevated'
                                ? 'var(--neg)'
                                : 'var(--ink)',
                          }}
                        >
                          {row.riskTier}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 4.2 Correlation Matrix + Regime Alpha Side-by-Side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            <div className="border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden flex flex-col">
              <div className="px-4 py-3.5 border-b border-[var(--rule)]">
                <h3 className="text-sm font-semibold text-[var(--ink)]">
                  Pairwise Daily Return Correlation Matrix
                </h3>
                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                  Low benchmark correlation (|r| &lt; 0.20) tinted softly in accent ink.
                </p>
              </div>
              <div className="p-4 overflow-x-auto flex-1">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="text-[var(--ink-muted)] border-b border-[var(--rule)]">
                      <th className="sticky-col bg-[var(--surface)] py-2 px-2 text-left font-medium">
                        Series
                      </th>
                      {corrMatrix.labels.map((lbl) => (
                        <th key={lbl} className="py-2 px-2 text-center font-medium whitespace-nowrap">
                          {lbl}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {corrMatrix.labels.map((rowLabel, i) => (
                      <tr key={rowLabel} className="border-b border-[var(--rule)] last:border-b-0">
                        <td className="sticky-col bg-[var(--surface)] py-2.5 px-2 text-[var(--ink)] font-medium whitespace-nowrap border-r border-[var(--rule)]">
                          {rowLabel}
                        </td>
                        {corrMatrix.matrix[i].map((val, j) => (
                          <td
                            key={`${i}-${j}`}
                            style={correlationInlineStyle(val, i === j)}
                            className="py-2.5 px-2 text-center num font-medium border-r border-[var(--rule)] last:border-r-0"
                          >
                            {val >= 0 && i !== j ? `+${val.toFixed(2)}` : val.toFixed(2)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden flex flex-col">
              <div className="px-4 py-3.5 border-b border-[var(--rule)]">
                <h3 className="text-sm font-semibold text-[var(--ink)]">
                  Strategy × Market Regime Excess Alpha
                </h3>
                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                  Out-of-sample excess return vs Nifty 50 and regime Sharpe ratio.
                </p>
              </div>
              <div className="p-4 overflow-x-auto flex-1">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="text-[var(--ink-muted)] border-b border-[var(--rule)]">
                      <th className="sticky-col bg-[var(--surface)] py-2 px-2 text-left font-medium">
                        Regime
                      </th>
                      <th className="py-2 px-2 text-center font-medium whitespace-nowrap">Long-Short</th>
                      <th className="py-2 px-2 text-center font-medium whitespace-nowrap">Top-K Long</th>
                      <th className="py-2 px-2 text-center font-medium whitespace-nowrap">Vol-Filtered</th>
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
                        <tr key={regName} className="border-b border-[var(--rule)] last:border-b-0">
                          <td className="sticky-col bg-[var(--surface)] py-2.5 px-2 text-[var(--ink)] font-medium whitespace-nowrap border-r border-[var(--rule)]">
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
                                style={monthlyHeatInlineStyle(ex)}
                                className="py-2 px-2 text-center border-r border-[var(--rule)] last:border-r-0"
                              >
                                <div className="num font-semibold">
                                  {formatSignedPct(ex, 2)}
                                </div>
                                <div className="num text-[10px] text-[var(--ink-muted)] mt-0.5">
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
            </div>
          </div>
        </div>
      </SpecSheetSection>

      {/* Section 05 — Monthly Returns Calendar */}
      <SpecSheetSection
        id="calendar"
        number="05"
        title="Monthly Returns Calendar"
        description="Year × Month compounding grid across the 2024–2026 out-of-sample test period. Switch between strategies or inspect excess return relative to Nifty 50."
        isPinned={favorites.includes('calendar')}
        onTogglePin={onTogglePin}
      >
        <div className="max-w-[1060px] space-y-4">
          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex flex-wrap items-center p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm"
              role="group"
              aria-label="Select strategy for monthly calendar"
            >
              {SERIES_META.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  data-testid={`cal-series-${m.key}`}
                  onClick={() => setCalendarSeriesKey(m.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-xs whitespace-nowrap cursor-pointer transition-colors ${
                    calendarSeriesKey === m.key
                      ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--rule-strong)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                  }`}
                >
                  {m.shortLabel}
                </button>
              ))}
            </div>

            {calendarSeriesKey !== 'benchmark' && (
              <div
                className="inline-flex items-center p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm"
                role="group"
                aria-label="Monthly return display mode"
              >
                <button
                  type="button"
                  onClick={() => setCalendarMode('absolute')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-xs whitespace-nowrap cursor-pointer transition-colors ${
                    calendarMode === 'absolute'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Return (%)
                </button>
                <button
                  type="button"
                  data-testid="cal-mode-excess"
                  onClick={() => setCalendarMode('excess')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-xs whitespace-nowrap cursor-pointer transition-colors ${
                    calendarMode === 'excess'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  vs Nifty 50
                </button>
              </div>
            )}
          </div>

          {/* Hairline Calendar Grid */}
          <div className="border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] uppercase tracking-wider text-[var(--ink-muted)]">
                    <th className="sticky-col bg-[var(--surface-subtle)] py-2.5 px-3 text-left font-semibold border-r border-[var(--rule)]">
                      Year
                    </th>
                    {MONTH_LABELS.map((m) => (
                      <th
                        key={m}
                        className="py-2.5 px-2 text-center font-medium border-r border-[var(--rule)]"
                      >
                        {m}
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-right font-semibold text-[var(--ink)]">
                      YTD
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rule)]">
                  {calendarRows.map((yr) => {
                    const showExcess =
                      calendarMode === 'excess' && calendarSeriesKey !== 'benchmark';
                    const ytdVal = showExcess ? yr.ytdExcessPct : yr.ytdPct;
                    return (
                      <tr key={yr.year}>
                        <td className="sticky-col bg-[var(--surface)] py-2.5 px-3 num font-semibold text-[var(--ink)] border-r border-[var(--rule)]">
                          {yr.year}
                        </td>
                        {yr.months.map((cell) => {
                          const val = showExcess ? cell.excessPct : cell.returnPct;
                          return (
                            <td
                              key={cell.month}
                              style={monthlyHeatInlineStyle(val)}
                              className="py-2.5 px-2 text-center num whitespace-nowrap border-r border-[var(--rule)]"
                            >
                              {val === null ? '—' : formatSignedPct(val, 1)}
                            </td>
                          );
                        })}
                        <td
                          style={monthlyHeatInlineStyle(ytdVal)}
                          className="py-2.5 px-3 text-right num font-semibold whitespace-nowrap"
                        >
                          {formatSignedPct(ytdVal, 2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <p className="text-xs text-[var(--ink-muted)]">
            Cell shading encodes intensity only: muted green marks positive compounding months and muted crimson marks negative months. Missing dashes sit outside the July 2024 – December 2026 out-of-sample window.
          </p>
        </div>
      </SpecSheetSection>
    </>
  );
}
