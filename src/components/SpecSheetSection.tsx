import type { ReactNode } from 'react';

interface SpecSheetSectionProps {
  id: string;
  number: string;
  title: string;
  description?: string;
  children: ReactNode;
}

/**
 * Editorial numbered research section wrapper.
 * Constrains section headers and narrative prose cleanly while allowing child tables
 * to opt into wider breakout blocks without breaking reading rhythm.
 */
export function SpecSheetSection({
  id,
  number,
  title,
  description,
  children,
}: SpecSheetSectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-20 pt-8 pb-10 border-t border-[var(--rule)]"
    >
      <div className="max-w-[780px]">
        <div className="flex items-center gap-3 text-xs num text-[var(--ink-muted)]">
          <span className="font-semibold text-[var(--accent)]">§{number}</span>
          <span className="h-px flex-1 border-b border-dashed border-[var(--rule-strong)]" aria-hidden="true" />
        </div>

        <h2
          id={`${id}-heading`}
          className="mt-2.5 text-2xl sm:text-[28px] font-semibold tracking-tight text-[var(--ink)] leading-snug"
        >
          {number} — {title}
        </h2>

        {description && (
          <p className="mt-1.5 text-sm sm:text-[15px] text-[var(--ink-muted)] leading-relaxed max-w-[68ch]">
            {description}
          </p>
        )}
      </div>

      <div className="mt-5">{children}</div>
    </section>
  );
}
