import type { KeyboardEvent } from 'react';
import { Moon, Sun } from 'lucide-react';
import { EDITORIAL_SECTIONS, stepSectionIndex } from '../utils/editorialNavigation';

export type ThemeMode = 'light' | 'dark';

interface EditorialHeaderProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onJumpTo: (sectionId: string) => void;
}

const TOP_NAV_LINKS = [
  { id: 'results', label: 'Results' },
  { id: 'pipeline', label: 'Architecture' },
  { id: 'risk-matrix', label: 'Risk Matrix' },
  { id: 'simulator', label: 'Simulator' },
] as const;

export function EditorialHeader({
  theme,
  onToggleTheme,
  onJumpTo,
}: EditorialHeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-[var(--rule)] bg-[var(--bg)]/95 backdrop-blur-xs">
      <div className="max-w-[1320px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
        {/* Zone 1: Single text brand wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="font-display text-lg font-bold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-xs"
        >
          Nifty Pulse
        </a>

        {/* Zone 2: Clean single-line editorial anchor links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--ink-muted)]" aria-label="Primary research sections">
          {TOP_NAV_LINKS.map((link) => (
            <a
              key={link.id}
              href={`#${link.id}`}
              onClick={(e) => {
                e.preventDefault();
                onJumpTo(link.id);
              }}
              className="hover:text-[var(--ink)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-xs"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Zone 3: Single primary utility action (Theme switch) */}
        <button
          type="button"
          data-testid="theme-toggle"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light editorial theme' : 'Switch to dark editorial theme'}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] rounded-md hover:border-[var(--accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
              <span>Light Paper</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
              <span>Dark Ink</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}

interface StickyTocProps {
  activeId: string;
  onJumpTo: (sectionId: string) => void;
}

export function StickyToc({ activeId, onJumpTo }: StickyTocProps) {
  const handleKeyDown = (e: KeyboardEvent<HTMLAnchorElement>, idx: number) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const nextIdx = stepSectionIndex(idx, e.key === 'ArrowDown' ? 1 : -1);
    const target = EDITORIAL_SECTIONS[nextIdx];
    if (target) {
      onJumpTo(target.id);
      const el = document.querySelector<HTMLAnchorElement>(`[data-toc-id="${target.id}"]`);
      el?.focus();
    }
  };

  return (
    <aside className="hidden xl:block" aria-label="On this research note">
      <nav className="sticky top-24 pr-4 border-r border-[var(--rule)]">
        <div className="text-xs font-medium text-[var(--ink-muted)] pb-3 border-b border-dashed border-[var(--rule)]">
          On this document
        </div>
        <ol className="mt-3 space-y-1">
          {EDITORIAL_SECTIONS.map((sec, idx) => {
            const isActive = activeId === sec.id;
            return (
              <li key={sec.id}>
                <a
                  href={`#${sec.id}`}
                  data-toc-id={sec.id}
                  aria-current={isActive ? 'location' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    onJumpTo(sec.id);
                  }}
                  onKeyDown={(e) => handleKeyDown(e, idx)}
                  className={`flex items-baseline gap-2.5 py-1.5 px-2 rounded-xs text-[13px] leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    isActive
                      ? 'font-semibold text-[var(--accent)] bg-[var(--accent-tint)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="num text-[11px] shrink-0">{sec.number}</span>
                  <span className="truncate">{sec.shortLabel}</span>
                </a>
              </li>
            );
          })}
        </ol>
      </nav>
    </aside>
  );
}
