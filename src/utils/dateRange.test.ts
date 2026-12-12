import assert from 'node:assert/strict';
import test from 'node:test';
import { filterTimeSeriesByRange, formatAxisDateLabel } from './dateRange.ts';

function buildDailyDates(startIso: string, count: number): string[] {
  const [y, m, d] = startIso.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(base.getTime());
    dt.setUTCDate(base.getUTCDate() + i);
    out.push(dt.toISOString().slice(0, 10));
  }
  return out;
}

test('Last 3 days filters daily series cleanly and preserves alignment', () => {
  const dates = buildDailyDates('2026-11-25', 10); // ends 2026-12-04
  const series = [{ key: 's1', values: dates.map((_, i) => 1_000_000 + i * 1000) }];

  const res = filterTimeSeriesByRange(dates, series, '3d');
  assert.equal(res.dates[res.dates.length - 1], '2026-12-04');
  assert.equal(res.dates[0], '2026-12-01');
  assert.equal(res.dates.length, 4);
  assert.equal(res.series[0].values.length, res.dates.length);
  assert.equal(res.series[0].values[0], 1_006_000);
});

test('Last 3 days falls back to latest 3 entries on weekly-spaced rebalance series', () => {
  const weeklyDates = ['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04'];
  const series = [{ key: 'strat', values: [100, 101, 102, 103, 104] }];

  const res = filterTimeSeriesByRange(weeklyDates, series, '3d');
  assert.equal(res.appliedFallbackEntries, true);
  assert.deepEqual(res.dates, ['2026-11-20', '2026-11-27', '2026-12-04']);
  assert.deepEqual(res.series[0].values, [102, 103, 104]);
});

test('Last 3 months, 6 months, and 1 year filter monotonically wider windows', () => {
  const dates = buildDailyDates('2025-01-01', 700); // spans ~23 months
  const series = [{ key: 'eq', values: dates.map((_, i) => i) }];

  const r3d = filterTimeSeriesByRange(dates, series, '3d');
  const r3m = filterTimeSeriesByRange(dates, series, '3m');
  const r6m = filterTimeSeriesByRange(dates, series, '6m');
  const r1y = filterTimeSeriesByRange(dates, series, '1y');

  assert.ok(r3d.dates.length < r3m.dates.length);
  assert.ok(r3m.dates.length < r6m.dates.length);
  assert.ok(r6m.dates.length < r1y.dates.length);
  assert.ok(r1y.dates.length >= 365 && r1y.dates.length <= 367);
});

test('formatAxisDateLabel adapts granularity for short vs long windows', () => {
  assert.equal(formatAxisDateLabel('2026-12-04', '3d'), '12-04');
  assert.equal(formatAxisDateLabel('2026-12-04', '3m'), '12-04');
  assert.equal(formatAxisDateLabel('2026-12-04', '6m'), '2026-12');
  assert.equal(formatAxisDateLabel('2026-12-04', '1y'), '2026-12');
});
