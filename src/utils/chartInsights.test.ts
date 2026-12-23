import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPlainEnglishTakeaway,
  computeExcessVsBenchmark,
  computeNiceTicks,
  computeSeriesFlatFraction,
  detectFlatCashSpans,
  detectKeyMoments,
  formatInrLakhsExact,
  formatInrTickCompact,
  rebaseSeriesToPct,
  spaceEndLabels,
} from './chartInsights.ts';

test('rebaseSeriesToPct normalizes window start to 0%', () => {
  const res = rebaseSeriesToPct([1000, 1050, 950]);
  assert.equal(res.length, 3);
  assert.equal(res[0], 0);
  assert.ok(Math.abs(res[1] - 5) < 1e-6);
  assert.ok(Math.abs(res[2] - -5) < 1e-6);
});

test('computeExcessVsBenchmark returns strategy minus benchmark pct points', () => {
  const strat = [100, 100, 102]; // 0%, 0%, +2%
  const bench = [100, 90, 95]; // 0%, -10%, -5%
  const spread = computeExcessVsBenchmark(strat, bench);
  assert.deepEqual(
    spread.map((v) => Number(v.toFixed(2))),
    [0, 10, 7],
  );
});

test('computeNiceTicks rounds odd Rupee equity ranges to clean Lakh increments', () => {
  const { min, max, ticks } = computeNiceTicks(901_000, 1_096_000, 4);
  assert.ok(min <= 901_000);
  assert.ok(max >= 1_096_000);
  assert.ok(ticks.length >= 4 && ticks.length <= 7);
  // Step should be clean 50,000 (0.5L)
  const step = ticks[1] - ticks[0];
  assert.equal(step, 50_000);
  assert.equal(formatInrTickCompact(900_000), '₹9L');
  assert.equal(formatInrTickCompact(950_000), '₹9.5L');
  assert.equal(formatInrTickCompact(1_000_000), '₹10L');
  assert.equal(formatInrLakhsExact(1_000_297), '₹10.00L');
  assert.equal(formatInrLakhsExact(996_938), '₹9.97L');
});

test('computeNiceTicks pins drawdown top tick at 0', () => {
  const { max, ticks } = computeNiceTicks(-15.77, 0, 4, { pinTopZero: true, minSpan: 2 });
  assert.equal(max, 0);
  assert.equal(ticks[ticks.length - 1], 0);
});

test('detectFlatCashSpans finds multi-day flat pauses across strategies and measures Nifty move', () => {
  const benchVals = [100, 100, 99, 98, 97, 96, 95, 94, 93, 92, 91, 90, 92, 94, 96];
  const flatStrat = [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 102, 104, 106];
  const spans = detectFlatCashSpans(
    [
      { key: 'benchmark', label: 'Nifty', color: '#666', values: benchVals },
      { key: 'relative_strength_long_short', label: 'LS', color: '#00f', values: flatStrat },
    ],
    8,
  );
  assert.equal(spans.length, 1);
  assert.equal(spans[0].startIdx, 0);
  assert.equal(spans[0].endIdx, 11);
  assert.ok(spans[0].benchReturnPct !== null && spans[0].benchReturnPct < -9);
  assert.match(spans[0].label, /In cash · Nifty -10\.0%/);
});

test('computeSeriesFlatFraction reports percentage of flat days accurately', () => {
  assert.equal(computeSeriesFlatFraction([100, 100, 100, 102, 104]), 50);
  assert.equal(computeSeriesFlatFraction([100]), 0);
});

test('spaceEndLabels prevents vertical overlap and stays inside bounds', () => {
  const spaced = spaceEndLabels(
    [
      { key: 'a', shortLabel: 'A', valueText: '0%', color: '#111', targetY: 100 },
      { key: 'b', shortLabel: 'B', valueText: '0%', color: '#222', targetY: 101 },
      { key: 'c', shortLabel: 'C', valueText: '0%', color: '#333', targetY: 102 },
    ],
    18,
    20,
    120,
  );
  assert.equal(spaced.length, 3);
  assert.ok(spaced[1].y - spaced[0].y >= 18);
  assert.ok(spaced[2].y - spaced[1].y >= 18);
  assert.ok(spaced[2].y <= 120);
});

test('detectKeyMoments highlights benchmark low and peak lead in excess mode', () => {
  const dates = Array.from({ length: 20 }, (_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`);
  const benchPlotted = Array.from({ length: 20 }, (_, i) => (i === 10 ? -12 : i === 5 ? 4 : 0));
  const stratPlotted = Array.from({ length: 20 }, (_, i) => (i === 10 ? 12 : 0));
  const pins = detectKeyMoments(
    dates,
    [
      { key: 'benchmark', label: 'Nifty', color: '#666', plotted: benchPlotted, values: [] },
      { key: 'prob_topk_momentum', label: 'Top-K', color: '#0a0', plotted: stratPlotted, values: [] },
    ],
    'pct',
  );
  assert.ok(pins.some((p) => p.id === 'bench-low' && p.idx === 10));

  const excessPins = detectKeyMoments(
    dates,
    [{ key: 'prob_topk_momentum', label: 'Top-K', color: '#0a0', plotted: stratPlotted, values: [] }],
    'excess',
  );
  assert.ok(excessPins.some((p) => p.id === 'peak-lead' && p.idx === 10));
});

test('buildPlainEnglishTakeaway produces readable mode-specific sentence', () => {
  const series = [
    { key: 'benchmark', label: 'Nifty', color: '#666', values: [100, 90, 95] },
    { key: 'relative_strength_long_short', label: 'LS', color: '#00f', values: [100, 100, 100] },
  ];
  const pctLine = buildPlainEnglishTakeaway(series, [], 'pct', -10);
  assert.match(pctLine, /Nifty 50 moved -5\.0%/);
  assert.match(pctLine, /Long-Short finished 0\.0%/);

  const excessLine = buildPlainEnglishTakeaway(series, [], 'excess', -10);
  assert.match(excessLine, /5\.0 pts ahead of/);
});
