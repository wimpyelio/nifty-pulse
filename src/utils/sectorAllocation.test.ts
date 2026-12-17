import test from 'node:test';
import assert from 'node:assert/strict';
import pipelineSummaryRaw from '../data/pipelineSummary.json';
import simulatorPeriodsRaw from '../data/simulatorPeriods.json';
import type { PipelineSummary, SimulatorPayload } from '../types/nifty';
import { computeSectorExposure } from './sectorAllocation';

const summary = pipelineSummaryRaw as unknown as PipelineSummary;
const payload = simulatorPeriodsRaw as unknown as SimulatorPayload;

test('computeSectorExposure returns all 9 NSE industry buckets with universe weights summing to ~100%', () => {
  const res = computeSectorExposure(payload, summary, 'prob_topk_momentum', '1y');
  assert.equal(res.rows.length, 9);
  const universeSum = res.rows.reduce((acc, r) => acc + r.universeWeightPct, 0);
  assert.ok(Math.abs(universeSum - 100) <= 0.5, `Expected ~100% universe weights, got ${universeSum}`);
});

test('deployed sector shares sum to 100% and portfolio capital + cash equal 100% on 1y window', () => {
  for (const sid of [
    'prob_topk_momentum',
    'vol_filtered_risk_managed',
    'relative_strength_long_short',
  ] as const) {
    const res = computeSectorExposure(payload, summary, sid, '1y');
    assert.ok(res.periodCount >= 45);
    assert.ok(res.deployedEquityPct > 0);
    const deployedSum = res.rows.reduce((acc, r) => acc + r.deployedSharePct, 0);
    assert.ok(
      Math.abs(deployedSum - 100) <= 0.6,
      `${sid} deployed share sum should be ~100%, got ${deployedSum}`,
    );
    const portfolioSum = res.rows.reduce((acc, r) => acc + r.portfolioCapitalPct, 0);
    assert.ok(
      Math.abs(portfolioSum + res.idleCashPct - 100) <= 0.6,
      `${sid} portfolio + cash should equal ~100%, got ${portfolioSum + res.idleCashPct}`,
    );
  }
});

test('date-range filtering narrows rebalance period count monotonically from 1y -> 6m -> 3m -> 3d', () => {
  const r1y = computeSectorExposure(payload, summary, 'prob_topk_momentum', '1y');
  const r6m = computeSectorExposure(payload, summary, 'prob_topk_momentum', '6m');
  const r3m = computeSectorExposure(payload, summary, 'prob_topk_momentum', '3m');
  const r3d = computeSectorExposure(payload, summary, 'prob_topk_momentum', '3d');

  assert.ok(r1y.periodCount > r6m.periodCount);
  assert.ok(r6m.periodCount > r3m.periodCount);
  assert.ok(r3m.periodCount > r3d.periodCount);
  assert.equal(r3d.periodCount, 3);
});

test('100%-cash 3d window reports 0% deployed, 100% idle cash, and preserves all 9 sector rows', () => {
  const r3d = computeSectorExposure(payload, summary, 'prob_topk_momentum', '3d');
  assert.equal(r3d.rows.length, 9);
  assert.equal(r3d.totalTrades, 0);
  assert.equal(r3d.deployedEquityPct, 0);
  assert.equal(r3d.idleCashPct, 100);
  assert.equal(r3d.topSector, null);
  for (const row of r3d.rows) {
    assert.equal(row.portfolioCapitalPct, 0);
    assert.equal(row.deployedSharePct, 0);
  }
});
