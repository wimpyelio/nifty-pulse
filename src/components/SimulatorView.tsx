import { useMemo, useState, type CSSProperties } from 'react';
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

interface SimulatorViewProps {
  payload: SimulatorPayload;
  defaultThreshold: number;
  dateRange: DateRangeOption;
  onDateRangeChange: (next: DateRangeOption) => void;
}

const DEFAULT_PARAMS = (threshold: number): SimParams => ({
  mode: 'vol_filtered',
  threshold,
  maxPositions: 10,
  costBpsPerSide: 15,
  stopLossPct: -0.04,
  useVixFilter: true,
  minBreadth: 3,
});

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
}: SimulatorViewProps) {
  const [params, setParams] = useState<SimParams>(() => DEFAULT_PARAMS(defaultThreshold));

  const result = useMemo(
    () => simulateCustomStrategy(payload, params),
    [payload, params],
  );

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
                  <option value="prob_topk">Probability Top-K Momentum (Long)</option>
                  <option value="vol_filtered">Vol-Filtered Risk-Managed (Inv-Vol Long)</option>
                  <option value="long_short">Market-Neutral Long-Short Spread</option>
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

              <label className="flex items-center justify-between pt-3 border-t border-[var(--rule)] cursor-pointer">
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

            <EquityChart
              dates={chartDates}
              series={chartSeries}
              title="Fig 2. Live Simulated Equity Curve vs Nifty 50"
              subtitle={`Synced with active date range · ${params.costBpsPerSide * 2} bps round-trip friction`}
              height={280}
              dateRange={dateRange}
              onDateRangeChange={onDateRangeChange}
              showInlineRangeBar
            />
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
                Realized 5-day net returns after {params.costBpsPerSide * 2} bps round-trip costs.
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
