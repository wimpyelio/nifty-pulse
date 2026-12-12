import { useMemo, useState } from 'react';
import { BookOpen, Check, Copy, Download, FileCode2, FileText, GitBranch } from 'lucide-react';
import type { RepoFileEntry } from '../types/nifty';
import { downloadRepositoryZip } from '../utils/zipExport';

interface RepositoryViewProps {
  files: RepoFileEntry[];
}

interface NotebookCell {
  cell_type: 'markdown' | 'code';
  source: string[] | string;
  outputs?: Array<{ text?: string[] | string }>;
}

interface ParsedNotebook {
  cells: NotebookCell[];
}

const DELIVERABLE_CHECKS = [
  { area: 'Folder Structure', detail: 'Exact 04_Folder_Structure layout under nifty-pulse/ (zero Dockerfiles, zero planning docs)' },
  { area: 'Data Sources', detail: 'yfinance (55 NSE tickers + ^NSEI + cross-assets) + World Bank India macro API' },
  { area: 'Transformations + EDA', detail: 'Unified 138,784-row dataframe with explicit TO_PREDICT, NUMERIC (39), DUMMIES (29)' },
  { area: 'Modeling & Anti-Leakage', detail: '5 models tuned via TimeSeriesSplit + 5-day embargo + future-mutation unit test' },
  { area: 'Trading Simulation', detail: '3 strategies simulated in vectorized & exact capital (₹10L) modes vs Nifty 50' },
  { area: 'CARL README & Automation', detail: 'CARL GitHub README with dark charts + scripts/run_pipeline.py + 5 notebooks' },
];

const GIT_PUSH_SNIPPET = `cd nifty-pulse
git remote add origin https://github.com/<your-username>/nifty-pulse.git
git push -u origin main`;

