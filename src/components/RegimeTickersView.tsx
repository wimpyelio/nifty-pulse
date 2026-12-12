import { useMemo, useState } from 'react';
import type { PipelineSummary } from '../types/nifty';
import { formatInr, formatSignedPct } from '../utils/simulator';

interface RegimeTickersViewProps {
  summary: PipelineSummary;
}

export function RegimeTickersView({ summary }: RegimeTickersViewProps) {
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
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-400">
            Out-of-Sample Attribution · Market Regime · Sector · Individual NSE Equities
          </p>
          <h1 className="text-2xl font-bold text-slate-100 tracking-tight mt-1">
            Regime, Sector &amp; Ticker Performance Attribution
          </h1>
        </div>

        <div className="inline-flex items-center p-1 bg-[#131C2E] border border-slate-800 rounded-md self-start sm:self-auto" role="group" aria-label="Select strategy for attribution">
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
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedStratId === sid
                    ? 'bg-[#1E293B] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Market Regime Attribution */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            NSE Market Regime Breakdown — {strategy.name}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Classifies every test trading day strictly using observable Nifty 50 vs 50-day SMA and India VIX 60-day z-score.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-[#131C2E] text-xs font-medium text-slate-400">
                <th className="py-3 px-5">Market Regime</th>
                <th className="py-3 px-4 text-right">Trading Days</th>
                <th className="py-3 px-4 text-right">Strategy Return</th>
                <th className="py-3 px-4 text-right">Nifty 50 Return</th>
                <th className="py-3 px-4 text-right">Excess Alpha</th>
                <th className="py-3 px-5 text-right">Regime Sharpe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {strategy.regime_attribution.map((reg) => (
                <tr key={reg.regime} className="hover:bg-[#131C2E]/50">
                  <td className="py-3 px-5 font-medium text-slate-100 whitespace-nowrap">{reg.regime}</td>
                  <td className="py-3 px-4 text-right num text-slate-400">{reg.trading_days}</td>
                  <td
                    className={`py-3 px-4 text-right num font-medium ${
                      reg.strategy_cum_return_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatSignedPct(reg.strategy_cum_return_pct)}
                  </td>
                  <td
                    className={`py-3 px-4 text-right num ${
                      reg.benchmark_cum_return_pct >= 0 ? 'text-slate-300' : 'text-rose-400'
                    }`}
                  >
                    {formatSignedPct(reg.benchmark_cum_return_pct)}
                  </td>
                  <td
                    className={`py-3 px-4 text-right num font-medium ${
                      reg.excess_return_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatSignedPct(reg.excess_return_pct)}
                  </td>
                  <td className="py-3 px-5 text-right num text-slate-100">
                    {reg.strategy_sharpe.toFixed(3)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Sector & Ticker Attribution Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800">
            <h2 className="text-base font-semibold text-slate-100">Sector P&amp;L Attribution</h2>
            <p className="text-xs text-slate-400 mt-0.5">Realized exact-capital net P&amp;L by NSE sector.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800 bg-[#131C2E] text-xs font-medium text-slate-400">
                  <th className="py-2.5 px-5">Sector</th>
                  <th className="py-2.5 px-3 text-right">Trades</th>
                  <th className="py-2.5 px-3 text-right">Win%</th>
                  <th className="py-2.5 px-5 text-right">Net P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {strategy.sector_attribution.map((sec) => (
                  <tr key={sec.sector} className="hover:bg-[#131C2E]/50">
                    <td className="py-2.5 px-5 font-medium text-slate-100">{sec.sector}</td>
                    <td className="py-2.5 px-3 text-right num text-xs text-slate-400">{sec.trades}</td>
                    <td className="py-2.5 px-3 text-right num text-xs text-slate-300">
                      {sec.win_rate_pct.toFixed(1)}%
                    </td>
                    <td
                      className={`py-2.5 px-5 text-right num text-xs font-medium whitespace-nowrap ${
                        sec.total_pnl_inr >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatInr(sec.total_pnl_inr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-7 bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Ticker Attribution ({filteredTickers.length} traded names)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Inspect top contributors and detractors across the NSE universe.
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
                className="w-36 rounded-md border border-slate-700 bg-[#131C2E] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <label htmlFor="ticker-sort" className="sr-only">Sort tickers</label>
              <select
                id="ticker-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'pnl_desc' | 'pnl_asc' | 'win_desc')}
                className="rounded-md border border-slate-700 bg-[#131C2E] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="pnl_desc">Top P&amp;L</option>
                <option value="pnl_asc">Worst P&amp;L</option>
                <option value="win_desc">Highest Win%</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="sticky top-0 bg-[#131C2E] border-b border-slate-800 text-xs font-medium text-slate-400">
                <tr>
                  <th className="py-2.5 px-5">Ticker</th>
                  <th className="py-2.5 px-3">Sector</th>
                  <th className="py-2.5 px-3 text-right">Trades</th>
                  <th className="py-2.5 px-3 text-right">Win%</th>
                  <th className="py-2.5 px-3 text-right">Avg Net</th>
                  <th className="py-2.5 px-5 text-right">Total P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredTickers.map((t) => (
                  <tr key={t.ticker} className="hover:bg-[#131C2E]/50">
                    <td className="py-2.5 px-5 font-mono text-xs font-medium text-slate-100 whitespace-nowrap">
                      {t.ticker}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-400 whitespace-nowrap">{t.sector}</td>
                    <td className="py-2.5 px-3 text-right num text-xs text-slate-400">{t.trades}</td>
                    <td className="py-2.5 px-3 text-right num text-xs text-slate-300">{t.win_rate_pct.toFixed(1)}%</td>
                    <td
                      className={`py-2.5 px-3 text-right num text-xs ${
                        t.avg_net_ret_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatSignedPct(t.avg_net_ret_pct, 2)}
                    </td>
                    <td
                      className={`py-2.5 px-5 text-right num text-xs font-medium whitespace-nowrap ${
                        t.total_pnl_inr >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatInr(t.total_pnl_inr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Latest Live Signals Table */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Latest Scored NSE Signals — {latest_signals_date}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Generated from <span className="font-mono text-slate-300">outputs/predictions/latest_signals.csv</span> using frozen validation threshold τ* = {summary.modeling.best_threshold.toFixed(2)}. Educational research output only.
            </p>
          </div>
          <span className="text-xs text-slate-400">Top 15 ranked by P(up 5d)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-[#131C2E] text-xs font-medium text-slate-400">
                <th className="py-2.5 px-5">Ticker</th>
                <th className="py-2.5 px-4">Sector</th>
                <th className="py-2.5 px-4 text-right">Last Close (₹)</th>
                <th className="py-2.5 px-4 text-right">5d Ret</th>
                <th className="py-2.5 px-4 text-right">RSI(14)</th>
                <th className="py-2.5 px-4 text-right">Rel Str vs Nifty</th>
                <th className="py-2.5 px-4 text-right">P(up 5d)</th>
                <th className="py-2.5 px-5">Signal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {latest_signals.slice(0, 15).map((sig) => (
                <tr key={sig.Ticker} className="hover:bg-[#131C2E]/50">
                  <td className="py-2.5 px-5 font-mono text-xs font-medium text-slate-100 whitespace-nowrap">
                    {sig.Ticker}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-400 whitespace-nowrap">{sig.Sector}</td>
                  <td className="py-2.5 px-4 text-right num text-xs text-slate-100">
                    ₹{sig.Close.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td
                    className={`py-2.5 px-4 text-right num text-xs ${
                      sig.ret_5d >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatSignedPct(sig.ret_5d * 100)}
                  </td>
                  <td className="py-2.5 px-4 text-right num text-xs text-slate-300">
                    {sig.rsi_14.toFixed(1)}
                  </td>
                  <td
                    className={`py-2.5 px-4 text-right num text-xs ${
                      sig.rel_strength_nifty_20d >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatSignedPct(sig.rel_strength_nifty_20d * 100)}
                  </td>
                  <td className="py-2.5 px-4 text-right num text-xs font-semibold text-slate-100">
                    {sig.pred_prob.toFixed(4)}
                  </td>
                  <td className="py-2.5 px-5 text-xs font-medium whitespace-nowrap">
                    <span
                      className={
                        sig.signal === 'LONG'
                          ? 'text-emerald-400'
                          : sig.signal.includes('SHORT')
                          ? 'text-rose-400'
                          : 'text-slate-400'
                      }
                    >
                      {sig.signal}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
