import type { PipelineSummary } from '../types/nifty';
import { EDITORIAL_SECTIONS, type ModuleTileColor } from './editorialNavigation';
import type { SimParams } from './simulator';

export interface SimPreset {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  tag: string;
  tileColor: ModuleTileColor;
  params: Partial<SimParams>;
}

export const SIMULATOR_PRESETS: ReadonlyArray<SimPreset> = [
  {
    id: 'legacy_5d',
    label: '5d Forced Churn (Legacy)',
    shortLabel: '5d Legacy',
    description: 'Re-buys continuing names every 5 trading days at 30 bps RT',
    tag: 'Baseline',
    tileColor: 'coral',
    params: {
      mode: 'vol_filtered',
      rebalanceEveryPeriods: 1,
      rankExitBuffer: 0,
      retainHeld: false,
      costBpsPerSide: 15,
      useVixFilter: true,
    },
  },
  {
    id: 'retain_10d_b10',
    label: '10d Retain + Rank Buffer 10',
    shortLabel: '10d +10',
    description: 'Bi-weekly horizon with hysteresis retention to cut turnover',
    tag: 'Lower cost',
    tileColor: 'mint',
    params: {
      mode: 'vol_filtered',
      rebalanceEveryPeriods: 2,
      rankExitBuffer: 10,
      retainHeld: true,
      costBpsPerSide: 15,
      useVixFilter: true,
    },
  },
  {
    id: 'retain_15d_b10',
    label: '15d Retain + Rank Buffer 10',
    shortLabel: '15d +10',
    description: '3-week holding horizon minimizing STT and slippage drag',
    tag: 'Lowest churn',
    tileColor: 'blue',
    params: {
      mode: 'vol_filtered',
      rebalanceEveryPeriods: 3,
      rankExitBuffer: 10,
      retainHeld: true,
      costBpsPerSide: 15,
      useVixFilter: true,
    },
  },
  {
    id: 'zero_friction_topk',
    label: 'Top-K Gross Signal (0 bps)',
    shortLabel: 'Top-K 0bps',
    description: 'Isolates raw cross-sectional lift before delivery costs',
    tag: 'Gross edge',
    tileColor: 'yellow',
    params: {
      mode: 'prob_topk',
      rebalanceEveryPeriods: 1,
      rankExitBuffer: 0,
      retainHeld: true,
      costBpsPerSide: 0,
      useVixFilter: false,
    },
  },
];

export type SearchItemKind = 'module' | 'preset' | 'ticker' | 'feature' | 'action';

export interface SearchCommandItem {
  id: string;
  kind: SearchItemKind;
  title: string;
  subtitle: string;
  keywords: string;
  sectionId?: string;
  presetId?: string;
  actionId?: 'toggle-theme' | 'reset-sim' | 'scroll-top' | 'open-github';
  tileColor: ModuleTileColor;
  meta?: string;
}

