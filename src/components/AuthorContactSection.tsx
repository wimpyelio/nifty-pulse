import { ExternalLink, FolderGit2, Github, Linkedin } from 'lucide-react';

export function AuthorContactSection() {
  return (
    <footer
      aria-label="Author and contact information"
      className="mt-8 border-t border-[var(--rule)] pt-10 pb-14"
    >
      <div className="max-w-[780px] flex flex-col sm:flex-row sm:items-end sm:justify-between gap-6">
        <div>
          <p className="text-[11px] num font-semibold tracking-wider uppercase text-[var(--ink-muted)]">
            Author &amp; Research Colophon
          </p>
          <h2 className="text-xl font-semibold text-[var(--ink)] mt-1">
            Aditya Patel
          </h2>
          <p className="text-xs text-[var(--ink-muted)] mt-1">
            Creator of Nifty Pulse — NSE Quantitative Trading Research Workbench
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
          <a
            href="https://github.com/wimpyelio"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-3 py-2 border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] rounded-sm hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors whitespace-nowrap"
          >
            <Github className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>GitHub · @wimpyelio</span>
            <ExternalLink className="w-3 h-3 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
          </a>

          <a
            href="https://github.com/wimpyelio/nifty-pulse"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-3 py-2 border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] rounded-sm hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors whitespace-nowrap"
          >
            <FolderGit2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Repo · nifty-pulse</span>
            <ExternalLink className="w-3 h-3 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
          </a>

          <a
            href="https://www.linkedin.com/in/aditya-patel-75b4553b8/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-3 py-2 border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] rounded-sm hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors whitespace-nowrap"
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
