import { useCallback, useEffect, useState } from 'react';
import pipelineSummaryRaw from './data/pipelineSummary.json';
import simulatorPeriodsRaw from './data/simulatorPeriods.json';
import type { PipelineSummary, SimulatorPayload } from './types/nifty';
import type { DateRangeOption } from './utils/dateRange';
import { EDITORIAL_SECTIONS, computeActiveSectionId } from './utils/editorialNavigation';
import { EditorialHeader, StickyToc, type ThemeMode } from './components/EditorialNav';
import {
  EditorialLead,
  ResultsSection,
  StrategyComparisonSection,
} from './components/OverviewView';
import { PipelineDiagram } from './components/PipelineDiagram';
import { RiskMatrixView } from './components/RiskMatrixView';
import { SimulatorView } from './components/SimulatorView';
import { SpecSheetSection } from './components/SpecSheetSection';
import { ModelsFeaturesBlock } from './components/ModelsFeaturesView';
import { RegimeTickersBlock } from './components/RegimeTickersView';
import { AuthorContactSection } from './components/AuthorContactSection';

const pipelineSummary = pipelineSummaryRaw as unknown as PipelineSummary;
const simulatorPayload = simulatorPeriodsRaw as unknown as SimulatorPayload;

function readInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  }
  return 'light';
}

export default function App() {
  const [dateRange, setDateRange] = useState<DateRangeOption>('1y');
  const [activeSectionId, setActiveSectionId] = useState<string>(EDITORIAL_SECTIONS[0].id);
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem('nifty-pulse-theme', next);
      } catch {
        // Ignore storage errors in sandboxed iframes
      }
      return next;
    });
  }, []);

  const jumpToSection = useCallback((sectionId: string) => {
    setActiveSectionId(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  // Scroll-spy tracking active numbered section in sticky left TOC
  useEffect(() => {
    let rafId = 0;
    const updateActive = () => {
      const offsets = EDITORIAL_SECTIONS.map((s) => {
        const el = document.getElementById(s.id);
        return {
          id: s.id,
          top: el ? el.getBoundingClientRect().top + window.scrollY : Infinity,
        };
      });
      setActiveSectionId(computeActiveSectionId(offsets, window.scrollY, 140));
    };

    const onScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateActive);
    };

    updateActive();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col">
      <EditorialHeader
        theme={theme}
        onToggleTheme={toggleTheme}
        onJumpTo={jumpToSection}
      />

      <div className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 lg:px-8 xl:grid xl:grid-cols-[200px_minmax(0,1fr)] xl:gap-10">
        <StickyToc activeId={activeSectionId} onJumpTo={jumpToSection} />

        <main className="min-w-0">
          {/* Document Lead + Spec Sheet */}
          <EditorialLead summary={pipelineSummary} onJumpTo={jumpToSection} />

          {/* Compact section jump index on tablet/mobile viewports (< xl) */}
          <nav
            aria-label="Section index"
            className="xl:hidden mb-6 pb-3 border-b border-dashed border-[var(--rule)] flex items-center gap-3 overflow-x-auto text-xs"
          >
            {EDITORIAL_SECTIONS.map((sec) => (
              <a
                key={sec.id}
                href={`#${sec.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  jumpToSection(sec.id);
                }}
                className={`whitespace-nowrap shrink-0 py-1 px-2 rounded-xs transition-colors ${
                  activeSectionId === sec.id
                    ? 'font-semibold text-[var(--accent)] bg-[var(--accent-tint)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="num mr-1">{sec.number}</span>
                {sec.shortLabel}
              </a>
            ))}
          </nav>

          {/* 01 — Results (Date-range filter + Trajectory + Sector Exposure + Empirical Notes) */}
          <ResultsSection
            summary={pipelineSummary}
            simulatorPayload={simulatorPayload}
            dateRange={dateRange}
            onDateRangeChange={setDateRange}
          />

          {/* 02 — Pipeline Architecture (Interactive Stepped Diagram) */}
          <SpecSheetSection
            id="pipeline"
            number="02"
            title="Pipeline Architecture"
            description="Step through each modular Python stage from raw market download to out-of-sample risk metrics. Click any module or press Left/Right arrow keys."
          >
            <PipelineDiagram summary={pipelineSummary} />
          </SpecSheetSection>

          {/* 03 — Strategy Comparison */}
          <StrategyComparisonSection summary={pipelineSummary} />

          {/* 04 — Risk Matrix & Correlations + 05 — Monthly Returns Calendar */}
          <RiskMatrixView
            summary={pipelineSummary}
            dateRange={dateRange}
            onDateRangeChange={setDateRange}
          />

          {/* 06 — Strategy Simulator & Cost Sensitivity */}
          <SimulatorView
            payload={simulatorPayload}
            defaultThreshold={pipelineSummary.modeling.best_threshold}
            dateRange={dateRange}
            onDateRangeChange={setDateRange}
          />

          {/* 07 — Models, Features & Regimes */}
          <SpecSheetSection
            id="attribution"
            number="07"
            title="Models, Features & Regimes"
            description="Chronological embargo protocol, tuned classifier comparison, 68-feature importance dictionary, and NSE market regime / ticker attribution."
          >
            <ModelsFeaturesBlock summary={pipelineSummary} />
            <RegimeTickersBlock summary={pipelineSummary} />
          </SpecSheetSection>

          <AuthorContactSection />
        </main>
      </div>
    </div>
  );
}
