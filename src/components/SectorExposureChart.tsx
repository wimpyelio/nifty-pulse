import { useEffect, useMemo, useState } from 'react';
import type { PipelineSummary, SimulatorPayload } from '../types/nifty';
import { DATE_RANGE_OPTIONS, type DateRangeOption } from '../utils/dateRange';
import {
  SECTOR_STRATEGY_OPTIONS,
  computeSectorExposure,
  type SectorAllocationMetric,
  type SectorExposureRow,
  type SectorStrategyId,
} from '../utils/sectorAllocation';
import { formatInr, formatSignedPct } from '../utils/simulator';

interface SectorExposureChartProps {
  summary: PipelineSummary;
  simulatorPayload: SimulatorPayload;
  dateRange: DateRangeOption;
}

const STRATEGY_COLORS: Record<SectorStrategyId, string> = {
  prob_topk_momentum: 'var(--chart-topk)',
  vol_filtered_risk_managed: 'var(--chart-vol)',
  relative_strength_long_short: 'var(--chart-ls)',
};

export function SectorExposureChart({
  summary,
  simulatorPayload,
  dateRange,
}: SectorExposureChartProps) {
  const [strategyId, setStrategyId] = useState<SectorStrategyId>('prob_topk_momentum');
  const [metric, setMetric] = useState<SectorAllocationMetric>('deployed_share');
  const [selectedSector, setSelectedSector] = useState<string | null>(null);

  const exposure = useMemo(
    () => computeSectorExposure(simulatorPayload, summary, strategyId, dateRange),
    [simulatorPayload, summary, strategyId, dateRange],
  );

  useEffect(() => {
    setSelectedSector((prev) => {
      if (prev && exposure.rows.some((r) => r.sector === prev)) return prev;
      return exposure.rows[0]?.sector ?? null;
    });
  }, [exposure]);

  const activeRangeLabel =
    DATE_RANGE_OPTIONS.find((o) => o.id === dateRange)?.label ?? 'Last 1 year';
  const barColor = STRATEGY_COLORS[strategyId];

  const scaleMax = useMemo(() => {
    if (metric === 'total_capital') {
      return 100;
    }
    const maxRowVal = Math.max(
      10,
      ...exposure.rows.map((r) => Math.max(r.deployedSharePct, r.universeWeightPct)),
    );
    return Math.min(100, Math.ceil((maxRowVal * 1.15) / 10) * 10);
  }, [exposure.rows, metric]);

  const scaleTicks = useMemo(() => {
    return [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(scaleMax * f));
  }, [scaleMax]);

  const inspectedRow: SectorExposureRow | null = useMemo(() => {
    return (
      exposure.rows.find((r) => r.sector === selectedSector) ??
      exposure.rows[0] ??
      null
    );
  }, [exposure.rows, selectedSector]);

  return (
    <figure
      data-testid="sector-exposure-figure"
      className="border border-[var(--rule)] bg-[var(--surface)] rounded-md p-4 sm:p-5 space-y-4"
    >
      {/* Figure Header + Interactive Strategy / Metric Controls */}
      <div className="flex flex-col gap-3 pb-3.5 border-b border-[var(--rule)]">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <figcaption className="text-sm font-semibold text-[var(--ink)]">
              Fig 2. Sector Exposure &amp; Capital Allocation Across NSE Industry Buckets
            </figcaption>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
              {activeRangeLabel} ({exposure.windowStart} → {exposure.windowEnd},{' '}
              {exposure.periodCount} rebalance periods) at validation threshold τ* ={' '}
              {exposure.threshold.toFixed(2)}.
            </p>
          </div>

          <div
            className="inline-flex items-center p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm self-start shrink-0"
            role="group"
            aria-label="Sector allocation basis"
          >
            <button
              type="button"
              data-testid="sector-metric-deployed"
              onClick={() => setMetric('deployed_share')}
              className={`px-2.5 py-1 text-xs font-medium rounded-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                metric === 'deployed_share'
                  ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--rule-strong)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
              }`}
            >
              Deployed Equity %
            </button>
            <button
              type="button"
              data-testid="sector-metric-total"
              onClick={() => setMetric('total_capital')}
              className={`px-2.5 py-1 text-xs font-medium rounded-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                metric === 'total_capital'
                  ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--rule-strong)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
              }`}
            >
              Total Capital %
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex items-center p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm"
            role="group"
            aria-label="Select strategy for sector exposure"
          >
            {SECTOR_STRATEGY_OPTIONS.map((opt) => {
              const active = strategyId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`sector-strat-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setStrategyId(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-4 text-[11px] text-[var(--ink-muted)]">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="inline-block w-3 h-2 rounded-[1px]"
                style={{ backgroundColor: barColor }}
              />
              <span>Strategy Weight</span>
            </span>
            {metric === 'deployed_share' && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className="inline-block w-[2px] h-3"
                  style={{ backgroundColor: 'var(--ink)' }}
                />
                <span>NSE 55-Stock Universe</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Tabular Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-3.5 border-b border-dashed border-[var(--rule)] text-xs">
        <div>
          <div className="text-[11px] text-[var(--ink-muted)]">Avg Equity Deployed</div>
          <div className="num text-sm font-semibold text-[var(--ink)] mt-0.5 whitespace-nowrap">
            {exposure.deployedEquityPct.toFixed(1)}%
            <span className="text-[11px] font-normal text-[var(--ink-muted)] ml-1.5">
              ({formatInr(exposure.avgDeployedInr)})
            </span>
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[var(--ink-muted)]">Idle Cash (0% yield)</div>
          <div className="num text-sm font-semibold text-[var(--ink)] mt-0.5 whitespace-nowrap">
            {exposure.idleCashPct.toFixed(1)}%
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[var(--ink-muted)]">Top Industry Bucket</div>
          <div className="num text-sm font-semibold text-[var(--ink)] mt-0.5 whitespace-nowrap truncate">
            {exposure.topSector
              ? `${exposure.topSector} (${exposure.topSectorSharePct.toFixed(1)}%)`
              : '100% Cash'}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[var(--ink-muted)]">Window Activity</div>
          <div className="num text-sm font-semibold text-[var(--ink)] mt-0.5 whitespace-nowrap">
            {exposure.activePeriods}/{exposure.periodCount} periods{' '}
            <span className="text-[11px] font-normal text-[var(--ink-muted)]">
              ({exposure.totalTrades})
            </span>
          </div>
        </div>
      </div>

      {/* Explicit 100%-Cash Notice when short window has no qualifying triggers */}
      {exposure.deployedEquityPct === 0 && (
        <div
          data-testid="sector-cash-notice"
          className="border border-dashed border-[var(--rule-strong)] bg-[var(--surface-subtle)] rounded-sm px-3.5 py-2.5 text-xs text-[var(--ink-secondary)] leading-relaxed"
        >
          <strong className="font-semibold text-[var(--ink)]">100.0% Idle Cash Reserve:</strong>{' '}
          No NSE equity candidates cleared τ* = {exposure.threshold.toFixed(2)} across the{' '}
          {activeRangeLabel} window (peak predicted probability{' '}
          <span className="num font-medium">{exposure.maxCandidateProbInWindow.toFixed(3)}</span>).
          Select 3M, 6M, or 1Y above to inspect active sector weights.
        </div>
      )}

      {/* Horizontal Sector Allocation Chart */}
      <div className="space-y-1.5" role="list" aria-label="Sector allocation bars">
        {/* Column Headers & Scale Ruler */}
        <div className="grid grid-cols-[96px_minmax(0,1fr)_56px] sm:grid-cols-[148px_minmax(0,1fr)_164px] items-end gap-2.5 sm:gap-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
          <span>NSE Industry</span>
          <div className="relative h-4 border-b border-[var(--rule)]">
            {scaleTicks.map((tick, idx) => {
              const pct = scaleMax > 0 ? (tick / scaleMax) * 100 : 0;
              const isEndpoint = idx === 0 || idx === scaleTicks.length - 1;
              return (
                <span
                  key={tick}
                  className={`num absolute bottom-1 font-normal ${
                    isEndpoint ? 'inline' : 'hidden sm:inline'
                  }`}
                  style={{
                    left: `${pct}%`,
                    transform:
                      idx === 0
                        ? 'translateX(0%)'
                        : idx === scaleTicks.length - 1
                        ? 'translateX(-100%)'
                        : 'translateX(-50%)',
                  }}
                >
                  {tick}%
                </span>
              );
            })}
          </div>
          <span className="text-right">
            <span className="sm:hidden">{metric === 'deployed_share' ? 'Share' : 'Cap%'}</span>
            <span className="hidden sm:inline">
              {metric === 'deployed_share' ? 'Share · Tilt' : 'Cap · Avg ₹'}
            </span>
          </span>
        </div>

        {/* Optional Idle Cash Reserve Row in Total Capital Mode */}
        {metric === 'total_capital' && (
          <div className="grid grid-cols-[96px_minmax(0,1fr)_56px] sm:grid-cols-[148px_minmax(0,1fr)_164px] items-center gap-2.5 sm:gap-3 py-1.5 px-1.5 rounded-xs bg-[var(--surface-subtle)]/70">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--ink-secondary)] truncate">
                Idle Cash (0% yield)
              </div>
            </div>
            <div className="relative h-5 bg-[var(--surface)] border border-[var(--rule)] rounded-[2px] overflow-hidden">
              <div
                className="h-full transition-all duration-200"
                style={{
                  width: `${Math.min(100, exposure.idleCashPct)}%`,
                  backgroundColor: 'var(--chart-bench)',
                  opacity: 0.45,
                }}
              />
            </div>
            <div className="text-right num text-xs text-[var(--ink-secondary)] whitespace-nowrap">
              <span className="font-semibold text-[var(--ink)]">
                {exposure.idleCashPct.toFixed(1)}%
              </span>
              <span className="hidden sm:inline text-[11px] text-[var(--ink-muted)] ml-2">
                {formatInr((exposure.idleCashPct / 100) * 1_000_000)}
              </span>
            </div>
          </div>
        )}

        {/* 9 NSE Industry Bucket Rows */}
        {exposure.rows.map((row) => {
          const primaryValue =
            metric === 'deployed_share' ? row.deployedSharePct : row.portfolioCapitalPct;
          const barWidthPct = scaleMax > 0 ? Math.min(100, (primaryValue / scaleMax) * 100) : 0;
          const universeMarkerPct =
            scaleMax > 0 ? Math.min(100, (row.universeWeightPct / scaleMax) * 100) : 0;
          const isSelected = inspectedRow?.sector === row.sector;

          return (
            <button
              key={row.sector}
              type="button"
              data-testid={`sector-row-${row.sector.toLowerCase()}`}
              onClick={() => setSelectedSector(row.sector)}
              onMouseEnter={() => setSelectedSector(row.sector)}
              className={`w-full text-left grid grid-cols-[96px_minmax(0,1fr)_56px] sm:grid-cols-[148px_minmax(0,1fr)_164px] items-center gap-2.5 sm:gap-3 py-1.5 px-1.5 rounded-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                isSelected ? 'bg-[var(--accent-tint)]' : 'hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <div className="min-w-0 flex items-baseline justify-between gap-1.5">
                <span className="text-xs font-medium text-[var(--ink)] truncate">
                  {row.sector}
                </span>
                <span className="num text-[10px] text-[var(--ink-muted)] shrink-0">
                  {row.universeTickers}
                </span>
              </div>

              {/* Proportional Bar Track + Vertical Scale Gridlines + Universe Benchmark Tick */}
              <div className="relative h-5 bg-[var(--surface-subtle)] rounded-[2px] overflow-visible">
                {scaleTicks.slice(1, -1).map((t) => (
                  <span
                    key={t}
                    aria-hidden="true"
                    className="absolute top-0 bottom-0 w-px bg-[var(--rule)]"
                    style={{ left: `${(t / scaleMax) * 100}%` }}
                  />
                ))}

                <div
                  className="relative h-full rounded-[2px] transition-[width] duration-200"
                  style={{
                    width: `${barWidthPct}%`,
                    minWidth: primaryValue > 0 ? '2px' : undefined,
                    backgroundColor: barColor,
                    opacity: primaryValue > 0 ? 0.88 : 0,
                  }}
                />

                {metric === 'deployed_share' && (
                  <span
                    aria-hidden="true"
                    title={`NSE Universe Weight: ${row.universeWeightPct.toFixed(1)}%`}
                    className="absolute -top-0.5 -bottom-0.5 w-[2px] bg-[var(--ink)]/75 pointer-events-none"
                    style={{ left: `${universeMarkerPct}%` }}
                  />
                )}
              </div>

              <div className="text-right num text-xs whitespace-nowrap">
                <span className="font-semibold text-[var(--ink)]">
                  {primaryValue.toFixed(1)}%
                </span>
                {metric === 'deployed_share' ? (
                  <span
                    className="hidden sm:inline-block w-14 text-right text-[11px] ml-2"
                    style={{
                      color:
                        exposure.deployedEquityPct === 0
                          ? 'var(--ink-muted)'
                          : row.tiltVsUniversePct >= 0
                          ? 'var(--pos)'
                          : 'var(--neg)',
                    }}
                  >
                    {exposure.deployedEquityPct === 0
                      ? '—'
                      : formatSignedPct(row.tiltVsUniversePct, 1)}
                  </span>
                ) : (
                  <span className="hidden sm:inline-block w-16 text-right text-[11px] text-[var(--ink-muted)] ml-2">
                    {formatInr(row.avgNotionalInr)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Industry Bucket Detail Readout */}
      {inspectedRow && (
        <div
          data-testid="sector-detail-readout"
          className="pt-3 border-t border-[var(--rule)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]"
        >
          <div>
            <strong className="text-[var(--ink)] font-semibold">{inspectedRow.sector}</strong>
            <span className="mx-1.5">·</span>
            <span>
              {inspectedRow.universeTickers} NSE tickers ({inspectedRow.universeWeightPct.toFixed(1)}%
              universe)
            </span>
          </div>
          <div className="num flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              Capital: <strong className="text-[var(--ink)]">{inspectedRow.portfolioCapitalPct.toFixed(2)}%</strong>{' '}
              ({formatInr(inspectedRow.avgNotionalInr)}/rebal)
            </span>
            <span>
              Trades: <strong className="text-[var(--ink)]">{inspectedRow.trades}</strong>
            </span>
            <span>
              Window P&amp;L:{' '}
              <strong
                style={{
                  color:
                    inspectedRow.realizedPnlInr > 0
                      ? 'var(--pos)'
                      : inspectedRow.realizedPnlInr < 0
                      ? 'var(--neg)'
                      : 'var(--ink)',
                }}
              >
                {formatInr(inspectedRow.realizedPnlInr)}
              </strong>
            </span>
          </div>
        </div>
      )}
    </figure>
  );
}
