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
  rebalanceEveryPeriods?: 1 | 2 | 3 | 4; // 1=5d, 2=10d, 3=15d, 4=20d
  rankExitBuffer?: number; // hysteresis buffer slots (0, 5, 10, 15)
  retainHeld?: boolean;    // default true; false reproduces legacy forced exit+re-buy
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
  grossCagrPct: number;
  benchmarkCagrPct: number;
  annVolPct: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  benchmarkMaxDrawdownPct: number;
  winRatePct: number;
  profitFactor: number;
  totalTrades: number;
  totalCostPaidInr: number;
  turnoverMultiple: number;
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

interface HeldLot {
  ticker: string;
  sector: string;
  side: 1 | -1;
  entryDate: string;
  prob: number;
  notional: number;
  entryCost: number;
  cumGrossFactor: number;
}

function runCoreSim(
  payload: SimulatorPayload,
  params: SimParams,
  overrideCostBps?: number,
): {
  stratEquity: number;
  bmEquity: number;
  stratEquities: number[];
  bmEquities: number[];
  periodReturns: number[];
  dates: string[];
  posCounts: number[];
  allTrades: SimTrade[];
  activePeriods: number;
  totalCostPaidInr: number;
  tradedNotionalInr: number;
} {
  const periods: SimulatorPeriod[] = payload.rebalance_periods;
  const initialCapital = payload.initial_capital_inr || 1_000_000;
  const costBps = overrideCostBps ?? params.costBpsPerSide;
  const costRate = costBps / 10_000;
  const rebalEvery = Math.max(1, params.rebalanceEveryPeriods ?? 1);
  const exitBuffer = Math.max(0, params.rankExitBuffer ?? 0);
  const retainHeld = params.retainHeld ?? true;

  let cash = initialCapital;
  let bmEquity = initialCapital;
  let openLots: HeldLot[] = [];
  let totalCostPaidInr = 0;
  let tradedNotionalInr = 0;

  const stratEquities: number[] = [];
  const bmEquities: number[] = [];
  const periodReturns: number[] = [];
  const dates: string[] = [];
  const posCounts: number[] = [];
  const allTrades: SimTrade[] = [];

  let activePeriods = 0;

  if (periods.length > 0) {
    dates.push(periods[0].d);
    stratEquities.push(initialCapital);
    bmEquities.push(bmEquity);
    posCounts.push(0);
  }

  const closeLot = (lot: HeldLot, exitDate: string, stoppedOut: boolean) => {
    const exitNotional = lot.notional * lot.cumGrossFactor;
    const exitCost = Math.abs(exitNotional) * costRate;
    const pnl = exitNotional - lot.notional - lot.entryCost - exitCost;
    cash += exitNotional - exitCost;
    totalCostPaidInr += exitCost;
    tradedNotionalInr += Math.abs(exitNotional);
    allTrades.push({
      entryDate: lot.entryDate,
      exitDate,
      ticker: `${lot.ticker}.NS`,
      sector: lot.sector,
      side: lot.side === 1 ? 'LONG' : 'SHORT',
      prob: lot.prob,
      netReturnPct: lot.notional > 0 ? (pnl / lot.notional) * 100 : 0,
      pnlInr: pnl,
      stoppedOut,
    });
  };

  for (let pIdx = 0; pIdx < periods.length; pIdx++) {
    const period = periods[pIdx];
    const isRebalance = pIdx % rebalEvery === 0;
    const startEq = cash + openLots.reduce((s, l) => s + l.notional * l.cumGrossFactor, 0);
    const vixScale = params.useVixFilter && period.vz > 1.5 ? 0.5 : 1.0;
    const candMap = new Map(period.c.map((c) => [c.t, c]));

    if (isRebalance) {
      const qualLongs = period.c.filter((item) => item.p >= params.threshold);

      if (!retainHeld) {
        // Legacy forced exit + re-buy all open lots every rebalance period
        for (const lot of openLots) {
          closeLot(lot, period.d, false);
        }
        openLots = [];
      } else {
        // Retain open positions that stay within Top (K + buffer)
        const nextOpen: HeldLot[] = [];
        if (params.mode === 'long_short') {
          const halfMax = Math.max(1, Math.floor(params.maxPositions / 2));
          const qualShorts = [...period.c]
            .reverse()
            .filter((item) => item.p <= 1 - params.threshold);
          const keepLongZone = new Set(
            qualLongs.slice(0, halfMax + exitBuffer).map((item) => item.t),
          );
          const keepShortZone = new Set(
            qualShorts.slice(0, halfMax + exitBuffer).map((item) => item.t),
          );
          const longOk = qualLongs.length >= params.minBreadth;
          const shortOk = qualShorts.length >= params.minBreadth;

          let keptL = 0;
          let keptS = 0;
          for (const lot of openLots) {
            const stay =
              lot.side === 1
                ? longOk && keepLongZone.has(lot.ticker) && keptL < halfMax
                : shortOk && keepShortZone.has(lot.ticker) && keptS < halfMax;
            if (stay) {
              if (lot.side === 1) keptL += 1;
              else keptS += 1;
              nextOpen.push(lot);
            } else {
              closeLot(lot, period.d, false);
            }
          }
        } else {
          const keepZone = new Set(
            qualLongs.slice(0, params.maxPositions + exitBuffer).map((item) => item.t),
          );
          const breadthOk = qualLongs.length >= params.minBreadth;
          let kept = 0;
          for (const lot of openLots) {
            if (breadthOk && keepZone.has(lot.ticker) && kept < params.maxPositions) {
              kept += 1;
              nextOpen.push(lot);
            } else {
              closeLot(lot, period.d, false);
            }
          }
        }
        openLots = nextOpen;
      }

      // Open new lots for freed slots only
      const curEq = cash + openLots.reduce((s, l) => s + l.notional * l.cumGrossFactor, 0);
      const heldTickers = new Set(openLots.map((l) => l.ticker));

      interface EntrySpec {
        ticker: string;
        sector: string;
        side: 1 | -1;
        weight: number;
        prob: number;
      }
      const entries: EntrySpec[] = [];

      if (params.mode === 'prob_topk') {
        const slotsLeft = Math.max(0, params.maxPositions - openLots.length);
        if (qualLongs.length >= params.minBreadth && slotsLeft > 0) {
          const adds = qualLongs.filter((item) => !heldTickers.has(item.t)).slice(0, slotsLeft);
          const slotWeight = (1 / params.maxPositions) * vixScale;
          for (const item of adds) {
            entries.push({ ticker: item.t, sector: item.s, side: 1, weight: slotWeight, prob: item.p });
          }
        }
      } else if (params.mode === 'vol_filtered') {
        const slotsLeft = Math.max(0, params.maxPositions - openLots.length);
        if (qualLongs.length >= params.minBreadth && slotsLeft > 0) {
          const adds = qualLongs.filter((item) => !heldTickers.has(item.t)).slice(0, slotsLeft);
          if (adds.length > 0) {
            const invVols = adds.map((item) => 1 / Math.max(item.v, 0.1));
            const invSum = invVols.reduce((acc, v) => acc + v, 0) || 1;
            const fillRatio = adds.length / params.maxPositions;
            adds.forEach((item, i) => {
              entries.push({
                ticker: item.t,
                sector: item.s,
                side: 1,
                weight: (invVols[i] / invSum) * fillRatio * vixScale,
                prob: item.p,
              });
            });
          }
        }
      } else {
        const halfMax = Math.max(1, Math.floor(params.maxPositions / 2));
        const openLongN = openLots.filter((l) => l.side === 1).length;
        const openShortN = openLots.filter((l) => l.side === -1).length;
        const longSlots = Math.max(0, halfMax - openLongN);
        const shortSlots = Math.max(0, halfMax - openShortN);
        if (qualLongs.length >= params.minBreadth && longSlots > 0) {
          const addL = qualLongs.filter((item) => !heldTickers.has(item.t)).slice(0, longSlots);
          const wL = (0.5 / halfMax) * vixScale;
          for (const item of addL) {
            entries.push({ ticker: item.t, sector: item.s, side: 1, weight: wL, prob: item.p });
            heldTickers.add(item.t);
          }
        }
        const qualShorts = [...period.c]
          .reverse()
          .filter((item) => item.p <= 1 - params.threshold && !heldTickers.has(item.t));
        if (
          qualShorts.length + openShortN >= params.minBreadth &&
          shortSlots > 0 &&
          qualShorts.length > 0
        ) {
          const addS = qualShorts.slice(0, shortSlots);
          const wS = (0.5 / halfMax) * vixScale;
          for (const item of addS) {
            entries.push({ ticker: item.t, sector: item.s, side: -1, weight: wS, prob: item.p });
          }
        }
      }

      if (entries.length > 0) {
        const totalW = entries.reduce((s, e) => s + e.weight, 0);
        let deployBase = curEq;
        if (totalW > 0) {
          const needed = deployBase * totalW * (1 + costRate);
          if (needed > cash && cash > 0) {
            deployBase = cash / (totalW * (1 + costRate));
          }
        }
        for (const spec of entries) {
          const notional = deployBase * spec.weight;
          const entryCost = notional * costRate;
          if (notional <= 1 || notional + entryCost > cash + 1e-6) continue;
          cash -= notional + entryCost;
          totalCostPaidInr += entryCost;
          tradedNotionalInr += notional;
          openLots.push({
            ticker: spec.ticker,
            sector: spec.sector,
            side: spec.side,
            entryDate: period.d,
            prob: spec.prob,
            notional,
            entryCost,
            cumGrossFactor: 1,
          });
        }
      }
    }

    if (openLots.length > 0) {
      activePeriods += 1;
    }

    // Advance open lots across this 5-day period (honor stop-loss immediately)
    const surviving: HeldLot[] = [];
    for (const lot of openLots) {
      const info = candMap.get(lot.ticker);
      let grossRet = info ? lot.side * info.r : 0;
      const minRet = info ? info.m : 0;
      if (params.stopLossPct !== null && lot.side === 1 && minRet <= params.stopLossPct) {
        grossRet = params.stopLossPct;
        lot.cumGrossFactor = Math.max(0.01, lot.cumGrossFactor * (1 + grossRet));
        closeLot(lot, period.ed, true);
      } else {
        lot.cumGrossFactor = Math.max(0.01, lot.cumGrossFactor * (1 + grossRet));
        surviving.push(lot);
      }
    }
    openLots = surviving;

    // On final period, mark-and-close remaining lots so totalTrades & totalCostPaidInr are complete
    if (pIdx === periods.length - 1 && openLots.length > 0) {
      for (const lot of openLots) {
        closeLot(lot, period.ed, false);
      }
      openLots = [];
    }

    const endEq = Math.max(1, cash + openLots.reduce((s, l) => s + l.notional * l.cumGrossFactor, 0));
    bmEquity = Math.max(1, bmEquity * (1 + period.bm));

    const pRet = startEq > 0 ? endEq / startEq - 1 : 0;
    periodReturns.push(pRet);
    dates.push(period.ed);
    stratEquities.push(endEq);
    bmEquities.push(bmEquity);
    posCounts.push(pIdx === periods.length - 1 ? 0 : openLots.length);
  }

  return {
    stratEquity: stratEquities.length > 0 ? stratEquities[stratEquities.length - 1] : initialCapital,
    bmEquity,
    stratEquities,
    bmEquities,
    periodReturns,
    dates,
    posCounts,
    allTrades,
    activePeriods,
    totalCostPaidInr,
    tradedNotionalInr,
  };
}

