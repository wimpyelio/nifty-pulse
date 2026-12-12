import {
  computeDrawdownSeries,
  simulateCustomStrategy,
  type SimParams,
} from './simulator.ts';
import type { SimulatorPayload } from '../types/nifty';

export interface TailRiskMetrics {
  key: string;
  label: string;
  cagrPct: number;
  annVolPct: number;
  var95Pct: number;
  cvar95Pct: number;
  sortinoRatio: number;
  calmarRatio: number;
  maxDdPct: number;
  maxDdDurationDays: number;
  betaVsBenchmark: number;
  riskTier: 'Low' | 'Moderate' | 'Elevated';
}

export interface CorrelationMatrixResult {
  keys: string[];
  labels: string[];
  matrix: number[][];
}

export interface MonthlyCell {
  month: number; // 1..12
  returnPct: number | null;
  excessPct: number | null;
}

export interface MonthlyYearRow {
  year: number;
  months: MonthlyCell[];
  ytdPct: number;
  ytdExcessPct: number;
}

export interface SensitivityCell {
  costBpsPerSide: number;
  threshold: number;
  cagrPct: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  totalTrades: number;
  winRatePct: number;
}

export interface SensitivityGridResult {
  costs: number[];
  thresholds: number[];
  rows: SensitivityCell[][];
}

export function computeDailyReturns(values: number[]): number[] {
  if (values.length < 2) return [];
  const returns: number[] = [];
  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1];
    returns.push(prev > 0 ? values[i] / prev - 1 : 0);
  }
  return returns;
}

export function computeMaxDrawdownDuration(values: number[]): number {
  let peak = -Infinity;
  let currentStreak = 0;
  let maxStreak = 0;
  for (const v of values) {
    if (v >= peak) {
      peak = v;
      currentStreak = 0;
    } else {
      currentStreak += 1;
      if (currentStreak > maxStreak) maxStreak = currentStreak;
    }
  }
  return maxStreak;
}

