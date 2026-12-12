import type { SimulatorPayload, SimulatorPeriod } from '../types/nifty';

export type SimStrategyMode = 'prob_topk' | 'vol_filtered' | 'long_short';

export interface SimParams {
  mode: SimStrategyMode;
  threshold: number;       // e.g. 0.56
  maxPositions: number;    // e.g. 10
  costBpsPerSide: number;  // e.g. 15
  stopLossPct: number | null; // e.g. -0.04 or null
  useVixFilter: boolean;
  minBreadth: number;      // min confirming signals to deploy
}

export interface SimCurvePoint {
  date: string;
  strategyEquity: number;
  benchmarkEquity: number;
  drawdownPct: number;
  benchmarkDrawdownPct: number;
  positions: number;
}

export interface SimTrade {
  entryDate: string;
  exitDate: string;
  ticker: string;
  sector: string;
  side: 'LONG' | 'SHORT';
  prob: number;
  netReturnPct: number;
  pnlInr: number;
  stoppedOut: boolean;
}

export interface SimResult {
  finalEquityInr: number;
  benchmarkFinalInr: number;
  totalReturnPct: number;
  benchmarkReturnPct: number;
  cagrPct: number;
  benchmarkCagrPct: number;
  annVolPct: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  benchmarkMaxDrawdownPct: number;
  winRatePct: number;
  profitFactor: number;
  totalTrades: number;
  activePeriods: number;
  totalPeriods: number;
  avgPositions: number;
  curve: SimCurvePoint[];
  recentTrades: SimTrade[];
}

export function computeDrawdownSeries(values: number[]): number[] {
  let peak = values.length > 0 ? values[0] : 1;
  return values.map((v) => {
    if (v > peak) peak = v;
    return peak > 0 ? ((v / peak) - 1) * 100 : 0;
  });
}

