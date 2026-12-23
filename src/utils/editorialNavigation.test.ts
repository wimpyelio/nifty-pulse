import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PipelineSummary } from '../types/nifty';
import {
  EDITORIAL_SECTIONS,
  computeActiveSectionId,
  stepSectionIndex,
} from './editorialNavigation';
import {
  buildPipelineStages,
  clampStageIndex,
  stepStageIndex,
} from './pipelineStages';

const summaryPath = join(process.cwd(), 'src', 'data', 'pipelineSummary.json');
const summary = JSON.parse(readFileSync(summaryPath, 'utf8')) as PipelineSummary;

test('computeActiveSectionId picks earliest section before threshold and advances cleanly on scroll', () => {
  const offsets = [
    { id: 'results', top: 200 },
    { id: 'pipeline', top: 900 },
    { id: 'strategies', top: 1500 },
    { id: 'simulator', top: 2400 },
  ];

  assert.equal(computeActiveSectionId(offsets, 0, 140), 'results');
  assert.equal(computeActiveSectionId(offsets, 759, 140), 'results');
  assert.equal(computeActiveSectionId(offsets, 760, 140), 'pipeline');
  assert.equal(computeActiveSectionId(offsets, 1400, 140), 'strategies');
  assert.equal(computeActiveSectionId(offsets, 3000, 140), 'simulator');
});

test('stepSectionIndex wraps across editorial TOC boundaries cleanly', () => {
  assert.equal(stepSectionIndex(0, -1), EDITORIAL_SECTIONS.length - 1);
  assert.equal(stepSectionIndex(EDITORIAL_SECTIONS.length - 1, 1), 0);
  assert.equal(stepSectionIndex(2, 1), 3);
});

test('buildPipelineStages produces 5 grounded stages from real pipelineSummary JSON', () => {
  const stages = buildPipelineStages(summary);
  assert.equal(stages.length, 5);
  assert.deepEqual(
    stages.map((s) => s.id),
    ['loading', 'features', 'models', 'strategies', 'metrics'],
  );

  // Check real numbers from pipelineSummary.json flow through into stage outputs
  assert.ok(stages[0].metrics[0].value.includes('55'));
  assert.equal(
    stages[0].metrics[2].value.replace(/\D/g, ''),
    String(summary.eda.total_rows),
  );
  assert.equal(stages[1].metrics[0].value, String(summary.eda.feature_counts.NUMERIC));
  assert.equal(stages[2].metrics[0].value, summary.modeling.best_model_name);
  assert.equal(stages[2].metrics[2].value, summary.modeling.best_threshold.toFixed(2));
  assert.ok(stages[4].metrics[3].value.length > 0);
});

test('clampStageIndex and stepStageIndex prevent out-of-bounds navigation', () => {
  assert.equal(clampStageIndex(-2, 5), 0);
  assert.equal(clampStageIndex(9, 5), 4);
  assert.equal(stepStageIndex(0, -1, 5), 0);
  assert.equal(stepStageIndex(4, 1, 5), 4);
  assert.equal(stepStageIndex(1, 1, 5), 2);
});
