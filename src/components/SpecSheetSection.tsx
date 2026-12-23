import type { ReactNode } from 'react';
import { Star } from 'lucide-react';
import { EDITORIAL_SECTIONS } from '../utils/editorialNavigation';
import { ModuleTile } from './ModuleIcon';

interface SpecSheetSectionProps {
  id: string;
  number: string;
  title: string;
  description?: string;
  isPinned?: boolean;
  onTogglePin?: (sectionId: string) => void;
  children: ReactNode;
}

/**
 * Modular Jellykit-inspired research section wrapper with pastel icon tile,
 * numbered editorial title, and optional working Pin/Favorite toggle.
 */
export function SpecSheetSection({
  id,
  number,
  title,
  description,
  isPinned = false,
  onTogglePin,
  children,
}: SpecSheetSectionProps) {
  const meta = EDITORIAL_SECTIONS.find((s) => s.id === id);

  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-20 pt-10 pb-12 border-t border-[var(--rule)]"
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 max-w-[1060px]">
        <div className="flex items-start gap-3.5 min-w-0">
          <ModuleTile
            id={id}
            color={meta?.tileColor ?? 'blue'}
            size="lg"
            className="mt-0.5"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
              <span className="num font-semibold text-[var(--ink-secondary)]">{number}</span>
              <span aria-hidden="true">·</span>
              <span>Module</span>
            </div>
            <h2
              id={`${id}-heading`}
              className="mt-0.5 text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--ink)] leading-snug"
            >
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-sm text-[var(--ink-muted)] leading-relaxed max-w-[66ch]">
                {description}
              </p>
            )}
          </div>
        </div>

        {onTogglePin && (
          <button
            type="button"
            onClick={() => onTogglePin(id)}
            aria-pressed={isPinned}
            className={`inline-flex items-center gap-1.5 self-start px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isPinned
                ? 'bg-[var(--surface-warm)] border-[var(--surface-warm-border)] text-[var(--ink)]'
                : 'bg-[var(--surface)] border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--rule-strong)]'
            }`}
          >
            <Star
              className="w-3.5 h-3.5"
              fill={isPinned ? 'var(--highlight)' : 'none'}
              stroke={isPinned ? '#b45309' : 'currentColor'}
              aria-hidden="true"
            />
            <span>{isPinned ? 'Pinned' : 'Pin module'}</span>
          </button>
        )}
      </div>

      <div className="mt-6">{children}</div>
    </section>
  );
}