export function buildSearchIndex(summary: PipelineSummary): SearchCommandItem[] {
  const items: SearchCommandItem[] = [];

  for (const sec of EDITORIAL_SECTIONS) {
    items.push({
      id: `mod:${sec.id}`,
      kind: 'module',
      title: `${sec.number}. ${sec.title}`,
      subtitle: sec.description,
      keywords: `${sec.id} ${sec.shortLabel} ${sec.title} ${sec.description}`.toLowerCase(),
      sectionId: sec.id,
      tileColor: sec.tileColor,
      meta: sec.defaultCount,
    });
  }

  for (const preset of SIMULATOR_PRESETS) {
    items.push({
      id: `preset:${preset.id}`,
      kind: 'preset',
      title: preset.label,
      subtitle: preset.description,
      keywords: `simulator preset ${preset.label} ${preset.shortLabel} ${preset.tag} ${preset.description}`.toLowerCase(),
      sectionId: 'simulator',
      presetId: preset.id,
      tileColor: preset.tileColor,
      meta: preset.tag,
    });
  }

  const latestSignals = summary.latest_signals ?? [];
  for (const sig of latestSignals.slice(0, 25)) {
    items.push({
      id: `ticker:${sig.Ticker}`,
      kind: 'ticker',
      title: sig.Ticker,
      subtitle: `${sig.Sector} · Last ₹${sig.Close.toFixed(1)} · P(up 5d) ${sig.pred_prob.toFixed(3)}`,
      keywords: `ticker stock nse ${sig.Ticker} ${sig.Sector} ${sig.signal}`.toLowerCase(),
      sectionId: 'attribution',
      tileColor: 'cyan',
      meta: sig.signal === 'LONG' ? 'LONG' : sig.Sector,
    });
  }

  const topFeatures = summary.modeling.feature_importances.slice(0, 18);
  for (const feat of topFeatures) {
    items.push({
      id: `feat:${feat.feature}`,
      kind: 'feature',
      title: feat.feature,
      subtitle: `Feature importance ${(feat.importance * 100).toFixed(2)}% (${summary.modeling.best_model_name})`,
      keywords: `feature importance model ${feat.feature}`.toLowerCase(),
      sectionId: 'attribution',
      tileColor: 'lavender',
      meta: `${(feat.importance * 100).toFixed(1)}%`,
    });
  }

  items.push(
    {
      id: 'act:theme',
      kind: 'action',
      title: 'Toggle Light / Dark Theme',
      subtitle: 'Switch between Warm Paper and Warm Obsidian surfaces',
      keywords: 'theme dark light mode paper obsidian switch toggle'.toLowerCase(),
      actionId: 'toggle-theme',
      tileColor: 'yellow',
      meta: 'Action',
    },
    {
      id: 'act:reset-sim',
      kind: 'action',
      title: 'Reset Simulator to Pipeline Defaults',
      subtitle: 'Restore threshold, cost, and holding horizon defaults',
      keywords: 'reset simulator defaults threshold'.toLowerCase(),
      sectionId: 'simulator',
      actionId: 'reset-sim',
      tileColor: 'peach',
      meta: 'Action',
    },
    {
      id: 'act:top',
      kind: 'action',
      title: 'Jump to Overview & Presets',
      subtitle: 'Return to top hero, KPI index, and quick actions',
      keywords: 'top home overview hero start'.toLowerCase(),
      actionId: 'scroll-top',
      tileColor: 'blue',
      meta: 'Action',
    },
  );

  return items;
}

export function filterSearchItems(
  items: ReadonlyArray<SearchCommandItem>,
  query: string,
  kindFilter: 'all' | SearchItemKind = 'all',
  limit = 16,
): SearchCommandItem[] {
  const q = query.trim().toLowerCase();
  const scored: Array<{ item: SearchCommandItem; score: number }> = [];

  for (const item of items) {
    if (kindFilter !== 'all' && item.kind !== kindFilter) continue;

    if (!q) {
      const basePriority =
        item.kind === 'module'
          ? 40
          : item.kind === 'preset'
          ? 30
          : item.kind === 'action'
          ? 20
          : item.kind === 'ticker'
          ? 10
          : 5;
      scored.push({ item, score: basePriority });
      continue;
    }

    const titleLow = item.title.toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    const matchesAll = tokens.every((t) => titleLow.includes(t) || item.keywords.includes(t));
    if (!matchesAll) continue;

    let score = 0;
    if (titleLow === q) score += 100;
    else if (titleLow.startsWith(q)) score += 60;
    else if (titleLow.includes(q)) score += 35;
    else score += 15;

    if (item.kind === 'module') score += 12;
    else if (item.kind === 'preset') score += 8;

    scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}

export function toggleFavoriteId(
  current: ReadonlyArray<string>,
  sectionId: string,
): string[] {
  if (current.includes(sectionId)) {
    return current.filter((id) => id !== sectionId);
  }
  return [...current, sectionId];
}

export function pushRecentId(
  current: ReadonlyArray<string>,
  sectionId: string,
  maxItems = 5,
): string[] {
  const next = [sectionId, ...current.filter((id) => id !== sectionId)];
  return next.slice(0, maxItems);
}

export function sanitizeSectionIds(
  raw: unknown,
  validIds: ReadonlySet<string>,
): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && validIds.has(entry) && !seen.has(entry)) {
      seen.add(entry);
      out.push(entry);
    }
  }
  return out;
}
