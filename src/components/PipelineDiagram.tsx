import { useMemo, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { PipelineSummary } from '../types/nifty';
import { buildPipelineStages, stepStageIndex } from '../utils/pipelineStages';

interface PipelineDiagramProps {
  summary: PipelineSummary;
}

export function PipelineDiagram({ summary }: PipelineDiagramProps) {
  const stages = useMemo(() => buildPipelineStages(summary), [summary]);
  const [activeIdx, setActiveIdx] = useState(0);
  const current = stages[activeIdx] ?? stages[0];

  const handleStageKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const nextIdx = stepStageIndex(idx, e.key === 'ArrowRight' ? 1 : -1, stages.length);
    setActiveIdx(nextIdx);
    const targetBtn = document.querySelector<HTMLButtonElement>(
      `[data-testid="pipeline-step-${stages[nextIdx].id}"]`,
    );
    targetBtn?.focus();
  };

  return (
    <div className="max-w-[1060px] space-y-5">
      {/* Stepped Node Architecture Strip */}
      <div
        className="grid grid-cols-2 sm:grid-cols-5 gap-2.5"
        role="tablist"
        aria-label="Quantitative pipeline execution stages"
      >
        {stages.map((stage, idx) => {
          const isSelected = idx === activeIdx;
          const isVisited = idx < activeIdx;
          return (
            <button
              key={stage.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`pipeline-panel-${stage.id}`}
              data-testid={`pipeline-step-${stage.id}`}
              onClick={() => setActiveIdx(idx)}
              onKeyDown={(e) => handleStageKeyDown(e, idx)}
              className={`w-full text-left px-3.5 py-3 border rounded-xl transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                isSelected
                  ? 'border-transparent bg-[var(--active-bg)] text-[var(--active-fg)] shadow-sm'
                  : isVisited
                  ? 'border-[var(--surface-warm-border)] bg-[var(--surface-warm)] text-[var(--ink)] hover:border-[var(--rule-strong)]'
                  : 'border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--rule-strong)] hover:text-[var(--ink)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] num">
                <span className={isSelected ? 'font-semibold opacity-90' : 'text-[var(--ink-muted)]'}>
                  {stage.stepNumber}
                </span>
                {idx < stages.length - 1 && (
                  <span className="text-[var(--ink-muted)] opacity-60" aria-hidden="true">→</span>
                )}
              </div>
              <div className="mt-1 text-sm font-semibold whitespace-nowrap truncate">
                {stage.title}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Stage Spec-Sheet Output Box */}
      <div
        id={`pipeline-panel-${current.id}`}
        role="tabpanel"
        aria-labelledby={`pipeline-heading-${current.id}`}
        data-testid="pipeline-stage-detail"
        className="border border-[var(--rule-strong)] bg-[var(--surface)] rounded-md p-5 sm:p-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-[var(--rule)]">
          <div>
            <div className="text-xs num text-[var(--ink-muted)]">
              Spec Sheet · Stage {current.stepNumber} of {stages.length}
            </div>
            <h3
              id={`pipeline-heading-${current.id}`}
              className="text-lg font-semibold text-[var(--ink)] mt-0.5"
            >
              {current.stepNumber}. {current.title}
            </h3>
          </div>
          <span className="num text-xs text-[var(--accent)] font-medium whitespace-nowrap">
            {current.modulePath}
          </span>
        </div>

        <p className="mt-4 text-sm text-[var(--ink-secondary)] leading-relaxed">
          {current.summary}
        </p>

        {/* Input -> Output Flow Summary */}
        <div className="mt-4 py-2.5 px-3 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
          <div className="text-[var(--ink-muted)]">
            Input: <span className="text-[var(--ink)] font-medium">{current.inputLabel}</span>
          </div>
          <div className="text-[var(--ink-muted)]">
            Output: <span className="num text-[var(--accent)] font-semibold">{current.outputLabel}</span>
          </div>
        </div>

        {/* 01..04 Dashed Spec Sheet Grid */}
        <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-8">
          {current.metrics.map((item) => (
            <div
              key={item.index}
              className="py-3 border-b border-dashed border-[var(--rule)] last:border-b-0 sm:[&:nth-last-child(-n+2)]:border-b-0"
            >
              <dt className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span className="num text-[var(--accent)] font-semibold">{item.index}</span>
                <span>{item.label}</span>
              </dt>
              <dd className="mt-1">
                <div className="num text-base font-semibold text-[var(--ink)]">
                  {item.value}
                </div>
                <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                  {item.detail}
                </div>
              </dd>
            </div>
          ))}
        </dl>

        {/* Deterministic Previous / Next Step Controls */}
        <div className="mt-5 pt-4 border-t border-[var(--rule)] flex items-center justify-between gap-4">
          <button
            type="button"
            data-testid="pipeline-prev"
            disabled={activeIdx === 0}
            onClick={() => setActiveIdx((i) => stepStageIndex(i, -1, stages.length))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[var(--rule-strong)] rounded-sm text-[var(--ink)] bg-[var(--surface)] hover:border-[var(--accent)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Previous Stage</span>
          </button>

          <span className="num text-xs text-[var(--ink-muted)]">
            {activeIdx + 1} / {stages.length}
          </span>

          <button
            type="button"
            data-testid="pipeline-next"
            disabled={activeIdx === stages.length - 1}
            onClick={() => setActiveIdx((i) => stepStageIndex(i, 1, stages.length))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[var(--rule-strong)] rounded-sm text-[var(--ink)] bg-[var(--surface)] hover:border-[var(--accent)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <span>Next Stage</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
