import { useState } from 'react';
import {
  Activity,
  BarChart3,
  Layers,
  Menu,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import pipelineSummaryRaw from './data/pipelineSummary.json';
import simulatorPeriodsRaw from './data/simulatorPeriods.json';
import type { PipelineSummary, SimulatorPayload } from './types/nifty';
import type { DateRangeOption } from './utils/dateRange';
import { OverviewView } from './components/OverviewView';
import { SimulatorView } from './components/SimulatorView';
import { ModelsFeaturesView } from './components/ModelsFeaturesView';
import { RegimeTickersView } from './components/RegimeTickersView';
import { RiskMatrixView } from './components/RiskMatrixView';
import { AuthorContactSection } from './components/AuthorContactSection';

const pipelineSummary = pipelineSummaryRaw as unknown as PipelineSummary;
const simulatorPayload = simulatorPeriodsRaw as unknown as SimulatorPayload;

type NavTab = 'overview' | 'simulator' | 'risk' | 'models' | 'regimes';

const NAV_ITEMS: Array<{ id: NavTab; label: string; breadcrumb: string; icon: typeof Activity }> = [
  { id: 'overview', label: 'Overview & Backtest', breadcrumb: 'Overview', icon: BarChart3 },
  { id: 'simulator', label: 'Strategy Simulator', breadcrumb: 'Simulator', icon: SlidersHorizontal },
  { id: 'risk', label: 'Risk Matrix', breadcrumb: 'Risk Matrix', icon: ShieldAlert },
  { id: 'models', label: 'Models & Features', breadcrumb: 'Models & Features', icon: Layers },
  { id: 'regimes', label: 'Regime & Tickers', breadcrumb: 'Attribution', icon: Activity },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dateRange, setDateRange] = useState<DateRangeOption>('1y');

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  const selectTab = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex overflow-x-clip">
      {/* Desktop Sidebar (256px elevated obsidian surface) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[#0D1422] border-r border-slate-800 sticky top-0 h-screen">
        <div className="h-14 px-5 flex items-center border-b border-slate-800">
          <span className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap">
            Nifty Pulse
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Primary sections">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-sm transition-colors text-left whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  isActive
                    ? 'bg-emerald-500/12 text-emerald-300 font-semibold'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100 font-medium'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-500'}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs text-slate-400 space-y-1">
          <div className="font-medium text-slate-200">NSE Pipeline Run</div>
          <div className="num text-slate-400">{pipelineSummary.splits.test.start} → {pipelineSummary.splits.test.end}</div>
          <div className="num text-slate-400">Seed {pipelineSummary.random_seed} · {pipelineSummary.config.universe_size} Tickers</div>
        </div>
      </aside>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-64 max-w-[80vw] bg-[#0D1422] h-full flex flex-col border-r border-slate-800">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800">
              <span className="font-display text-base font-bold text-slate-100">Nifty Pulse</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-400 hover:text-slate-100 rounded-md"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1" aria-label="Mobile sections">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-sm text-left ${
                      isActive
                        ? 'bg-emerald-500/12 text-emerald-300 font-semibold'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100 font-medium'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Minimal 1-row SaaS Top Bar: Breadcrumb left, OOS window right */}
        <header className="h-14 bg-[#0D1422]/95 backdrop-blur-xs border-b border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-400 hover:text-slate-100 rounded-md"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">Nifty Pulse</span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-medium text-slate-100 truncate">{activeNav.breadcrumb}</span>
            </div>
          </div>

          <div className="text-xs text-slate-400 num whitespace-nowrap shrink-0">
            NSE {pipelineSummary.config.universe_size} Tickers · OOS {pipelineSummary.splits.test.start} → {pipelineSummary.splits.test.end}
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {activeTab === 'overview' && (
            <OverviewView
              summary={pipelineSummary}
              dateRange={dateRange}
              onDateRangeChange={setDateRange}
              onNavigate={(tab) => selectTab(tab)}
            />
          )}
          {activeTab === 'simulator' && (
            <SimulatorView
              payload={simulatorPayload}
              defaultThreshold={pipelineSummary.modeling.best_threshold}
              dateRange={dateRange}
              onDateRangeChange={setDateRange}
            />
          )}
          {activeTab === 'risk' && (
            <RiskMatrixView
              summary={pipelineSummary}
              dateRange={dateRange}
              onDateRangeChange={setDateRange}
            />
          )}
          {activeTab === 'models' && <ModelsFeaturesView summary={pipelineSummary} />}
          {activeTab === 'regimes' && <RegimeTickersView summary={pipelineSummary} />}
        </main>

        <AuthorContactSection />
      </div>
    </div>
  );
}
