import {
  ChevronRight,
  Clock,
  Home,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Star,
  Sun,
  X,
} from 'lucide-react';
import { EDITORIAL_SECTIONS } from '../utils/editorialNavigation';
import { ModuleTile } from './ModuleIcon';

export type ThemeMode = 'light' | 'dark';

interface WorkbenchSidebarProps {
  activeId: string;
  collapsed: boolean;
  mobileOpen: boolean;
  favorites: ReadonlyArray<string>;
  recents: ReadonlyArray<string>;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onOpenCommandPalette: () => void;
  onJumpTo: (sectionId: string) => void;
  onJumpHome: () => void;
  onToggleFavorite: (sectionId: string) => void;
}

export function WorkbenchSidebar({
  activeId,
  collapsed,
  mobileOpen,
  favorites,
  recents,
  onToggleCollapse,
  onCloseMobile,
  onOpenCommandPalette,
  onJumpTo,
  onJumpHome,
  onToggleFavorite,
}: WorkbenchSidebarProps) {
  const isHome = activeId === 'top';

  const handleNavClick = (sectionId: string) => {
    onJumpTo(sectionId);
    onCloseMobile();
  };

  const sidebarContent = (isDrawer: boolean) => {
    const compact = !isDrawer && collapsed;
    return (
      <div className="flex flex-col h-full bg-[var(--bg)] border-r border-[var(--rule)] select-none">
        {/* Brand Row + Collapse Toggle */}
        <div
          className={`h-14 flex items-center border-b border-[var(--rule)] shrink-0 ${
            compact ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onJumpHome();
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-md"
          >
            <span
              className="w-7 h-7 rounded-[7px] flex items-center justify-center font-mono font-bold text-xs shrink-0 border border-black/10"
              style={{ backgroundColor: 'var(--highlight)', color: 'var(--highlight-ink)' }}
              aria-hidden="true"
            >
              NP
            </span>
            {!compact && (
              <span className="font-display text-[15px] font-bold tracking-tight text-[var(--ink)] whitespace-nowrap truncate">
                Nifty Pulse
              </span>
            )}
          </a>

          {isDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            !compact && (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Collapse sidebar"
                data-testid="sidebar-collapse-btn"
                className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--rule-strong)] transition-colors cursor-pointer shrink-0"
              >
                <PanelLeftClose className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )
          )}
        </div>

        {/* Expand button when collapsed on desktop */}
        {compact && (
          <div className="px-2 pt-2.5 flex justify-center">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              data-testid="sidebar-expand-btn"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--rule-strong)] transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Search Everything Trigger */}
        <div className={`pt-3 pb-2 shrink-0 ${compact ? 'px-2 flex justify-center' : 'px-3'}`}>
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onOpenCommandPalette();
            }}
            data-testid="sidebar-search-btn"
            aria-label="Search everything"
            className={`jk-interactive bg-[var(--surface)] border border-[var(--rule)] hover:border-[var(--rule-strong)] text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              compact
                ? 'w-9 h-9 rounded-lg inline-flex items-center justify-center'
                : 'w-full px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-xs font-medium'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {!compact && <span className="truncate">Search workbench</span>}
            </span>
            {!compact && (
              <span className="flex items-center gap-0.5 shrink-0" aria-hidden="true">
                <kbd className="jk-kbd">⌘</kbd>
                <kbd className="jk-kbd">K</kbd>
              </span>
            )}
          </button>
        </div>

        {/* Scrollable Primary + Modules Navigation */}
        <nav
          aria-label="Research modules"
          className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-5"
        >
          {/* Primary */}
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onJumpHome();
                onCloseMobile();
              }}
              className={`w-full flex items-center rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                compact ? 'justify-center p-2' : 'gap-2.5 px-2.5 py-2'
              } ${
                isHome
                  ? 'bg-[var(--active-bg)] text-[var(--active-fg)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
              }`}
              title={compact ? 'Overview' : undefined}
            >
              <Home className="w-4 h-4 shrink-0" aria-hidden="true" />
              {!compact && <span className="truncate">Overview</span>}
            </button>

            <button
              type="button"
              onClick={() => handleNavClick(favorites[0] ?? 'simulator')}
              className={`w-full flex items-center rounded-lg text-[13px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--hover)] hover:text-[var(--ink)] transition-colors cursor-pointer ${
                compact ? 'justify-center p-2' : 'justify-between gap-2 px-2.5 py-2'
              }`}
              title={compact ? 'Pinned modules' : undefined}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Star className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!compact && <span className="truncate">Pinned</span>}
              </span>
              {!compact && favorites.length > 0 && (
                <span className="num text-[11px] text-[var(--ink-muted)] shrink-0">
                  {favorites.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNavClick(recents[0] ?? 'results')}
              className={`w-full flex items-center rounded-lg text-[13px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--hover)] hover:text-[var(--ink)] transition-colors cursor-pointer ${
                compact ? 'justify-center p-2' : 'justify-between gap-2 px-2.5 py-2'
              }`}
              title={compact ? 'Recently viewed' : undefined}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!compact && <span className="truncate">Recent</span>}
              </span>
              {!compact && recents.length > 0 && (
                <span className="num text-[11px] text-[var(--ink-muted)] shrink-0">
                  {recents.length}
                </span>
              )}
            </button>
          </div>

          {/* Modules List */}
          <div>
            {!compact && (
              <div className="px-2.5 pb-1.5 text-[11px] font-semibold text-[var(--ink-faint)]">
                Modules
              </div>
            )}
            <ul className="space-y-0.5">
              {EDITORIAL_SECTIONS.map((sec) => {
                const isActive = activeId === sec.id;
                const isFav = favorites.includes(sec.id);
                return (
                  <li key={sec.id} className="group flex items-center gap-1">
                    <a
                      href={`#${sec.id}`}
                      data-toc-id={sec.id}
                      aria-current={isActive ? 'location' : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        handleNavClick(sec.id);
                      }}
                      title={compact ? `${sec.number}. ${sec.shortLabel}` : undefined}
                      className={`flex-1 min-w-0 flex items-center rounded-lg text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        compact ? 'justify-center p-1.5' : 'justify-between gap-2 px-2 py-1.5'
                      } ${
                        isActive
                          ? 'bg-[var(--surface-subtle)] text-[var(--ink)] font-semibold'
                          : 'text-[var(--ink-secondary)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <ModuleTile id={sec.id} color={sec.tileColor} size="sm" />
                        {!compact && <span className="truncate">{sec.shortLabel}</span>}
                      </span>
                      {!compact && (
                        <span className="flex items-center gap-1 shrink-0">
                          <span className="num text-[11px] text-[var(--ink-muted)]">
                            {sec.defaultCount}
                          </span>
                          <ChevronRight
                            className="w-3 h-3 text-[var(--ink-faint)] opacity-70"
                            aria-hidden="true"
                          />
                        </span>
                      )}
                    </a>
                    {!compact && (
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(sec.id)}
                        aria-label={isFav ? `Unpin ${sec.shortLabel}` : `Pin ${sec.shortLabel}`}
                        className={`p-1 rounded-md transition-opacity cursor-pointer shrink-0 ${
                          isFav
                            ? 'text-amber-600 dark:text-amber-400 opacity-100'
                            : 'text-[var(--ink-faint)] opacity-0 group-hover:opacity-100 hover:text-[var(--ink)] focus-visible:opacity-100'
                        }`}
                      >
                        <Star
                          className="w-3.5 h-3.5"
                          fill={isFav ? 'currentColor' : 'none'}
                          aria-hidden="true"
                        />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>

        {/* Bottom Quiet Footer Links */}
        <div className={`border-t border-[var(--rule)] py-3 shrink-0 ${compact ? 'px-2 text-center' : 'px-3.5 space-y-2'}`}>
          {!compact && (
            <button
              type="button"
              onClick={() => handleNavClick('simulator')}
              className="w-full py-2 px-3 rounded-lg text-xs font-semibold border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
            >
              Open Simulator
            </button>
          )}
          <div className={`flex items-center text-[11px] text-[var(--ink-muted)] ${compact ? 'justify-center' : 'justify-between gap-2 px-0.5'}`}>
            {!compact ? (
              <>
                <a
                  href="https://github.com/wimpyelio/nifty-pulse"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[var(--ink)] transition-colors whitespace-nowrap"
                >
                  GitHub
                </a>
                <a
                  href="https://www.linkedin.com/in/aditya-patel-75b4553b8/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[var(--ink)] transition-colors whitespace-nowrap"
                >
                  LinkedIn
                </a>
                <a
                  href="#author"
                  onClick={(e) => {
                    e.preventDefault();
                    handleNavClick('author');
                  }}
                  className="hover:text-[var(--ink)] transition-colors whitespace-nowrap"
                >
                  Author
                </a>
              </>
            ) : (
              <span className="num text-[10px]">NP</span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sticky Rail */}
      <aside
        aria-label="Main navigation"
        className={`hidden lg:block sticky top-0 h-screen shrink-0 transition-[width] duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-black/40 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          <aside className="w-[272px] max-w-[85vw] h-full" aria-label="Mobile navigation">
            {sidebarContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}

interface WorkbenchTopBarProps {
  activeId: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  onJumpTo: (sectionId: string) => void;
}

export function WorkbenchTopBar({
  activeId,
  theme,
  onToggleTheme,
  onOpenMobileMenu,
  onOpenCommandPalette,
  onJumpTo,
}: WorkbenchTopBarProps) {
  const activeSection = EDITORIAL_SECTIONS.find((s) => s.id === activeId);
  const breadcrumbLabel = activeSection ? `${activeSection.number} · ${activeSection.shortLabel}` : 'Overview';

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-[var(--rule)] bg-[var(--surface)]/95 backdrop-blur-xs px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
      {/* Left: Mobile Drawer Button + Current Module Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          data-testid="mobile-menu-btn"
          className="lg:hidden w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[var(--rule)] bg-[var(--bg)] text-[var(--ink)] cursor-pointer shrink-0"
        >
          <Menu className="w-4 h-4" aria-hidden="true" />
        </button>

        <span className="text-sm font-medium text-[var(--ink-secondary)] whitespace-nowrap truncate">
          {breadcrumbLabel}
        </span>

        <span className="hidden md:inline-block h-4 w-px bg-[var(--rule)] shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="hidden md:inline-flex items-center gap-2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span className="flex items-center gap-0.5" aria-hidden="true">
            <kbd className="jk-kbd">⌘</kbd>
            <kbd className="jk-kbd">K</kbd>
          </span>
          <span>search</span>
        </button>
      </div>

      {/* Right: Theme Toggle + Single Primary Action */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open command search"
          className="md:hidden w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[var(--rule)] bg-[var(--bg)] text-[var(--ink)] cursor-pointer shrink-0"
        >
          <Search className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid="theme-toggle"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light editorial theme' : 'Switch to dark editorial theme'}
          className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium border border-[var(--rule)] bg-[var(--bg)] text-[var(--ink)] rounded-lg hover:border-[var(--rule-strong)] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Light Paper</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Dark Ink</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => onJumpTo('simulator')}
          className="hidden sm:inline-flex items-center h-9 px-3.5 text-xs font-semibold rounded-lg bg-[var(--active-bg)] text-[var(--active-fg)] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
        >
          Simulator
        </button>
      </div>
    </header>
  );
}
