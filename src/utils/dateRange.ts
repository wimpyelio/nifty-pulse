export type DateRangeOption = '3d' | '3m' | '6m' | '1y';

export interface DateRangeDef {
  id: DateRangeOption;
  label: string;
  shortLabel: string;
}

export const DATE_RANGE_OPTIONS: ReadonlyArray<DateRangeDef> = [
  { id: '3d', label: 'Last 3 days', shortLabel: '3D' },
  { id: '3m', label: 'Last 3 months', shortLabel: '3M' },
  { id: '6m', label: 'Last 6 months', shortLabel: '6M' },
  { id: '1y', label: 'Last 1 year', shortLabel: '1Y' },
];

function parseIsoUtc(isoDate: string): Date {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1));
}

function subtractCalendarRange(anchor: Date, range: DateRangeOption): Date {
  const d = new Date(anchor.getTime());
  if (range === '3d') {
    d.setUTCDate(d.getUTCDate() - 3);
  } else if (range === '3m') {
    d.setUTCMonth(d.getUTCMonth() - 3);
  } else if (range === '6m') {
    d.setUTCMonth(d.getUTCMonth() - 6);
  } else {
    d.setUTCFullYear(d.getUTCFullYear() - 1);
  }
  return d;
}

export interface FilteredSeriesResult<T extends { values: number[] }> {
  dates: string[];
  series: T[];
  startIndex: number;
  endIndex: number;
  appliedFallbackEntries: boolean;
}

/**
 * Filters aligned ISO date arrays and chart series to the user-selected range.
 * - Anchors on the latest date present in the series (so historical datasets filter accurately).
 * - For '3d', enforces at least 3 trailing entries when calendar spacing is coarser (e.g., weekly
 *   rebalance points or weekend gaps) so charts never collapse to a single point.
 * - For monthly/yearly windows, uses exact UTC calendar subtraction with a minimum 2-point guard.
 */
export function filterTimeSeriesByRange<T extends { values: number[] }>(
  dates: string[],
  series: T[],
  range: DateRangeOption,
): FilteredSeriesResult<T> {
  const total = dates.length;
  if (total === 0) {
    return {
      dates: [],
      series: series.map((s) => ({ ...s, values: [] })),
      startIndex: 0,
      endIndex: 0,
      appliedFallbackEntries: false,
    };
  }

  const latestDate = parseIsoUtc(dates[total - 1]);
  const cutoff = subtractCalendarRange(latestDate, range).getTime();

  let startIndex = dates.findIndex((d) => parseIsoUtc(d).getTime() >= cutoff);
  if (startIndex === -1) {
    startIndex = Math.max(0, total - 1);
  }

  let appliedFallbackEntries = false;
  const minPoints = range === '3d' ? Math.min(3, total) : Math.min(2, total);
  if (total - startIndex < minPoints) {
    startIndex = Math.max(0, total - minPoints);
    appliedFallbackEntries = true;
  }

  const slicedDates = dates.slice(startIndex);
  const slicedSeries = series.map((s) => ({
    ...s,
    values: s.values.slice(startIndex),
  }));

  return {
    dates: slicedDates,
    series: slicedSeries,
    startIndex,
    endIndex: total - 1,
    appliedFallbackEntries,
  };
}

/**
 * Formats X-axis tick labels based on the active range so short windows show exact dates
 * instead of repeated YYYY-MM month headers.
 */
export function formatAxisDateLabel(isoDate: string, range: DateRangeOption): string {
  if (!isoDate) return '';
  if (range === '3d' || range === '3m') {
    return isoDate.slice(5, 10); // MM-DD
  }
  return isoDate.slice(0, 7); // YYYY-MM
}
