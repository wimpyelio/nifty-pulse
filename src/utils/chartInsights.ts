export interface SeriesPointInput {
  key: string;
  label: string;
  color: string;
  dashed?: boolean;
  values: number[];
}

export interface FlatCashSpan {
  startIdx: number;
  endIdx: number;
  days: number;
  benchReturnPct: number | null;
  label: string;
}

export interface KeyMomentPin {
  id: string;
  seriesKey: string;
  idx: number;
  value: number;
  label: string;
  detail: string;
  color: string;
  kind: 'trough' | 'peak' | 'lead';
}

export interface EndLabelItem {
  key: string;
  shortLabel: string;
  valueText: string;
  color: string;
  targetY: number;
  y: number;
}

export interface SeriesSummaryStat {
  key: string;
  startVal: number;
  endVal: number;
  windowPct: number;
  excessVsBenchPct: number | null;
  flatDaysPct: number;
  isCashAtIndex: (idx: number) => boolean;
}

/**
 * Converts an equity series into percentage change relative to the first value in the window.
 */
export function rebaseSeriesToPct(values: number[]): number[] {
  if (values.length === 0) return [];
  const base = values[0];
  if (!Number.isFinite(base) || Math.abs(base) < 1e-9) {
    return values.map(() => 0);
  }
  return values.map((v) => ((v - base) / base) * 100);
}

/**
 * Computes strategy percentage return minus benchmark percentage return from window start.
 */
export function computeExcessVsBenchmark(
  strategyValues: number[],
  benchmarkValues: number[],
): number[] {
  const sPct = rebaseSeriesToPct(strategyValues);
  const bPct = rebaseSeriesToPct(benchmarkValues);
  const len = Math.min(sPct.length, bPct.length);
  const out: number[] = [];
  for (let i = 0; i < len; i++) {
    out.push(sPct[i] - bPct[i]);
  }
  return out;
}

/**
 * Generates clean, human-readable rounded axis ticks spanning [minRaw, maxRaw].
 */
export function computeNiceTicks(
  minRaw: number,
  maxRaw: number,
  targetSteps = 4,
  options?: { pinTopZero?: boolean; minSpan?: number },
): { min: number; max: number; ticks: number[] } {
  let lo = Number.isFinite(minRaw) ? minRaw : 0;
  let hi = Number.isFinite(maxRaw) ? maxRaw : 1;

  if (options?.pinTopZero) {
    hi = 0;
    lo = Math.min(lo, -(options.minSpan ?? 2));
  } else if (hi - lo < (options?.minSpan ?? 1e-6)) {
    const pad = (options?.minSpan ?? 1) / 2;
    lo -= pad;
    hi += pad;
  }

  const rawSpan = hi - lo;
  const roughStep = rawSpan / Math.max(2, targetSteps);
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / magnitude;

  let niceNorm = 1;
  if (norm <= 1) niceNorm = 1;
  else if (norm <= 2) niceNorm = 2;
  else if (norm <= 2.5) niceNorm = 2.5;
  else if (norm <= 5) niceNorm = 5;
  else niceNorm = 10;

  const step = niceNorm * magnitude;
  const tickMin = Math.floor(lo / step) * step;
  const tickMax = options?.pinTopZero ? 0 : Math.ceil(hi / step) * step;

  const ticks: number[] = [];
  // Guard against floating point drift and runaway loops
  const count = Math.min(12, Math.max(2, Math.round((tickMax - tickMin) / step)));
  for (let i = 0; i <= count; i++) {
    const v = tickMin + i * step;
    ticks.push(Math.abs(v) < step * 1e-6 ? 0 : Number(v.toFixed(6)));
  }
  if (options?.pinTopZero && ticks[ticks.length - 1] !== 0) {
    ticks.push(0);
  }

  return {
    min: ticks[0],
    max: ticks[ticks.length - 1],
    ticks,
  };
}

/**
 * Formats a Rupee equity tick cleanly (e.g., ₹9.0L, ₹9.5L, ₹10L, ₹10.5L).
 */
export function formatInrTickCompact(value: number): string {
  const lakhs = value / 100_000;
  const abs = Math.abs(lakhs);
  if (abs >= 100) {
    return `₹${(lakhs / 100).toFixed(1)}Cr`;
  }
  const rounded = Math.abs(lakhs - Math.round(lakhs)) < 0.01 ? lakhs.toFixed(0) : lakhs.toFixed(1);
  return `₹${rounded}L`;
}

