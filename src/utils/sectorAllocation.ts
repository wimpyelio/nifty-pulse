import type { PipelineSummary, SimulatorPayload, SimulatorPeriod } from '../types/nifty';
import { filterTimeSeriesByRange, type DateRangeOption } from './dateRange';

export type SectorStrategyId =
  | 'prob_topk_momentum'
  | 'vol_filtered_risk_managed'
  | 'relative_strength_long_short';

export type SectorAllocationMetric = 'deployed_share' | 'total_capital';

export interface SectorExposureRow {
  sector: string;
  universeTickers: number;
  universeWeightPct: number;
  portfolioCapitalPct: number;
  longCapitalPct: number;
  shortCapitalPct: number;
  deployedSharePct: number;
  tiltVsUniversePct: number;
  avgNotionalInr: number;
  trades: number;
  realizedPnlInr: number;
}

export interface SectorExposureSummary {
  strategyId: SectorStrategyId;
  strategyLabel: string;
  threshold: number;
  windowStart: string;
  windowEnd: string;
  periodCount: number;
  activePeriods: number;
  deployedEquityPct: number;
  idleCashPct: number;
  avgDeployedInr: number;
  totalTrades: number;
  maxCandidateProbInWindow: number;
  topSector: string | null;
  topSectorSharePct: number;
  rows: SectorExposureRow[];
}

export const SECTOR_STRATEGY_OPTIONS: ReadonlyArray<{
  id: SectorStrategyId;
  label: string;
  shortLabel: string;
}> = [
  {
    id: 'prob_topk_momentum',
    label: 'Probability Top-K Momentum',
    shortLabel: 'Top-K Long',
  },
  {
    id: 'vol_filtered_risk_managed',
    label: 'Vol-Filtered Risk-Managed Long',
    shortLabel: 'Vol-Filtered',
  },
  {
    id: 'relative_strength_long_short',
    label: 'Market-Neutral Long-Short',
    shortLabel: 'Long-Short',
  },
];

export function filterRebalancePeriodsByRange(
  periods: SimulatorPeriod[],
  dateRange: DateRangeOption,
): SimulatorPeriod[] {
  if (periods.length === 0) return [];
  const exitDates = periods.map((p) => p.ed);
  const res = filterTimeSeriesByRange(
    exitDates,
    [{ values: periods.map((_, idx) => idx) }],
    dateRange,
  );
  const startIdx = res.startIndex;
  const endIdx = res.endIndex;
  return periods.slice(startIdx, endIdx + 1);
}

interface PeriodPick {
  sector: string;
  side: 1 | -1;
  weight: number;
  rawRet: number;
  minRet: number;
}

function selectPicksForPeriod(
  period: SimulatorPeriod,
  strategyId: SectorStrategyId,
  threshold: number,
): PeriodPick[] {
  const picks: PeriodPick[] = [];

  if (strategyId === 'prob_topk_momentum') {
    const elig = period.c.filter((item) => item.p >= threshold).slice(0, 10);
    for (const item of elig) {
      picks.push({
        sector: item.s,
        side: 1,
        weight: 0.1,
        rawRet: item.r,
        minRet: item.m,
      });
    }
    return picks;
  }

  if (strategyId === 'vol_filtered_risk_managed') {
    const elig = period.c.filter((item) => item.p >= threshold).slice(0, 10);
    if (elig.length < 3) return picks;
    const vixScale = period.vz > 1.5 ? 0.5 : 1.0;
    const invVols = elig.map((item) => 1 / Math.max(item.v, 0.1));
    const invSum = invVols.reduce((acc, v) => acc + v, 0) || 1;
    const fillRatio = elig.length / 10;
    elig.forEach((item, idx) => {
      picks.push({
        sector: item.s,
        side: 1,
        weight: (invVols[idx] / invSum) * fillRatio * vixScale,
        rawRet: item.r,
        minRet: item.m,
      });
    });
    return picks;
  }

  // relative_strength_long_short: top-8 long (p >= threshold) vs bottom-8 short (p <= 1 - threshold)
  const longs = period.c.filter((item) => item.p >= threshold).slice(0, 8);
  const shorts = [...period.c]
    .reverse()
    .filter((item) => item.p <= 1 - threshold && !longs.some((l) => l.t === item.t))
    .slice(0, 8);

  const slotWeight = 0.5 / 8;
  for (const item of longs) {
    picks.push({
      sector: item.s,
      side: 1,
      weight: slotWeight,
      rawRet: item.r,
      minRet: item.m,
    });
  }
  for (const item of shorts) {
    picks.push({
      sector: item.s,
      side: -1,
      weight: slotWeight,
      rawRet: item.r,
      minRet: item.m,
    });
  }
  return picks;
}

/**
 * Computes date-filtered capital allocation across all NSE industry buckets
 * using exact slot weights from simulatorPeriods and benchmark ticker weights from eda.sector_summary.
 */
