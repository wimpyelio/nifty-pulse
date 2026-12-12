import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDrawdownSeries, simulateCustomStrategy, formatInr, formatSignedPct } from './simulator';
import type { SimulatorPayload } from '../types/nifty';

const samplePayload: SimulatorPayload = {
  holding_period_days: 5,
  initial_capital_inr: 1_000_000,
  rebalance_periods: [
    {
      d: '2025-01-01',
      ed: '2025-01-08',
      vz: 0.4,
      bm: 0.01,
      c: [
        { t: 'TCS', s: 'IT', p: 0.62, r: 0.04, m: -0.01, v: 0.2 },
        { t: 'INFY', s: 'IT', p: 0.60, r: -0.06, m: -0.07, v: 0.2 },
        { t: 'SBIN', s: 'Financials', p: 0.35, r: -0.03, m: -0.04, v: 0.25 },
      ],
    },
    {
      d: '2025-01-08',
      ed: '2025-01-15',
      vz: 2.1, // High-VIX stress regime (> 1.5)
      bm: -0.02,
      c: [
        { t: 'TCS', s: 'IT', p: 0.64, r: 0.02, m: -0.005, v: 0.2 },
        { t: 'HDFCBANK', s: 'Financials', p: 0.59, r: 0.02, m: -0.01, v: 0.2 },
      ],
    },
  ],
};

test('computeDrawdownSeries accurately measures peak-to-trough decline', () => {
  const dd = computeDrawdownSeries([100, 110, 99, 120, 108]);
  assert.equal(dd[0], 0);
  assert.equal(dd[1], 0);
  assert.ok(Math.abs(dd[2] - (-10)) < 1e-9);
  assert.equal(dd[3], 0);
  assert.ok(Math.abs(dd[4] - (-10)) < 1e-9);
});

test('zero-trade threshold keeps capital untouched at ₹1,000,000', () => {
  const res = simulateCustomStrategy(samplePayload, {
    mode: 'prob_topk',
    threshold: 0.90,
    maxPositions: 10,
    costBpsPerSide: 15,
    stopLossPct: null,
    useVixFilter: false,
    minBreadth: 1,
  });
  assert.equal(res.finalEquityInr, 1_000_000);
  assert.equal(res.totalTrades, 0);
  assert.equal(res.maxDrawdownPct, 0);
});

test('stop-loss caps intraday loser at configured -4% instead of -6%', () => {
  const withoutStop = simulateCustomStrategy(samplePayload, {
    mode: 'prob_topk',
    threshold: 0.58,
    maxPositions: 2,
    costBpsPerSide: 0,
    stopLossPct: null,
    useVixFilter: false,
    minBreadth: 1,
  });
  const withStop = simulateCustomStrategy(samplePayload, {
    mode: 'prob_topk',
    threshold: 0.58,
    maxPositions: 2,
    costBpsPerSide: 0,
    stopLossPct: -0.04,
    useVixFilter: false,
    minBreadth: 1,
  });
  assert.ok(withStop.finalEquityInr > withoutStop.finalEquityInr);
  assert.ok(withStop.recentTrades.some((t) => t.stoppedOut));
});

test('India VIX filter scales down gross exposure in high-VIX periods', () => {
  const noVix = simulateCustomStrategy(samplePayload, {
    mode: 'prob_topk',
    threshold: 0.58,
    maxPositions: 2,
    costBpsPerSide: 0,
    stopLossPct: null,
    useVixFilter: false,
    minBreadth: 1,
  });
  const withVix = simulateCustomStrategy(samplePayload, {
    mode: 'prob_topk',
    threshold: 0.58,
    maxPositions: 2,
    costBpsPerSide: 0,
    stopLossPct: null,
    useVixFilter: true,
    minBreadth: 1,
  });
  // Period 2 had positive +2% return under VIX z=2.1, so 0.5x scaling reduces Period 2 P&L by half
  assert.ok(withVix.finalEquityInr < noVix.finalEquityInr);
});

test('transaction costs reduce net equity on identical trades', () => {
  const zeroCost = simulateCustomStrategy(samplePayload, {
    mode: 'long_short',
    threshold: 0.58,
    maxPositions: 4,
    costBpsPerSide: 0,
    stopLossPct: null,
    useVixFilter: false,
    minBreadth: 1,
  });
  const realisticCost = simulateCustomStrategy(samplePayload, {
    mode: 'long_short',
    threshold: 0.58,
    maxPositions: 4,
    costBpsPerSide: 15,
    stopLossPct: null,
    useVixFilter: false,
    minBreadth: 1,
  });
  assert.ok(realisticCost.finalEquityInr < zeroCost.finalEquityInr);
  assert.equal(formatInr(1_000_000), '₹10,00,000');
  assert.equal(formatSignedPct(2.36), '+2.36%');
});