export function simulateCustomStrategy(
  payload: SimulatorPayload,
  params: SimParams,
): SimResult {
  const initialCapital = payload.initial_capital_inr || 1_000_000;
  const holdingDays = payload.holding_period_days || 5;
  const periodsPerYear = 252 / holdingDays;

  const net = runCoreSim(payload, params);
  const gross =
    params.costBpsPerSide === 0 ? net : runCoreSim(payload, params, 0);

  const nPeriods = Math.max(net.periodReturns.length, 1);
  const years = Math.max(nPeriods / periodsPerYear, 1 / periodsPerYear);

  const totalReturnPct = ((net.stratEquity / initialCapital) - 1) * 100;
  const benchmarkReturnPct = ((net.bmEquity / initialCapital) - 1) * 100;
  const cagrPct = (Math.pow(net.stratEquity / initialCapital, 1 / years) - 1) * 100;
  const grossCagrPct = (Math.pow(gross.stratEquity / initialCapital, 1 / years) - 1) * 100;
  const benchmarkCagrPct = (Math.pow(net.bmEquity / initialCapital, 1 / years) - 1) * 100;

  const meanRet = net.periodReturns.reduce((a, b) => a + b, 0) / nPeriods;
  const variance =
    net.periodReturns.length > 1
      ? net.periodReturns.reduce((acc, r) => acc + Math.pow(r - meanRet, 2), 0) / (net.periodReturns.length - 1)
      : 0;
  const stdRet = Math.sqrt(variance);
  const annVolPct = stdRet * Math.sqrt(periodsPerYear) * 100;
  const sharpeRatio = stdRet > 1e-10 ? (meanRet / stdRet) * Math.sqrt(periodsPerYear) : 0;

  const stratDd = computeDrawdownSeries(net.stratEquities);
  const bmDd = computeDrawdownSeries(net.bmEquities);
  const maxDrawdownPct = Math.min(0, ...stratDd);
  const benchmarkMaxDrawdownPct = Math.min(0, ...bmDd);

  const wins = net.allTrades.filter((t) => t.pnlInr > 0);
  const losses = net.allTrades.filter((t) => t.pnlInr <= 0);
  const winRatePct = net.allTrades.length > 0 ? (wins.length / net.allTrades.length) * 100 : 0;
  const grossWin = wins.reduce((s, t) => s + t.pnlInr, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnlInr, 0));
  const profitFactor = grossLoss > 1e-6 ? grossWin / grossLoss : grossWin > 0 ? 10 : 0;

  const avgPositions =
    net.posCounts.length > 1
      ? net.posCounts.slice(1).reduce((a, b) => a + b, 0) / (net.posCounts.length - 1)
      : 0;

  const curve: SimCurvePoint[] = net.dates.map((d, idx) => ({
    date: d,
    strategyEquity: Math.round(net.stratEquities[idx]),
    benchmarkEquity: Math.round(net.bmEquities[idx]),
    drawdownPct: Number(stratDd[idx].toFixed(2)),
    benchmarkDrawdownPct: Number(bmDd[idx].toFixed(2)),
    positions: net.posCounts[idx],
  }));

  return {
    finalEquityInr: Math.round(net.stratEquity),
    benchmarkFinalInr: Math.round(net.bmEquity),
    totalReturnPct: Number(totalReturnPct.toFixed(2)),
    benchmarkReturnPct: Number(benchmarkReturnPct.toFixed(2)),
    cagrPct: Number(cagrPct.toFixed(2)),
    grossCagrPct: Number(grossCagrPct.toFixed(2)),
    benchmarkCagrPct: Number(benchmarkCagrPct.toFixed(2)),
    annVolPct: Number(annVolPct.toFixed(2)),
    sharpeRatio: Number(sharpeRatio.toFixed(3)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    benchmarkMaxDrawdownPct: Number(benchmarkMaxDrawdownPct.toFixed(2)),
    winRatePct: Number(winRatePct.toFixed(2)),
    profitFactor: Number(profitFactor.toFixed(2)),
    totalTrades: net.allTrades.length,
    totalCostPaidInr: Math.round(net.totalCostPaidInr),
    turnoverMultiple: Number((net.tradedNotionalInr / Math.max(initialCapital, 1)).toFixed(2)),
    activePeriods: net.activePeriods,
    totalPeriods: payload.rebalance_periods.length,
    avgPositions: Number(avgPositions.toFixed(2)),
    curve,
    recentTrades: net.allTrades.slice(-50).reverse(),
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
