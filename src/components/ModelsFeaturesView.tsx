import { useMemo, useState } from 'react';
import type { PipelineSummary } from '../types/nifty';

interface ModelsFeaturesViewProps {
  summary: PipelineSummary;
}

const MACRO_PREFIXES = ['us10y', 'vix', 'brent', 'usdinr', 'india_cpi', 'india_gdp'];

export function ModelsFeaturesBlock({ summary }: ModelsFeaturesViewProps) {
  const { splits, modeling, eda, feature_groups } = summary;
  const [groupFilter, setGroupFilter] = useState<'ALL' | 'NUMERIC' | 'DUMMIES' | 'TO_PREDICT'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const topImportances = modeling.feature_importances.slice(0, 12);
  const maxImp = topImportances[0]?.importance || 0.1;

  const catalogRows = useMemo(() => {
    const corrMap = new Map(eda.feature_correlations.map((c) => [c.feature, c]));
    const impMap = new Map(modeling.feature_importances.map((f) => [f.feature, f.importance]));

    const rows: Array<{
      name: string;
      bucket: 'NUMERIC' | 'DUMMIES' | 'TO_PREDICT';
      category: string;
      description: string;
      corrRet: number | null;
      importance: number | null;
    }> = [];

    for (const f of feature_groups.TO_PREDICT) {
      rows.push({
        name: f,
        bucket: 'TO_PREDICT',
        category: 'Forward Target (Isolated)',
        description:
          f === 'is_positive_growth_5d'
            ? 'Primary binary classification target: 1 if 5-day forward return > 0'
            : f === 'target_ret_5d'
            ? 'Continuous 5-trading-day forward equity return'
            : f === 'target_excess_ret_5d'
            ? '5-day forward excess return vs Nifty 50 benchmark'
            : 'Binary target: 1 if stock outperforms Nifty 50 over next 5 days',
        corrRet: null,
        importance: null,
      });
    }

    for (const f of feature_groups.NUMERIC) {
      const c = corrMap.get(f);
      rows.push({
        name: f,
        bucket: 'NUMERIC',
        category: c?.group ?? 'Numeric',
        description: c?.description ?? f,
        corrRet: c ? c.corr_target_return : null,
        importance: impMap.get(f) ?? 0,
      });
    }

    for (const f of feature_groups.DUMMIES) {
      const cat = f.startsWith('sector_')
        ? 'Sector Dummy'
        : f.startsWith('dow_') || f.startsWith('month_')
        ? 'Calendar Dummy'
        : 'NSE Structural Dummy';
      rows.push({
        name: f,
        bucket: 'DUMMIES',
        category: cat,
        description:
          f === 'is_fo_expiry_week'
            ? 'NSE monthly F&O expiry week indicator (last Thursday of month)'
            : f === 'is_nifty50'
            ? '1 if constituent belongs to Nifty 50 large-cap index, 0 if liquid midcap'
            : f === 'is_month_end'
            ? 'Calendar month-end rebalancing indicator'
            : `One-hot encoded indicator for ${f.replace('_', ' ')}`,
        corrRet: null,
        importance: impMap.get(f) ?? 0,
      });
    }

    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (groupFilter !== 'ALL' && r.bucket !== groupFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
      );
    });
  }, [eda.feature_correlations, feature_groups, groupFilter, modeling.feature_importances, searchQuery]);

  const totalDays = splits.train.trading_days + splits.validation.trading_days + splits.test.trading_days;

  return (
    <div className="space-y-8">
      {/* Chronological Split & Embargo Protocol */}
      <div className="max-w-[780px] border border-[var(--rule)] bg-[var(--surface)] rounded-md p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              Chronological Split &amp; 5-Day Embargo Protocol
            </h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              5-trading-day embargo buffers isolate forward labels across Train, Validation, and Test boundaries.
            </p>
          </div>
          <span className="num text-xs text-[var(--ink-muted)]">{eda.labeled_rows.toLocaleString()} labeled rows</span>
        </div>

        <div className="flex w-full h-2.5 rounded-xs overflow-hidden bg-[var(--surface-subtle)] gap-1">
          <div
            style={{ width: `${(splits.train.trading_days / totalDays) * 100}%`, backgroundColor: 'var(--ink-muted)' }}
            className="h-full"
            title="Train Split"
          />
          <div className="h-full w-1.5 shrink-0 border-x border-dashed border-[var(--rule-strong)]" title="5-Day Embargo" />
          <div
            style={{ width: `${(splits.validation.trading_days / totalDays) * 100}%`, backgroundColor: 'var(--accent)' }}
            className="h-full"
            title="Validation Split"
          />
          <div className="h-full w-1.5 shrink-0 border-x border-dashed border-[var(--rule-strong)]" title="5-Day Embargo" />
          <div
            style={{ width: `${(splits.test.trading_days / totalDays) * 100}%`, backgroundColor: 'var(--pos)' }}
            className="h-full"
            title="Test Split"
          />
        </div>

        <dl className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4 pt-4 border-t border-[var(--rule)] text-xs">
          <div>
            <dt className="font-semibold text-[var(--ink)]">1. Train (4-Fold TimeSeriesSplit)</dt>
            <dd className="num text-[var(--ink-secondary)] mt-1">
              {splits.train.start} → {splits.train.end}
            </dd>
            <dd className="num text-[var(--ink-muted)] mt-0.5">
              {splits.train.trading_days.toLocaleString()} days · {splits.train.rows.toLocaleString()} rows
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--accent)]">2. Validation (Model + τ* Selection)</dt>
            <dd className="num text-[var(--ink-secondary)] mt-1">
              {splits.validation.start} → {splits.validation.end}
            </dd>
            <dd className="num text-[var(--ink-muted)] mt-0.5">
              {splits.validation.trading_days.toLocaleString()} days · {splits.validation.rows.toLocaleString()} rows
            </dd>
          </div>
          <div>
            <dt className="font-semibold" style={{ color: 'var(--pos)' }}>3. Out-of-Sample Test (Frozen)</dt>
            <dd className="num text-[var(--ink-secondary)] mt-1">
              {splits.test.start} → {splits.test.end}
            </dd>
            <dd className="num text-[var(--ink-muted)] mt-0.5">
              {splits.test.trading_days.toLocaleString()} days · {splits.test.rows.toLocaleString()} rows
            </dd>
          </div>
        </dl>
      </div>

      {/* Model Comparison Table */}
      <div className="max-w-[1060px] border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[var(--rule)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink)]">Model Family Comparison</h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Best model ({modeling.best_model_name}) selected strictly on Validation ROC-AUC without peeking at Test metrics.
            </p>
          </div>
          <span className="text-xs font-mono text-[var(--ink-muted)]">{modeling.model_artifact_path}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                <th className="sticky-col bg-[var(--surface-subtle)] py-3 px-4 border-r border-[var(--rule)]">
                  Model
                </th>
                <th className="py-3 px-4 whitespace-nowrap">Family</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">CV AUC</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Val AUC</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Test AUC</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Val τ*</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Top-10 Prec</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Brier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {modeling.models.map((m) => {
                const isWinner = m.name === modeling.best_model_name;
                return (
                  <tr
                    key={m.name}
                    style={isWinner ? { backgroundColor: 'var(--accent-tint)' } : undefined}
                  >
                    <td
                      className="sticky-col py-3 px-4 font-medium text-[var(--ink)] whitespace-nowrap border-r border-[var(--rule)]"
                      style={{ backgroundColor: isWinner ? 'var(--surface-subtle)' : 'var(--surface)' }}
                    >
                      {m.name}
                      {isWinner && (
                        <span className="text-xs text-[var(--accent)] font-medium ml-2">
                          · Validation Winner
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--ink-muted)] whitespace-nowrap">{m.family}</td>
                    <td className="py-3 px-3 text-right num text-[var(--ink-secondary)]">{m.cv_roc_auc.toFixed(4)}</td>
                    <td className="py-3 px-3 text-right num font-medium text-[var(--accent)]">{m.validation.roc_auc.toFixed(4)}</td>
                    <td className="py-3 px-3 text-right num font-medium text-[var(--ink)]">{m.test.roc_auc.toFixed(4)}</td>
                    <td className="py-3 px-3 text-right num text-[var(--ink-secondary)]">{m.optimal_threshold.toFixed(2)}</td>
                    <td className="py-3 px-3 text-right num text-[var(--ink)]">{m.test.precision_at_top10_pct.toFixed(2)}%</td>
                    <td className="py-3 px-4 text-right num text-[var(--ink-muted)]">{m.test.brier_score.toFixed(4)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Top 12 Feature Importances + Target Distribution Spec */}
      <div className="max-w-[1060px] grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 border border-[var(--rule)] bg-[var(--surface)] rounded-md p-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 mb-4 border-b border-[var(--rule)]">
            <div>
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Top 12 Feature Importances ({modeling.best_model_name})
              </h3>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Cross-asset macro regimes (accent) vs NSE technical &amp; F&amp;O features.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-[var(--ink-muted)] shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2 rounded-xs bg-[var(--accent)]" />
                Macro
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2 rounded-xs bg-[var(--ink-muted)]" />
                NSE / Tech
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            {topImportances.map((item) => {
              const isMacro = MACRO_PREFIXES.some((p) => item.feature.toLowerCase().startsWith(p));
              return (
                <div key={item.feature} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <div className="col-span-5 font-mono text-[var(--ink)] truncate" title={item.feature}>
                    {item.feature}
                  </div>
                  <div className="col-span-5 bg-[var(--surface-subtle)] h-2 rounded-xs overflow-hidden">
                    <div
                      style={{
                        width: `${(item.importance / maxImp) * 100}%`,
                        backgroundColor: isMacro ? 'var(--accent)' : 'var(--ink-muted)',
                      }}
                      className="h-full"
                    />
                  </div>
                  <div className="col-span-2 text-right num font-medium text-[var(--ink-secondary)]">
                    {(item.importance * 100).toFixed(2)}%
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 border border-[var(--rule)] bg-[var(--surface)] rounded-md p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink)]">Target Distribution EDA</h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              5-trading-day forward return statistics across {eda.labeled_rows.toLocaleString()} observations.
            </p>
            <dl className="mt-4 divide-y divide-dashed divide-[var(--rule)] text-xs sm:text-sm">
              <div className="py-2.5 flex justify-between">
                <dt className="text-[var(--ink-muted)]">Positive 5-Day Balance</dt>
                <dd className="num font-semibold" style={{ color: 'var(--pos)' }}>
                  {eda.target_distribution.positive_growth_5d_pct}%
                </dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-[var(--ink-muted)]">Beats Nifty 50 Rate</dt>
                <dd className="num font-medium text-[var(--ink)]">{eda.target_distribution.beats_nifty_5d_pct}%</dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-[var(--ink-muted)]">Mean 5-Day Return</dt>
                <dd className="num font-medium text-[var(--ink)]">+{eda.target_distribution.target_ret_5d_mean_pct}%</dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-[var(--ink-muted)]">Median 5-Day Return</dt>
                <dd className="num font-medium text-[var(--ink)]">+{eda.target_distribution.target_ret_5d_median_pct}%</dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-[var(--ink-muted)]">5-Day Std Deviation</dt>
                <dd className="num font-medium text-[var(--ink)]">{eda.target_distribution.target_ret_5d_std_pct}%</dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-[var(--ink-muted)]">5th / 95th Percentile</dt>
                <dd className="num font-medium text-[var(--ink)]">
                  {eda.target_distribution.target_ret_5d_p05_pct}% / +{eda.target_distribution.target_ret_5d_p95_pct}%
                </dd>
              </div>
            </dl>
          </div>
          <p className="text-xs text-[var(--ink-muted)] pt-3 border-t border-[var(--rule)] mt-4">
            0.0% missing values in model matrix after warmup drop; verified by future-mutation invariance test.
          </p>
        </div>
      </div>

      {/* Unavailable NSE Delivery Features Audit Notice */}
      {(!eda.delivery_coverage || eda.delivery_coverage.coverage_pct < 5) && (() => {
        const hasCoverageField = Boolean(eda.delivery_coverage);
        const hasDeliveryColsInDict = feature_groups.NUMERIC.some((c) => c.includes('delivery'));
        const activeNumCount = hasDeliveryColsInDict
          ? Math.max(0, feature_groups.NUMERIC.length - 5)
          : feature_groups.NUMERIC.length;
        const activeDumCount = hasDeliveryColsInDict && feature_groups.DUMMIES.includes('has_delivery_data')
          ? Math.max(0, feature_groups.DUMMIES.length - 1)
          : feature_groups.DUMMIES.length;
        const covPct = eda.delivery_coverage?.coverage_pct ?? 0;
        return (
          <div
            data-testid="delivery-excluded-notice"
            className="max-w-[1060px] rounded-xl border border-[var(--surface-warm-border)] bg-[var(--surface-warm)] px-4 py-3.5 text-xs text-[var(--ink-secondary)]"
          >
            <p className="font-semibold text-[var(--ink)]">
              {hasCoverageField
                ? 'Unavailable Settlement Features Excluded from Model Inputs'
                : 'Settlement Delivery Features Not Included in This Snapshot'}
            </p>
            {hasCoverageField ? (
              <p className="mt-1 leading-relaxed">
                NSE bulk delivery archives returned HTTP 403 to automated requests (<span className="num">{covPct.toFixed(1)}%</span> coverage, zero variance). All five delivery numeric columns (
                <span className="font-mono">delivery_pct</span>,{' '}
                <span className="font-mono">delivery_zscore_20d</span>,{' '}
                <span className="font-mono">delivery_vol_divergence</span>,{' '}
                <span className="font-mono">market_delivery_breadth</span>,{' '}
                <span className="font-mono">cs_delivery_sector_rank</span>) plus{' '}
                <span className="font-mono">has_delivery_data</span> are automatically excluded from model training inputs (<span className="num">{activeNumCount}</span> numeric + <span className="num">{activeDumCount}</span> dummies = <span className="num">{activeNumCount + activeDumCount}</span> active). Drop NSE bhavdata CSVs into{' '}
                <span className="font-mono">data/raw/nse_delivery_manual/</span> to re-enable them without code changes.
              </p>
            ) : (
              <p className="mt-1 leading-relaxed">
                This <span className="num">{summary.generated_at_utc}</span> snapshot predates NSE bulk delivery ingestion (0 delivery columns present; <span className="num">{activeNumCount}</span> numeric + <span className="num">{activeDumCount}</span> dummies = <span className="num">{activeNumCount + activeDumCount}</span> active model inputs). In the newer <span className="num">2026-12-17</span> repo run, automated NSE delivery requests returned HTTP 403 (<span className="num">0.0%</span> coverage) and were excluded automatically.
              </p>
            )}
          </div>
        );
      })()}

      {/* Searchable Feature Dictionary */}
      <div className="max-w-[1060px] border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[var(--rule)] flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              Unified Feature Dictionary ({catalogRows.length} columns shown)
            </h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Partitioned into <span className="font-mono">NUMERIC</span> ({feature_groups.NUMERIC.length}),{' '}
              <span className="font-mono">DUMMIES</span> ({feature_groups.DUMMIES.length}), and{' '}
              <span className="font-mono">TO_PREDICT</span> ({feature_groups.TO_PREDICT.length}).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm" role="group" aria-label="Feature group filter">
              {(['ALL', 'NUMERIC', 'DUMMIES', 'TO_PREDICT'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setGroupFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    groupFilter === tab
                      ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--rule-strong)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
            <label htmlFor="feature-search" className="sr-only">Search features</label>
            <input
              id="feature-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter features..."
              className="w-44 rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-[var(--surface-subtle)] border-b border-[var(--rule)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              <tr>
                <th className="sticky-col bg-[var(--surface-subtle)] py-2.5 px-4 border-r border-[var(--rule)]">
                  Feature Column
                </th>
                <th className="py-2.5 px-4 whitespace-nowrap">Group</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Category</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">5d Ret Corr</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {catalogRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-[var(--ink-muted)]">
                    No features match &ldquo;{searchQuery}&rdquo;.
                  </td>
                </tr>
              ) : (
                catalogRows.map((row) => (
                  <tr key={row.name}>
                    <td className="sticky-col bg-[var(--surface)] py-2.5 px-4 font-mono font-medium text-[var(--ink)] whitespace-nowrap border-r border-[var(--rule)]">
                      {row.name}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[var(--ink-muted)] whitespace-nowrap">
                      {row.bucket}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--ink-secondary)] whitespace-nowrap">
                      {row.category}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--ink-muted)] min-w-[260px]">
                      {row.description}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-[var(--ink-secondary)] whitespace-nowrap">
                      {row.corrRet === null ? '—' : `${row.corrRet >= 0 ? '+' : ''}${row.corrRet.toFixed(4)}`}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
