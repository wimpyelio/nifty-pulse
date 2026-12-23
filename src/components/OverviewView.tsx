import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Clock,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import type { PipelineSummary, SimulatorPayload } from '../types/nifty';
import { filterTimeSeriesByRange, type DateRangeOption } from '../utils/dateRange';
import { EDITORIAL_SECTIONS, type ModuleTileColor } from '../utils/editorialNavigation';
import {
  formatInr,
  formatSignedPct,
  simulateCustomStrategy,
  type SimParams,
} from '../utils/simulator';
import { SIMULATOR_PRESETS } from '../utils/workbenchSearch';
import { DateRangeUnderlineBar, EquityChart } from './EquityChart';
import { ModuleTile } from './ModuleIcon';
import { SectorExposureChart } from './SectorExposureChart';
import { SpecSheetSection } from './SpecSheetSection';

interface EditorialLeadProps {
  summary: PipelineSummary;
  simulatorPayload: SimulatorPayload;
  favorites: ReadonlyArray<string>;
  recents: ReadonlyArray<string>;
  onJumpTo: (sectionId: string) => void;
  onLaunchPreset: (presetId: string, params: Partial<SimParams>) => void;
  onToggleFavorite: (sectionId: string) => void;
}

const QUICK_ACTIONS: ReadonlyArray<{
  id: string;
  label: string;
  target: string;
  color: ModuleTileColor;
  meta: string;
}> = [
  { id: 'results', label: 'Results', target: 'results', color: 'blue', meta: '597 days' },
  { id: 'pipeline', label: 'Pipeline', target: 'pipeline', color: 'lavender', meta: '5 stages' },
  { id: 'strategies', label: 'Strategies', target: 'strategies', color: 'mint', meta: '6 modes' },
  { id: 'risk-matrix', label: 'Risk Matrix', target: 'risk-matrix', color: 'coral', meta: 'VaR / Corr' },
  { id: 'calendar', label: 'Calendar', target: 'calendar', color: 'peach', meta: '30 mos' },
  { id: 'simulator', label: 'Simulator', target: 'simulator', color: 'yellow', meta: '120 rebal' },
  { id: 'attribution', label: 'Features', target: 'attribution', color: 'cyan', meta: '68 + 4' },
];