export function simulateCustomStrategy(
  payload: SimulatorPayload,
  params: SimParams,
): SimResult {
  const periods: SimulatorPeriod[] = payload.rebalance_periods;
  const initialCapital = payload.initial_capital_inr || 1_000_000;
  const holdingDays = payload.holding_period_days || 5;
  const periodsPerYear = 252 / holdingDays;
  const roundTripCost = (2 * params.costBpsPerSide) / 10_000;

  let stratEquity = initialCapital;
  let bmEquity = initialCapital;

  const stratEquities: number[] = [];
  const bmEquities: number[] = [];
  const periodReturns: number[] = [];
  const dates: string[] = [];
  const posCounts: number[] = [];
  const allTrades: SimTrade[] = [];

  let activePeriods = 0;

  if (periods.length > 0) {
    dates.push(periods[0].d);
    stratEquities.push(stratEquity);
    bmEquities.push(bmEquity);
    posCounts.push(0);
  }

  for (const period of periods) {
    const startEq = stratEquity;
    const costRate = params.costBpsPerSide / 10_000;
    const vixScale = params.useVixFilter && period.vz > 1.5 ? 0.5 : 1.0;

    interface Pick {
      ticker: string;
      sector: string;
      side: 1 | -1;
      weight: number;
      prob: number;
      rawRet: number;
      minRet: number;
    }

    const picks: Pick[] = [];

    if (params.mode === 'prob_topk') {
      const elig = period.c
        .filter((item) => item.p >= params.threshold)
        .slice(0, params.maxPositions);
      if (elig.length >= params.minBreadth) {
        const slotWeight = (1 / params.maxPositions) * vixScale;
        for (const item of elig) {
          picks.push({
            ticker: item.t,
            sector: item.s,
            side: 1,
            weight: slotWeight,
            prob: item.p,
            rawRet: item.r,
            minRet: item.m,
          });
        }
      }
    } else if (params.mode === 'vol_filtered') {
      const elig = period.c
        .filter((item) => item.p >= params.threshold)
        .slice(0, params.maxPositions);
      if (elig.length >= params.minBreadth) {
        const invVols = elig.map((item) => 1 / Math.max(item.v, 0.1));
        const invSum = invVols.reduce((acc, v) => acc + v, 0) || 1;
        const fillRatio = elig.length / params.maxPositions;
        elig.forEach((item, i) => {
          picks.push({
            ticker: item.t,
            sector: item.s,
            side: 1,
            weight: (invVols[i] / invSum) * fillRatio * vixScale,
            prob: item.p,
            rawRet: item.r,
            minRet: item.m,
          });
        });
      }
    } else {
      const halfMax = Math.max(1, Math.floor(params.maxPositions / 2));
      const longs = period.c
        .filter((item) => item.p >= params.threshold)
        .slice(0, halfMax);
      const shorts = [...period.c]
        .reverse()
        .filter((item) => item.p <= 1 - params.threshold && !longs.some((l) => l.t === item.t))
        .slice(0, halfMax);

      if (longs.length >= params.minBreadth) {
        const wL = (0.5 / halfMax) * vixScale;
        for (const item of longs) {
          picks.push({
            ticker: item.t,
            sector: item.s,
            side: 1,
            weight: wL,
            prob: item.p,
            rawRet: item.r,
            minRet: item.m,
          });
        }
      }
      if (shorts.length >= params.minBreadth) {
        const wS = (0.5 / halfMax) * vixScale;
        for (const item of shorts) {
          picks.push({
            ticker: item.t,
            sector: item.s,
            side: -1,
            weight: wS,
            prob: item.p,
            rawRet: item.r,
            minRet: item.m,
          });
        }
      }
    }

    let periodPnl = 0;
    if (picks.length > 0) {
      activePeriods += 1;
      for (const pk of picks) {
        const notional = startEq * pk.weight;
        let grossRet = pk.side * pk.rawRet;
        let stoppedOut = false;

        if (params.stopLossPct !== null && pk.side === 1 && pk.minRet <= params.stopLossPct) {
          grossRet = params.stopLossPct;
          stoppedOut = true;
        }
        const netRet = grossRet - (2 * costRate) - Math.max(0, grossRet) * costRate * 0;
        // Exact cost accounting: entry cost + exit cost on exit notional
        const exitNotional = notional * (1 + grossRet);
        const totalCost = notional * costRate + Math.abs(exitNotional) * costRate;
        const tradePnl = exitNotional - notional - totalCost;
        const realizedNetRet = notional > 0 ? tradePnl / notional : netRet - roundTripCost;

        periodPnl += tradePnl;
        allTrades.push({
          entryDate: period.d,
          exitDate: period.ed,
          ticker: `${pk.ticker}.NS`,
          sector: pk.sector,
          side: pk.side === 1 ? 'LONG' : 'SHORT',
          prob: pk.prob,
          netReturnPct: realizedNetRet * 100,
          pnlInr: tradePnl,
          stoppedOut,
        });
      }
    }

    stratEquity = Math.max(1, startEq + periodPnl);
    bmEquity = Math.max(1, bmEquity * (1 + period.bm));

    const pRet = startEq > 0 ? periodPnl / startEq : 0;
    periodReturns.push(pRet);
    dates.push(period.ed);
    stratEquities.push(stratEquity);
    bmEquities.push(bmEquity);
    posCounts.push(picks.length);
  }

  const nPeriods = Math.max(periodReturns.length, 1);
  const years = Math.max(nPeriods / periodsPerYear, 1 / periodsPerYear);

  const totalReturnPct = ((stratEquity / initialCapital) - 1) * 100;
  const benchmarkReturnPct = ((bmEquity / initialCapital) - 1) * 100;
  const cagrPct = (Math.pow(stratEquity / initialCapital, 1 / years) - 1) * 100;
  const benchmarkCagrPct = (Math.pow(bmEquity / initialCapital, 1 / years) - 1) * 100;

  const meanRet = periodReturns.reduce((a, b) => a + b, 0) / nPeriods;
  const variance =
    periodReturns.length > 1
      ? periodReturns.reduce((acc, r) => acc + Math.pow(r - meanRet, 2), 0) / (periodReturns.length - 1)
      : 0;
  const stdRet = Math.sqrt(variance);
  const annVolPct = stdRet * Math.sqrt(periodsPerYear) * 100;
  const sharpeRatio = stdRet > 1e-10 ? (meanRet / stdRet) * Math.sqrt(periodsPerYear) : 0;

  const stratDd = computeDrawdownSeries(stratEquities);
  const bmDd = computeDrawdownSeries(bmEquities);
  const maxDrawdownPct = Math.min(0, ...stratDd);
  const benchmarkMaxDrawdownPct = Math.min(0, ...bmDd);

  const wins = allTrades.filter((t) => t.pnlInr > 0);
  const losses = allTrades.filter((t) => t.pnlInr <= 0);
  const winRatePct = allTrades.length > 0 ? (wins.length / allTrades.length) * 100 : 0;
  const grossWin = wins.reduce((s, t) => s + t.pnlInr, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnlInr, 0));
  const profitFactor = grossLoss > 1e-6 ? grossWin / grossLoss : grossWin > 0 ? 10 : 0;

  const avgPositions =
    posCounts.length > 1
      ? posCounts.slice(1).reduce((a, b) => a + b, 0) / (posCounts.length - 1)
      : 0;

  const curve: SimCurvePoint[] = dates.map((d, idx) => ({
    date: d,
    strategyEquity: Math.round(stratEquities[idx]),
    benchmarkEquity: Math.round(bmEquities[idx]),
    drawdownPct: Number(stratDd[idx].toFixed(2)),
    benchmarkDrawdownPct: Number(bmDd[idx].toFixed(2)),
    positions: posCounts[idx],
  }));

  return {
    finalEquityInr: Math.round(stratEquity),
    benchmarkFinalInr: Math.round(bmEquity),
    totalReturnPct: Number(totalReturnPct.toFixed(2)),
    benchmarkReturnPct: Number(benchmarkReturnPct.toFixed(2)),
    cagrPct: Number(cagrPct.toFixed(2)),
    benchmarkCagrPct: Number(benchmarkCagrPct.toFixed(2)),
    annVolPct: Number(annVolPct.toFixed(2)),
    sharpeRatio: Number(sharpeRatio.toFixed(3)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    benchmarkMaxDrawdownPct: Number(benchmarkMaxDrawdownPct.toFixed(2)),
    winRatePct: Number(winRatePct.toFixed(2)),
    profitFactor: Number(profitFactor.toFixed(2)),
    totalTrades: allTrades.length,
    activePeriods,
    totalPeriods: periods.length,
    avgPositions: Number(avgPositions.toFixed(2)),
    curve,
    recentTrades: allTrades.slice(-50).reverse(),
  };
}

export function formatInr(value: number): string {
  const absVal = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  return `${sign}₹${absVal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function formatSignedPct(value: number, decimals = 2): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(decimals)}%`;
}