export function computePearsonCorrelation(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 2) return 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += x[i];
    sumY += y[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - meanX;
    const dy = y[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  const denom = Math.sqrt(varX * varY);
  if (denom <= 1e-12) return 0;
  return Math.max(-1, Math.min(1, cov / denom));
}

export function computeTailRiskMetrics(
  key: string,
  label: string,
  values: number[],
  benchmarkValues: number[],
  tradingDaysPerYear = 252,
): TailRiskMetrics {
  const dailyRet = computeDailyReturns(values);
  const benchRet = computeDailyReturns(benchmarkValues);
  const n = dailyRet.length;

  if (n === 0 || values.length < 2) {
    return {
      key,
      label,
      cagrPct: 0,
      annVolPct: 0,
      var95Pct: 0,
      cvar95Pct: 0,
      sortinoRatio: 0,
      calmarRatio: 0,
      maxDdPct: 0,
      maxDdDurationDays: 0,
      betaVsBenchmark: 0,
      riskTier: 'Low',
    };
  }

  const startVal = values[0] || 1;
  const endVal = values[values.length - 1] || startVal;
  const years = Math.max(n / tradingDaysPerYear, 1 / tradingDaysPerYear);
  const cagrPct = (Math.pow(Math.max(endVal / startVal, 1e-6), 1 / years) - 1) * 100;

  const mean = dailyRet.reduce((a, b) => a + b, 0) / n;
  const variance =
    dailyRet.reduce((acc, r) => acc + (r - mean) * (r - mean), 0) / Math.max(1, n - 1);
  const annVolPct = Math.sqrt(variance) * Math.sqrt(tradingDaysPerYear) * 100;

  // Historical 95% daily VaR & CVaR (Expected Shortfall)
  const sorted = [...dailyRet].sort((a, b) => a - b);
  const tailIdx = Math.max(0, Math.floor(0.05 * n) - 1);
  const var95 = sorted[tailIdx] ?? 0;
  const tailSlice = sorted.slice(0, tailIdx + 1);
  const cvar95 =
    tailSlice.length > 0
      ? tailSlice.reduce((a, b) => a + b, 0) / tailSlice.length
      : var95;

  // Sortino ratio (downside deviation below 0)
  const downsideSq = dailyRet.reduce((acc, r) => acc + (r < 0 ? r * r : 0), 0) / n;
  const downsideDev = Math.sqrt(downsideSq);
  const sortinoRatio =
    downsideDev > 1e-12 ? (mean / downsideDev) * Math.sqrt(tradingDaysPerYear) : 0;

  // Max drawdown & Calmar
  const ddSeries = computeDrawdownSeries(values);
  const maxDdPct = ddSeries.length > 0 ? Math.min(...ddSeries) : 0;
  const maxDdDurationDays = computeMaxDrawdownDuration(values);
  const calmarRatio = Math.abs(maxDdPct) > 0.05 ? cagrPct / Math.abs(maxDdPct) : 0;

  // Beta vs benchmark
  let betaVsBenchmark = 0;
  const m = Math.min(dailyRet.length, benchRet.length);
  if (m >= 2) {
    const bMean = benchRet.slice(0, m).reduce((a, b) => a + b, 0) / m;
    let cov = 0;
    let bVar = 0;
    for (let i = 0; i < m; i++) {
      const db = benchRet[i] - bMean;
      cov += (dailyRet[i] - mean) * db;
      bVar += db * db;
    }
    betaVsBenchmark = bVar > 1e-12 ? cov / bVar : 0;
  }

  const absDd = Math.abs(maxDdPct);
  const riskTier: 'Low' | 'Moderate' | 'Elevated' =
    absDd <= 4.5 && annVolPct <= 5.5
      ? 'Low'
      : absDd <= 9.5 && annVolPct <= 10
      ? 'Moderate'
      : 'Elevated';

  return {
    key,
    label,
    cagrPct,
    annVolPct,
    var95Pct: var95 * 100,
    cvar95Pct: cvar95 * 100,
    sortinoRatio,
    calmarRatio,
    maxDdPct,
    maxDdDurationDays,
    betaVsBenchmark,
    riskTier,
  };
}

export function computePairwiseCorrelationMatrix(
  series: Array<{ key: string; label: string; values: number[] }>,
): CorrelationMatrixResult {
  const returnsList = series.map((s) => computeDailyReturns(s.values));
  const matrix = series.map((_, i) =>
    series.map((__, j) =>
      i === j ? 1 : computePearsonCorrelation(returnsList[i], returnsList[j]),
    ),
  );
  return {
    keys: series.map((s) => s.key),
    labels: series.map((s) => s.label),
    matrix,
  };
}

export function computeMonthlyReturnsCalendar(
  dates: string[],
  values: number[],
  benchmarkValues: number[],
): MonthlyYearRow[] {
  if (dates.length === 0 || values.length === 0) return [];

  // Track last observation of each YYYY-MM and each YYYY
  const monthBuckets = new Map<string, { endVal: number; benchEnd: number; startVal: number; benchStart: number }>();
  const orderedMonths: string[] = [];

  for (let i = 0; i < dates.length; i++) {
    const ym = dates[i].slice(0, 7);
    const val = values[i];
    const bVal = benchmarkValues[i] ?? val;
    if (!monthBuckets.has(ym)) {
      orderedMonths.push(ym);
      monthBuckets.set(ym, {
        startVal: i === 0 ? val : values[i - 1],
        benchStart: i === 0 ? bVal : (benchmarkValues[i - 1] ?? bVal),
        endVal: val,
        benchEnd: bVal,
      });
    } else {
      const bucket = monthBuckets.get(ym)!;
      bucket.endVal = val;
      bucket.benchEnd = bVal;
    }
  }

  const byYear = new Map<number, Map<number, { ret: number; excess: number }>>();
  const yearBounds = new Map<number, { startVal: number; endVal: number; benchStart: number; benchEnd: number }>();

  for (const ym of orderedMonths) {
    const [yStr, mStr] = ym.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const b = monthBuckets.get(ym)!;
    const ret = b.startVal > 0 ? (b.endVal / b.startVal - 1) * 100 : 0;
    const benchRet = b.benchStart > 0 ? (b.benchEnd / b.benchStart - 1) * 100 : 0;

    if (!byYear.has(year)) byYear.set(year, new Map());
    byYear.get(year)!.set(month, { ret, excess: ret - benchRet });

    if (!yearBounds.has(year)) {
      yearBounds.set(year, {
        startVal: b.startVal,
        endVal: b.endVal,
        benchStart: b.benchStart,
        benchEnd: b.benchEnd,
      });
    } else {
      const yb = yearBounds.get(year)!;
      yb.endVal = b.endVal;
      yb.benchEnd = b.benchEnd;
    }
  }

  const years = Array.from(byYear.keys()).sort((a, b) => a - b);
  return years.map((year) => {
    const mMap = byYear.get(year)!;
    const months: MonthlyCell[] = Array.from({ length: 12 }, (_, idx) => {
      const mNum = idx + 1;
      const entry = mMap.get(mNum);
      return {
        month: mNum,
        returnPct: entry ? entry.ret : null,
        excessPct: entry ? entry.excess : null,
      };
    });
    const yb = yearBounds.get(year)!;
    const ytdPct = yb.startVal > 0 ? (yb.endVal / yb.startVal - 1) * 100 : 0;
    const benchYtd = yb.benchStart > 0 ? (yb.benchEnd / yb.benchStart - 1) * 100 : 0;
    return {
      year,
      months,
      ytdPct,
      ytdExcessPct: ytdPct - benchYtd,
    };
  });
}

export const DEFAULT_SENSITIVITY_COSTS = [0, 10, 15, 25];
export const DEFAULT_SENSITIVITY_THRESHOLDS = [0.52, 0.55, 0.58, 0.60];

export function computeCostThresholdGrid(
  payload: SimulatorPayload,
  baseParams: SimParams,
  costs: number[] = DEFAULT_SENSITIVITY_COSTS,
  thresholds: number[] = DEFAULT_SENSITIVITY_THRESHOLDS,
): SensitivityGridResult {
  const rows: SensitivityCell[][] = costs.map((costBpsPerSide) =>
    thresholds.map((threshold) => {
      const res = simulateCustomStrategy(payload, {
        ...baseParams,
        costBpsPerSide,
        threshold,
      });
      return {
        costBpsPerSide,
        threshold,
        cagrPct: res.cagrPct,
        sharpeRatio: res.sharpeRatio,
        maxDrawdownPct: res.maxDrawdownPct,
        totalTrades: res.totalTrades,
        winRatePct: res.winRatePct,
      };
    }),
  );

  return { costs, thresholds, rows };
}
