import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { SimulatorPayload } from '../types/nifty';
import type { DateRangeOption } from '../utils/dateRange';
import {
  computeCostThresholdGrid,
  DEFAULT_SENSITIVITY_COSTS,
  DEFAULT_SENSITIVITY_THRESHOLDS,
} from '../utils/riskAnalytics';
import {
  formatInr,
  formatSignedPct,
  simulateCustomStrategy,
  type SimParams,
  type SimStrategyMode,
} from '../utils/simulator';
import { EquityChart } from './EquityChart';
import { SpecSheetSection } from './SpecSheetSection';

export interface SimulatorPresetRequest {
  seq: number;
  reset?: boolean;
  params?: Partial<SimParams>;
}

interface SimulatorViewProps {
  payload: SimulatorPayload;
  defaultThreshold: number;
  dateRange: DateRangeOption;
  onDateRangeChange: (next: DateRangeOption) => void;
  presetRequest?: SimulatorPresetRequest | null;
  isPinned?: boolean;
  onTogglePin?: (sectionId: string) => void;
}

const DEFAULT_PARAMS = (threshold: number): SimParams => ({
  mode: 'vol_filtered',
  threshold,
  maxPositions: 10,
  costBpsPerSide: 15,
  stopLossPct: -0.04,
  useVixFilter: true,
  minBreadth: 3,
  rebalanceEveryPeriods: 1,
  rankExitBuffer: 0,
  retainHeld: true,
});

const HOLD_OPTIONS: Array<{ value: 1 | 2 | 3 | 4; label: string }> = [
  { value: 1, label: '5d' },
  { value: 2, label: '10d' },
  { value: 3, label: '15d' },
  { value: 4, label: '20d' },
];

const BUFFER_OPTIONS = [0, 5, 10, 15] as const;

function sensitivityHeatStyle(cagrPct: number): CSSProperties {
  if (cagrPct >= 0.5) {
    return { backgroundColor: 'var(--pos-heat-2)', color: 'var(--pos)' };
  }
  if (cagrPct >= 0) {
    return { backgroundColor: 'var(--pos-heat-1)', color: 'var(--pos)' };
  }
  if (cagrPct <= -1.0) {
    return { backgroundColor: 'var(--neg-heat-2)', color: 'var(--neg)' };
  }
  return { backgroundColor: 'var(--neg-heat-1)', color: 'var(--neg)' };
}