/**
 * Formats Rupee equity with consistent precision for summary cards and direct labels
 * (e.g., ₹10.57L, ₹10.00L, ₹9.97L) so adjacent strategies stay unambiguously distinguishable.
 */
export function formatInrLakhsExact(value: number): string {
  const lakhs = value / 100_000;
  if (Math.abs(lakhs) >= 100) {
    return `₹${(lakhs / 100).toFixed(2)}Cr`;
  }
  return `₹${lakhs.toFixed(2)}L`;
}

/**
 * Shortens verbose strategy labels for right-gutter end-of-line chart labels.
 */
export function shortenSeriesLabel(key: string, fallback: string): string {
  if (key === 'benchmark') return 'Nifty 50';
  if (key === 'relative_strength_long_short') return 'Long-Short';
  if (key === 'prob_topk_momentum') return 'Top-K';
  if (key === 'vol_filtered_risk_managed') return 'Vol-Filtered';
  if (key === 'strategy') return 'Strategy';
  return fallback.length > 14 ? `${fallback.slice(0, 12)}…` : fallback;
}

/**
 * Identifies flat consecutive stretches across non-benchmark series (typically 100% cash / T-Bill pauses)
 * so non-quant viewers immediately understand why colored lines go horizontal.
 */
export function detectFlatCashSpans(
  series: SeriesPointInput[],
  minConsecutive = 12,
  relativeTol = 0.00015,
): FlatCashSpan[] {
  const stratSeries = series.filter((s) => s.key !== 'benchmark' && s.values.length > 0);
  const bench = series.find((s) => s.key === 'benchmark');
  if (stratSeries.length === 0) return [];

  const n = Math.min(...stratSeries.map((s) => s.values.length));
  if (n < minConsecutive + 1) return [];

  // A step i is "flat" when ALL active non-benchmark strategies barely move between i-1 and i
  const isFlatStep = new Array<boolean>(n).fill(false);
  for (let i = 1; i < n; i++) {
    isFlatStep[i] = stratSeries.every((s) => {
      const prev = s.values[i - 1];
      const curr = s.values[i];
      if (!Number.isFinite(prev) || !Number.isFinite(curr) || Math.abs(prev) < 1e-6) return true;
      return Math.abs(curr - prev) / Math.abs(prev) <= relativeTol;
    });
  }

  const spans: FlatCashSpan[] = [];
  let start = -1;
  for (let i = 1; i <= n; i++) {
    const flat = i < n && isFlatStep[i];
    if (flat && start === -1) {
      start = i - 1;
    } else if (!flat && start !== -1) {
      const end = i - 1;
      const days = end - start + 1;
      if (days >= minConsecutive) {
        let benchReturnPct: number | null = null;
        if (bench && bench.values[start] > 0 && Number.isFinite(bench.values[end])) {
          benchReturnPct = ((bench.values[end] - bench.values[start]) / bench.values[start]) * 100;
        }
        const label =
          benchReturnPct !== null && Math.abs(benchReturnPct) >= 1.5
            ? `In cash · Nifty ${benchReturnPct > 0 ? '+' : ''}${benchReturnPct.toFixed(1)}%`
            : `In cash · ${days}d pause`;
        spans.push({ startIdx: start, endIdx: end, days, benchReturnPct, label });
      }
      start = -1;
    }
  }
  return spans;
}

/**
 * Per-series summary stats for legend readouts and flat/cash day fraction.
 */
export function computeSeriesFlatFraction(values: number[], relativeTol = 0.00015): number {
  if (values.length < 2) return 0;
  let flatCount = 0;
  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1];
    const curr = values[i];
    if (Math.abs(prev) > 1e-6 && Math.abs(curr - prev) / Math.abs(prev) <= relativeTol) {
      flatCount += 1;
    }
  }
  return (flatCount / (values.length - 1)) * 100;
}

/**
 * Computes whether index `idx` lies inside a multi-day flat stretch for a single series.
 */
export function isSeriesFlatAt(
  values: number[],
  idx: number,
  window = 2,
  relativeTol = 0.00015,
): boolean {
  if (values.length < 3 || idx < 0 || idx >= values.length) return false;
  const lo = Math.max(1, idx - window + 1);
  const hi = Math.min(values.length - 1, idx + 1);
  if (hi < lo) return false;
  for (let i = lo; i <= hi; i++) {
    const prev = values[i - 1];
    const curr = values[i];
    if (Math.abs(prev) > 1e-6 && Math.abs(curr - prev) / Math.abs(prev) > relativeTol) {
      return false;
    }
  }
  return true;
}

