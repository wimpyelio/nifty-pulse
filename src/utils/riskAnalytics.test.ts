import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCostThresholdGrid,
  computeMaxDrawdownDuration,
  computeMonthlyReturnsCalendar,
  computePairwiseCorrelationMatrix,
  computePearsonCorrelation,
  computeTailRiskMetrics,
} from './riskAnalytics.ts';
import type { SimulatorPayload } from '../types/nifty';

test('computePearsonCorrelation returns +1 for identical, -1 for opposite series', () => {
  const a = [0.01, -0.02, 0.03, -0.01, 0.02];
  const b = a.map((x) => -x);
  assert.ok(Math.abs(computePearsonCorrelation(a, a) - 1) < 1e-9);
  assert.ok(Math.abs(computePearsonCorrelation(a, b) + 1) < 1e-9);
});

test('computeMaxDrawdownDuration counts longest consecutive underwater days', () => {
  const equity = [100, 105, 102, 101, 104, 106, 105, 107];
  // Underwater after 105: 102(1), 101(2), 104(3) -> recovers at 106 -> 105(1) -> recovers at 107
  assert.equal(computeMaxDrawdownDuration(equity), 3);
});

test('computeTailRiskMetrics calculates VaR, CVaR, beta, and risk tier consistently', () => {
  const bench = [100, 102, 98, 101, 95, 99, 103, 97, 102, 104];
  const strat = [100, 100.5, 99.5, 100.2, 99.0, 99.8, 100.6, 100.1, 100.8, 101.2];
  const metrics = computeTailRiskMetrics('s1', 'Strat', strat, bench);
  assert.ok(metrics.cvar95Pct <= metrics.var95Pct);
  assert.ok(metrics.betaVsBenchmark > 0 && metrics.betaVsBenchmark < 1);
  assert.equal(metrics.maxDdDurationDays, 4);
});

test('computePairwiseCorrelationMatrix is symmetric with unit diagonal', () => {
  const res = computePairwiseCorrelationMatrix([
    { key: 'a', label: 'A', values: [100, 102, 101, 104, 103] },
    { key: 'b', label: 'B', values: [100, 99, 100, 98, 101] },
  ]);
  assert.equal(res.matrix[0][0], 1);
  assert.equal(res.matrix[1][1], 1);
  assert.ok(Math.abs(res.matrix[0][1] - res.matrix[1][0]) < 1e-12);
});

test('computeMonthlyReturnsCalendar computes exact monthly & YTD returns', () => {
  const dates = ['2025-01-10', '2025-01-31', '2025-02-28'];
  const equity = [100, 110, 121];
  const bench = [100, 105, 105];
  const rows = computeMonthlyReturnsCalendar(dates, equity, bench);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].year, 2025);
  assert.ok(Math.abs((rows[0].months[0].returnPct ?? 0) - 10) < 1e-6);
  assert.ok(Math.abs((rows[0].months[1].returnPct ?? 0) - 10) < 1e-6);
  assert.ok(Math.abs(rows[0].ytdPct - 21) < 1e-6);
  assert.ok(Math.abs(rows[0].ytdExcessPct - 16) < 1e-6);
});

test('computeCostThresholdGrid shows lower CAGR as transaction costs rise', () => {
  const payload: SimulatorPayload = {
    holding_period_days: 5,
    initial_capital_inr: 1_000_000,
    rebalance_periods: [
      {
        d: '2025-01-01',
        ed: '2025-01-08',
        vz: 0.4,
        bm: 0.01,
        c: [
          { t: 'TCS', s: 'IT', p: 0.61, r: 0.03, m: -0.01, v: 0.18 },
          { t: 'INFY', s: 'IT', p: 0.59, r: 0.02, m: -0.01, v: 0.2 },
          { t: 'WIPRO', s: 'IT', p: 0.56, r: 0.01, m: -0.01, v: 0.22 },
        ],
      },
    ],
  };

  const grid = computeCostThresholdGrid(
    payload,
    {
      mode: 'prob_topk',
      threshold: 0.55,
      maxPositions: 10,
      costBpsPerSide: 15,
      stopLossPct: null,
      useVixFilter: false,
      minBreadth: 2,
    },
    [0, 25],
    [0.55],
  );
  assert.equal(grid.rows.length, 2);
  assert.ok(grid.rows[0][0].cagrPct > grid.rows[1][0].cagrPct);
});
