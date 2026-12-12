import { useMemo, useState } from 'react';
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
        color: '#10b981',
        values: result.curve.map((pt) => pt.strategyEquity),
      },
      {
        key: 'benchmark',
        label: 'Nifty 50 Buy & Hold (^NSEI)',
        color: '#cbd5e1',
        dashed: true,
        values: result.curve.map((pt) => pt.benchmarkEquity),
      },
    ],
    [result.curve],
  );

  const resetDefaults = () => setParams(DEFAULT_PARAMS(defaultThreshold));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-400">
            Interactive Out-of-Sample Stress Test · {payload.rebalance_periods.length} Weekly Rebalance Periods · 55 NSE Stocks
          </p>
          <h1 className="text-2xl font-bold text-slate-100 tracking-tight mt-1">
            Strategy &amp; Friction Sensitivity Simulator
          </h1>
        </div>
        <button
          type="button"
          onClick={resetDefaults}
          className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#0D1422] border border-slate-700 rounded-md hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          Reset to Pipeline Defaults
        </button>
      </div>

      {/* Controls + Live KPI Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Parameter Panel */}
        <section className="lg:col-span-4 bg-[#0D1422] border border-slate-800 rounded-lg p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Execution Parameters</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Recomputes exact ₹10,00,000 portfolio accounting over real out-of-sample model probabilities.
            </p>
          </div>

          <div className="space-y-4 pt-3 border-t border-slate-800">
            <div>
              <label htmlFor="sim-mode" className="block text-xs font-medium text-slate-300 mb-1.5">
                Strategy Architecture
              </label>
              <select
                id="sim-mode"
                value={params.mode}
                onChange={(e) =>
                  setParams((p) => ({ ...p, mode: e.target.value as SimStrategyMode }))
                }
                className="w-full rounded-md border border-slate-700 bg-[#131C2E] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="prob_topk">Probability Top-K Momentum (Long)</option>
                <option value="vol_filtered">Vol-Filtered Risk-Managed (Inv-Vol Long)</option>
                <option value="long_short">Market-Neutral Long-Short Spread</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label htmlFor="sim-threshold" className="font-medium text-slate-300">
                  Probability Threshold (τ)
                </label>
                <span className="num font-semibold text-emerald-400">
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
                className="w-full accent-emerald-500"
              />
              <div className="flex justify-between text-[11px] text-slate-400 num">
                <span>0.50 (Broad)</span>
                <span>0.56</span>
                <span>0.62 (Strict)</span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label htmlFor="sim-maxpos" className="font-medium text-slate-300">
                  Max Concurrent Positions (K)
                </label>
                <span className="num font-semibold text-sky-400">{params.maxPositions}</span>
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
                className="w-full accent-emerald-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label htmlFor="sim-cost" className="font-medium text-slate-300">
                  Transaction Cost (bps per side)
                </label>
                <span className="num font-semibold text-amber-400">
                  {params.costBpsPerSide} bps ({params.costBpsPerSide * 2} bps RT)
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
                className="w-full accent-emerald-500"
              />
              <div className="flex justify-between text-[11px] text-slate-400 num">
                <span>0 bps (Gross)</span>
                <span>15 bps (NSE Delivery)</span>
                <span>35 bps</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="sim-stop" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Protective Stop-Loss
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
                  className="w-full rounded-md border border-slate-700 bg-[#131C2E] px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="none">Disabled</option>
                  <option value="-0.02">-2.0% Tight</option>
                  <option value="-0.04">-4.0% Standard</option>
                  <option value="-0.06">-6.0% Wide</option>
                </select>
              </div>

              <div>
                <label htmlFor="sim-breadth" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Min Signal Breadth
                </label>
                <select
                  id="sim-breadth"
                  value={params.minBreadth}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, minBreadth: Number(e.target.value) }))
                  }
                  className="w-full rounded-md border border-slate-700 bg-[#131C2E] px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value={1}>1+ Stock</option>
                  <option value={2}>2+ Stocks</option>
                  <option value={3}>3+ Stocks</option>
                  <option value={5}>5+ Stocks</option>
                </select>
              </div>
            </div>

            <label className="flex items-center justify-between pt-3 border-t border-slate-800 cursor-pointer">
              <span className="text-xs font-medium text-slate-300">
                India VIX Stress Filter (0.5× when VIX z &gt; 1.5)
              </span>
              <input
                type="checkbox"
                checked={params.useVixFilter}
                onChange={(e) =>
                  setParams((p) => ({ ...p, useVixFilter: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-600 bg-[#131C2E] accent-emerald-500 focus:ring-emerald-500"
              />
            </label>
          </div>
        </section>

        {/* Live Metrics + Chart */}
        <div className="lg:col-span-8 space-y-6">
          <section className="bg-[#0D1422] border border-slate-800 rounded-lg grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-800">
            <div className="p-4">
              <div className="text-xs text-slate-400">Simulated CAGR</div>
              <div
                data-testid="sim-cagr"
                className={`num text-xl font-semibold mt-1 ${
                  result.cagrPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatSignedPct(result.cagrPct)}
              </div>
              <div className="text-[11px] text-slate-400 num mt-1">
                Final: {formatInr(result.finalEquityInr)}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-400">Sharpe Ratio</div>
              <div data-testid="sim-sharpe" className="num text-xl font-semibold text-slate-100 mt-1">
                {result.sharpeRatio.toFixed(3)}
              </div>
              <div className="text-[11px] text-slate-400 num mt-1">
                Ann. Vol: {result.annVolPct.toFixed(2)}%
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-400">Max Drawdown</div>
              <div data-testid="sim-maxdd" className="num text-xl font-semibold text-rose-400 mt-1">
                {formatSignedPct(result.maxDrawdownPct)}
              </div>
              <div className="text-[11px] text-slate-400 num mt-1">
                Nifty 50: {formatSignedPct(result.benchmarkMaxDrawdownPct)}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-400">Executed Trades</div>
              <div data-testid="sim-trades" className="num text-xl font-semibold text-sky-400 mt-1">
                {result.totalTrades}
              </div>
              <div className="text-[11px] text-slate-400 num mt-1">
                Win Rate: {result.winRatePct.toFixed(1)}% · PF {result.profitFactor.toFixed(2)}
              </div>
            </div>
          </section>

          <EquityChart
            dates={chartDates}
            series={chartSeries}
            title="Live Simulated Equity Curve vs Nifty 50"
            subtitle={`Active in ${result.activePeriods} of ${result.totalPeriods} weekly periods · Avg ${result.avgPositions.toFixed(2)} positions held`}
            height={280}
            dateRange={dateRange}
            onDateRangeChange={onDateRangeChange}
          />
        </div>
      </div>

      {/* Cost x Threshold Break-Even Sensitivity Heatmap */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Cost × Threshold Break-Even Sensitivity Heatmap
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Live 4×4 stress grid across NSE delivery friction (bps/side) and probability threshold (τ). Click any cell to load those parameters into the simulator above.
            </p>
          </div>
          <span className="num text-xs text-slate-400 whitespace-nowrap">
            CAGR / Sharpe / Trades
          </span>
        </div>

        <div className="p-4 overflow-x-auto">
          <table className="w-full border-separate border-spacing-1.5 text-xs">
            <thead>
              <tr className="text-slate-400">
                <th className="py-1.5 px-3 text-left font-medium whitespace-nowrap">
                  Cost / Side (RT)
                </th>
                {sensitivityGrid.thresholds.map((tau) => (
                  <th
                    key={tau}
                    className="py-1.5 px-2 text-center num font-medium whitespace-nowrap"
                  >
                    τ = {tau.toFixed(2)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sensitivityGrid.rows.map((row, rIdx) => {
                const cost = sensitivityGrid.costs[rIdx];
                return (
                  <tr key={cost}>
                    <td className="py-2 px-3 num font-medium text-slate-200 whitespace-nowrap">
                      {cost} bps{' '}
                      <span className="text-slate-400">({cost * 2} RT)</span>
                    </td>
                    {row.map((cell) => {
                      const isSelected =
                        params.costBpsPerSide === cell.costBpsPerSide &&
                        Math.abs(params.threshold - cell.threshold) < 1e-6;
                      const cellTone =
                        cell.cagrPct >= 0.5
                          ? 'bg-emerald-500/22 text-emerald-200 hover:bg-emerald-500/30'
                          : cell.cagrPct >= 0
                          ? 'bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
                          : cell.cagrPct <= -1.0
                          ? 'bg-rose-500/22 text-rose-200 hover:bg-rose-500/30'
                          : 'bg-rose-500/12 text-rose-300 hover:bg-rose-500/20';
                      return (
                        <td key={cell.threshold} className="p-0">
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
                            className={`w-full py-2.5 px-2 rounded text-center transition-colors cursor-pointer ${cellTone} ${
                              isSelected
                                ? 'ring-2 ring-emerald-400 ring-offset-1 ring-offset-[#0D1422]'
                                : ''
                            }`}
                          >
                            <div className="num font-semibold text-xs">
                              {formatSignedPct(cell.cagrPct, 2)}
                            </div>
                            <div className="num text-[10px] text-slate-300 mt-0.5">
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
      </section>

      {/* Recent Simulated Trade Ledger */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Simulated Trade Ledger (Latest 50 Trades)</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Shows realized 5-day net returns after {params.costBpsPerSide * 2} bps round-trip transaction costs and stop-loss rules.
            </p>
          </div>
          <span className="num text-xs text-slate-400 whitespace-nowrap">{result.totalTrades} total trades</span>
        </div>

        {result.recentTrades.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No trades triggered under current threshold (τ = {params.threshold.toFixed(2)}) and breadth ({params.minBreadth}+ stocks) settings. Lower the probability threshold or breadth gate to deploy capital.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800 bg-[#131C2E] text-xs font-medium text-slate-400">
                  <th className="py-2.5 px-5">Entry Date</th>
                  <th className="py-2.5 px-4">Exit Date</th>
                  <th className="py-2.5 px-4">Ticker</th>
                  <th className="py-2.5 px-4">Sector</th>
                  <th className="py-2.5 px-4">Side</th>
                  <th className="py-2.5 px-4 text-right">P(up 5d)</th>
                  <th className="py-2.5 px-4 text-right">Net Return</th>
                  <th className="py-2.5 px-5 text-right">Net P&amp;L (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {result.recentTrades.slice(0, 25).map((tr, idx) => (
                  <tr key={`${tr.entryDate}-${tr.ticker}-${idx}`} className="hover:bg-[#131C2E]/50">
                    <td className="py-2.5 px-5 num text-xs text-slate-400 whitespace-nowrap">{tr.entryDate}</td>
                    <td className="py-2.5 px-4 num text-xs text-slate-400 whitespace-nowrap">{tr.exitDate}</td>
                    <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-100 whitespace-nowrap">{tr.ticker}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-400 whitespace-nowrap">{tr.sector}</td>
                    <td className="py-2.5 px-4 text-xs font-medium whitespace-nowrap">
                      <span className={tr.side === 'LONG' ? 'text-emerald-400' : 'text-amber-400'}>
                        {tr.side}
                      </span>
                      {tr.stoppedOut && <span className="text-rose-400"> · Stop</span>}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs text-slate-300">{tr.prob.toFixed(4)}</td>
                    <td
                      className={`py-2.5 px-4 text-right num text-xs font-medium whitespace-nowrap ${
                        tr.netReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatSignedPct(tr.netReturnPct)}
                    </td>
                    <td
                      className={`py-2.5 px-5 text-right num text-xs font-medium whitespace-nowrap ${
                        tr.pnlInr >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatInr(tr.pnlInr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
