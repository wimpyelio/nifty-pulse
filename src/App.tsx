import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import pipelineSummaryRaw from './data/pipelineSummary.json';
import simulatorPeriodsRaw from './data/simulatorPeriods.json';
import type { PipelineSummary, SimulatorPayload } from './types/nifty';
import type { DateRangeOption } from './utils/dateRange';
import { EDITORIAL_SECTIONS, computeActiveSectionId } from './utils/editorialNavigation';
import type { SimParams } from './utils/simulator';
import {
  buildSearchIndex,
  pushRecentId,
  sanitizeSectionIds,
  SIMULATOR_PRESETS,
  toggleFavoriteId,
  type SearchCommandItem,
} from './utils/workbenchSearch';
import { CommandPalette } from './components/CommandPalette';
import {
  WorkbenchSidebar,
  WorkbenchTopBar,
  type ThemeMode,
} from './components/EditorialNav';
import {
  EditorialLead,
  ResultsSection,
  StrategyComparisonSection,
} from './components/OverviewView';
import { PipelineDiagram } from './components/PipelineDiagram';
import { RiskMatrixView } from './components/RiskMatrixView';
import { SimulatorView, type SimulatorPresetRequest } from './components/SimulatorView';
import { SpecSheetSection } from './components/SpecSheetSection';
import { ModelsFeaturesBlock } from './components/ModelsFeaturesView';
import { RegimeTickersBlock } from './components/RegimeTickersView';
import { AuthorContactSection } from './components/AuthorContactSection';

const pipelineSummary = pipelineSummaryRaw as unknown as PipelineSummary;
const simulatorPayload = simulatorPeriodsRaw as unknown as SimulatorPayload;

const VALID_SECTION_IDS = new Set(EDITORIAL_SECTIONS.map((s) => s.id));
const FAV_STORAGE_KEY = 'nifty-pulse-pinned-modules';
const RECENT_STORAGE_KEY = 'nifty-pulse-recent-modules';
const SIDEBAR_STORAGE_KEY = 'nifty-pulse-sidebar-collapsed';

function readInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  }
  return 'light';
}

function readStoredList(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    return sanitizeSectionIds(JSON.parse(raw), VALID_SECTION_IDS);
  } catch {
    return [];
  }
}

function readStoredCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export default function App() {
  const [dateRange, setDateRange] = useState<DateRangeOption>('1y');
  const [activeSectionId, setActiveSectionId] = useState<string>('top');
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readStoredCollapsed);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [commandOpen, setCommandOpen] = useState<boolean>(false);
  const [favorites, setFavorites] = useState<string[]>(() => readStoredList(FAV_STORAGE_KEY));
  const [recents, setRecents] = useState<string[]>(() => readStoredList(RECENT_STORAGE_KEY));
  const [presetRequest, setPresetRequest] = useState<SimulatorPresetRequest | null>(null);
  const presetSeqRef = useRef(0);

  const searchItems = useMemo(() => buildSearchIndex(pipelineSummary), []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        window.localStorage.setItem('nifty-pulse-theme', next);
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const toggleSidebarCollapse = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const recordRecent = useCallback((sectionId: string) => {
    if (!VALID_SECTION_IDS.has(sectionId)) return;
    setRecents((prev) => {
      const next = pushRecentId(prev, sectionId, 5);
      try {
        window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const toggleFavorite = useCallback((sectionId: string) => {
    if (!VALID_SECTION_IDS.has(sectionId)) return;
    setFavorites((prev) => {
      const next = toggleFavoriteId(prev, sectionId);
      try {
        window.localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const jumpToSection = useCallback(
    (sectionId: string) => {
      setActiveSectionId(sectionId);
      recordRecent(sectionId);
      const el = document.getElementById(sectionId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [recordRecent],
  );

  const jumpHome = useCallback(() => {
    setActiveSectionId('top');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const launchPreset = useCallback(
    (_presetId: string, params: Partial<SimParams>) => {
      presetSeqRef.current += 1;
      setPresetRequest({ seq: presetSeqRef.current, params });
      jumpToSection('simulator');
    },
    [jumpToSection],
  );

  const handleCommandSelect = useCallback(
    (item: SearchCommandItem) => {
      if (item.actionId === 'toggle-theme') {
        toggleTheme();
        return;
      }
      if (item.actionId === 'scroll-top') {
        jumpHome();
        return;
      }
      if (item.actionId === 'reset-sim') {
        presetSeqRef.current += 1;
        setPresetRequest({ seq: presetSeqRef.current, reset: true });
        jumpToSection('simulator');
        return;
      }
      if (item.presetId) {
        const preset = SIMULATOR_PRESETS.find((p) => p.id === item.presetId);
        if (preset) {
          launchPreset(preset.id, preset.params);
          return;
        }
      }
      if (item.sectionId) {
        jumpToSection(item.sectionId);
      }
    },
    [jumpHome, jumpToSection, launchPreset, toggleTheme],
  );

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Scroll-spy tracking active module in sidebar & top bar breadcrumb
  useEffect(() => {
    let rafId = 0;
    const updateActive = () => {
      if (window.scrollY < 260) {
        setActiveSectionId('top');
        return;
      }
      const offsets = EDITORIAL_SECTIONS.map((s) => {
        const el = document.getElementById(s.id);
        return {
          id: s.id,
          top: el ? el.getBoundingClientRect().top + window.scrollY : Infinity,
        };
      });
      setActiveSectionId(computeActiveSectionId(offsets, window.scrollY, 150));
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
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex">
      <WorkbenchSidebar
        activeId={activeSectionId}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        favorites={favorites}
        recents={recents}
        onToggleCollapse={toggleSidebarCollapse}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onOpenCommandPalette={() => setCommandOpen(true)}
        onJumpTo={jumpToSection}
        onJumpHome={jumpHome}
        onToggleFavorite={toggleFavorite}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <WorkbenchTopBar
          activeId={activeSectionId}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenCommandPalette={() => setCommandOpen(true)}
          onJumpTo={jumpToSection}
        />

        <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-10 min-w-0">
          {/* Interactive Hero + Scenario Preset Launcher + Snapshot Index + Workspace */}
          <EditorialLead
            summary={pipelineSummary}
            simulatorPayload={simulatorPayload}
            favorites={favorites}
            recents={recents}
            onJumpTo={jumpToSection}
            onLaunchPreset={launchPreset}
            onToggleFavorite={toggleFavorite}
          />

          {/* 01 — Results */}
          <ResultsSection
            summary={pipelineSummary}
            simulatorPayload={simulatorPayload}
            dateRange={dateRange}
            onDateRangeChange={setDateRange}
            isPinned={favorites.includes('results')}
            onTogglePin={toggleFavorite}
          />

          {/* 02 — Pipeline Architecture */}
          <SpecSheetSection
            id="pipeline"
            number="02"
            title="Pipeline Architecture"
            description="Step through each modular Python stage from raw market download to out-of-sample risk metrics. Click any module or press Left/Right arrow keys."
            isPinned={favorites.includes('pipeline')}
            onTogglePin={toggleFavorite}
          >
            <PipelineDiagram summary={pipelineSummary} />
          </SpecSheetSection>

          {/* 03 — Strategy Comparison */}
          <StrategyComparisonSection
            summary={pipelineSummary}
            isPinned={favorites.includes('strategies')}
            onTogglePin={toggleFavorite}
          />

          {/* 04 — Risk Matrix & Correlations + 05 — Monthly Returns Calendar */}
          <RiskMatrixView
            summary={pipelineSummary}
            dateRange={dateRange}
            onDateRangeChange={setDateRange}
            favorites={favorites}
            onTogglePin={toggleFavorite}
          />

          {/* 06 — Strategy Simulator & Cost Sensitivity */}
          <SimulatorView
            payload={simulatorPayload}
            defaultThreshold={pipelineSummary.modeling.best_threshold}
            dateRange={dateRange}
            onDateRangeChange={setDateRange}
            presetRequest={presetRequest}
            isPinned={favorites.includes('simulator')}
            onTogglePin={toggleFavorite}
          />

          {/* 07 — Models, Features & Regimes */}
          <SpecSheetSection
            id="attribution"
            number="07"
            title="Models, Features & Regimes"
            description="Chronological embargo protocol, tuned classifier comparison, 68-feature importance dictionary, and NSE market regime / ticker attribution."
            isPinned={favorites.includes('attribution')}
            onTogglePin={toggleFavorite}
          >
            <ModelsFeaturesBlock summary={pipelineSummary} />
            <RegimeTickersBlock summary={pipelineSummary} />
          </SpecSheetSection>

          <AuthorContactSection />
        </main>
      </div>

      <CommandPalette
        isOpen={commandOpen}
        items={searchItems}
        onClose={() => setCommandOpen(false)}
        onSelect={handleCommandSelect}
      />
    </div>
  );
}