export function EditorialLead({
  summary,
  simulatorPayload,
  favorites,
  recents,
  onJumpTo,
  onLaunchPreset,
  onToggleFavorite,
}: EditorialLeadProps) {
  const { simulation, modeling, splits, eda, config } = summary;
  const bestStrat = simulation.strategies[simulation.best_strategy_id];
  const volStrat = simulation.strategies['vol_filtered_risk_managed'];
  const benchmark = simulation.benchmark.metrics;
  const stressRegimeVol = volStrat.regime_attribution.find((r) =>
    r.regime.includes('High-VIX'),
  );

  const [selectedPresetId, setSelectedPresetId] = useState<string>('retain_10d_b10');

  const activePreset = useMemo(
    () =>
      SIMULATOR_PRESETS.find((p) => p.id === selectedPresetId) ?? SIMULATOR_PRESETS[1],
    [selectedPresetId],
  );

  const baseParams: SimParams = useMemo(
    () => ({
      mode: 'vol_filtered',
      threshold: modeling.best_threshold,
      maxPositions: 10,
      costBpsPerSide: 15,
      stopLossPct: -0.04,
      useVixFilter: true,
      minBreadth: 3,
      rebalanceEveryPeriods: 1,
      rankExitBuffer: 0,
      retainHeld: true,
    }),
    [modeling.best_threshold],
  );

  const presetPreview = useMemo(() => {
    const legacy = simulateCustomStrategy(simulatorPayload, {
      ...baseParams,
      rebalanceEveryPeriods: 1,
      rankExitBuffer: 0,
      retainHeld: false,
    });
    const active = simulateCustomStrategy(simulatorPayload, {
      ...baseParams,
      ...activePreset.params,
    });
    const savedInr = legacy.totalCostPaidInr - active.totalCostPaidInr;
    const savedPct =
      legacy.totalCostPaidInr > 0 ? (savedInr / legacy.totalCostPaidInr) * 100 : 0;
    return { active, legacy, savedInr, savedPct };
  }, [simulatorPayload, baseParams, activePreset]);

  const topTestModel = useMemo(
    () =>
      [...modeling.models].sort((a, b) => b.test.roc_auc - a.test.roc_auc)[0] ??
      modeling.models[0],
    [modeling.models],
  );

  const topkCutPreview = useMemo(() => {
    const topkBase: SimParams = {
      mode: 'prob_topk',
      threshold: modeling.best_threshold,
      maxPositions: 10,
      costBpsPerSide: config.transaction_cost_bps_per_side || 15,
      stopLossPct: null,
      useVixFilter: false,
      minBreadth: 3,
      rebalanceEveryPeriods: 1,
      rankExitBuffer: 0,
      retainHeld: false,
    };
    const legacy = simulateCustomStrategy(simulatorPayload, topkBase);
    const opt = simulateCustomStrategy(simulatorPayload, {
      ...topkBase,
      rebalanceEveryPeriods: 2,
      rankExitBuffer: 10,
      retainHeld: true,
    });
    const cutPct =
      legacy.totalCostPaidInr > 0
        ? ((legacy.totalCostPaidInr - opt.totalCostPaidInr) /
            legacy.totalCostPaidInr) *
          100
        : 0;
    return { legacyCost: legacy.totalCostPaidInr, optCost: opt.totalCostPaidInr, cutPct };
  }, [simulatorPayload, modeling.best_threshold, config.transaction_cost_bps_per_side]);

  const fmtK = (val: number) => `₹${(val / 1000).toFixed(1)}k`;

  const indexCells = [
    {
      title: 'Best Max Drawdown',
      value: formatSignedPct(bestStrat.exact_metrics.max_drawdown_pct),
      detail: `vs ${formatSignedPct(benchmark.max_drawdown_pct)} Nifty 50`,
      color: 'mint' as ModuleTileColor,
      target: 'results',
    },
    {
      title: 'High-VIX Alpha',
      value: stressRegimeVol ? formatSignedPct(stressRegimeVol.excess_return_pct) : '—',
      detail: stressRegimeVol
        ? `Sharpe ${stressRegimeVol.strategy_sharpe.toFixed(3)} (${stressRegimeVol.trading_days}d)`
        : 'Stress regime unavailable',
      color: 'peach' as ModuleTileColor,
      target: 'attribution',
    },
    {
      title: 'Top Test ROC-AUC',
      value: topTestModel ? topTestModel.test.roc_auc.toFixed(4) : '—',
      detail: `${topTestModel?.name ?? '—'} · Val: ${modeling.best_model_name === 'RandomForest' ? 'RF' : modeling.best_model_name}`,
      color: 'lavender' as ModuleTileColor,
      target: 'attribution',
    },
    {
      title: 'Feature Matrix',
      value: `${eda.feature_counts.TOTAL_MODEL_FEATURES} active`,
      detail: `${eda.feature_counts.NUMERIC} num · ${eda.feature_counts.DUMMIES} dum · ${eda.feature_counts.TO_PREDICT} tgt`,
      color: 'cyan' as ModuleTileColor,
      target: 'attribution',
    },
    {
      title: 'Dataset Span',
      value: eda.total_rows.toLocaleString(),
      detail: `${config.universe_size} NSE stocks · ${eda.date_start.slice(0, 4)}–${eda.date_end.slice(0, 4)}`,
      color: 'blue' as ModuleTileColor,
      target: 'pipeline',
    },
    {
      title: 'Top-K 10d+10 Cut',
      value: `−${topkCutPreview.cutPct.toFixed(1)}%`,
      detail: `${fmtK(topkCutPreview.optCost)} vs ${fmtK(topkCutPreview.legacyCost)} legacy`,
      color: 'yellow' as ModuleTileColor,
      target: 'simulator',
    },
    {
      title: 'Nifty 50 CAGR',
      value: formatSignedPct(benchmark.cagr_pct),
      detail: `${splits.test.trading_days} OOS trading days`,
      color: 'coral' as ModuleTileColor,
      target: 'strategies',
    },
    {
      title: 'Decision Threshold',
      value: `τ* = ${modeling.best_threshold.toFixed(2)}`,
      detail: 'Selected on Validation split',
      color: 'mint' as ModuleTileColor,
      target: 'simulator',
    },
  ];

  const pinnedSections = EDITORIAL_SECTIONS.filter((s) => favorites.includes(s.id));
  const recentSections = recents
    .map((id) => EDITORIAL_SECTIONS.find((s) => s.id === id))
    .filter((s): s is (typeof EDITORIAL_SECTIONS)[number] => Boolean(s));

  return (
    <header id="top" className="pt-6 pb-10 space-y-8">
      {/* Main Hero Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left: Bold Geometric Headline + Actions + Interactive Scenario Launcher */}
        <div className="lg:col-span-7 space-y-5 min-w-0">
          <div className="text-xs font-medium text-[var(--ink-muted)] flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>NSE India Equities</span>
            <span aria-hidden="true">·</span>
            <span>{config.universe_size} liquid tickers</span>
            <span aria-hidden="true">·</span>
            <span className="num">
              OOS {splits.test.start} → {splits.test.end}
            </span>
          </div>

          <h1 className="text-[36px] sm:text-[46px] lg:text-[52px] font-bold tracking-[-0.035em] text-[var(--ink)] leading-[1.06] max-w-[16ch]">
            Nifty Pulse. Quantitative edge.{' '}
            <span
              className="inline-block px-2 py-0.5 rounded-[8px] -mx-1"
              style={{
                backgroundColor: 'var(--highlight)',
                color: 'var(--highlight-ink)',
              }}
            >
              In your browser.
            </span>
          </h1>

          <p className="text-[15px] text-[var(--ink-secondary)] leading-relaxed max-w-[58ch]">
            Trained strictly on historical NSE data ({splits.train.start} to {splits.train.end}) with 5-day embargo splits. Explore live ₹10,00,000 backtests, holding-period turnover savings, tail risk correlations, and {eda.feature_counts.TOTAL_MODEL_FEATURES} active features (+ {eda.feature_counts.TO_PREDICT} targets)—all locally in this tab.
          </p>
          <p className="text-[11.5px] text-[var(--ink-muted)] leading-snug max-w-[60ch] border-l-2 border-[var(--rule-strong)] pl-3">
            Snapshot <span className="num">{summary.generated_at_utc}</span> · target <span className="font-mono text-[10.5px]">is_positive_growth_5d</span> · τ* = <span className="num">{modeling.best_threshold.toFixed(2)}</span> · 0% cash. Newer repo run (<span className="num">2026-12-17</span>, <span className="font-mono text-[10.5px]">beats_nifty_5d</span>, τ* = <span className="num">0.48</span>, 6.5% T-bill, 4 strategies) is in <span className="font-mono text-[10.5px]">nifty-pulse/outputs/</span>.
          </p>

          {/* Primary + Secondary CTAs */}
          <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
            <button
              type="button"
              onClick={() => onJumpTo('simulator')}
              className="inline-flex items-center gap-2 h-10 px-4 text-xs sm:text-sm font-semibold rounded-lg border border-black/10 hover:brightness-95 transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              style={{
                backgroundColor: 'var(--highlight)',
                color: 'var(--highlight-ink)',
              }}
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Open Simulator</span>
            </button>

            <button
              type="button"
              onClick={() => onJumpTo('risk-matrix')}
              className="inline-flex items-center gap-2 h-10 px-4 text-xs sm:text-sm font-semibold rounded-lg bg-[var(--surface)] border border-[var(--rule-strong)] text-[var(--ink)] hover:bg-[var(--hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Risk Matrix</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>

          {/* Warm Signature Interactive Scenario Launcher Card */}
          <div
            data-testid="hero-preset-launcher"
            className="rounded-2xl border border-[var(--surface-warm-border)] bg-[var(--surface-warm)] p-4 sm:p-5 space-y-4"
            style={{ boxShadow: 'var(--sh-sm)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold tracking-tight text-[var(--ink)]">
                  Try a scenario instantly
                </h2>
                <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                  Recomputes exact ₹10,00,000 equity and NSE friction live on 120 OOS periods.
                </p>
              </div>
              <span className="num text-[11px] font-semibold text-[var(--ink-secondary)]">
                τ = {modeling.best_threshold.toFixed(2)}
              </span>
            </div>

            {/* Preset Selector Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Simulator scenario presets">
              {SIMULATOR_PRESETS.map((preset) => {
                const isSelected = preset.id === activePreset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`hero-preset-${preset.id}`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedPresetId(preset.id)}
                    className={`text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--active-bg)] text-[var(--active-fg)] border-transparent'
                        : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--rule)] hover:border-[var(--rule-strong)]'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{preset.shortLabel}</div>
                    <div
                      className={`text-[11px] truncate mt-0.5 ${
                        isSelected ? 'opacity-80' : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      {preset.tag}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Live Computed Outcome Strip + Launch CTA */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-[var(--surface-warm-border)]">
              <div className="grid grid-cols-3 gap-4 min-w-0">
                <div>
                  <div className="text-[11px] text-[var(--ink-muted)]">Net CAGR</div>
                  <div
                    className="num text-sm sm:text-base font-bold mt-0.5"
                    style={{
                      color:
                        presetPreview.active.cagrPct >= 0 ? 'var(--pos)' : 'var(--neg)',
                    }}
                  >
                    {formatSignedPct(presetPreview.active.cagrPct)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--ink-muted)]">Friction</div>
                  <div className="num text-sm sm:text-base font-bold text-[var(--ink)] mt-0.5">
                    {formatInr(presetPreview.active.totalCostPaidInr)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--ink-muted)]">vs Legacy</div>
                  <div
                    className="num text-sm sm:text-base font-bold mt-0.5"
                    style={{
                      color: presetPreview.savedPct > 0 ? 'var(--pos)' : 'var(--ink-muted)',
                    }}
                  >
                    {presetPreview.savedPct > 0
                      ? `−${presetPreview.savedPct.toFixed(1)}%`
                      : 'Baseline'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                data-testid="hero-launch-preset-btn"
                onClick={() => onLaunchPreset(activePreset.id, activePreset.params)}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-[var(--surface)] border border-[var(--rule-strong)] text-xs font-semibold text-[var(--ink)] hover:border-[var(--ink)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Load in Simulator</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Right: Jellykit-style Modular Hairline Research Index Grid */}
        <aside
          aria-label="Key research metrics index"
          className="lg:col-span-5 jk-card overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[var(--rule)] flex items-center justify-between gap-2 bg-[var(--surface)]">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-6 h-6 rounded-[6px] flex items-center justify-center font-mono text-[10px] font-bold shrink-0"
                style={{ backgroundColor: 'var(--active-bg)', color: 'var(--active-fg)' }}
                aria-hidden="true"
              >
                NP
              </span>
              <span className="text-xs font-semibold text-[var(--ink)] truncate">
                Verified OOS Snapshot
              </span>
            </div>
            <span className="num text-[11px] text-[var(--ink-muted)] whitespace-nowrap shrink-0">
              ₹10L capital
            </span>
          </div>

          <div className="grid grid-cols-2">
            {indexCells.map((cell, idx) => (
              <button
                key={cell.title}
                type="button"
                onClick={() => onJumpTo(cell.target)}
                className={`group text-left p-4 bg-[var(--surface)] hover:bg-[var(--hover)] transition-colors cursor-pointer flex flex-col justify-between min-h-[104px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] ${
                  idx % 2 === 0 ? 'border-r border-[var(--rule)]' : ''
                } ${idx < indexCells.length - 2 ? 'border-b border-[var(--rule)]' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--ink-muted)] leading-snug">
                    {cell.title}
                  </span>
                  <ArrowUpRight
                    className="w-3.5 h-3.5 text-[var(--ink-faint)] group-hover:text-[var(--ink)] transition-colors shrink-0"
                    aria-hidden="true"
                  />
                </div>
                <div className="mt-2">
                  <div className="num text-lg font-bold tracking-tight text-[var(--ink)] leading-tight">
                    {cell.value}
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)] mt-0.5 truncate">
                    {cell.detail}
                  </div>
                </div>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onJumpTo('simulator')}
            className="w-full px-4 py-3 border-t border-[var(--rule)] bg-[var(--surface-warm)] hover:brightness-95 transition-all flex items-center justify-between gap-2 text-xs font-semibold text-[var(--ink)] cursor-pointer"
          >
            <span>Stress-test across 0 → 25 bps/side friction</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </button>
        </aside>
      </div>

      {/* Quick Actions Grid */}
      <section aria-label="Quick actions" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--ink)]">Quick actions</h2>
          <span className="text-xs text-[var(--ink-muted)]">Jump to any module</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {QUICK_ACTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onJumpTo(item.target)}
              className="jk-card jk-interactive text-left p-3 flex flex-col items-start gap-2.5 cursor-pointer hover:shadow-sm"
            >
              <ModuleTile id={item.id} color={item.color} size="md" />
              <div className="min-w-0 w-full">
                <div className="text-xs font-semibold text-[var(--ink)] whitespace-nowrap">
                  {item.label}
                </div>
                <div className="num text-[11px] text-[var(--ink-muted)] whitespace-nowrap">
                  {item.meta}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Personal Workspace: Pinned & Recently Viewed (localStorage) */}
      <section aria-label="Your workspace" className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="jk-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--ink)] flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
              <span>Pinned modules</span>
            </h2>
            <span className="num text-[11px] text-[var(--ink-muted)]">
              {pinnedSections.length} saved
            </span>
          </div>

          {pinnedSections.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)] py-3">
              Star any module in the sidebar or header to keep it pinned here. Stored in this browser.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {pinnedSections.map((sec) => (
                <div
                  key={sec.id}
                  className="inline-flex items-center gap-1.5 pr-1 pl-1.5 py-1 rounded-lg bg-[var(--bg)] border border-[var(--rule)] text-xs font-medium text-[var(--ink)]"
                >
                  <button
                    type="button"
                    onClick={() => onJumpTo(sec.id)}
                    className="inline-flex items-center gap-2 cursor-pointer hover:text-[var(--accent)]"
                  >
                    <ModuleTile id={sec.id} color={sec.tileColor} size="sm" />
                    <span>{sec.shortLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(sec.id)}
                    aria-label={`Unpin ${sec.shortLabel}`}
                    className="p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    <Star className="w-3 h-3" fill="var(--highlight)" stroke="#b45309" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="jk-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--ink)] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
              <span>Recently visited</span>
            </h2>
            <span className="num text-[11px] text-[var(--ink-muted)]">
              Local history
            </span>
          </div>

          {recentSections.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)] py-3">
              Modules you jump to appear here so you can switch back quickly during research review.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {recentSections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => onJumpTo(sec.id)}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--rule)] hover:border-[var(--rule-strong)] text-xs font-medium text-[var(--ink)] cursor-pointer transition-colors"
                >
                  <ModuleTile id={sec.id} color={sec.tileColor} size="sm" />
                  <span>{sec.shortLabel}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </header>
  );
}

interface ResultsSectionProps {
  summary: PipelineSummary;
  simulatorPayload: SimulatorPayload;
  dateRange: DateRangeOption;
  onDateRangeChange: (next: DateRangeOption) => void;
  isPinned?: boolean;
  onTogglePin?: (sectionId: string) => void;
}

export function ResultsSection({
  summary,
  simulatorPayload,
  dateRange,
  onDateRangeChange,
  isPinned,
  onTogglePin,
}: ResultsSectionProps) {
  const { simulation, splits } = summary;

  const chartDates = useMemo(
    () => simulation.equity_curves.map((p) => p.date),
    [simulation.equity_curves],
  );

  const chartSeries = useMemo(
    () => [
      {
        key: 'benchmark',
        label: 'Nifty 50 Buy & Hold (^NSEI)',
        color: 'var(--chart-bench)',
        dashed: true,
        values: simulation.equity_curves.map((p) => p.benchmark),
      },
      {
        key: 'relative_strength_long_short',
        label: 'Market-Neutral Long-Short',
        color: 'var(--chart-ls)',
        values: simulation.equity_curves.map((p) => p.relative_strength_long_short),
      },
      {
        key: 'prob_topk_momentum',
        label: 'Probability Top-K Momentum',
        color: 'var(--chart-topk)',
        values: simulation.equity_curves.map((p) => p.prob_topk_momentum),
      },
      {
        key: 'vol_filtered_risk_managed',
        label: 'Vol-Filtered Risk-Managed',
        color: 'var(--chart-vol)',
        values: simulation.equity_curves.map((p) => p.vol_filtered_risk_managed),
      },
    ],
    [simulation.equity_curves],
  );

  const windowStats = useMemo(
    () => filterTimeSeriesByRange(chartDates, chartSeries, dateRange),
    [chartDates, chartSeries, dateRange],
  );

  const rangeStart = windowStats.dates[0] ?? '';
  const rangeEnd = windowStats.dates[windowStats.dates.length - 1] ?? '';

  const zeroFrictionAudit = useMemo(() => {
    const base: SimParams = {
      mode: 'vol_filtered',
      threshold: 0.53,
      maxPositions: 10,
      costBpsPerSide: 0,
      stopLossPct: -0.04,
      useVixFilter: true,
      minBreadth: 3,
      rebalanceEveryPeriods: 1,
      rankExitBuffer: 0,
    };
    return {
      retain: simulateCustomStrategy(simulatorPayload, { ...base, retainHeld: true }),
      legacy: simulateCustomStrategy(simulatorPayload, { ...base, retainHeld: false }),
    };
  }, [simulatorPayload]);

  const volRegimeHighVix = simulation.strategies.vol_filtered_risk_managed.regime_attribution.find(
    (r) => r.regime.includes('High-VIX'),
  );
  const lsExact = simulation.strategies.relative_strength_long_short.exact_metrics;
  const topkExact = simulation.strategies.prob_topk_momentum.exact_metrics;
  const vfExact = simulation.strategies.vol_filtered_risk_managed.exact_metrics;
  const bmMetrics = simulation.benchmark.metrics;

  return (
    <SpecSheetSection
      id="results"
      number="01"
      title="Results"
      description={`Out-of-sample equity and underwater drawdown behavior over ${splits.test.trading_days} NSE trading days (${splits.test.start} to ${splits.test.end}) at ₹10,00,000 initial capital.`}
      isPinned={isPinned}
      onTogglePin={onTogglePin}
    >
      <div className="max-w-[1060px] space-y-6">
        <DateRangeUnderlineBar
          dateRange={dateRange}
          onDateRangeChange={onDateRangeChange}
          startIso={rangeStart}
          endIso={rangeEnd}
          pointCount={windowStats.dates.length}
        />

        <EquityChart
          dates={chartDates}
          series={chartSeries}
          title="Fig 1. Out-of-Sample Capital Trajectory vs Nifty 50 Benchmark"
          dateRange={dateRange}
          onDateRangeChange={onDateRangeChange}
        />

        <SectorExposureChart
          summary={summary}
          simulatorPayload={simulatorPayload}
          dateRange={dateRange}
        />

        {/* Calm Empirical Notes Card */}
        <aside
          aria-label="Empirical findings and research disclaimer"
          className="jk-card p-5 space-y-4"
        >
          <div className="text-xs font-bold text-[var(--ink-secondary)]">
            Empirical notes &amp; friction audit
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs sm:text-sm text-[var(--ink-secondary)] leading-relaxed">
            <div className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--rule)]">
              <div className="font-semibold text-[var(--ink)] mb-1">01. Net CAGR honesty</div>
              At full 30 bps round-trip NSE delivery friction, none of the three strategies outperformed Nifty 50&apos;s {formatSignedPct(bmMetrics.cagr_pct)} benchmark CAGR ({formatSignedPct(lsExact.cagr_pct)} Long-Short, {formatSignedPct(topkExact.cagr_pct)} Top-K, {formatSignedPct(vfExact.cagr_pct)} Vol-Filtered; post Day-0 entry). Their value in this regime is drawdown suppression ({formatSignedPct(lsExact.max_drawdown_pct)} vs {formatSignedPct(bmMetrics.max_drawdown_pct)} benchmark).
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--rule)]">
              <div className="font-semibold text-[var(--ink)] mb-1">02. Macro-stress convexity</div>
              During the {volRegimeHighVix?.trading_days ?? 113} High-VIX Stress days when Nifty 50 fell {formatSignedPct(volRegimeHighVix?.benchmark_cum_return_pct ?? -10.81)}, Vol-Filtered Risk-Managed gained {formatSignedPct(volRegimeHighVix?.strategy_cum_return_pct ?? 3.27)} (Sharpe {volRegimeHighVix ? (volRegimeHighVix.strategy_sharpe >= 0 ? `+${volRegimeHighVix.strategy_sharpe.toFixed(3)}` : volRegimeHighVix.strategy_sharpe.toFixed(3)) : '+1.496'}), led by cross-asset macro predictors (US 10Y yields, India VIX, Brent crude, USD/INR).
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--rule)]">
              <div className="font-semibold text-[var(--ink)] mb-1">03. Weekly turnover cost drag</div>
              At 0 bps friction and τ = 0.53, Vol-Filtered reaches {formatSignedPct(zeroFrictionAudit.retain.cagrPct)} CAGR with continuing positions retained (default simulator) or {formatSignedPct(zeroFrictionAudit.legacy.cagrPct)} with forced 5d churn—showing 30 bps RT delivery friction absorbs gross cross-sectional lift.
            </div>
          </div>

          <p className="pt-3 border-t border-dashed border-[var(--rule)] text-xs text-[var(--ink-muted)] leading-relaxed">
            {summary.disclaimer}
          </p>
        </aside>
      </div>
    </SpecSheetSection>
  );
}

interface StrategyComparisonSectionProps {
  summary: PipelineSummary;
  isPinned?: boolean;
  onTogglePin?: (sectionId: string) => void;
}

export function StrategyComparisonSection({
  summary,
  isPinned,
  onTogglePin,
}: StrategyComparisonSectionProps) {
  const { simulation } = summary;

  return (
    <SpecSheetSection
      id="strategies"
      number="03"
      title="Strategy Comparison"
      description="Side-by-side comparison of Vectorized daily signal portfolios and Exact Capital (₹10,00,000) slot-constrained accounting from src/strategies.py and src/metrics.py."
      isPinned={isPinned}
      onTogglePin={onTogglePin}
    >
      <div className="max-w-[1060px] jk-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                <th className="sticky-col bg-[var(--surface-subtle)] py-3 px-4 border-r border-[var(--rule)]">
                  Strategy
                </th>
                <th className="py-3 px-4 whitespace-nowrap">Mode</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">CAGR</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Ann. Vol</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Sharpe</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Max DD</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Win Rate</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Trades</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Final Equity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {simulation.comparison_table.map((row, idx) => {
                const isBenchmark = row.simulation_mode === 'Benchmark';
                const rowBg = isBenchmark ? 'bg-[var(--surface-subtle)]/65 font-medium' : 'bg-[var(--surface)] hover:bg-[var(--hover)]';
                return (
                  <tr key={`${row.strategy}-${row.simulation_mode}-${idx}`} className={`${rowBg} transition-colors`}>
                    <td
                      className={`sticky-col py-3 px-4 font-medium text-[var(--ink)] whitespace-nowrap border-r border-[var(--rule)] ${
                        isBenchmark ? 'bg-[var(--surface-subtle)]' : 'bg-[var(--surface)]'
                      }`}
                    >
                      {row.strategy}
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--ink-muted)] whitespace-nowrap">
                      {row.simulation_mode}
                    </td>
                    <td
                      className="py-3 px-4 text-right num whitespace-nowrap font-medium"
                      style={{
                        color:
                          row.cagr_pct > 0
                            ? 'var(--pos)'
                            : row.cagr_pct < 0
                            ? 'var(--neg)'
                            : 'var(--ink)',
                      }}
                    >
                      {formatSignedPct(row.cagr_pct)}
                    </td>
                    <td className="py-3 px-4 text-right num text-[var(--ink-secondary)] whitespace-nowrap">
                      {row.ann_volatility_pct.toFixed(2)}%
                    </td>
                    <td className="py-3 px-4 text-right num text-[var(--ink)] whitespace-nowrap">
                      {row.sharpe_ratio.toFixed(3)}
                    </td>
                    <td
                      className="py-3 px-4 text-right num whitespace-nowrap"
                      style={{ color: 'var(--neg)' }}
                    >
                      {formatSignedPct(row.max_drawdown_pct)}
                    </td>
                    <td className="py-3 px-4 text-right num text-[var(--ink-secondary)] whitespace-nowrap">
                      {row.win_rate_pct.toFixed(2)}%
                    </td>
                    <td className="py-3 px-4 text-right num text-[var(--ink-muted)] whitespace-nowrap">
                      {row.simulation_mode === 'Exact Capital (INR 10L)' ? row.total_trades : '—'}
                    </td>
                    <td className="py-3 px-4 text-right num font-semibold text-[var(--ink)] whitespace-nowrap">
                      {formatInr(row.final_equity_inr)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {(() => {
          const curves = simulation.equity_curves;
          const firstPt = curves[0];
          const lastPt = curves[curves.length - 1];
          const initCap = summary.config.initial_capital_inr || 1_000_000;
          const years = Math.max((curves.length - 1) / 252, 1 / 252);
          const calcCagr = (endVal: number) =>
            (Math.pow(Math.max(endVal, 1) / initCap, 1 / years) - 1) * 100;
          const hasDay0Drop =
            firstPt &&
            (Math.abs(firstPt.prob_topk_momentum - initCap) > 1 ||
              Math.abs(firstPt.vol_filtered_risk_managed - initCap) > 1 ||
              Math.abs(firstPt.relative_strength_long_short - initCap) > 1);
          if (!firstPt || !lastPt || !hasDay0Drop) return null;
          return (
            <p className="px-4 py-2.5 border-t border-[var(--rule)] bg-[var(--bg)] text-[11px] text-[var(--ink-muted)] leading-relaxed">
              Accounting note: exact-capital <span className="num">CAGR</span> values in this <span className="num">{summary.generated_at_utc.slice(0, 10)}</span> snapshot measure growth from post-entry Day-0 equity ({formatInr(firstPt.prob_topk_momentum)} Top-K, {formatInr(firstPt.vol_filtered_risk_managed)} Vol-Filtered, {formatInr(firstPt.relative_strength_long_short)} Long-Short) rather than {formatInr(initCap)} initial capital; <span className="num">Final Equity</span> includes full Day-0 entry friction ({formatSignedPct(calcCagr(lastPt.prob_topk_momentum))} / {formatSignedPct(calcCagr(lastPt.vol_filtered_risk_managed))} / {formatSignedPct(calcCagr(lastPt.relative_strength_long_short))} CAGR vs {formatInr(initCap)}). Idle cash earns 0%.
            </p>
          );
        })()}
      </div>
    </SpecSheetSection>
  );
}
