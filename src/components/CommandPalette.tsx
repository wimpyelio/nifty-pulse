import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import {
  filterSearchItems,
  type SearchCommandItem,
  type SearchItemKind,
} from '../utils/workbenchSearch';
import { ModuleTile } from './ModuleIcon';

interface CommandPaletteProps {
  isOpen: boolean;
  items: ReadonlyArray<SearchCommandItem>;
  onClose: () => void;
  onSelect: (item: SearchCommandItem) => void;
}

const KIND_TABS: Array<{ id: 'all' | SearchItemKind; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'module', label: 'Modules' },
  { id: 'preset', label: 'Presets' },
  { id: 'ticker', label: 'Tickers' },
  { id: 'feature', label: 'Features' },
  { id: 'action', label: 'Actions' },
];

export function CommandPalette({ isOpen, items, onClose, onSelect }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | SearchItemKind>('all');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(
    () => filterSearchItems(items, query, kindFilter, 18),
    [items, query, kindFilter],
  );

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setKindFilter('all');
    setActiveIdx(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, kindFilter]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((prev) =>
        results.length > 0 ? (prev - 1 + results.length) % results.length : 0,
      );
      return;
    }
    if (e.key === 'Enter' && results[activeIdx]) {
      e.preventDefault();
      onSelect(results[activeIdx]);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Search modules, presets, tickers, and features"
      data-testid="command-palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        className="w-full max-w-[620px] bg-[var(--surface)] border border-[var(--rule-strong)] rounded-2xl overflow-hidden flex flex-col max-h-[76vh]"
        style={{ boxShadow: 'var(--sh-lg)' }}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--rule)]">
          <Search className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search modules, simulator presets, tickers, features..."
            aria-label="Command palette search"
            data-testid="command-palette-input"
            className="flex-1 bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:outline-none min-w-0"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--hover)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="jk-kbd cursor-pointer hover:text-[var(--ink)]"
          >
            Esc
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1 px-3 py-2 border-b border-[var(--rule)] bg-[var(--bg)] overflow-x-auto">
          {KIND_TABS.map((tab) => {
            const active = kindFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setKindFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--active-bg)] text-[var(--active-fg)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--hover)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto p-2" role="listbox" aria-label="Search results">
          {results.length === 0 ? (
            <div className="py-12 px-4 text-center">
              <p className="text-sm font-medium text-[var(--ink)]">No matching items</p>
              <p className="text-xs text-[var(--ink-muted)] mt-1">
                Try searching for &ldquo;risk&rdquo;, &ldquo;10d&rdquo;, &ldquo;RELIANCE&rdquo;, or &ldquo;india_vix&rdquo;.
              </p>
            </div>
          ) : (
            results.map((item, idx) => {
              const isSelected = idx === activeIdx;
              const tileKey = item.kind === 'module' && item.sectionId ? item.sectionId : item.kind;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onSelect(item);
                    onClose();
                  }}
                  className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors cursor-pointer ${
                    isSelected ? 'bg-[var(--surface-subtle)]' : 'hover:bg-[var(--hover)]'
                  }`}
                >
                  <ModuleTile id={tileKey} color={item.tileColor} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-[var(--ink)] truncate">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--ink-muted)] truncate mt-0.5">
                      {item.subtitle}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.meta && (
                      <span className="num text-[11px] font-medium text-[var(--ink-muted)]">
                        {item.meta}
                      </span>
                    )}
                    {isSelected && (
                      <CornerDownLeft className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Quiet Footer Hint */}
        <div className="px-4 py-2 border-t border-[var(--rule)] bg-[var(--bg)] flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="jk-kbd">↑</kbd>
              <kbd className="jk-kbd">↓</kbd>
              navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="jk-kbd">↵</kbd>
              open
            </span>
          </div>
          <span className="num">{results.length} shown</span>
        </div>
      </div>
    </div>
  );
}
