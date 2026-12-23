import { ExternalLink, FolderGit2, Github, Linkedin } from 'lucide-react';

export function AuthorContactSection() {
  return (
    <footer
      id="author"
      aria-label="Author and contact information"
      className="mt-6 pt-8 pb-14 border-t border-[var(--rule)]"
    >
      <div className="max-w-[1060px] jk-card p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div>
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-[8px] flex items-center justify-center font-mono text-xs font-bold border border-black/10"
              style={{ backgroundColor: 'var(--highlight)', color: 'var(--highlight-ink)' }}
              aria-hidden="true"
            >
              AP
            </span>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-[var(--ink)] leading-tight">
                Aditya Patel
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                Creator of Nifty Pulse · NSE Quantitative Trading Research Workbench
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium">
          <a
            href="https://github.com/wimpyelio"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 h-9 px-3.5 border border-[var(--rule-strong)] bg-[var(--bg)] text-[var(--ink)] rounded-lg hover:bg-[var(--hover)] transition-colors whitespace-nowrap"
          >
            <Github className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>GitHub · @wimpyelio</span>
            <ExternalLink className="w-3 h-3 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
          </a>

          <a
            href="https://github.com/wimpyelio/nifty-pulse"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 h-9 px-3.5 border border-[var(--rule-strong)] bg-[var(--bg)] text-[var(--ink)] rounded-lg hover:bg-[var(--hover)] transition-colors whitespace-nowrap"
          >
            <FolderGit2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Repo · nifty-pulse</span>
            <ExternalLink className="w-3 h-3 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
          </a>

          <a
            href="https://www.linkedin.com/in/aditya-patel-75b4553b8/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 h-9 px-3.5 border border-[var(--rule-strong)] bg-[var(--bg)] text-[var(--ink)] rounded-lg hover:bg-[var(--hover)] transition-colors whitespace-nowrap"
          >
            <Linkedin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>LinkedIn · Aditya Patel</span>
            <ExternalLink className="w-3 h-3 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
          </a>
        </div>
      </div>
    </footer>
  );
}
