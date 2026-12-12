import { useMemo, useState } from 'react';
import type { PipelineSummary } from '../types/nifty';

interface ModelsFeaturesViewProps {
  summary: PipelineSummary;
}

const MACRO_PREFIXES = ['us10y', 'vix', 'brent', 'usdinr', 'india_cpi', 'india_gdp'];

export function ModelsFeaturesView({ summary }: ModelsFeaturesViewProps) {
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
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-emerald-400">
          Zero Look-Ahead Architecture · 4-Fold TimeSeriesSplit Tuning · Validation-Only Threshold Selection
        </p>
        <h1 className="text-2xl font-bold text-slate-100 tracking-tight mt-1">
          Models, Chronological Splits &amp; Feature Engineering
        </h1>
      </div>

      {/* Chronological Split & Embargo Timeline */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Chronological Split &amp; 5-Day Embargo Protocol
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              5-trading-day embargo buffers prevent 5-day forward labels in Train from overlapping Validation, and Validation from overlapping Test.
            </p>
          </div>
          <span className="num text-xs text-slate-400">{eda.labeled_rows.toLocaleString()} labeled rows</span>
        </div>

        <div className="flex w-full h-3 rounded overflow-hidden bg-[#131C2E] gap-1">
          <div
            className="bg-slate-500 h-full"
            style={{ width: `${(splits.train.trading_days / totalDays) * 100}%` }}
            title="Train Split"
          />
          <div className="bg-amber-400 h-full w-1.5 shrink-0" title="5-Day Embargo" />
          <div
            className="bg-sky-400 h-full"
            style={{ width: `${(splits.validation.trading_days / totalDays) * 100}%` }}
            title="Validation Split"
          />
          <div className="bg-amber-400 h-full w-1.5 shrink-0" title="5-Day Embargo" />
          <div
            className="bg-emerald-500 h-full"
            style={{ width: `${(splits.test.trading_days / totalDays) * 100}%` }}
            title="Test Split"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4 pt-4 border-t border-slate-800 text-xs">
          <div>
            <div className="font-semibold text-slate-200">1. Train (Fit + 4-Fold TimeSeriesSplit)</div>
            <div className="num text-slate-300 mt-1">
              {splits.train.start} → {splits.train.end}
            </div>
            <div className="num text-slate-400 mt-0.5">
              {splits.train.trading_days.toLocaleString()} trading days · {splits.train.rows.toLocaleString()} rows
            </div>
          </div>
          <div>
            <div className="font-semibold text-sky-400">2. Validation (Model + τ* Selection)</div>
            <div className="num text-slate-300 mt-1">
              {splits.validation.start} → {splits.validation.end}
            </div>
            <div className="num text-slate-400 mt-0.5">
              {splits.validation.trading_days.toLocaleString()} trading days · {splits.validation.rows.toLocaleString()} rows
            </div>
          </div>
          <div>
            <div className="font-semibold text-emerald-400">3. Out-of-Sample Test (Frozen Simulation)</div>
            <div className="num text-slate-300 mt-1">
              {splits.test.start} → {splits.test.end}
            </div>
            <div className="num text-slate-400 mt-0.5">
              {splits.test.trading_days.toLocaleString()} trading days · {splits.test.rows.toLocaleString()} rows
            </div>
          </div>
        </div>
      </section>

      {/* Model Comparison Table */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Model Family Comparison</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Best model ({modeling.best_model_name}) selected strictly on Validation ROC-AUC without peeking at Test metrics.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">{modeling.model_artifact_path}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-[#131C2E] text-xs font-medium text-slate-400">
                <th className="py-3 px-5">Model</th>
                <th className="py-3 px-4">Family</th>
                <th className="py-3 px-4 text-right">CV AUC</th>
                <th className="py-3 px-4 text-right">Val AUC</th>
                <th className="py-3 px-4 text-right">Test AUC</th>
                <th className="py-3 px-4 text-right">Val τ*</th>
                <th className="py-3 px-4 text-right">Test Top-10 Prec</th>
                <th className="py-3 px-5 text-right">Test Brier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {modeling.models.map((m) => {
                const isWinner = m.name === modeling.best_model_name;
                return (
                  <tr key={m.name} className={isWinner ? 'bg-emerald-500/8' : 'hover:bg-[#131C2E]/50'}>
                    <td className="py-3 px-5 font-medium text-slate-100 whitespace-nowrap">
                      {m.name}
                      {isWinner && (
                        <span className="text-xs text-emerald-400 font-medium ml-2">
                          · Validation Winner
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">{m.family}</td>
                    <td className="py-3 px-4 text-right num text-slate-300">{m.cv_roc_auc.toFixed(4)}</td>
                    <td className="py-3 px-4 text-right num font-medium text-sky-400">{m.validation.roc_auc.toFixed(4)}</td>
                    <td className="py-3 px-4 text-right num font-medium text-emerald-400">{m.test.roc_auc.toFixed(4)}</td>
                    <td className="py-3 px-4 text-right num text-slate-300">{m.optimal_threshold.toFixed(2)}</td>
                    <td className="py-3 px-4 text-right num text-slate-100">{m.test.precision_at_top10_pct.toFixed(2)}%</td>
                    <td className="py-3 px-5 text-right num text-slate-400">{m.test.brier_score.toFixed(4)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Feature Importance & EDA Distribution Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 bg-[#0D1422] border border-slate-800 rounded-lg p-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Top 12 Feature Importances ({modeling.best_model_name})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Cross-asset macro regimes (amber) and NSE technical / F&amp;O expiry signals (emerald).
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-400 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2 rounded-xs bg-amber-400" />
                Macro
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2 rounded-xs bg-emerald-500" />
                NSE / Tech
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            {topImportances.map((item) => {
              const isMacro = MACRO_PREFIXES.some((p) => item.feature.toLowerCase().startsWith(p));
              return (
                <div key={item.feature} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <div className="col-span-5 font-mono text-slate-200 truncate" title={item.feature}>
                    {item.feature}
                  </div>
                  <div className="col-span-5 bg-[#131C2E] h-2.5 rounded-xs overflow-hidden">
                    <div
                      className={`${isMacro ? 'bg-amber-400' : 'bg-emerald-500'} h-full`}
                      style={{ width: `${(item.importance / maxImp) * 100}%` }}
                    />
                  </div>
                  <div className="col-span-2 text-right num font-medium text-slate-300">
                    {(item.importance * 100).toFixed(2)}%
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 bg-[#0D1422] border border-slate-800 rounded-lg p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Target Distribution EDA</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              5-trading-day forward return statistics across {eda.labeled_rows.toLocaleString()} NSE observations.
            </p>
            <dl className="mt-4 divide-y divide-slate-800/80 text-sm">
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-400">Positive 5-Day Class Balance</dt>
                <dd className="num font-medium text-emerald-400">{eda.target_distribution.positive_growth_5d_pct}%</dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-400">Beats Nifty 50 Rate</dt>
                <dd className="num font-medium text-slate-100">{eda.target_distribution.beats_nifty_5d_pct}%</dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-400">Mean 5-Day Return</dt>
                <dd className="num font-medium text-slate-100">+{eda.target_distribution.target_ret_5d_mean_pct}%</dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-400">Median 5-Day Return</dt>
                <dd className="num font-medium text-slate-100">+{eda.target_distribution.target_ret_5d_median_pct}%</dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-400">5-Day Std Deviation</dt>
                <dd className="num font-medium text-slate-100">{eda.target_distribution.target_ret_5d_std_pct}%</dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-400">5th / 95th Percentile Tail</dt>
                <dd className="num font-medium text-slate-100">
                  {eda.target_distribution.target_ret_5d_p05_pct}% / +{eda.target_distribution.target_ret_5d_p95_pct}%
                </dd>
              </div>
            </dl>
          </div>
          <p className="text-xs text-slate-400 pt-3 border-t border-slate-800 mt-4">
            Zero missing values in model matrix after warmup drop; verified by future-mutation invariance unit test.
          </p>
        </section>
      </div>

      {/* Searchable 72-Column Feature Catalog */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Unified Feature Dictionary ({catalogRows.length} shown)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Explicitly separated into <span className="font-mono text-slate-300">NUMERIC</span> ({feature_groups.NUMERIC.length}),{' '}
              <span className="font-mono text-slate-300">DUMMIES</span> ({feature_groups.DUMMIES.length}), and{' '}
              <span className="font-mono text-slate-300">TO_PREDICT</span> ({feature_groups.TO_PREDICT.length}).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 bg-[#131C2E] border border-slate-800 rounded-md" role="group" aria-label="Feature group filter">
              {(['ALL', 'NUMERIC', 'DUMMIES', 'TO_PREDICT'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setGroupFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    groupFilter === tab
                      ? 'bg-[#1E293B] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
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
              className="w-44 rounded-md border border-slate-700 bg-[#131C2E] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="sticky top-0 bg-[#131C2E] border-b border-slate-800 text-xs font-medium text-slate-400">
              <tr>
                <th className="py-2.5 px-5">Feature Column</th>
                <th className="py-2.5 px-4">Group</th>
                <th className="py-2.5 px-4">Category</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-5 text-right">5d Ret Corr</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {catalogRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-slate-400">
                    No features match &ldquo;{searchQuery}&rdquo;.
                  </td>
                </tr>
              ) : (
                catalogRows.map((row) => (
                  <tr key={row.name} className="hover:bg-[#131C2E]/50">
                    <td className="py-2.5 px-5 font-mono text-xs font-medium text-slate-100 whitespace-nowrap">
                      {row.name}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-400 whitespace-nowrap">
                      {row.bucket}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-300 whitespace-nowrap">
                      {row.category}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-400 min-w-[260px]">
                      {row.description}
                    </td>
                    <td className="py-2.5 px-5 text-right num text-xs text-slate-300 whitespace-nowrap">
                      {row.corrRet === null ? '—' : `${row.corrRet >= 0 ? '+' : ''}${row.corrRet.toFixed(4)}`}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
