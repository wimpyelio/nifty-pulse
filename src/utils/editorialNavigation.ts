export interface EditorialSectionDef {
  id: string;
  number: string;
  title: string;
  shortLabel: string;
}

export const EDITORIAL_SECTIONS: ReadonlyArray<EditorialSectionDef> = [
  { id: 'results', number: '01', title: 'Results', shortLabel: 'Results' },
  { id: 'pipeline', number: '02', title: 'Pipeline Architecture', shortLabel: 'Pipeline' },
  { id: 'strategies', number: '03', title: 'Strategy Comparison', shortLabel: 'Strategies' },
  { id: 'risk-matrix', number: '04', title: 'Risk Matrix & Correlations', shortLabel: 'Risk Matrix' },
  { id: 'calendar', number: '05', title: 'Monthly Returns Calendar', shortLabel: 'Calendar' },
  { id: 'simulator', number: '06', title: 'Strategy Simulator & Cost Sensitivity', shortLabel: 'Simulator' },
  { id: 'attribution', number: '07', title: 'Models, Features & Regimes', shortLabel: 'Models & Regimes' },
];

export interface SectionOffset {
  id: string;
  top: number;
}

/**
 * Computes which editorial section should be highlighted as active in the sticky TOC
 * given the current viewport scroll position plus header offset.
 */
export function computeActiveSectionId(
  sectionOffsets: ReadonlyArray<SectionOffset>,
  scrollY: number,
  activationOffset = 140,
): string {
  if (sectionOffsets.length === 0) return EDITORIAL_SECTIONS[0].id;

  const threshold = scrollY + activationOffset;
  let active = sectionOffsets[0].id;

  for (const item of sectionOffsets) {
    if (item.top <= threshold) {
      active = item.id;
    } else {
      break;
    }
  }

  return active;
}

/**
 * Steps TOC index via keyboard navigation (wraps cleanly or clamps if specified).
 */
export function stepSectionIndex(
  currentIdx: number,
  delta: 1 | -1,
  total = EDITORIAL_SECTIONS.length,
): number {
  if (total <= 0) return 0;
  return (currentIdx + delta + total) % total;
}