export function SimulatorView({
  payload,
  defaultThreshold,
  dateRange,
  onDateRangeChange,
  presetRequest,
  isPinned,
  onTogglePin,
}: SimulatorViewProps) {
  const [params, setParams] = useState<SimParams>(() => DEFAULT_PARAMS(defaultThreshold));

  useEffect(() => {
    if (!presetRequest) return;
    if (presetRequest.reset) {
      setParams(DEFAULT_PARAMS(defaultThreshold));
    } else if (presetRequest.params) {
      setParams((prev) => ({ ...prev, ...presetRequest.params }));
    }
  }, [presetRequest, defaultThreshold]);

  const result = useMemo(
    () => simulateCustomStrategy(payload, params),
    [payload, params],
  );

  const legacyBaseline = useMemo(
    () =>
      simulateCustomStrategy(payload, {
        ...params,
        rebalanceEveryPeriods: 1,
        rankExitBuffer: 0,
        retainHeld: false,
      }),
    [
      payload,
      params.mode,
      params.threshold,
      params.maxPositions,
      params.costBpsPerSide,
      params.stopLossPct,
      params.useVixFilter,
      params.minBreadth,
    ],
  );

  const turnoverAblation = useMemo(() => {
    const configs: Array<{
      label: string;
      rebal: 1 | 2 | 3 | 4;
      buf: number;
      retain: boolean;
    }> = [
      { label: '5d forced-churn (legacy)', rebal: 1, buf: 0, retain: false },
      { label: '5d retain · buf 0', rebal: 1, buf: 0, retain: true },
      { label: '5d retain · buf 10', rebal: 1, buf: 10, retain: true },
      { label: '10d retain · buf 0', rebal: 2, buf: 0, retain: true },
      { label: '10d retain · buf 10', rebal: 2, buf: 10, retain: true },
      { label: '15d retain · buf 10', rebal: 3, buf: 10, retain: true },
      { label: '20d retain · buf 0', rebal: 4, buf: 0, retain: true },
    ];
    const rows = configs.map((cfg) => {
      const sim = simulateCustomStrategy(payload, {
        ...params,
        rebalanceEveryPeriods: cfg.rebal,
        rankExitBuffer: cfg.buf,
        retainHeld: cfg.retain,
      });
      return { ...cfg, sim };
    });
    const baseCost = rows[0]?.sim.totalCostPaidInr || 0;
    return rows.map((r) => ({
      ...r,
      savedPct: baseCost > 0 ? ((baseCost - r.sim.totalCostPaidInr) / baseCost) * 100 : 0,
    }));
  }, [
    payload,
    params.mode,
    params.threshold,
    params.maxPositions,
    params.costBpsPerSide,
    params.stopLossPct,
    params.useVixFilter,
    params.minBreadth,
  ]);

  const costSavedInr = legacyBaseline.totalCostPaidInr - result.totalCostPaidInr;
  const costSavedPct =
    legacyBaseline.totalCostPaidInr > 0
      ? (costSavedInr / legacyBaseline.totalCostPaidInr) * 100
      : 0;

  const sensitivityGrid = useMemo(
    () =>
      computeCostThresholdGrid(
        payload,
        params,
        DEFAULT_SENSITIVITY_COSTS,
        DEFAULT_SENSITIVITY_THRESHOLDS,
      ),
    [
      payload,
      params.mode,
      params.maxPositions,
      params.stopLossPct,
      params.useVixFilter,
      params.minBreadth,
      params.rebalanceEveryPeriods,
      params.rankExitBuffer,
      params.retainHeld,
    ],
  );

  const chartDates = useMemo(() => result.curve.map((pt) => pt.date), [result.curve]);
  const chartSeries = useMemo(
    () => [
      {
        key: 'strategy',
        label: 'Simulated Strategy (Exact Capital)',
        color: 'var(--chart-ls)',
        values: result.curve.map((pt) => pt.strategyEquity),
      },
      {
        key: 'benchmark',
        label: 'Nifty 50 Buy & Hold (^NSEI)',
        color: 'var(--chart-bench)',
        dashed: true,
        values: result.curve.map((pt) => pt.benchmarkEquity),
      },
    ],
    [result.curve],
  );

  const resetDefaults = () => setParams(DEFAULT_PARAMS(defaultThreshold));

  return (
    <SpecSheetSection
      id="simulator"
      number="06"
      title="Strategy Simulator & Cost Sensitivity"
      description={`Interactive stress test over ${payload.rebalance_periods.length} weekly out-of-sample rebalance periods and 55 NSE stocks. Adjust parameters or click any Cost × Threshold matrix cell below.`}
      isPinned={isPinned}
      onTogglePin={onTogglePin}
    >
      <div className="max-w-[1060px] space-y-8">
        {/* Reset action bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 max-w-[780px]">
          <span className="text-xs text-[var(--ink-muted)] num">
            Active in {result.activePeriods} of {result.totalPeriods} periods · Avg {result.avgPositions.toFixed(2)} positions
          </span>
          <button
            type="button"
            onClick={resetDefaults}
            className="px-3 py-1.5 text-xs font-medium text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule-strong)] rounded-sm hover:border-[var(--accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Reset to Pipeline Defaults
          </button>
        </div>

        {/* Parameters + Live Spec Sheet + Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Parameter Controls */}
          <section className="lg:col-span-4 border border-[var(--rule)] bg-[var(--surface)] rounded-md p-5 space-y-4">
            <div className="pb-3 border-b border-[var(--rule)]">
              <h3 className="text-sm font-semibold text-[var(--ink)]">Execution Parameters</h3>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Exact ₹10,00,000 portfolio accounting over frozen test probabilities.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="sim-mode" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                  Strategy Architecture
                </label>
                <select
                  id="sim-mode"
                  value={params.mode}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, mode: e.target.value as SimStrategyMode }))
                  }
                  className="w-full rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] px-3 py-2 text-xs sm:text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                >
                  <option value="prob_topk">Top-K Momentum (Long)</option>
                  <option value="vol_filtered">Vol-Filtered (Inv-Vol Long)</option>
                  <option value="long_short">Long-Short Spread</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="sim-threshold" className="font-medium text-[var(--ink-secondary)]">
                    Probability Threshold (τ)
                  </label>
                  <span className="num font-semibold text-[var(--accent)]">
                    {params.threshold.toFixed(2)}
                  </span>
                </div>
                <input
                  id="sim-threshold"
                  type="range"
                  min={0.50}
                  max={0.62}
                  step={0.01}
                  value={params.threshold}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, threshold: Number(e.target.value) }))
                  }
                  className="w-full accent-[var(--accent)] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-[var(--ink-muted)] num">
                  <span>0.50</span>
                  <span>0.56</span>
                  <span>0.62</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="sim-maxpos" className="font-medium text-[var(--ink-secondary)]">
                    Max Positions (K)
                  </label>
                  <span className="num font-semibold text-[var(--ink)]">{params.maxPositions}</span>
                </div>
                <input
                  id="sim-maxpos"
                  type="range"
                  min={4}
                  max={16}
                  step={2}
                  value={params.maxPositions}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, maxPositions: Number(e.target.value) }))
                  }
                  className="w-full accent-[var(--accent)] cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="sim-cost" className="font-medium text-[var(--ink-secondary)]">
                    Cost / Side
                  </label>
                  <span className="num font-semibold text-[var(--ink)]">
                    {params.costBpsPerSide} bps ({params.costBpsPerSide * 2} RT)
                  </span>
                </div>
                <input
                  id="sim-cost"
                  type="range"
                  min={0}
                  max={35}
                  step={5}
                  value={params.costBpsPerSide}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, costBpsPerSide: Number(e.target.value) }))
                  }
                  className="w-full accent-[var(--accent)] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-[var(--ink-muted)] num">
                  <span>0 bps</span>
                  <span>15 bps (NSE)</span>
                  <span>35 bps</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sim-stop" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                    Stop-Loss
                  </label>
                  <select
                    id="sim-stop"
                    value={params.stopLossPct === null ? 'none' : String(params.stopLossPct)}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        stopLossPct: e.target.value === 'none' ? null : Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] px-2.5 py-2 text-xs text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  >
                    <option value="none">Disabled</option>
                    <option value="-0.02">-2.0% Tight</option>
                    <option value="-0.04">-4.0% Standard</option>
                    <option value="-0.06">-6.0% Wide</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="sim-breadth" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                    Min Breadth
                  </label>
                  <select
                    id="sim-breadth"
                    value={params.minBreadth}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, minBreadth: Number(e.target.value) }))
                    }
                    className="w-full rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] px-2.5 py-2 text-xs text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  >
                    <option value={1}>1+ Stock</option>
                    <option value={2}>2+ Stocks</option>
                    <option value={3}>3+ Stocks</option>
                    <option value={5}>5+ Stocks</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-[var(--ink-secondary)]">Holding Horizon</span>
                  <span className="num text-[var(--ink-muted)]">
                    {(params.rebalanceEveryPeriods ?? 1) * 5} trading days
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm" role="group" aria-label="Holding horizon">
                  {HOLD_OPTIONS.map((opt) => {
                    const active = (params.rebalanceEveryPeriods ?? 1) === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`hold-btn-${opt.label}`}
                        onClick={() => setParams((p) => ({ ...p, rebalanceEveryPeriods: opt.value }))}
                        className={`py-1 text-xs font-medium rounded-xs cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--surface)] text-[var(--accent)] border border-[var(--rule-strong)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-[var(--ink-secondary)]">Rank Hysteresis Buffer</span>
                  <span className="num text-[var(--ink-muted)]">
                    Keep Top {params.maxPositions + (params.rankExitBuffer ?? 0)}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm" role="group" aria-label="Rank hysteresis buffer">
                  {BUFFER_OPTIONS.map((buf) => {
                    const active = (params.rankExitBuffer ?? 0) === buf;
                    return (
                      <button
                        key={buf}
                        type="button"
                        data-testid={`buf-btn-${buf}`}
                        onClick={() => setParams((p) => ({ ...p, rankExitBuffer: buf }))}
                        className={`py-1 text-xs font-medium rounded-xs cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--surface)] text-[var(--accent)] border border-[var(--rule-strong)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                        }`}
                      >
                        +{buf}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center justify-between pt-3 border-t border-[var(--rule)] cursor-pointer">
                <span className="text-xs font-medium text-[var(--ink-secondary)]">
                  Retain Continuing Positions (No Self-Churn)
                </span>
                <input
                  type="checkbox"
                  data-testid="toggle-retain-held"
                  checked={params.retainHeld ?? true}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, retainHeld: e.target.checked }))
                  }
                  className="h-4 w-4 rounded-xs border-[var(--rule-strong)] accent-[var(--accent)]"
                />
              </label>

              <label className="flex items-center justify-between pt-2 border-t border-dashed border-[var(--rule)] cursor-pointer">
                <span className="text-xs font-medium text-[var(--ink-secondary)]">
                  India VIX Stress Filter (0.5× if VIX z &gt; 1.5)
                </span>
                <input
                  type="checkbox"
                  checked={params.useVixFilter}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, useVixFilter: e.target.checked }))
                  }
                  className="h-4 w-4 rounded-xs border-[var(--rule-strong)] accent-[var(--accent)]"
                />
              </label>
            </div>
          </section>

          {/* Live Metrics Spec Strip + Equity Chart */}
          <div className="lg:col-span-8 space-y-5">
            <dl className="border border-[var(--rule)] bg-[var(--surface)] rounded-md grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--rule)]">
              <div className="p-4 min-w-0">
                <dt className="text-xs text-[var(--ink-muted)] whitespace-nowrap truncate">
                  <span className="num font-semibold text-[var(--accent)] mr-1">01</span>Simulated CAGR
                </dt>
                <dd
                  data-testid="sim-cagr"
                  className="num text-xl font-semibold mt-1"
                  style={{ color: result.cagrPct >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                >
                  {formatSignedPct(result.cagrPct)}
                </dd>
                <div className="text-[11px] text-[var(--ink-muted)] num mt-1">
                  {formatInr(result.finalEquityInr)}
                </div>
              </div>

              <div className="p-4 min-w-0">
                <dt className="text-xs text-[var(--ink-muted)] whitespace-nowrap truncate">
                  <span className="num font-semibold text-[var(--accent)] mr-1">02</span>Sharpe Ratio
                </dt>
                <dd data-testid="sim-sharpe" className="num text-xl font-semibold text-[var(--ink)] mt-1">
                  {result.sharpeRatio.toFixed(3)}
                </dd>
                <div className="text-[11px] text-[var(--ink-muted)] num mt-1">
                  Vol {result.annVolPct.toFixed(2)}%
                </div>
              </div>

              <div className="p-4 min-w-0">
                <dt className="text-xs text-[var(--ink-muted)] whitespace-nowrap truncate">
                  <span className="num font-semibold text-[var(--accent)] mr-1">03</span>Max Drawdown
                </dt>
                <dd
                  data-testid="sim-maxdd"
                  className="num text-xl font-semibold mt-1"
                  style={{ color: 'var(--neg)' }}
                >
                  {formatSignedPct(result.maxDrawdownPct)}
                </dd>
                <div className="text-[11px] text-[var(--ink-muted)] num mt-1">
                  Nifty {formatSignedPct(result.benchmarkMaxDrawdownPct)}
                </div>
              </div>

              <div className="p-4 min-w-0">
                <dt className="text-xs text-[var(--ink-muted)] whitespace-nowrap truncate">
                  <span className="num font-semibold text-[var(--accent)] mr-1">04</span>Executed Trades
                </dt>
                <dd data-testid="sim-trades" className="num text-xl font-semibold text-[var(--accent)] mt-1">
                  {result.totalTrades}
                </dd>
                <div className="text-[11px] text-[var(--ink-muted)] num mt-1">
                  Win {result.winRatePct.toFixed(1)}% · PF {result.profitFactor.toFixed(2)}
                </div>
              </div>
            </dl>

            {/* Friction Paid & Cost Savings Strip */}
            <div
              data-testid="sim-friction-strip"
              className="border border-[var(--rule)] bg-[var(--surface-subtle)] rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                <span>
                  <span className="text-[var(--ink-muted)] mr-1.5">Gross CAGR</span>
                  <span className="num font-medium text-[var(--ink)]">{formatSignedPct(result.grossCagrPct)}</span>
                </span>
                <span>
                  <span className="text-[var(--ink-muted)] mr-1.5">Friction Paid</span>
                  <span className="num font-medium text-[var(--neg)]" data-testid="sim-cost-paid">
                    {formatInr(result.totalCostPaidInr)}
                  </span>
                </span>
                <span>
                  <span className="text-[var(--ink-muted)] mr-1.5">Turnover</span>
                  <span className="num font-medium text-[var(--ink)]">{result.turnoverMultiple.toFixed(1)}×</span>
                </span>
              </div>
              <div className="num font-medium">
                {costSavedInr > 0 ? (
                  <span style={{ color: 'var(--pos)' }}>
                    Saves {formatInr(costSavedInr)} ({costSavedPct.toFixed(1)}%) vs 5d forced-churn
                  </span>
                ) : costSavedInr < 0 ? (
                  <span style={{ color: 'var(--neg)' }}>
                    Adds {formatInr(Math.abs(costSavedInr))} ({Math.abs(costSavedPct).toFixed(1)}%) vs 5d forced-churn
                  </span>
                ) : (
                  <span className="text-[var(--ink-muted)]">
                    Baseline 5d forced-churn ({formatInr(legacyBaseline.totalCostPaidInr)})
                  </span>
                )}
              </div>
            </div>

            <EquityChart
              dates={chartDates}
              series={chartSeries}
              title="Fig 2. Live Simulated Equity Curve vs Nifty 50"
              subtitle={`Synced with active date range · ${(params.rebalanceEveryPeriods ?? 1) * 5}d hold · buf +${params.rankExitBuffer ?? 0} · ${params.costBpsPerSide * 2} bps RT`}
              height={280}
              dateRange={dateRange}
              onDateRangeChange={onDateRangeChange}
              showInlineRangeBar
            />
          </div>
        </div>

        {/* Turnover & Holding-Period Ablation Table */}
        <div className="border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[var(--rule)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Turnover Reduction Ablation (Live on Active Strategy)
              </h3>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Diagnostic test-window grid. Select production holding horizon &amp; hysteresis buffer strictly on Validation (2023–2024) to avoid hindsight bias.
              </p>
            </div>
            <span className="num text-xs text-[var(--ink-muted)] whitespace-nowrap">
              Click a row to apply
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  <th className="sticky-col bg-[var(--surface-subtle)] py-2.5 px-4 border-r border-[var(--rule)]">Configuration</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Gross CAGR</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Net CAGR</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Friction (₹)</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Cost Saved</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Sharpe</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Max DD</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Trades</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)]">
                {turnoverAblation.map((row) => {
                  const selected =
                    (params.rebalanceEveryPeriods ?? 1) === row.rebal &&
                    (params.rankExitBuffer ?? 0) === row.buf &&
                    (params.retainHeld ?? true) === row.retain;
                  return (
                    <tr
                      key={row.label}
                      onClick={() =>
                        setParams((p) => ({
                          ...p,
                          rebalanceEveryPeriods: row.rebal,
                          rankExitBuffer: row.buf,
                          retainHeld: row.retain,
                        }))
                      }
                      style={selected ? { backgroundColor: 'var(--accent-tint)' } : undefined}
                      className="cursor-pointer hover:bg-[var(--surface-subtle)] transition-colors"
                    >
                      <td className="sticky-col py-2.5 px-4 font-medium text-[var(--ink)] whitespace-nowrap border-r border-[var(--rule)]"
                          style={{ backgroundColor: selected ? 'var(--surface-subtle)' : 'var(--surface)' }}>
                        {row.label}
                      </td>
                      <td className="py-2.5 px-3 text-right num text-[var(--ink-secondary)]">
                        {formatSignedPct(row.sim.grossCagrPct)}
                      </td>
                      <td
                        className="py-2.5 px-3 text-right num font-medium"
                        style={{ color: row.sim.cagrPct >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                      >
                        {formatSignedPct(row.sim.cagrPct)}
                      </td>
                      <td className="py-2.5 px-3 text-right num text-[var(--ink-secondary)]">
                        {formatInr(row.sim.totalCostPaidInr)}
                      </td>
                      <td
                        className="py-2.5 px-3 text-right num font-medium"
                        style={{ color: row.savedPct > 0 ? 'var(--pos)' : 'var(--ink-muted)' }}
                      >
                        {row.savedPct > 0 ? `-${row.savedPct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right num text-[var(--ink)]">
                        {row.sim.sharpeRatio.toFixed(3)}
                      </td>
                      <td className="py-2.5 px-3 text-right num" style={{ color: 'var(--neg)' }}>
                        {formatSignedPct(row.sim.maxDrawdownPct)}
                      </td>
                      <td className="py-2.5 px-4 text-right num text-[var(--ink-muted)]">
                        {row.sim.totalTrades}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Cost x Threshold Sensitivity Matrix */}
        <div className="border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[var(--rule)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Cost × Threshold Break-Even Sensitivity Matrix
              </h3>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Click any cell to load its friction (bps/side) and probability threshold (τ) into the simulator.
              </p>
            </div>
            <span className="num text-xs text-[var(--ink-muted)] whitespace-nowrap">
              CAGR / Sharpe / Trades
            </span>
          </div>

          <div className="p-4 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--rule)] text-[var(--ink-muted)]">
                  <th className="sticky-col bg-[var(--surface)] py-2 px-3 text-left font-medium whitespace-nowrap border-r border-[var(--rule)]">
                    Cost / Side (RT)
                  </th>
                  {sensitivityGrid.thresholds.map((tau) => (
                    <th key={tau} className="py-2 px-2 text-center num font-medium whitespace-nowrap">
                      τ = {tau.toFixed(2)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)]">
                {sensitivityGrid.rows.map((row, rIdx) => {
                  const cost = sensitivityGrid.costs[rIdx];
                  return (
                    <tr key={cost}>
                      <td className="sticky-col bg-[var(--surface)] py-2.5 px-3 num font-medium text-[var(--ink)] whitespace-nowrap border-r border-[var(--rule)]">
                        {cost} bps <span className="text-[var(--ink-muted)]">({cost * 2} RT)</span>
                      </td>
                      {row.map((cell) => {
                        const isSelected =
                          params.costBpsPerSide === cell.costBpsPerSide &&
                          Math.abs(params.threshold - cell.threshold) < 1e-6;
                        return (
                          <td key={cell.threshold} className="p-1 border-r border-[var(--rule)] last:border-r-0">
                            <button
                              type="button"
                              data-testid={`sens-cell-${cell.costBpsPerSide}-${cell.threshold.toFixed(2)}`}
                              onClick={() =>
                                setParams((p) => ({
                                  ...p,
                                  costBpsPerSide: cell.costBpsPerSide,
                                  threshold: cell.threshold,
                                }))
                              }
                              style={sensitivityHeatStyle(cell.cagrPct)}
                              className={`w-full py-2 px-2 rounded-xs text-center transition-opacity hover:opacity-90 cursor-pointer ${
                                isSelected ? 'ring-2 ring-[var(--accent)]' : ''
                              }`}
                            >
                              <div className="num font-semibold text-xs">
                                {formatSignedPct(cell.cagrPct, 2)}
                              </div>
                              <div className="num text-[10px] text-[var(--ink-muted)] mt-0.5">
                                SR {cell.sharpeRatio.toFixed(2)} · {cell.totalTrades}t
                              </div>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Simulated Trade Ledger */}
        <div className="border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[var(--rule)] flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Simulated Trade Ledger (Latest 25 of {result.totalTrades} Trades)
              </h3>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Realized holding-period net returns ({(params.rebalanceEveryPeriods ?? 1) * 5}d cadence, earlier on stops) after {params.costBpsPerSide * 2} bps round-trip costs.
              </p>
            </div>
          </div>

          {result.recentTrades.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--ink-muted)]">
              No trades triggered under threshold (τ = {params.threshold.toFixed(2)}) and breadth ({params.minBreadth}+ stocks). Lower the probability threshold or breadth gate to deploy capital.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    <th className="sticky-col bg-[var(--surface-subtle)] py-2.5 px-4 border-r border-[var(--rule)]">
                      Ticker
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Entry</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Exit</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Sector</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Side</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">P(up 5d)</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Net Return</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Net P&amp;L (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rule)]">
                  {result.recentTrades.slice(0, 25).map((tr, idx) => (
                    <tr key={`${tr.entryDate}-${tr.ticker}-${idx}`}>
                      <td className="sticky-col bg-[var(--surface)] py-2.5 px-4 font-mono font-medium text-[var(--ink)] whitespace-nowrap border-r border-[var(--rule)]">
                        {tr.ticker}
                      </td>
                      <td className="py-2.5 px-3 num text-[var(--ink-muted)] whitespace-nowrap">
                        {tr.entryDate}
                      </td>
                      <td className="py-2.5 px-3 num text-[var(--ink-muted)] whitespace-nowrap">
                        {tr.exitDate}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--ink-secondary)] whitespace-nowrap">
                        {tr.sector}
                      </td>
                      <td className="py-2.5 px-3 font-medium whitespace-nowrap">
                        <span style={{ color: tr.side === 'LONG' ? 'var(--pos)' : 'var(--accent)' }}>
                          {tr.side}
                        </span>
                        {tr.stoppedOut && (
                          <span style={{ color: 'var(--neg)' }}> · Stop</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right num text-[var(--ink-secondary)]">
                        {tr.prob.toFixed(4)}
                      </td>
                      <td
                        className="py-2.5 px-3 text-right num font-medium whitespace-nowrap"
                        style={{ color: tr.netReturnPct >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                      >
                        {formatSignedPct(tr.netReturnPct)}
                      </td>
                      <td
                        className="py-2.5 px-4 text-right num font-medium whitespace-nowrap"
                        style={{ color: tr.pnlInr >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                      >
                        {formatInr(tr.pnlInr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </SpecSheetSection>
  );
}