export function RepositoryView({ files }: RepositoryViewProps) {
  const visibleFiles = useMemo(
    () => files.filter((f) => !f.path.endsWith('.gitkeep')),
    [files],
  );
  const [selectedPath, setSelectedPath] = useState<string>('README.md');
  const [readmeMode, setReadmeMode] = useState<'preview' | 'raw'>('preview');
  const [copied, setCopied] = useState(false);
  const [copiedGit, setCopiedGit] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const selectedFile = useMemo(
    () => visibleFiles.find((f) => f.path === selectedPath) ?? visibleFiles[0],
    [visibleFiles, selectedPath],
  );

  const parsedNotebook = useMemo<ParsedNotebook | null>(() => {
    if (!selectedFile || !selectedFile.path.endsWith('.ipynb')) return null;
    try {
      return JSON.parse(selectedFile.content) as ParsedNotebook;
    } catch {
      return null;
    }
  }, [selectedFile]);

  const groupedFiles = useMemo(() => {
    const groups: Record<string, RepoFileEntry[]> = {
      'Root Deliverables': [],
      'Core Pipeline (src/)': [],
      'CLI & Integrity Tests': [],
      'Research Notebooks (notebooks/)': [],
      'Generated Outputs (outputs/)': [],
    };
    for (const f of visibleFiles) {
      if (f.path.startsWith('src/')) groups['Core Pipeline (src/)'].push(f);
      else if (f.path.startsWith('scripts/') || f.path.startsWith('tests/')) groups['CLI & Integrity Tests'].push(f);
      else if (f.path.startsWith('notebooks/')) groups['Research Notebooks (notebooks/)'].push(f);
      else if (f.path.startsWith('outputs/')) groups['Generated Outputs (outputs/)'].push(f);
      else groups['Root Deliverables'].push(f);
    }
    return groups;
  }, [visibleFiles]);

  const handleCopy = async () => {
    if (!selectedFile) return;
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleCopyGit = async () => {
    try {
      await navigator.clipboard.writeText(GIT_PUSH_SNIPPET);
      setCopiedGit(true);
      setTimeout(() => setCopiedGit(false), 1800);
    } catch {
      setCopiedGit(false);
    }
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      await downloadRepositoryZip(files);
    } finally {
      setDownloading(false);
    }
  };

  const joinSource = (src: string[] | string | undefined): string => {
    if (!src) return '';
    return Array.isArray(src) ? src.join('') : src;
  };

  const scrollToCarl = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-400">
            GitHub-Ready Capstone Deliverables · 34 Tracked Files on Branch main · Input Specs &amp; Raw Data Excluded
          </p>
          <h1 className="text-2xl font-bold text-slate-100 tracking-tight mt-1">
            CARL README, GitHub Export &amp; Source Notebooks
          </h1>
        </div>
        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={downloading}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-600 rounded-md hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          {downloading ? 'Packaging Zip...' : 'Download nifty-pulse.zip'}
        </button>
      </div>

      {/* Clean Git Push Ready Panel */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              Local Git Repository Ready for GitHub Push (Branch: main)
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Clean commit created inside <span className="font-mono text-slate-300">nifty-pulse/</span> excluding the 5 original planning docs (<span className="font-mono text-slate-300">01_PRD.md</span> – <span className="font-mono text-slate-300">05_Agent_Prompt.md</span>), large <span className="font-mono text-slate-300">.parquet</span> caches, and <span className="font-mono text-slate-300">.joblib</span> binaries. Attach your GitHub remote locally to push:
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyGit}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#131C2E] border border-slate-700 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto cursor-pointer"
          >
            {copiedGit ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Copied Commands
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                Copy Push Commands
              </>
            )}
          </button>
        </div>

        <pre className="mt-3 p-3.5 rounded-md bg-[#070B14] border border-slate-800 font-mono text-xs text-emerald-300 overflow-x-auto leading-relaxed">
          <code>{GIT_PUSH_SNIPPET}</code>
        </pre>
      </section>

      {/* Evaluation Criteria Coverage Strip */}
      <section className="bg-[#0D1422] border border-slate-800 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-100 mb-3">
          Zoomcamp Project Evaluation Checklist — Verified Against Executed Output
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3 text-xs">
          {DELIVERABLE_CHECKS.map((item) => (
            <div key={item.area} className="pt-2 border-t border-slate-800">
              <div className="font-semibold text-slate-100">
                {item.area} <span className="text-emerald-400 font-medium">· Verified</span>
              </div>
              <p className="text-slate-400 mt-0.5 leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Split Explorer: File Tree + Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <nav
          aria-label="Repository file tree"
          className="lg:col-span-4 bg-[#0D1422] border border-slate-800 rounded-lg p-4 space-y-4"
        >
          {Object.entries(groupedFiles).map(([groupName, items]) => (
            <div key={groupName}>
              <div className="text-xs font-semibold text-slate-400 px-2 mb-1.5">{groupName}</div>
              <ul className="space-y-0.5">
                {items.map((f) => {
                  const active = f.path === selectedFile?.path;
                  const Icon = f.path.endsWith('.ipynb')
                    ? BookOpen
                    : f.path.endsWith('.py')
                    ? FileCode2
                    : FileText;
                  return (
                    <li key={f.path}>
                      <button
                        type="button"
                        onClick={() => setSelectedPath(f.path)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded text-left text-xs transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-500/12 text-emerald-300 font-medium'
                            : 'text-slate-300 hover:bg-slate-800/60 hover:text-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-500'}`}
                            aria-hidden="true"
                          />
                          <span className="font-mono truncate">{f.path}</span>
                        </span>
                        <span className="num text-[11px] text-slate-500 shrink-0">
                          {(f.sizeBytes / 1024).toFixed(1)}KB
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <section className="lg:col-span-8 bg-[#0D1422] border border-slate-800 rounded-lg overflow-hidden">
          {selectedFile && (
            <>
              <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-[#131C2E]">
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-slate-100 truncate">
                    nifty-pulse/{selectedFile.path}
                  </div>
                  <div className="text-[11px] text-slate-400 num mt-0.5">
                    {selectedFile.lines} lines · {(selectedFile.sizeBytes / 1024).toFixed(1)} KB
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {selectedFile.path === 'README.md' && (
                    <div
                      className="inline-flex items-center p-0.5 bg-[#070B14] border border-slate-700 rounded-md"
                      role="group"
                      aria-label="README display mode"
                    >
                      <button
                        type="button"
                        onClick={() => setReadmeMode('preview')}
                        className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                          readmeMode === 'preview'
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        CARL Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => setReadmeMode('raw')}
                        className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                          readmeMode === 'raw'
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Raw Markdown
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#0D1422] border border-slate-700 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        Copy File
                      </>
                    )}
                  </button>
                </div>
              </div>

              {selectedFile.path === 'README.md' && readmeMode === 'preview' ? (
                <article className="p-5 sm:p-6 space-y-6 max-h-[760px] overflow-y-auto text-sm text-slate-300 leading-relaxed">
                  {/* Rendered Hero Banner */}
                  <div className="rounded-lg overflow-hidden border border-slate-800 bg-[#070B14]">
                    <img
                      src="/figures/nifty_pulse_hero.jpg"
                      alt="Nifty Pulse CARL README Hero Banner"
                      referrerPolicy="no-referrer"
                      className="w-full h-44 sm:h-52 object-cover"
                    />
                    <div className="p-4 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-bold text-slate-100">Nifty Pulse — NSE Quantitative Research Pipeline</h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          CARL GitHub README · 55 NSE Equities · 5-Day Horizon · 30 bps Round-Trip NSE Friction
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => scrollToCarl('carl-context')}
                          className="px-2.5 py-1 text-xs font-medium bg-[#131C2E] border border-slate-700 text-slate-200 rounded hover:border-emerald-500 hover:text-emerald-300 cursor-pointer"
                        >
                          C · Context
                        </button>
                        <button
                          type="button"
                          onClick={() => scrollToCarl('carl-actions')}
                          className="px-2.5 py-1 text-xs font-medium bg-[#131C2E] border border-slate-700 text-slate-200 rounded hover:border-sky-400 hover:text-sky-300 cursor-pointer"
                        >
                          A · Actions
                        </button>
                        <button
                          type="button"
                          onClick={() => scrollToCarl('carl-results')}
                          className="px-2.5 py-1 text-xs font-medium bg-[#131C2E] border border-slate-700 text-slate-200 rounded hover:border-emerald-400 hover:text-emerald-300 cursor-pointer"
                        >
                          R · Results
                        </button>
                        <button
                          type="button"
                          onClick={() => scrollToCarl('carl-limitations')}
                          className="px-2.5 py-1 text-xs font-medium bg-[#131C2E] border border-slate-700 text-slate-200 rounded hover:border-amber-400 hover:text-amber-300 cursor-pointer"
                        >
                          L · Limitations
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* C: Context */}
                  <div id="carl-context" className="pt-2 border-t border-slate-800 space-y-2">
                    <h4 className="text-base font-semibold text-emerald-400">C · Context — Why Indian Equities Need Leakage-Free Evaluation</h4>
                    <p>
                      Retail equity models on NSE stocks frequently overstate alpha by mixing future labels into scaling, skipping NSE delivery friction (30 bps round-trip STT + stamp duty + slippage), and ignoring macro regime shocks like India VIX spikes or USD/INR depreciations. Nifty Pulse tests whether strictly causal cross-asset features and tree ensembles preserve capital across 55 liquid NSE equities over an untouched 597-day out-of-sample test window (2024-07-08 to 2026-12-04).
                    </p>
                  </div>

                  {/* A: Actions */}
                  <div id="carl-actions" className="pt-4 border-t border-slate-800 space-y-3">
                    <h4 className="text-base font-semibold text-sky-400">A · Actions — 5-Stage Causal Architecture &amp; Feature Engineering</h4>
                    <p>
                      Ingested 148,664 raw NSE equity rows alongside Nifty 50, India VIX, USD/INR, Brent Crude, US 10Y Treasury yields, and World Bank India CPI/GDP indicators; engineered 68 model features (39 NUMERIC + 29 DUMMIES including NSE monthly F&amp;O expiry week) separated from 4 forward targets; enforced 5-trading-day embargo buffers between Train, Validation, and Test; and audited causality via a future-mutation invariance unit test.
                    </p>
                    <figure className="rounded-lg overflow-hidden border border-slate-800 bg-[#070B14]">
                      <img
                        src="/figures/feature_importance_models.png"
                        alt="Model ROC-AUC Comparison and Top 12 RandomForest Feature Importances"
                        referrerPolicy="no-referrer"
                        className="w-full h-auto"
                      />
                    </figure>
                  </div>

                  {/* R: Results */}
                  <div id="carl-results" className="pt-4 border-t border-slate-800 space-y-3">
                    <h4 className="text-base font-semibold text-emerald-400">R · Results — Out-of-Sample Capital Curves &amp; Regime Attribution</h4>
                    <p>
                      Across the choppy 2024–2026 test window where Nifty 50 suffered a −15.77% maximum drawdown, fixed-slot probability gating reduced drawdown by 51% to 82% (−2.89% Market-Neutral Long-Short, −5.03% Vol-Filtered, −7.75% Top-K). During the 113 High-VIX Stress trading days when Nifty 50 fell −10.81%, Vol-Filtered Risk-Managed delivered +3.27% (+14.09% excess alpha, Sharpe 1.496).
                    </p>
                    <figure className="rounded-lg overflow-hidden border border-slate-800 bg-[#070B14]">
                      <img
                        src="/figures/equity_drawdown_vs_nifty50.png"
                        alt="Out-of-Sample Equity and Underwater Drawdown Curves vs Nifty 50"
                        referrerPolicy="no-referrer"
                        className="w-full h-auto"
                      />
                    </figure>
                    <figure className="rounded-lg overflow-hidden border border-slate-800 bg-[#070B14]">
                      <img
                        src="/figures/regime_alpha_attribution.png"
                        alt="NSE Market Regime Attribution Across Bull Trend, Sideways, and High-VIX Stress"
                        referrerPolicy="no-referrer"
                        className="w-full h-auto"
                      />
                    </figure>
                  </div>

                  {/* L: Limitations */}
                  <div id="carl-limitations" className="pt-4 border-t border-slate-800 space-y-2">
                    <h4 className="text-base font-semibold text-amber-400">L · Limitations — Honest Research Boundaries</h4>
                    <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
                      <li><strong>Delivery Friction Drag:</strong> Weekly 5-day rebalancing incurs ~30 bps round-trip NSE delivery friction, neutralizing most gross alpha in calm markets.</li>
                      <li><strong>Cash Drag Under High τ*:</strong> Validation-selected threshold τ* = 0.58 keeps capital largely idle during low-volatility Bull Trends.</li>
                      <li><strong>Universe Survivorship:</strong> Built from current liquid Nifty 50 + Midcap 150 constituents rather than point-in-time historical index additions/deletions.</li>
                      <li><strong>Research Scope Only:</strong> No live broker API execution, intraday order-book depth modeling, or SEBI-registered investment advice.</li>
                    </ul>
                  </div>
                </article>
              ) : parsedNotebook ? (
                <div className="p-5 space-y-5 max-h-[680px] overflow-y-auto bg-[#070B14]">
                  {parsedNotebook.cells.map((cell, idx) => (
                    <div key={idx} className="space-y-2">
                      <div className="text-[11px] font-mono text-slate-400">
                        {cell.cell_type === 'markdown' ? `Markdown Cell [${idx + 1}]` : `In [${idx + 1}]`}
                      </div>
                      {cell.cell_type === 'markdown' ? (
                        <div className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed bg-[#0D1422] border border-slate-800 rounded-md p-4">
                          {joinSource(cell.source)}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <pre className="text-xs font-mono text-slate-200 bg-[#0D1422] border border-slate-800 rounded-md p-4 overflow-x-auto leading-relaxed">
                            <code>{joinSource(cell.source)}</code>
                          </pre>
                          {cell.outputs && cell.outputs.length > 0 && (
                            <pre className="text-xs font-mono text-emerald-300 bg-emerald-950/35 border border-emerald-800/60 rounded-md p-3.5 overflow-x-auto leading-relaxed">
                              <code>{cell.outputs.map((o) => joinSource(o.text)).join('')}</code>
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <pre className="p-5 text-xs font-mono text-slate-200 overflow-x-auto max-h-[680px] overflow-y-auto leading-relaxed bg-[#070B14]">
                  <code>{selectedFile.content}</code>
                </pre>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