/**
 * Picks up to 2 high-signal moment pins (e.g., worst benchmark dip & peak excess lead) for Story notes.
 */
export function detectKeyMoments(
  dates: string[],
  plottedSeries: Array<SeriesPointInput & { plotted: number[] }>,
  mode: 'pct' | 'equity' | 'excess' | 'drawdown',
): KeyMomentPin[] {
  if (dates.length < 10 || plottedSeries.length === 0) return [];
  const pins: KeyMomentPin[] = [];
  const bench = plottedSeries.find((s) => s.key === 'benchmark');
  const strategies = plottedSeries.filter((s) => s.key !== 'benchmark');

  if (mode === 'drawdown') {
    if (bench && bench.plotted.length > 0) {
      let minIdx = 0;
      for (let i = 1; i < bench.plotted.length; i++) {
        if (bench.plotted[i] < bench.plotted[minIdx]) minIdx = i;
      }
      if (bench.plotted[minIdx] < -1.0) {
        pins.push({
          id: 'bench-dd-low',
          seriesKey: bench.key,
          idx: minIdx,
          value: bench.plotted[minIdx],
          label: `Nifty worst ${bench.plotted[minIdx].toFixed(1)}%`,
          detail: dates[minIdx] ?? '',
          color: bench.color,
          kind: 'trough',
        });
      }
    }
    return pins;
  }

  if (mode === 'excess') {
    let bestLead = { series: strategies[0], idx: 0, val: -Infinity };
    for (const s of strategies) {
      for (let i = 1; i < s.plotted.length; i++) {
        if (s.plotted[i] > bestLead.val) {
          bestLead = { series: s, idx: i, val: s.plotted[i] };
        }
      }
    }
    if (bestLead.series && bestLead.val > 0.5) {
      pins.push({
        id: 'peak-lead',
        seriesKey: bestLead.series.key,
        idx: bestLead.idx,
        value: bestLead.val,
        label: `Peak lead +${bestLead.val.toFixed(1)} pts`,
        detail: dates[bestLead.idx] ?? '',
        color: bestLead.series.color,
        kind: 'lead',
      });
    }
    return pins;
  }

  // pct or equity modes: mark Nifty low (if meaningful drop) and Nifty high
  if (bench && bench.plotted.length > 0) {
    let minIdx = 0;
    let maxIdx = 0;
    for (let i = 1; i < bench.plotted.length; i++) {
      if (bench.plotted[i] < bench.plotted[minIdx]) minIdx = i;
      if (bench.plotted[i] > bench.plotted[maxIdx]) maxIdx = i;
    }
    const fmt = (v: number) =>
      mode === 'equity' ? formatInrTickCompact(v) : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;

    if (minIdx !== 0 && minIdx !== dates.length - 1) {
      pins.push({
        id: 'bench-low',
        seriesKey: bench.key,
        idx: minIdx,
        value: bench.plotted[minIdx],
        label: `Nifty low ${fmt(bench.plotted[minIdx])}`,
        detail: dates[minIdx] ?? '',
        color: bench.color,
        kind: 'trough',
      });
    }
    if (
      maxIdx !== minIdx &&
      Math.abs(maxIdx - minIdx) > dates.length * 0.14 &&
      maxIdx !== 0 &&
      maxIdx !== dates.length - 1
    ) {
      pins.push({
        id: 'bench-high',
        seriesKey: bench.key,
        idx: maxIdx,
        value: bench.plotted[maxIdx],
        label: `Nifty high ${fmt(bench.plotted[maxIdx])}`,
        detail: dates[maxIdx] ?? '',
        color: bench.color,
        kind: 'peak',
      });
    }
  }
  return pins.slice(0, 2);
}

/**
 * Collision-avoidance vertical spacing solver for right-gutter end-of-line labels.
 */
