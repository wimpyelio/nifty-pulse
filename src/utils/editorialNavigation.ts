export type ModuleTileColor =
  | 'blue'
  | 'lavender'
  | 'mint'
  | 'coral'
  | 'peach'
  | 'yellow'
  | 'cyan';

export interface EditorialSectionDef {
  id: string;
  number: string;
  title: string;
  shortLabel: string;
  description: string;
  tileColor: ModuleTileColor;
  defaultCount: string;
}

export const EDITORIAL_SECTIONS: ReadonlyArray<EditorialSectionDef> = [
  {
    id: 'results',
    number: '01',
    title: 'Results',
    shortLabel: 'Results',
    description: 'Equity curve, underwater drawdown, and NSE sector exposure',
    tileColor: 'blue',
    defaultCount: '597',
  },
  {
    id: 'pipeline',
    number: '02',
    title: 'Pipeline Architecture',
    shortLabel: 'Pipeline',
    description: 'Interactive 5-stage Python research pipeline walkthrough',
    tileColor: 'lavender',
    defaultCount: '5',
  },
  {
    id: 'strategies',
    number: '03',
    title: 'Strategy Comparison',
    shortLabel: 'Strategies',
    description: 'Vectorized vs ₹10L exact capital performance table',
    tileColor: 'mint',
    defaultCount: '6',
  },
  {
    id: 'risk-matrix',
    number: '04',
    title: 'Risk Matrix & Correlations',
    shortLabel: 'Risk Matrix',
    description: 'Tail risk metrics, VaR/CVaR, and pairwise correlation grid',
    tileColor: 'coral',
    defaultCount: '3',
  },
  {
    id: 'calendar',
    number: '05',
    title: 'Monthly Returns Calendar',
    shortLabel: 'Calendar',
    description: 'Month-by-month absolute and excess return heatmap',
    tileColor: 'peach',
    defaultCount: '30',
  },
  {
    id: 'simulator',
    number: '06',
    title: 'Strategy Simulator & Cost Sensitivity',
    shortLabel: 'Simulator',
    description: 'Interactive holding horizon, hysteresis, and friction stress test',
    tileColor: 'yellow',
    defaultCount: '120',
  },
  {
    id: 'attribution',
    number: '07',
    title: 'Models, Features & Regimes',
    shortLabel: 'Models & Data',
    description: 'Embargo splits, 68 active features + 4 targets (72 cols), regimes, and tickers',
    tileColor: 'cyan',
    defaultCount: '68',
  },
];

export const TILE_COLOR_VARS: Record<ModuleTileColor, string> = {
  blue: 'var(--tile-blue)',
  lavender: 'var(--tile-lavender)',
  mint: 'var(--tile-mint)',
  coral: 'var(--tile-coral)',
  peach: 'var(--tile-peach)',
  yellow: 'var(--tile-yellow)',
  cyan: 'var(--tile-cyan)',
};

export interface SectionOffset {
  id: string;
  top: number;
}

/**
 * Computes which section should be highlighted as active in navigation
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
 * Steps section index via keyboard navigation (wraps cleanly).
 */
export function stepSectionIndex(
  currentIdx: number,
  delta: 1 | -1,
  total = EDITORIAL_SECTIONS.length,
): number {
  if (total <= 0) return 0;
  return (currentIdx + delta + total) % total;
}
