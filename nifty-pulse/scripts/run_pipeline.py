#!/usr/bin/env python3
"""CLI entry point to execute the full Nifty Pulse pipeline without opening any notebook.

Usage examples:
    python scripts/run_pipeline.py --live               # Full historical live download + pipeline
    python scripts/run_pipeline.py --live --incremental # Incremental live update + pipeline
    python scripts/run_pipeline.py                      # Offline reproducible run from local cache
"""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

# Ensure repository root is importable when invoked as `python scripts/run_pipeline.py`
REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from src.pipeline import run_pipeline


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for live/offline and incremental execution modes."""
    parser = argparse.ArgumentParser(
        description="Run the Nifty Pulse NSE predictive trading pipeline end-to-end."
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help="Download fresh data from Yahoo Finance and World Bank API (default: offline cache).",
    )
    parser.add_argument(
        "--incremental",
        action="store_true",
        help="When used with --live, incrementally refresh only the latest bars on top of cache.",
    )
    parser.add_argument(
        "--skip-tuning",
        action="store_true",
        help="Skip multi-point TimeSeriesSplit grid search for faster smoke runs.",
    )
    return parser.parse_args()


def main() -> int:
    """Execute pipeline and print concise out-of-sample summary table."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    args = parse_args()
    mode = "live" if args.live else "offline"

    summary = run_pipeline(
        mode=mode,
        incremental=args.incremental,
        skip_tuning=args.skip_tuning,
    )

    print("\n=== Nifty Pulse Out-of-Sample Simulation Summary ===")
    print(
        f"Best Model: {summary['modeling']['best_model_name']} "
        f"(validation-selected threshold tau* = {summary['modeling']['best_threshold']:.2f})"
    )
    print(
        f"Test Period: {summary['splits']['test']['start']} to {summary['splits']['test']['end']} "
        f"({summary['splits']['test']['trading_days']} trading days)"
    )
    print("-" * 92)
    print(f"{'Strategy':<34} {'Mode':<22} {'CAGR%':>7} {'Sharpe':>7} {'MaxDD%':>8} {'Win%':>7}")
    print("-" * 92)
    for row in summary["simulation"]["comparison_table"]:
        print(
            f"{row['strategy']:<34} {row['simulation_mode']:<22} "
            f"{row['cagr_pct']:>7.2f} {row['sharpe_ratio']:>7.3f} "
            f"{row['max_drawdown_pct']:>8.2f} {row['win_rate_pct']:>7.2f}"
        )
    print("-" * 92)
    print("Note: Research simulation only — not investment advice.\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
