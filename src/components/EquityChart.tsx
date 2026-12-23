import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  buildPlainEnglishTakeaway,
  computeExcessVsBenchmark,
  computeNiceTicks,
  computeSeriesFlatFraction,
  detectFlatCashSpans,
  detectKeyMoments,
  formatInrLakhsExact,
  formatInrTickCompact,
  isSeriesFlatAt,
  rebaseSeriesToPct,
  shortenSeriesLabel,
  spaceEndLabels,
} from '../utils/chartInsights';
import {
  DATE_RANGE_OPTIONS,
  filterTimeSeriesByRange,
  formatAxisDateLabel,
  type DateRangeOption,
} from '../utils/dateRange';
import { computeDrawdownSeries, formatInr, formatSignedPct } from '../utils/simulator';

export interface ChartSeriesDef {
  key: string;
  label: string;
  color: string;
  dashed?: boolean;
  values: number[];
}

export type ChartDisplayMode = 'pct' | 'equity' | 'excess' | 'drawdown';

interface DateRangeUnderlineBarProps {
  dateRange: DateRangeOption;
  onDateRangeChange: (next: DateRangeOption) => void;
  startIso?: string;
  endIso?: string;
  pointCount?: number;
}

export function DateRangeUnderlineBar({
  dateRange,
  onDateRangeChange,
  startIso,
  endIso,
  pointCount,
}: DateRangeUnderlineBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] pb-2">
      <div
        className="flex flex-wrap items-center gap-4 sm:gap-6"
        role="group"
        aria-label="Graph date range filter"
      >
        {DATE_RANGE_OPTIONS.map((opt) => {
          const active = dateRange === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              data-testid={`range-btn-${opt.id}`}
              aria-pressed={active}
              onClick={() => onDateRangeChange(opt.id)}
              className={`relative pb-2 -mb-[9px] text-xs sm:text-[13px] whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                active
                  ? 'border-[var(--accent)] text-[var(--ink)] font-semibold'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {startIso && endIso && typeof pointCount === 'number' && (
        <span
          data-testid="chart-date-window"
          className="num text-[11px] text-[var(--ink-muted)] whitespace-nowrap"
        >
          {startIso} → {endIso} ({pointCount} pts)
        </span>
      )}
    </div>
  );
}

interface EquityChartProps {
  dates: string[];
  series: ChartSeriesDef[];
  title: string;
  subtitle?: string;
  height?: number;
  dateRange: DateRangeOption;
  onDateRangeChange: (next: DateRangeOption) => void;
  showInlineRangeBar?: boolean;
}

const MODE_OPTIONS: ReadonlyArray<{ id: ChartDisplayMode; label: string; hint: string }> = [
  { id: 'pct', label: '% Change', hint: 'Rebased to 0% at window start' },
  { id: 'equity', label: 'Value (₹)', hint: 'Portfolio capital in Indian Rupees' },
  { id: 'excess', label: 'vs Nifty', hint: 'Percentage points ahead or behind Nifty 50' },
  { id: 'drawdown', label: 'Drops (%)', hint: 'Distance below each curve peak' },
];

function formatCompactSignedPts(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)} pts`;
}

function buildSvgLinePath(values: number[], xFor: (i: number) => number, yFor: (v: number) => number): string {
  if (values.length === 0) return '';
  return values
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`)
    .join(' ');
}

function buildSvgAreaPath(
  values: number[],
  xFor: (i: number) => number,
  yFor: (v: number) => number,
  baselineY: number,
): string {
  if (values.length < 2) return '';
  const line = buildSvgLinePath(values, xFor, yFor);
  const lastX = xFor(values.length - 1).toFixed(1);
  const firstX = xFor(0).toFixed(1);
  return `${line} L${lastX},${baselineY.toFixed(1)} L${firstX},${baselineY.toFixed(1)} Z`;
}

export function EquityChart({
  dates,
  series,
  title,
  subtitle,
  height = 310,
  dateRange,
  onDateRangeChange,
  showInlineRangeBar = false,
}: EquityChartProps) {
  const uid = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(880);
  const [chartMode, setChartMode] = useState<ChartDisplayMode>('pct');
  const [showStoryNotes, setShowStoryNotes] = useState<boolean>(true);
  const [hiddenKeys, setHiddenKeys] = useState<Record<string, boolean>>({});
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoverIdx(null);
  }, [dateRange, dates.length]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const nextW = entries[0]?.contentRect?.width;
      if (nextW && nextW > 0) setContainerWidth(nextW);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isCompact = containerWidth < 560;
  const isNarrowHeader = containerWidth < 760;

  const filtered = useMemo(
    () => filterTimeSeriesByRange(dates, series, dateRange),
    [dates, series, dateRange],
  );

  const filteredDates = filtered.dates;
  const filteredSeries = filtered.series;
  const benchSeries = useMemo(
    () => filteredSeries.find((s) => s.key === 'benchmark') ?? null,
    [filteredSeries],
  );
  const hasBenchmark = Boolean(benchSeries && benchSeries.values.length > 0);

  // Guard against excess mode if a caller has no benchmark series
  const activeMode: ChartDisplayMode =
    chartMode === 'excess' && !hasBenchmark ? 'pct' : chartMode;

  const availableModes = useMemo(
    () => (hasBenchmark ? MODE_OPTIONS : MODE_OPTIONS.filter((m) => m.id !== 'excess')),
    [hasBenchmark],
  );

  const visibleSeries = useMemo(
    () => filteredSeries.filter((s) => !hiddenKeys[s.key]),
    [filteredSeries, hiddenKeys],
  );

  // Map every series into its plotted array for legend & SVG
  const allPlottedByKey = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const s of filteredSeries) {
      if (activeMode === 'pct') {
        map.set(s.key, rebaseSeriesToPct(s.values));
      } else if (activeMode === 'equity') {
        map.set(s.key, s.values);
      } else if (activeMode === 'excess') {
        if (s.key === 'benchmark') {
          map.set(s.key, s.values.map(() => 0));
        } else if (benchSeries) {
          map.set(s.key, computeExcessVsBenchmark(s.values, benchSeries.values));
        } else {
          map.set(s.key, rebaseSeriesToPct(s.values));
        }
      } else {
        map.set(s.key, computeDrawdownSeries(s.values));
      }
    }
    return map;
  }, [filteredSeries, activeMode, benchSeries]);

  const plottedSeries = useMemo(
    () =>
      visibleSeries.map((s) => ({
        ...s,
        plotted: allPlottedByKey.get(s.key) ?? [],
      })),
    [visibleSeries, allPlottedByKey],
  );

  // Flat cash-hold stretches across visible non-benchmark strategies
  const flatCashSpans = useMemo(
    () => detectFlatCashSpans(filteredSeries, filteredDates.length < 40 ? 4 : 10),
    [filteredSeries, filteredDates.length],
  );

  const flatFractionByKey = useMemo(() => {
    const out = new Map<string, number>();
    for (const s of filteredSeries) {
      out.set(s.key, computeSeriesFlatFraction(s.values));
    }
    return out;
  }, [filteredSeries]);

  const benchMaxDrawdown = useMemo(() => {
    if (!benchSeries || benchSeries.values.length === 0) return 0;
    return Math.min(0, ...computeDrawdownSeries(benchSeries.values));
  }, [benchSeries]);

  const takeawaySentence = useMemo(
    () => buildPlainEnglishTakeaway(visibleSeries, flatCashSpans, activeMode, benchMaxDrawdown),
    [visibleSeries, flatCashSpans, activeMode, benchMaxDrawdown],
  );

  const { minVal, maxVal, yTicks } = useMemo(() => {
    const allVals = plottedSeries.flatMap((s) => s.plotted);
    if (allVals.length === 0) {
      return { minVal: 0, maxVal: 1, yTicks: [0, 0.5, 1] };
    }
    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);

    if (activeMode === 'drawdown') {
      const nice = computeNiceTicks(rawMin, 0, 4, { pinTopZero: true, minSpan: 2 });
      return { minVal: nice.min, maxVal: nice.max, yTicks: nice.ticks };
    }

    if (activeMode === 'pct' || activeMode === 'excess') {
      const nice = computeNiceTicks(Math.min(rawMin, 0), Math.max(rawMax, 0), 4, { minSpan: 2 });
      return { minVal: nice.min, maxVal: nice.max, yTicks: nice.ticks };
    }

    const nice = computeNiceTicks(rawMin, rawMax, 4, { minSpan: 20_000 });
    return { minVal: nice.min, maxVal: nice.max, yTicks: nice.ticks };
  }, [plottedSeries, activeMode]);

  // Responsive SVG geometry so mobile text renders sharp 1:1 instead of shrinking tiny
  const svgWidth = isCompact ? 420 : 940;
  const svgHeight = isCompact ? 260 : Math.max(300, height + 10);
  const padLeft = isCompact ? 50 : 62;
  const padRight = isCompact ? 16 : 148;
  const padTop = showStoryNotes ? 32 : 20;
  const padBottom = 38;
  const innerW = svgWidth - padLeft - padRight;
  const innerH = svgHeight - padTop - padBottom;

  const n = Math.max(filteredDates.length, 2);
  const xFor = (i: number) => padLeft + (i / (n - 1)) * innerW;
  const yFor = (v: number) =>
    padTop + innerH - ((v - minVal) / (maxVal - minVal || 1)) * innerH;

  const xTickIndices = useMemo(() => {
    const count = isCompact ? 4 : 5;
    if (filteredDates.length <= count) return filteredDates.map((_, i) => i);
    return Array.from({ length: count }, (_, i) =>
      Math.round((i / (count - 1)) * (filteredDates.length - 1)),
    );
  }, [filteredDates, isCompact]);

  const endLabels = useMemo(() => {
    if (isCompact || filteredDates.length === 0) return [];
    const lastIdx = filteredDates.length - 1;
    const raw = plottedSeries
      .filter((s) => s.plotted.length > 0)
      .map((s) => {
        const endVal = s.plotted[lastIdx] ?? s.plotted[s.plotted.length - 1];
        const valueText =
          activeMode === 'equity'
            ? formatInrLakhsExact(endVal)
            : activeMode === 'excess'
              ? s.key === 'benchmark'
                ? '0.0 pt'
                : `${endVal > 0 ? '+' : ''}${endVal.toFixed(1)} pt`
              : formatSignedPct(endVal, 1);
        return {
          key: s.key,
          shortLabel: shortenSeriesLabel(s.key, s.label),
          valueText,
          color: s.color,
          targetY: yFor(endVal),
        };
      });
    return spaceEndLabels(raw, 20, padTop + 8, padTop + innerH - 6);
  }, [isCompact, filteredDates.length, plottedSeries, activeMode, innerH, padTop, minVal, maxVal]);

  const keyMoments = useMemo(
    () =>
      showStoryNotes && !isCompact
        ? detectKeyMoments(filteredDates, plottedSeries, activeMode)
        : [],
    [showStoryNotes, isCompact, filteredDates, plottedSeries, activeMode],
  );

  const activeIdx =
    hoverIdx !== null && hoverIdx < filteredDates.length
      ? hoverIdx
      : Math.max(0, filteredDates.length - 1);

  // Match area fill in excess mode to the exact strategy holding the peak lead
  const focusStrategy = useMemo(() => {
    const nonBench = plottedSeries.filter((s) => s.key !== 'benchmark' && s.plotted.length > 1);
    if (nonBench.length === 0) return plottedSeries[0] ?? null;
    if (activeMode === 'excess') {
      let best = nonBench[0];
      let bestMax = Math.max(...best.plotted);
      for (let i = 1; i < nonBench.length; i++) {
        const m = Math.max(...nonBench[i].plotted);
        if (m > bestMax) {
          best = nonBench[i];
          bestMax = m;
        }
      }
      return best;
    }
    return nonBench[0];
  }, [plottedSeries, activeMode]);

  const drawdownFillSeries = useMemo(() => {
    if (activeMode !== 'drawdown') return null;
    if (plottedSeries.length === 1) return plottedSeries[0];
    return plottedSeries.find((s) => s.key === 'benchmark') ?? plottedSeries[0] ?? null;
  }, [activeMode, plottedSeries]);

  const baselineValue = activeMode === 'equity' ? 1_000_000 : 0;
  const showBaseline =
    activeMode === 'pct' ||
    activeMode === 'excess' ||
    (activeMode === 'equity' && minVal <= baselineValue && maxVal >= baselineValue);

  const zeroY = Math.max(padTop, Math.min(padTop + innerH, yFor(0)));

  const toggleSeries = (key: string) => {
    setHiddenKeys((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      const remaining = filteredSeries.filter((s) => !next[s.key]).length;
      return remaining === 0 ? prev : next;
    });
  };

  const handlePointerScrub = (clientX: number, rect: DOMRect) => {
    if (filteredDates.length < 2 || rect.width <= 0) return;
    const relX = ((clientX - rect.left) / rect.width) * svgWidth;
    const norm = Math.max(0, Math.min(1, (relX - padLeft) / innerW));
    setHoverIdx(Math.round(norm * (filteredDates.length - 1)));
  };

  const formatYTick = (tick: number) => {
    if (activeMode === 'equity') return formatInrTickCompact(tick);
    if (activeMode === 'excess') {
      if (tick === 0) return '0';
      return `${tick > 0 ? '+' : ''}${tick.toFixed(0)} pt`;
    }
    if (tick === 0) return '0%';
    return `${tick > 0 ? '+' : ''}${Number.isInteger(tick) ? tick.toFixed(0) : tick.toFixed(1)}%`;
  };

  // Build plain-English day-by-day story text for the bottom inspector strip
  const dayStory = useMemo(() => {
    if (filteredDates.length === 0) return null;
    const dateStr = filteredDates[activeIdx] ?? '';
    const benchStart = benchSeries?.values[0] ?? 0;
    const benchNow = benchSeries?.values[activeIdx] ?? 0;
    const benchPct = benchStart > 0 ? ((benchNow - benchStart) / benchStart) * 100 : null;

    const visibleNonBench = visibleSeries.filter((s) => s.key !== 'benchmark');
    const leadStrat = visibleNonBench
      .map((s) => {
        const start = s.values[0] ?? 0;
        const now = s.values[activeIdx] ?? 0;
        const pct = start > 0 ? ((now - start) / start) * 100 : 0;
        const isCash = isSeriesFlatAt(s.values, activeIdx);
        return {
          name: shortenSeriesLabel(s.key, s.label),
          color: s.color,
          pct,
          now,
          start,
          isCash,
          oneLakhNow: start > 0 ? Math.round((now / start) * 100_000) : 100_000,
        };
      })
      .sort((a, b) => b.pct - a.pct)[0];

    const benchOneLakh =
      benchStart > 0 ? Math.round((benchNow / benchStart) * 100_000) : null;

    let sentence = '';
    if (hoverIdx === null && activeIdx === filteredDates.length - 1) {
      if (leadStrat && benchPct !== null) {
        const spread = leadStrat.pct - benchPct;
        sentence = `Window end: ${leadStrat.name} finished ${formatSignedPct(leadStrat.pct, 1)} vs Nifty 50 at ${formatSignedPct(benchPct, 1)} (${Math.abs(spread).toFixed(1)} pts ${spread >= 0 ? 'ahead' : 'behind'}).`;
      } else {
        sentence = 'Move cursor or drag across the chart to inspect any day in plain English.';
      }
    } else if (leadStrat && benchPct !== null) {
      const cashPhrase = leadStrat.isCash ? ' (holding cash)' : '';
      const spread = leadStrat.pct - benchPct;
      sentence = `Nifty 50 was ${formatSignedPct(benchPct, 1)} from start; ${leadStrat.name} sat at ${formatSignedPct(leadStrat.pct, 1)}${cashPhrase} — ${Math.abs(spread).toFixed(1)} pts ${spread >= 0 ? 'ahead' : 'behind'}.`;
    } else if (benchPct !== null) {
      sentence = `Nifty 50 stood at ${formatSignedPct(benchPct, 1)} relative to the start of this window.`;
    } else if (leadStrat) {
      sentence = `${leadStrat.name} stood at ${formatSignedPct(leadStrat.pct, 1)}${leadStrat.isCash ? ' (holding cash)' : ''} from window start.`;
    }

    return {
      dateStr,
      dayNumber: activeIdx + 1,
      totalDays: filteredDates.length,
      sentence,
      leadStrat,
      benchOneLakh,
    };
  }, [filteredDates, activeIdx, benchSeries, visibleSeries, hoverIdx]);

  const legendGridClass =
    filteredSeries.length >= 4
      ? 'grid-cols-2 lg:grid-cols-4'
      : filteredSeries.length === 3
        ? 'grid-cols-1 sm:grid-cols-3'
        : 'grid-cols-1 sm:grid-cols-2';

  const rangeStart = filteredDates[0] ?? '';
  const rangeEnd = filteredDates[filteredDates.length - 1] ?? '';

  return (
    <figure ref={containerRef} className="jk-card p-4 sm:p-5 space-y-3.5">
      {/* Header: Title + Plain-English Takeaway + Creative Mode Switcher */}
      <div className="flex flex-col gap-3 pb-3 border-b border-[var(--rule)]">
        <div
          className={`flex gap-3 ${
            isNarrowHeader ? 'flex-col' : 'flex-row items-start justify-between'
          }`}
        >
          <div className="min-w-0 max-w-2xl">
            <figcaption className="text-sm font-semibold text-[var(--ink)]">{title}</figcaption>
            <p
              data-testid="chart-takeaway"
              className="text-xs sm:text-[13px] text-[var(--ink-secondary)] mt-1 leading-snug"
            >
              {takeawaySentence}
            </p>
            {subtitle && (
              <p className="text-[11px] text-[var(--ink-muted)] mt-1 num">{subtitle}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start shrink-0">
            <div
              className="inline-flex items-center p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-lg"
              role="group"
              aria-label="Chart display mode"
            >
              {availableModes.map((opt) => {
                const active = activeMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.hint}
                    data-testid={`chart-mode-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => setChartMode(opt.id)}
                    className={`px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      active
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-[var(--sh-sm)] font-semibold'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="chart-story-toggle"
              aria-pressed={showStoryNotes}
              onClick={() => setShowStoryNotes((prev) => !prev)}
              title="Toggle cash-pause shading and key moment markers"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                showStoryNotes
                  ? 'bg-[var(--surface-warm)] border-[var(--surface-warm-border)] text-[var(--ink)]'
                  : 'bg-[var(--surface)] border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full shrink-0"
                style={{
                  backgroundColor: showStoryNotes ? 'var(--highlight)' : 'var(--rule-strong)',
                  border: '1px solid rgba(42,39,35,0.22)',
                }}
              />
              Story notes
            </button>
          </div>
        </div>

        {showInlineRangeBar && (
          <DateRangeUnderlineBar
            dateRange={dateRange}
            onDateRangeChange={onDateRangeChange}
            startIso={rangeStart}
            endIso={rangeEnd}
            pointCount={filteredDates.length}
          />
        )}
      </div>

      {/* Balanced Interactive Summary Cards (replaces awkward wrapping legend) */}
      <div
        className={`grid ${legendGridClass} gap-2`}
        role="group"
        aria-label="Toggle or compare chart series"
      >
        {filteredSeries.map((s) => {
          const isHidden = Boolean(hiddenKeys[s.key]);
          const plotted = allPlottedByKey.get(s.key) ?? [];
          const activeVal = plotted[activeIdx] ?? 0;
          const rawVal = s.values[activeIdx] ?? 0;
          const isBench = s.key === 'benchmark';
          const flatPct = flatFractionByKey.get(s.key) ?? 0;
          const isCashNow = !isBench && isSeriesFlatAt(s.values, activeIdx);

          const benchStart = benchSeries?.values[0] ?? 0;
          const benchNow = benchSeries?.values[activeIdx] ?? 0;
          const stratStart = s.values[0] ?? 0;
          const excessPts =
            !isBench && benchStart > 0 && stratStart > 0
              ? ((rawVal - stratStart) / stratStart - (benchNow - benchStart) / benchStart) * 100
              : null;

          let heroText = '';
          let heroTone = 'var(--ink)';
          if (activeMode === 'pct') {
            heroText = formatSignedPct(activeVal, 1);
            heroTone = activeVal > 0.05 ? 'var(--pos)' : activeVal < -0.05 ? 'var(--neg)' : 'var(--ink)';
          } else if (activeMode === 'equity') {
            heroText = formatInr(rawVal);
          } else if (activeMode === 'excess') {
            heroText = isBench ? 'Baseline' : formatCompactSignedPts(activeVal);
            heroTone = isBench
              ? 'var(--ink-muted)'
              : activeVal > 0.05
                ? 'var(--pos)'
                : activeVal < -0.05
                  ? 'var(--neg)'
                  : 'var(--ink)';
          } else {
            heroText = formatSignedPct(activeVal, 1);
            heroTone = activeVal < -0.5 ? 'var(--neg)' : 'var(--ink)';
          }

          let subText = '';
          const exactVal = formatInrLakhsExact(rawVal);
          if (isBench) {
            if (isCompact) {
              subText =
                activeMode === 'equity'
                  ? `Index · ${formatSignedPct(benchStart > 0 ? ((rawVal - benchStart) / benchStart) * 100 : 0, 1)}`
                  : `Index · ${exactVal}`;
            } else {
              subText =
                activeMode === 'equity'
                  ? `Index · ${formatSignedPct(benchStart > 0 ? ((rawVal - benchStart) / benchStart) * 100 : 0, 1)}`
                  : `Market index · ${exactVal}`;
            }
          } else if (hoverIdx !== null && isCashNow) {
            subText = isCompact ? `Cash · ${exactVal}` : `Holding cash · ${exactVal}`;
          } else if (activeMode === 'excess') {
            subText = isCompact
              ? `${exactVal} · cash ${Math.round(flatPct)}%`
              : `${exactVal} · in cash ${Math.round(flatPct)}%`;
          } else if (flatPct >= 30) {
            const stratPct =
              stratStart > 0 ? ((rawVal - stratStart) / stratStart) * 100 : 0;
            subText = isCompact
              ? activeMode === 'equity'
                ? `Cash ${Math.round(flatPct)}% · ${formatSignedPct(stratPct, 1)}`
                : `Cash ${Math.round(flatPct)}% · ${exactVal}`
              : `In cash ${Math.round(flatPct)}% · ${exactVal}`;
          } else if (excessPts !== null) {
            subText = isCompact
              ? formatCompactSignedPts(excessPts)
              : `${formatCompactSignedPts(excessPts)} vs Nifty`;
          } else {
            subText = exactVal;
          }

          return (
            <button
              key={s.key}
              type="button"
              title={`${s.label} — click to ${isHidden ? 'show' : 'hide'}`}
              aria-pressed={!isHidden}
              onClick={() => toggleSeries(s.key)}
              className={`text-left px-3 py-2 rounded-lg border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                isHidden
                  ? 'bg-transparent border-[var(--rule)] opacity-45 line-through'
                  : 'bg-[var(--bg)] border-[var(--rule)] hover:border-[var(--rule-strong)]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="inline-block w-3.5 h-0 shrink-0"
                  style={{
                    borderTop: `${s.dashed ? '2px dashed' : '2.5px solid'} ${s.color}`,
                  }}
                />
                <span className="text-[11px] font-medium text-[var(--ink-secondary)] truncate">
                  {isCompact ? shortenSeriesLabel(s.key, s.label) : s.label}
                </span>
              </div>
              <div
                className="num text-sm sm:text-[15px] font-semibold mt-0.5 whitespace-nowrap"
                style={{ color: isHidden ? 'var(--ink-muted)' : heroTone }}
              >
                {heroText}
              </div>
              <div className="text-[11px] text-[var(--ink-muted)] truncate num">{subText}</div>
            </button>
          );
        })}
      </div>

      {/* Responsive SVG Plot */}
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-auto block select-none touch-none"
          role="img"
          aria-label={title}
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => handlePointerScrub(e.clientX, e.currentTarget.getBoundingClientRect())}
          onTouchStart={(e) => {
            if (e.touches[0]) {
              handlePointerScrub(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
            }
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) {
              handlePointerScrub(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
            }
          }}
        >
          <defs>
            <pattern
              id={`cash-hatch-${uid}`}
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="8"
                stroke="var(--ink)"
                strokeOpacity="0.085"
                strokeWidth="2"
              />
            </pattern>

            <clipPath id={`above-zero-${uid}`}>
              <rect x={padLeft} y={padTop} width={innerW} height={Math.max(0, zeroY - padTop)} />
            </clipPath>
            <clipPath id={`below-zero-${uid}`}>
              <rect
                x={padLeft}
                y={zeroY}
                width={innerW}
                height={Math.max(0, padTop + innerH - zeroY)}
              />
            </clipPath>

            <linearGradient id={`dd-grad-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--neg)" stopOpacity="0.04" />
              <stop offset="100%" stopColor="var(--neg)" stopOpacity="0.22" />
            </linearGradient>
          </defs>

          {/* Subtle Cash-Pause Shaded Bands (explain flat horizontal stretches immediately) */}
          {showStoryNotes &&
            activeMode !== 'drawdown' &&
            flatCashSpans.map((span, idx) => {
              const x1 = xFor(span.startIdx);
              const x2 = xFor(span.endIdx);
              const bandW = Math.max(2, x2 - x1);
              const showBandLabel = !isCompact && bandW >= 78;
              const shortCashLabel =
                span.benchReturnPct !== null && Math.abs(span.benchReturnPct) >= 1.5
                  ? `Cash · ${span.benchReturnPct > 0 ? '+' : ''}${span.benchReturnPct.toFixed(1)}%`
                  : `Cash · ${span.days}d`;
              const displayBandLabel = bandW >= 128 ? span.label : shortCashLabel;
              return (
                <g key={`cash-${idx}`}>
                  <rect
                    x={x1}
                    y={padTop}
                    width={bandW}
                    height={innerH}
                    fill={`url(#cash-hatch-${uid})`}
                    rx={3}
                  />
                  <line
                    x1={x1}
                    y1={padTop}
                    x2={x1}
                    y2={padTop + innerH}
                    stroke="var(--rule)"
                    strokeWidth={1}
                    strokeDasharray="2 3"
                  />
                  <line
                    x1={x2}
                    y1={padTop}
                    x2={x2}
                    y2={padTop + innerH}
                    stroke="var(--rule)"
                    strokeWidth={1}
                    strokeDasharray="2 3"
                  />
                  {showBandLabel && (
                    <text
                      x={x1 + bandW / 2}
                      y={padTop - 10}
                      textAnchor="middle"
                      fill="var(--ink-muted)"
                      fontSize={10.5}
                      style={{ fontFamily: 'var(--font-sans)', fontWeight: 500 }}
                    >
                      {displayBandLabel}
                    </text>
                  )}
                </g>
              );
            })}

          {/* Horizontal gridlines & clean rounded Y ticks */}
          {yTicks.map((tick, idx) => {
            const y = yFor(tick);
            const isZero = Math.abs(tick) < 1e-6;
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + innerW}
                  y2={y}
                  stroke={isZero ? 'var(--rule-strong)' : 'var(--rule)'}
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--ink-muted)"
                  fontSize={isCompact ? 11 : 11.5}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {formatYTick(tick)}
                </text>
              </g>
            );
          })}

          {/* Reference baseline label (haloed & placed in open space) */}
          {showBaseline && (
            <g>
              <line
                x1={padLeft}
                y1={yFor(baselineValue)}
                x2={padLeft + innerW}
                y2={yFor(baselineValue)}
                stroke="var(--rule-strong)"
                strokeWidth={1.1}
                strokeDasharray="4 4"
              />
              {!isCompact && (
                <text
                  x={activeMode === 'excess' ? padLeft + innerW * 0.45 : padLeft + 8}
                  y={
                    activeMode === 'excess'
                      ? Math.min(padTop + innerH - 6, yFor(baselineValue) + 14)
                      : activeMode === 'pct'
                        ? yFor(baselineValue) + 13
                        : yFor(baselineValue) - 6
                  }
                  textAnchor={activeMode === 'excess' ? 'middle' : 'start'}
                  fill="var(--ink-muted)"
                  stroke="var(--surface)"
                  strokeWidth={4}
                  paintOrder="stroke"
                  fontSize={10.5}
                  style={{ fontFamily: 'var(--font-sans)', fontWeight: 500 }}
                >
                  {activeMode === 'equity'
                    ? '₹10L initial capital'
                    : activeMode === 'excess'
                      ? 'Even with Nifty (0 pts)'
                      : 'Window start (0%)'}
                </text>
              )}
            </g>
          )}

          {/* Excess Spread (vs Nifty): green area ahead of index, soft rose behind */}
          {activeMode === 'excess' && focusStrategy && focusStrategy.key !== 'benchmark' && (
            <g>
              <path
                d={buildSvgAreaPath(focusStrategy.plotted, xFor, yFor, zeroY)}
                fill="var(--pos)"
                fillOpacity={0.14}
                clipPath={`url(#above-zero-${uid})`}
              />
              <path
                d={buildSvgAreaPath(focusStrategy.plotted, xFor, yFor, zeroY)}
                fill="var(--neg)"
                fillOpacity={0.12}
                clipPath={`url(#below-zero-${uid})`}
              />
              {!isCompact && (
                <>
                  {zeroY - padTop > 28 && (
                    <text
                      x={padLeft + innerW - 6}
                      y={padTop + 14}
                      textAnchor="end"
                      fill="var(--pos)"
                      fillOpacity={0.85}
                      fontSize={10.5}
                      style={{ fontFamily: 'var(--font-sans)', fontWeight: 600 }}
                    >
                      Ahead of Nifty ↑
                    </text>
                  )}
                  {padTop + innerH - zeroY > 28 && (
                    <text
                      x={padLeft + innerW - 6}
                      y={padTop + innerH - 7}
                      textAnchor="end"
                      fill="var(--neg)"
                      fillOpacity={0.85}
                      fontSize={10.5}
                      style={{ fontFamily: 'var(--font-sans)', fontWeight: 600 }}
                    >
                      Behind Nifty ↓
                    </text>
                  )}
                </>
              )}
            </g>
          )}

          {/* Drawdown underwater soft fill */}
          {activeMode === 'drawdown' && drawdownFillSeries && (
            <path
              d={buildSvgAreaPath(drawdownFillSeries.plotted, xFor, yFor, yFor(0))}
              fill={`url(#dd-grad-${uid})`}
            />
          )}

          {/* Series paths */}
          {plottedSeries.map((s) => (
            <path
              key={s.key}
              d={buildSvgLinePath(s.plotted, xFor, yFor)}
              fill="none"
              stroke={s.color}
              strokeWidth={s.dashed ? 1.85 : 2.35}
              strokeDasharray={s.dashed ? '5 4' : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}

          {/* Key moment callout pins (edge-smart placement so dots/labels never clip gridlines) */}
          {keyMoments.map((pin) => {
            const px = xFor(pin.idx);
            const py = yFor(pin.value);
            const isTrough = pin.kind === 'trough';
            const nearBottom = isTrough && py > padTop + innerH - 22;
            const labelX = nearBottom ? px - 10 : px;
            const labelY = nearBottom
              ? py + 2
              : isTrough
                ? Math.min(padTop + innerH - 8, py + 18)
                : Math.max(padTop + 13, py - 11);
            const anchor = nearBottom
              ? 'end'
              : px < padLeft + 90
                ? 'start'
                : px > padLeft + innerW - 90
                  ? 'end'
                  : 'middle';
            return (
              <g key={pin.id}>
                <circle
                  cx={px}
                  cy={py}
                  r={4.5}
                  fill="var(--surface)"
                  stroke={pin.color}
                  strokeWidth={2}
                />
                <text
                  x={labelX}
                  y={labelY}
                  textAnchor={anchor}
                  fill="var(--ink)"
                  stroke="var(--surface)"
                  strokeWidth={4.5}
                  paintOrder="stroke"
                  fontSize={10.5}
                  style={{ fontFamily: 'var(--font-sans)', fontWeight: 600 }}
                >
                  {pin.label}
                </text>
              </g>
            );
          })}

          {/* Direct right-gutter end-of-line labels with collision avoidance */}
          {!isCompact &&
            endLabels.map((lbl) => {
              const lineEndX = xFor(filteredDates.length - 1);
              return (
                <g key={lbl.key}>
                  <line
                    x1={lineEndX + 3}
                    y1={lbl.targetY}
                    x2={lineEndX + 12}
                    y2={lbl.y}
                    stroke={lbl.color}
                    strokeOpacity={0.45}
                    strokeWidth={1}
                  />
                  <circle cx={lineEndX} cy={lbl.targetY} r={3} fill={lbl.color} />
                  <text
                    x={lineEndX + 16}
                    y={lbl.y + 4}
                    fontSize={11}
                    style={{ fontFamily: 'var(--font-sans)' }}
                  >
                    <tspan fill="var(--ink-secondary)" fontWeight={500}>
                      {lbl.shortLabel}{' '}
                    </tspan>
                    <tspan
                      fill="var(--ink)"
                      fontWeight={600}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {lbl.valueText}
                    </tspan>
                  </text>
                </g>
              );
            })}

          {/* Point markers for very short windows */}
          {filteredDates.length <= 6 &&
            plottedSeries.map((s) =>
              s.plotted.map((v, i) => (
                <circle
                  key={`${s.key}-pt-${i}`}
                  cx={xFor(i)}
                  cy={yFor(v)}
                  r={3.5}
                  fill={s.color}
                  stroke="var(--surface)"
                  strokeWidth={1.5}
                />
              )),
            )}

          {/* Hover vertical crosshair */}
          {hoverIdx !== null && hoverIdx < filteredDates.length && (
            <g>
              <line
                x1={xFor(hoverIdx)}
                y1={padTop}
                x2={xFor(hoverIdx)}
                y2={padTop + innerH}
                stroke="var(--ink-muted)"
                strokeWidth={1.1}
                strokeDasharray="2 3"
              />
              {plottedSeries.map((s) => (
                <circle
                  key={s.key}
                  cx={xFor(hoverIdx)}
                  cy={yFor(s.plotted[hoverIdx] ?? 0)}
                  r={4.2}
                  fill={s.color}
                  stroke="var(--surface)"
                  strokeWidth={2}
                />
              ))}
            </g>
          )}

          {/* X-axis dates */}
          {xTickIndices.map((idx, pos) => (
            <text
              key={`${idx}-${pos}`}
              x={xFor(idx)}
              y={svgHeight - 10}
              textAnchor={
                pos === 0 ? 'start' : pos === xTickIndices.length - 1 ? 'end' : 'middle'
              }
              fill="var(--ink-muted)"
              fontSize={11}
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {formatAxisDateLabel(filteredDates[idx] ?? '', dateRange)}
            </text>
          ))}
        </svg>
      </div>

      {/* Plain-English Interactive Story Readout Strip (stable height, zero clipping) */}
      {dayStory && (
        <div
          data-testid="chart-story-strip"
          className="rounded-lg bg-[var(--bg)] border border-[var(--rule)] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
        >
          <div className="min-w-0 leading-snug text-[var(--ink-secondary)]">
            <span className="num font-semibold text-[var(--ink)] mr-2 whitespace-nowrap">
              {dayStory.dateStr}
            </span>
            <span>{dayStory.sentence}</span>
          </div>

          {(dayStory.leadStrat || dayStory.benchOneLakh !== null) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 shrink-0 num text-[11px] text-[var(--ink-muted)] whitespace-nowrap">
              <span className="font-sans font-medium text-[var(--ink-muted)]">If ₹1L put in:</span>
              {dayStory.leadStrat && (
                <span className="font-semibold text-[var(--ink)]">
                  {dayStory.leadStrat.name} {formatInr(dayStory.leadStrat.oneLakhNow)}
                </span>
              )}
              {dayStory.benchOneLakh !== null && (
                <span>Nifty {formatInr(dayStory.benchOneLakh)}</span>
              )}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
