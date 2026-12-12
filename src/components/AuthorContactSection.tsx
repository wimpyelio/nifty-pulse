import { ExternalLink, FolderGit2, Github, Linkedin } from 'lucide-react';

export function AuthorContactSection() {
  return (
    <footer
      aria-label="Author and contact information"
      className="mt-10 border-t border-slate-800 bg-[#0D1422]"
    >
      <div className="w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-400">
              Author &amp; Contact
            </p>
            <h2 className="text-base font-semibold text-slate-100 mt-1">
              Aditya Patel
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Creator of Nifty Pulse — NSE Quantitative Trading Research Workbench
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <a
              href="https://github.com/wimpyelio"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-[#131C2E] border border-slate-700 text-xs font-medium text-slate-200 hover:border-emerald-500/70 hover:text-white transition-colors whitespace-nowrap"
            >
              <Github className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>GitHub · @wimpyelio</span>
              <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
            </a>

            <a
              href="https://github.com/wimpyelio/nifty-pulse"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-[#131C2E] border border-slate-700 text-xs font-medium text-slate-200 hover:border-sky-400/70 hover:text-white transition-colors whitespace-nowrap"
            >
              <FolderGit2 className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
              <span>Repository · wimpyelio/nifty-pulse</span>
              <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
            </a>

            <a
              href="https://www.linkedin.com/in/aditya-patel-75b4553b8/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-[#131C2E] border border-slate-700 text-xs font-medium text-slate-200 hover:border-amber-400/70 hover:text-white transition-colors whitespace-nowrap"
            >
              <Linkedin className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
              <span>LinkedIn · Aditya Patel</span>
              <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
