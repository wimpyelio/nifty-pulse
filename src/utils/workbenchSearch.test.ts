import test from 'node:test';
import assert from 'node:assert/strict';
import pipelineSummaryRaw from '../data/pipelineSummary.json';
import type { PipelineSummary } from '../types/nifty';
import { EDITORIAL_SECTIONS } from './editorialNavigation';
import {
  buildSearchIndex,
  filterSearchItems,
  pushRecentId,
  sanitizeSectionIds,
  SIMULATOR_PRESETS,
  toggleFavoriteId,
} from './workbenchSearch';

const summary = pipelineSummaryRaw as unknown as PipelineSummary;

test('buildSearchIndex covers all modules, presets, actions, tickers, and features', () => {
  const items = buildSearchIndex(summary);
  assert.ok(items.filter((i) => i.kind === 'module').length === EDITORIAL_SECTIONS.length);
  assert.ok(items.filter((i) => i.kind === 'preset').length === SIMULATOR_PRESETS.length);
  assert.ok(items.filter((i) => i.kind === 'action').length >= 3);
  assert.ok(items.filter((i) => i.kind === 'feature').length > 0);
});

test('filterSearchItems ranks exact/prefix matches first and honors kind filter', () => {
  const items = buildSearchIndex(summary);
  const simHits = filterSearchItems(items, 'simulator', 'all');
  assert.ok(simHits.length > 0);
  assert.equal(simHits[0].sectionId, 'simulator');

  const presetsOnly = filterSearchItems(items, '', 'preset');
  assert.equal(presetsOnly.length, SIMULATOR_PRESETS.length);
  assert.ok(presetsOnly.every((p) => p.kind === 'preset'));

  const noHit = filterSearchItems(items, 'zzzz-nonexistent-query', 'all');
  assert.equal(noHit.length, 0);
});

test('toggleFavoriteId and pushRecentId maintain deterministic deduplicated lists', () => {
  const fav1 = toggleFavoriteId([], 'simulator');
  assert.deepEqual(fav1, ['simulator']);
  const fav2 = toggleFavoriteId(fav1, 'risk-matrix');
  assert.deepEqual(fav2, ['simulator', 'risk-matrix']);
  const fav3 = toggleFavoriteId(fav2, 'simulator');
  assert.deepEqual(fav3, ['risk-matrix']);

  let recent: string[] = [];
  for (const id of ['results', 'pipeline', 'strategies', 'risk-matrix', 'calendar', 'simulator', 'results']) {
    recent = pushRecentId(recent, id, 4);
  }
  assert.deepEqual(recent, ['results', 'simulator', 'calendar', 'risk-matrix']);
});

test('sanitizeSectionIds filters invalid or duplicated entries safely', () => {
  const valid = new Set(EDITORIAL_SECTIONS.map((s) => s.id));
  assert.deepEqual(
    sanitizeSectionIds(['results', 'bogus', 'results', 42, 'simulator', null], valid),
    ['results', 'simulator'],
  );
  assert.deepEqual(sanitizeSectionIds('not-an-array', valid), []);
});
