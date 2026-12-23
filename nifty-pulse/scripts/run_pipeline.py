#!/usr/bin/env python3
"""CLI entry point to execute the full Nifty Pulse pipeline without opening any notebook.

Usage examples:
    python scripts/run_pipeline.py --live               # Full historical live download + pipeline
    python scripts/run_pipeline.py --live --incremental # Incremental live update + pipeline
    python scripts/run_pipeline.py                      # Offline reproducible run from local cache
    python scripts/run_pipeline.py --as-of 2025-06-16   # Replay strictly as-of a historical date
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

from src.pipeline import predict_as_of, run_pipeline


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for live/offline, incremental, and replay modes."""
    parser = argparse.ArgumentParser(
        description="Run the Nifty Pulse NSE predictive trading pipeline end-to-end."
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help="Download fresh data from Yahoo Finance, World Bank API, and NSE delivery archives.",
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
    parser.add_argument(
        "--as-of",
        type=str,
        default=None,
        help="Optional YYYY-MM-DD replay cutoff date (truncates raw observations to <= as_of).",
    )
    parser.add_argument(
        "--no-monte-carlo",
        action="store_true",
        help="Skip K=200 Monte Carlo slot randomization passes.",
    )
    parser.add_argument(
        "--predict-only",
        action="store_true",
        help="When used with --as-of, score signals using saved model artifact without retraining.",
    )
    parser.add_argument(
        "--universe",
        choices=("core55", "nifty200", "nifty500"),
        default="core55",
        help="NSE equity universe tier (default: core55; nifty500 targets >1.2M daily rows).",
    )
    parser.add_argument(
        "--holding-period",
        type=int,
        default=5,
        help="Trading days between portfolio rebalances (e.g., 5, 10, 15, 20).",
    )
    parser.add_argument(
        "--rank-exit-buffer",
        type=int,
        default=0,
        help="Hysteresis buffer: retain held stocks while ranked in Top (K + buffer).",
    )
    parser.add_argument(
        "--legacy-forced-churn",
        action="store_true",
        help="Reproduce legacy forced exit+re-buy cadence at every rebalance for before/after comparison.",
    )
    parser.add_argument(
        "--keep-unavailable-delivery",
        action="store_true",
        help="Keep 0-variance/blocked NSE delivery columns in model inputs instead of excluding them.",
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

    if args.predict_only:
        if not args.as_of:
            raise SystemExit("--predict-only requires --as-of YYYY-MM-DD.")
        res = predict_as_of(
            as_of_date=args.as_of,
            mode=mode,
            universe_tier=args.universe,
            save_outputs=True,
        )
        sigs = res["latest_signals_df"]
        print(f"\n=== Nifty Pulse As-Of Inference ({res['latest_signals_date']}) ===")
        if not sigs.empty:
            print(sigs[["Ticker", "Sector", "Close", "pred_prob", "pred_excess_ret", "rank_score", "signal"]].head(15).to_string(index=False))
        print("Note: Research simulation only — not investment advice.\n")
        return 0

    summary = run_pipeline(
        mode=mode,
        incremental=args.incremental,
        skip_tuning=args.skip_tuning,
        as_of_date=args.as_of,
        universe_tier=args.universe,
        holding_period_days=args.holding_period,
        rank_exit_buffer=args.rank_exit_buffer,
        retain_held=not args.legacy_forced_churn,
        exclude_unavailable_delivery=not args.keep_unavailable_delivery,
        run_monte_carlo=not args.no_monte_carlo,
    )

    print("\n=== Nifty Pulse Out-of-Sample Simulation Summary ===")
    print(
        f"Primary Target: {summary['modeling']['primary_target']} | "
        f"Best Model: {summary['modeling']['best_model_name']} | "
        f"Magnitude Ranker: {summary['modeling']['best_regressor_name']} | "
        f"Val tau*: {summary['modeling']['best_threshold']:.2f}"
    )
    print(
        f"Test Period: {summary['splits']['test']['start']} to {summary['splits']['test']['end']} "
        f"({summary['splits']['test']['trading_days']} trading days)"
    )
    comp = summary.get("simulation", {}).get("comparison_table", [])
    if comp:
        print("-" * 144)
        print(
            f"{'Strategy':<32} {'Mode':<31} {'Gross%':>7} {'Cost(INR)':>10} {'Net%':>7} "
            f"{'Sharpe':>7} {'IR':>7} {'Alpha%':>7} {'t-stat':>7} {'p-val':>7} {'MaxDD%':>7}"
        )
        print("-" * 144)
        for row in comp:
            gross_str = f"{row['gross_cagr_pct']:.2f}" if row.get("gross_cagr_pct") is not None else "—"
            cost_str = f"{row['total_cost_paid_inr']:,.0f}" if row.get("total_cost_paid_inr") is not None else "—"
            ir_str = f"{row['information_ratio']:.3f}" if row.get("information_ratio") is not None else "None"
            a_str = f"{row['alpha_ann_pct']:.2f}" if row.get("alpha_ann_pct") is not None else "—"
            t_str = f"{row['alpha_t_stat']:.3f}" if row.get("alpha_t_stat") is not None else "—"
            p_str = f"{row['alpha_p_value']:.4f}" if row.get("alpha_p_value") is not None else "—"
            print(
                f"{row['strategy']:<32} {row['simulation_mode']:<31} "
                f"{gross_str:>7} {cost_str:>10} {row['cagr_pct']:>7.2f} "
                f"{row['sharpe_ratio']:>7.3f} {ir_str:>7} {a_str:>7} {t_str:>7} {p_str:>7} "
                f"{row['max_drawdown_pct']:>7.2f}"
            )
        print("-" * 144)
    print("Note: Research simulation only — not investment advice.\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
