import JSZip from 'jszip';
import type { RepoFileEntry } from '../types/nifty';

const FIGURE_ASSETS = [
  { url: '/figures/nifty_pulse_hero.jpg', zipPath: 'outputs/reports/figures/nifty_pulse_hero.jpg' },
  { url: '/figures/equity_drawdown_vs_nifty50.png', zipPath: 'outputs/reports/figures/equity_drawdown_vs_nifty50.png' },
  { url: '/figures/regime_alpha_attribution.png', zipPath: 'outputs/reports/figures/regime_alpha_attribution.png' },
  { url: '/figures/feature_importance_models.png', zipPath: 'outputs/reports/figures/feature_importance_models.png' },
];

export async function downloadRepositoryZip(files: RepoFileEntry[]): Promise<void> {
  const zip = new JSZip();
  const rootFolder = zip.folder('nifty-pulse');
  if (!rootFolder) return;

  for (const file of files) {
    rootFolder.file(file.path, file.content);
  }

  // Package the 4 dark-mode README figures cleanly into outputs/reports/figures/
  await Promise.all(
    FIGURE_ASSETS.map(async (asset) => {
      try {
        const res = await fetch(asset.url);
        if (res.ok) {
          const buf = await res.arrayBuffer();
          rootFolder.file(asset.zipPath, buf);
        }
      } catch {
        // Non-blocking fallback if asset fetch fails offline
      }
    }),
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'nifty-pulse.zip';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