export function computeSectorExposure(
  payload: SimulatorPayload,
  summary: PipelineSummary,
  strategyId: SectorStrategyId,
  dateRange: DateRangeOption,
): SectorExposureSummary {
  const periods = filterRebalancePeriodsByRange(payload.rebalance_periods, dateRange);
  const threshold = summary.modeling.best_threshold;
  const initialCapital = payload.initial_capital_inr || 1_000_000;
  const costRate = (summary.config.transaction_cost_bps_per_side || 15) / 10_000;

  const edaSectors = summary.eda.sector_summary ?? [];
  const totalUniverseTickers =
    edaSectors.reduce((acc, s) => acc + s.tickers, 0) || summary.config.universe_size || 55;

  const accum = new Map<
    string,
    {
      universeTickers: number;
      grossWeightSum: number;
      longWeightSum: number;
      shortWeightSum: number;
      trades: number;
      realizedPnlInr: number;
    }
  >();

  for (const s of edaSectors) {
    accum.set(s.sector, {
      universeTickers: s.tickers,
      grossWeightSum: 0,
      longWeightSum: 0,
      shortWeightSum: 0,
      trades: 0,
      realizedPnlInr: 0,
    });
  }

  let activePeriods = 0;
  let totalWeightSum = 0;
  let totalTrades = 0;
  let maxProb = 0;

  for (const period of periods) {
    for (const c of period.c) {
      if (c.p > maxProb) maxProb = c.p;
    }
    const picks = selectPicksForPeriod(period, strategyId, threshold);
    if (picks.length > 0) {
      activePeriods += 1;
    }

    for (const pk of picks) {
      totalWeightSum += pk.weight;
      totalTrades += 1;

      const entry = accum.get(pk.sector) ?? {
        universeTickers: 0,
        grossWeightSum: 0,
        longWeightSum: 0,
        shortWeightSum: 0,
        trades: 0,
        realizedPnlInr: 0,
      };
      entry.grossWeightSum += pk.weight;
      if (pk.side > 0) {
        entry.longWeightSum += pk.weight;
      } else {
        entry.shortWeightSum += pk.weight;
      }
      entry.trades += 1;

      // Exact net return PnL at ₹10L baseline capital per period
      const notional = initialCapital * pk.weight;
      let grossRet = pk.side * pk.rawRet;
      if (strategyId === 'vol_filtered_risk_managed' && pk.side === 1 && pk.minRet <= -0.04) {
        grossRet = -0.04;
      }
      const exitNotional = notional * (1 + grossRet);
      const txCost = notional * costRate + Math.abs(exitNotional) * costRate;
      entry.realizedPnlInr += exitNotional - notional - txCost;

      accum.set(pk.sector, entry);
    }
  }

  const nPeriods = Math.max(periods.length, 1);
  const deployedEquityPct = Math.min(100, (totalWeightSum / nPeriods) * 100);
  const idleCashPct = Math.max(0, 100 - deployedEquityPct);

  const rows: SectorExposureRow[] = [...accum.entries()].map(([sector, st]) => {
    const universeWeightPct = (st.universeTickers / totalUniverseTickers) * 100;
    const portfolioCapitalPct = (st.grossWeightSum / nPeriods) * 100;
    const longCapitalPct = (st.longWeightSum / nPeriods) * 100;
    const shortCapitalPct = (st.shortWeightSum / nPeriods) * 100;
    const deployedSharePct = totalWeightSum > 0 ? (st.grossWeightSum / totalWeightSum) * 100 : 0;
    const tiltVsUniversePct =
      totalWeightSum > 0 ? deployedSharePct - universeWeightPct : -universeWeightPct;

    return {
      sector,
      universeTickers: st.universeTickers,
      universeWeightPct: Number(universeWeightPct.toFixed(1)),
      portfolioCapitalPct: Number(portfolioCapitalPct.toFixed(2)),
      longCapitalPct: Number(longCapitalPct.toFixed(2)),
      shortCapitalPct: Number(shortCapitalPct.toFixed(2)),
      deployedSharePct: Number(deployedSharePct.toFixed(1)),
      tiltVsUniversePct: Number(tiltVsUniversePct.toFixed(1)),
      avgNotionalInr: Math.round((st.grossWeightSum / nPeriods) * initialCapital),
      trades: st.trades,
      realizedPnlInr: Math.round(st.realizedPnlInr),
    };
  });

  // Sort by allocated share descending, then universe weight descending for deterministic tie-breaks
  rows.sort((a, b) => {
    if (b.portfolioCapitalPct !== a.portfolioCapitalPct) {
      return b.portfolioCapitalPct - a.portfolioCapitalPct;
    }
    return b.universeWeightPct - a.universeWeightPct;
  });

  const topRow = rows[0] && rows[0].portfolioCapitalPct > 0 ? rows[0] : null;
  const meta = SECTOR_STRATEGY_OPTIONS.find((o) => o.id === strategyId);

  return {
    strategyId,
    strategyLabel: meta?.label ?? strategyId,
    threshold,
    windowStart: periods[0]?.d ?? '',
    windowEnd: periods[periods.length - 1]?.ed ?? '',
    periodCount: periods.length,
    activePeriods,
    deployedEquityPct: Number(deployedEquityPct.toFixed(1)),
    idleCashPct: Number(idleCashPct.toFixed(1)),
    avgDeployedInr: Math.round((totalWeightSum / nPeriods) * initialCapital),
    totalTrades,
    maxCandidateProbInWindow: Number(maxProb.toFixed(4)),
    topSector: topRow ? topRow.sector : null,
    topSectorSharePct: topRow ? topRow.deployedSharePct : 0,
    rows,
  };
}
