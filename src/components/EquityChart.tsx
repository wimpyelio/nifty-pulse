import { useEffect, useMemo, useState } from 'react';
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
  const [chartMode, setChartMode] = useState<'equity' | 'drawdown'>('equity');
  const [hiddenKeys, setHiddenKeys] = useState<Record<string, boolean>>({});
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoverIdx(null);
  }, [dateRange, dates.length]);

  const filtered = useMemo(
    () => filterTimeSeriesByRange(dates, series, dateRange),
    [dates, series, dateRange],
  );

  const filteredDates = filtered.dates;
  const filteredSeries = filtered.series;

  const visibleSeries = useMemo(
    () => filteredSeries.filter((s) => !hiddenKeys[s.key]),
    [filteredSeries, hiddenKeys],
  );

  const plottedSeries = useMemo(() => {
    return visibleSeries.map((s) => ({
      ...s,
      plotted: chartMode === 'equity' ? s.values : computeDrawdownSeries(s.values),
    }));
  }, [visibleSeries, chartMode]);

  const { minVal, maxVal, yTicks } = useMemo(() => {
    const allVals = plottedSeries.flatMap((s) => s.plotted);
    if (allVals.length === 0) {
      return { minVal: 0, maxVal: 1, yTicks: [0, 0.5, 1] };
    }
    let min = Math.min(...allVals);
    let max = Math.max(...allVals);
    if (chartMode === 'drawdown') {
      max = 0;
      min = Math.min(min, -2);
    }
    const pad = (max - min) * 0.08 || (chartMode === 'equity' ? 5000 : 1);
    const lo = chartMode === 'drawdown' ? min - pad * 0.5 : min - pad;
    const hi = chartMode === 'drawdown' ? 0 : max + pad;
    const steps = 4;
    const ticks = Array.from({ length: steps + 1 }, (_, i) => lo + ((hi - lo) * i) / steps);
    return { minVal: lo, maxVal: hi, yTicks: ticks };
  }, [plottedSeries, chartMode]);

  const width = 920;
  const padLeft = 74;
  const padRight = 24;
  const padTop = 18;
  const padBottom = 34;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const n = Math.max(filteredDates.length, 2);
  const xFor = (i: number) => padLeft + (i / (n - 1)) * innerW;
  const yFor = (v: number) =>
    padTop + innerH - ((v - minVal) / (maxVal - minVal || 1)) * innerH;

  const xTickIndices = useMemo(() => {
    if (filteredDates.length <= 5) return filteredDates.map((_, i) => i);
    const count = 5;
    return Array.from({ length: count }, (_, i) =>
      Math.round((i / (count - 1)) * (filteredDates.length - 1)),
    );
  }, [filteredDates]);

  const activeIdx =
    hoverIdx !== null && hoverIdx < filteredDates.length
      ? hoverIdx
      : Math.max(0, filteredDates.length - 1);

  const toggleSeries = (key: string) => {
    setHiddenKeys((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      const remaining = filteredSeries.filter((s) => !next[s.key]).length;
      return remaining === 0 ? prev : next;
    });
  };

  const rangeStart = filteredDates[0] ?? '';
  const rangeEnd = filteredDates[filteredDates.length - 1] ?? '';

  return (
    <figure className="border border-[var(--rule)] bg-[var(--surface)] rounded-md p-4 sm:p-5">
      <div className="flex flex-col gap-3 pb-3.5 border-b border-[var(--rule)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <figcaption className="text-sm font-semibold text-[var(--ink)]">{title}</figcaption>
            {subtitle && <p className="text-xs text-[var(--ink-muted)] mt-0.5">{subtitle}</p>}
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto">
            <span className="num text-xs text-[var(--ink-muted)] whitespace-nowrap">
              {filteredDates[activeIdx] ?? ''}
            </span>
            <div
              className="inline-flex items-center p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm"
              role="group"
              aria-label="Chart display mode"
            >
              <button
                type="button"
                onClick={() => setChartMode('equity')}
                className={`px-2.5 py-1 text-xs font-medium rounded-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  chartMode === 'equity'
                    ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--rule-strong)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                }`}
              >
                Equity (₹)
              </button>
              <button
                type="button"
                onClick={() => setChartMode('drawdown')}
                className={`px-2.5 py-1 text-xs font-medium rounded-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  chartMode === 'drawdown'
                    ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--rule-strong)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                }`}
              >
                Drawdown (%)
              </button>
            </div>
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

      {/* Interactive Legend Strip */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3 text-xs">
        {filteredSeries.map((s) => {
          const isHidden = Boolean(hiddenKeys[s.key]);
          const plotted =
            chartMode === 'equity' ? s.values : computeDrawdownSeries(s.values);
          const val = plotted[activeIdx] ?? 0;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => toggleSeries(s.key)}
              className={`inline-flex items-center gap-2 transition-opacity whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-xs ${
                isHidden ? 'opacity-35 line-through' : 'opacity-100'
              }`}
            >
              <span
                className="inline-block w-4 h-0 shrink-0"
                style={{
                  borderTop: `${s.dashed ? '2px dashed' : '2.5px solid'} ${s.color}`,
                }}
              />
              <span className="text-[var(--ink-secondary)] font-medium">{s.label}</span>
              {!isHidden && (
                <span className="num text-[var(--ink)] font-semibold">
                  {chartMode === 'equity' ? formatInr(val) : formatSignedPct(val, 2)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Responsive SVG Plot */}
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label={title}
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            if (filteredDates.length < 2) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * width;
            const norm = Math.max(0, Math.min(1, (relX - padLeft) / innerW));
            setHoverIdx(Math.round(norm * (filteredDates.length - 1)));
          }}
        >
          {/* Horizontal gridlines & Y ticks */}
          {yTicks.map((tick, idx) => {
            const y = yFor(tick);
            const label =
              chartMode === 'equity'
                ? `₹${(tick / 100_000).toFixed(2)}L`
                : `${tick.toFixed(1)}%`;
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="var(--rule)"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--ink-muted)"
                  fontSize={11}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* Baseline ₹10L reference line */}
          {chartMode === 'equity' && minVal < 1_000_000 && maxVal > 1_000_000 && (
            <line
              x1={padLeft}
              y1={yFor(1_000_000)}
              x2={width - padRight}
              y2={yFor(1_000_000)}
              stroke="var(--rule-strong)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          )}

          {/* Series paths */}
          {plottedSeries.map((s) => {
            const dPath = s.plotted
              .map((v, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`)
              .join(' ');
            return (
              <path
                key={s.key}
                d={dPath}
                fill="none"
                stroke={s.color}
                strokeWidth={s.dashed ? 1.75 : 2.15}
                strokeDasharray={s.dashed ? '5 4' : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            );
          })}

          {/* Point markers for short windows */}
          {filteredDates.length <= 6 &&
            plottedSeries.map((s) =>
              s.plotted.map((v, i) => (
                <circle
                  key={`${s.key}-pt-${i}`}
                  cx={xFor(i)}
                  cy={yFor(v)}
                  r={3.25}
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
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              {plottedSeries.map((s) => (
                <circle
                  key={s.key}
                  cx={xFor(hoverIdx)}
                  cy={yFor(s.plotted[hoverIdx] ?? 0)}
                  r={3.5}
                  fill={s.color}
                  stroke="var(--surface)"
                  strokeWidth={1.5}
                />
              ))}
            </g>
          )}

          {/* X-axis dates */}
          {xTickIndices.map((idx, pos) => (
            <text
              key={`${idx}-${pos}`}
              x={xFor(idx)}
              y={height - 10}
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
    </figure>
  );
}