export function spaceEndLabels(
  items: Omit<EndLabelItem, 'y'>[],
  minGap: number,
  topBound: number,
  bottomBound: number,
): EndLabelItem[] {
  if (items.length === 0) return [];
  const sorted = [...items]
    .sort((a, b) => a.targetY - b.targetY)
    .map((it) => ({
      ...it,
      y: Math.max(topBound, Math.min(bottomBound, it.targetY)),
    }));

  // Forward push-down pass
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].y - sorted[i - 1].y < minGap) {
      sorted[i].y = sorted[i - 1].y + minGap;
    }
  }

  // Backward push-up pass if bottom overflows
  const overflow = sorted[sorted.length - 1].y - bottomBound;
  if (overflow > 0) {
    sorted[sorted.length - 1].y = bottomBound;
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i + 1].y - sorted[i].y < minGap) {
        sorted[i].y = Math.max(topBound, sorted[i + 1].y - minGap);
      }
    }
  }

  // Re-clamp top if overly dense
  if (sorted[0].y < topBound) {
    sorted[0].y = topBound;
    for (let i = 1; i < sorted.length; i++) {
      sorted[i].y = Math.min(bottomBound, Math.max(sorted[i].y, sorted[i - 1].y + minGap));
    }
  }

  return sorted;
}

/**
 * Builds a concise 1-sentence plain-English headline summarizing what happened in this window.
 */
export function buildPlainEnglishTakeaway(
  series: SeriesPointInput[],
  flatSpans: FlatCashSpan[],
  mode: 'pct' | 'equity' | 'excess' | 'drawdown',
  maxDrawdownOfBench: number,
): string {
  const bench = series.find((s) => s.key === 'benchmark' && s.values.length >= 2);
  const strategies = series.filter((s) => s.key !== 'benchmark' && s.values.length >= 2);

  if (strategies.length === 0 && !bench) {
    return 'Select at least one series from the legend below to compare outcomes.';
  }

  const getPct = (vals: number[]) => {
    const first = vals[0];
    const last = vals[vals.length - 1];
    return first > 0 ? ((last - first) / first) * 100 : 0;
  };

  const benchPct = bench ? getPct(bench.values) : null;
  const ranked = strategies
    .map((s) => ({
      name: shortenSeriesLabel(s.key, s.label),
      pct: getPct(s.values),
      flatPct: computeSeriesFlatFraction(s.values),
    }))
    .sort((a, b) => b.pct - a.pct);

  const fmtPct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;

  if (mode === 'drawdown') {
    const stratMinDd = strategies.map((s) => {
      let peak = s.values[0] || 1;
      let worst = 0;
      for (const v of s.values) {
        if (v > peak) peak = v;
        if (peak > 0) worst = Math.min(worst, ((v / peak) - 1) * 100);
      }
      return { name: shortenSeriesLabel(s.key, s.label), worst };
    });
    const calmest = stratMinDd.sort((a, b) => b.worst - a.worst)[0];
    if (bench && calmest) {
      return `Nifty 50 fell up to ${maxDrawdownOfBench.toFixed(1)}% from its peak, while ${calmest.name} stayed within ${calmest.worst.toFixed(1)}%.`;
    }
    return `Depth below each curve's own high-water mark across this window.`;
  }

  if (mode === 'excess' && bench && ranked.length > 0) {
    const best = ranked[0];
    const spread = best.pct - benchPct!;
    const leadWord = spread >= 0 ? 'ahead of' : 'behind';
    return `Green areas mark days ahead of Nifty 50; ${best.name} finished ${Math.abs(spread).toFixed(1)} pts ${leadWord} the index in this window.`;
  }

  if (ranked.length > 0 && benchPct !== null) {
    const best = ranked[0];
    const flatSpanDays = flatSpans.reduce((sum, sp) => sum + sp.days, 0);
    const totalDays = strategies[0]?.values.length ?? 0;
    const cashNote =
      totalDays > 0 && flatSpanDays / totalDays >= 0.25
        ? ` — flat shaded stretches show cash pauses`
        : '';

    if (benchPct < 0 && best.pct > benchPct + 0.5) {
      return `From window start, Nifty 50 moved ${fmtPct(benchPct)} while ${best.name} finished ${fmtPct(best.pct)}${cashNote}.`;
    }
    return `Rebased to this window's start: ${best.name} finished ${fmtPct(best.pct)} vs Nifty 50 at ${fmtPct(benchPct)}${cashNote}.`;
  }

  if (benchPct !== null) {
    return `Nifty 50 moved ${fmtPct(benchPct)} across the selected window.`;
  }
  return `Showing ${strategies.length} active curve${strategies.length === 1 ? '' : 's'} across the selected window.`;
}
