import { useMemo, useState } from 'react';
import type { PipelineSummary } from '../types/nifty';
import { formatInr, formatSignedPct } from '../utils/simulator';

interface RegimeTickersViewProps {
  summary: PipelineSummary;
}

export function RegimeTickersBlock({ summary }: RegimeTickersViewProps) {
  const { simulation, latest_signals, latest_signals_date } = summary;
  const strategyIds = Object.keys(simulation.strategies);
  const [selectedStratId, setSelectedStratId] = useState<string>(simulation.best_strategy_id);
  const [tickerQuery, setTickerQuery] = useState('');
  const [sortBy, setSortBy] = useState<'pnl_desc' | 'pnl_asc' | 'win_desc'>('pnl_desc');

  const strategy = simulation.strategies[selectedStratId] ?? simulation.strategies[strategyIds[0]];

  const filteredTickers = useMemo(() => {
    const q = tickerQuery.trim().toLowerCase();
    const list = strategy.ticker_attribution.filter(
      (t) =>
        !q ||
        t.ticker.toLowerCase().includes(q) ||
        t.sector.toLowerCase().includes(q),
    );
    return [...list].sort((a, b) => {
      if (sortBy === 'pnl_asc') return a.total_pnl_inr - b.total_pnl_inr;
      if (sortBy === 'win_desc') return b.win_rate_pct - a.win_rate_pct;
      return b.total_pnl_inr - a.total_pnl_inr;
    });
  }, [strategy.ticker_attribution, tickerQuery, sortBy]);

  return (
    <div className="max-w-[1060px] space-y-8 pt-4">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-t border-dashed border-[var(--rule)] pt-6">
        <div>
          <h3 className="text-lg font-semibold text-[var(--ink)]">
            Regime, Sector &amp; Ticker Performance Attribution
          </h3>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Inspect out-of-sample exact-capital attribution and the latest scored NSE equities.
          </p>
        </div>

        <div
          className="inline-flex items-center p-0.5 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm self-start sm:self-auto"
          role="group"
          aria-label="Select strategy for attribution"
        >
          {strategyIds.map((sid) => {
            const st = simulation.strategies[sid];
            const shortLabel =
              sid === 'prob_topk_momentum'
                ? 'Top-K Long'
                : sid === 'vol_filtered_risk_managed'
                ? 'Vol-Filtered'
                : 'Long-Short';
            return (
              <button
                key={sid}
                type="button"
                onClick={() => setSelectedStratId(sid)}
                title={st.name}
                className={`px-3 py-1.5 text-xs font-medium rounded-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedStratId === sid
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Market Regime Attribution */}
      <div className="border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[var(--rule)]">
          <h4 className="text-sm font-semibold text-[var(--ink)]">
            NSE Market Regime Breakdown — {strategy.name}
          </h4>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Classifies every test trading day strictly using observable Nifty 50 vs 50-day SMA and India VIX 60-day z-score.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                <th className="sticky-col bg-[var(--surface-subtle)] py-3 px-4 border-r border-[var(--rule)]">
                  Market Regime
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Days</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Strategy</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Nifty 50</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Excess Alpha</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Regime Sharpe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {strategy.regime_attribution.map((reg) => (
                <tr key={reg.regime}>
                  <td className="sticky-col bg-[var(--surface)] py-3 px-4 font-medium text-[var(--ink)] whitespace-nowrap border-r border-[var(--rule)]">
                    {reg.regime}
                  </td>
                  <td className="py-3 px-3 text-right num text-[var(--ink-muted)]">{reg.trading_days}</td>
                  <td
                    className="py-3 px-3 text-right num font-medium whitespace-nowrap"
                    style={{ color: reg.strategy_cum_return_pct >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                  >
                    {formatSignedPct(reg.strategy_cum_return_pct)}
                  </td>
                  <td
                    className="py-3 px-3 text-right num whitespace-nowrap"
                    style={{ color: reg.benchmark_cum_return_pct >= 0 ? 'var(--ink-secondary)' : 'var(--neg)' }}
                  >
                    {formatSignedPct(reg.benchmark_cum_return_pct)}
                  </td>
                  <td
                    className="py-3 px-3 text-right num font-medium whitespace-nowrap"
                    style={{ color: reg.excess_return_pct >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                  >
                    {formatSignedPct(reg.excess_return_pct)}
                  </td>
                  <td className="py-3 px-4 text-right num text-[var(--ink)]">
                    {reg.strategy_sharpe.toFixed(3)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sector & Ticker Attribution Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[var(--rule)]">
            <h4 className="text-sm font-semibold text-[var(--ink)]">Sector P&amp;L Attribution</h4>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">Realized exact-capital net P&amp;L by NSE sector.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  <th className="sticky-col bg-[var(--surface-subtle)] py-2.5 px-4 border-r border-[var(--rule)]">
                    Sector
                  </th>
                  <th className="py-2.5 px-3 text-right">Trades</th>
                  <th className="py-2.5 px-3 text-right">Win%</th>
                  <th className="py-2.5 px-4 text-right">Net P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)]">
                {strategy.sector_attribution.map((sec) => (
                  <tr key={sec.sector}>
                    <td className="sticky-col bg-[var(--surface)] py-2.5 px-4 font-medium text-[var(--ink)] border-r border-[var(--rule)]">
                      {sec.sector}
                    </td>
                    <td className="py-2.5 px-3 text-right num text-[var(--ink-muted)]">{sec.trades}</td>
                    <td className="py-2.5 px-3 text-right num text-[var(--ink-secondary)]">
                      {sec.win_rate_pct.toFixed(1)}%
                    </td>
                    <td
                      className="py-2.5 px-4 text-right num font-medium whitespace-nowrap"
                      style={{ color: sec.total_pnl_inr >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                    >
                      {formatInr(sec.total_pnl_inr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-7 border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[var(--rule)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-[var(--ink)]">
                Ticker Attribution ({filteredTickers.length} traded names)
              </h4>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Top contributors and detractors across the NSE universe.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="ticker-search" className="sr-only">Search tickers</label>
              <input
                id="ticker-search"
                type="search"
                value={tickerQuery}
                onChange={(e) => setTickerQuery(e.target.value)}
                placeholder="Ticker or sector..."
                className="w-36 rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <label htmlFor="ticker-sort" className="sr-only">Sort tickers</label>
              <select
                id="ticker-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'pnl_desc' | 'pnl_asc' | 'win_desc')}
                className="rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                <option value="pnl_desc">Top P&amp;L</option>
                <option value="pnl_asc">Worst P&amp;L</option>
                <option value="win_desc">Highest Win%</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-[var(--surface-subtle)] border-b border-[var(--rule)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                <tr>
                  <th className="sticky-col bg-[var(--surface-subtle)] py-2.5 px-4 border-r border-[var(--rule)]">
                    Ticker
                  </th>
                  <th className="py-2.5 px-3">Sector</th>
                  <th className="py-2.5 px-3 text-right">Trades</th>
                  <th className="py-2.5 px-3 text-right">Win%</th>
                  <th className="py-2.5 px-3 text-right">Avg Net</th>
                  <th className="py-2.5 px-4 text-right">Total P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)]">
                {filteredTickers.map((t) => (
                  <tr key={t.ticker}>
                    <td className="sticky-col bg-[var(--surface)] py-2.5 px-4 font-mono font-medium text-[var(--ink)] whitespace-nowrap border-r border-[var(--rule)]">
                      {t.ticker}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--ink-muted)] whitespace-nowrap">{t.sector}</td>
                    <td className="py-2.5 px-3 text-right num text-[var(--ink-muted)]">{t.trades}</td>
                    <td className="py-2.5 px-3 text-right num text-[var(--ink-secondary)]">{t.win_rate_pct.toFixed(1)}%</td>
                    <td
                      className="py-2.5 px-3 text-right num"
                      style={{ color: t.avg_net_ret_pct >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                    >
                      {formatSignedPct(t.avg_net_ret_pct, 2)}
                    </td>
                    <td
                      className="py-2.5 px-4 text-right num font-medium whitespace-nowrap"
                      style={{ color: t.total_pnl_inr >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                    >
                      {formatInr(t.total_pnl_inr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Latest Live Signals Table */}
      <div className="border border-[var(--rule)] bg-[var(--surface)] rounded-md overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[var(--rule)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-[var(--ink)]">
              Latest Scored NSE Signals — {latest_signals_date}
            </h4>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Generated from <span className="font-mono">outputs/predictions/latest_signals.csv</span> at validation threshold τ* = {summary.modeling.best_threshold.toFixed(2)}.
            </p>
          </div>
          <span className="text-xs text-[var(--ink-muted)]">Top 15 ranked by P(up 5d)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                <th className="sticky-col bg-[var(--surface-subtle)] py-2.5 px-4 border-r border-[var(--rule)]">
                  Ticker
                </th>
                <th className="py-2.5 px-4">Sector</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Last Close (₹)</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">5d Ret</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">RSI(14)</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Rel vs Nifty</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">P(up 5d)</th>
                <th className="py-2.5 px-4">Signal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {latest_signals.slice(0, 15).map((sig) => (
                <tr key={sig.Ticker}>
                  <td className="sticky-col bg-[var(--surface)] py-2.5 px-4 font-mono font-medium text-[var(--ink)] whitespace-nowrap border-r border-[var(--rule)]">
                    {sig.Ticker}
                  </td>
                  <td className="py-2.5 px-4 text-[var(--ink-muted)] whitespace-nowrap">{sig.Sector}</td>
                  <td className="py-2.5 px-3 text-right num text-[var(--ink)]">
                    ₹{sig.Close.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td
                    className="py-2.5 px-3 text-right num"
                    style={{ color: sig.ret_5d >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                  >
                    {formatSignedPct(sig.ret_5d * 100)}
                  </td>
                  <td className="py-2.5 px-3 text-right num text-[var(--ink-secondary)]">
                    {sig.rsi_14.toFixed(1)}
                  </td>
                  <td
                    className="py-2.5 px-3 text-right num"
                    style={{ color: sig.rel_strength_nifty_20d >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                  >
                    {formatSignedPct(sig.rel_strength_nifty_20d * 100)}
                  </td>
                  <td className="py-2.5 px-3 text-right num font-semibold text-[var(--ink)]">
                    {sig.pred_prob.toFixed(4)}
                  </td>
                  <td className="py-2.5 px-4 font-medium whitespace-nowrap">
                    <span
                      style={{
                        color:
                          sig.signal === 'LONG'
                            ? 'var(--pos)'
                            : sig.signal.includes('SHORT')
                            ? 'var(--neg)'
                            : 'var(--ink-muted)',
                      }}
                    >
                      {sig.signal}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
