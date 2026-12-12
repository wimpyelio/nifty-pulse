"""End-to-end orchestration pipeline for Nifty Pulse.

Runs the full workflow without opening any notebook:
  1. Data Ingestion (offline cache or live/incremental yfinance + World Bank API)
  2. Unified Feature Engineering & EDA
  3. Chronological Model Training, TimeSeriesSplit Tuning & Validation Threshold Selection
  4. Vectorized & Exact Capital-Aware Strategy Simulation vs Nifty 50 Benchmark
  5. Export structured JSON/CSV reports and latest NSE trading signals
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any, Literal

import pandas as pd

from src.config import (
    HOLDING_PERIOD_DAYS,
    INITIAL_CAPITAL_INR,
    RANDOM_SEED,
    REPORTS_DIR,
    TRANSACTION_COST_BPS_PER_SIDE,
    ensure_directories,
)
from src.data_download import load_all_data
from src.features import build_unified_features, run_eda
from src.models import train_and_evaluate_models
from src.strategies import run_all_strategies

logger = logging.getLogger(__name__)


def _export_simulator_payload(test_pred_df: pd.DataFrame) -> dict[str, Any]:
    """Build a compact out-of-sample bar payload for interactive client-side strategy simulation."""
    df = test_pred_df.sort_values(["Date", "Ticker"]).copy()
    dates = sorted(df["Date"].unique())
    bm_series = df.groupby("Date")["nifty_close"].first().reindex(dates).ffill()
    vix_series = df.groupby("Date")["india_vix_regime_z"].first().reindex(dates).fillna(0.0)

    # Compact per-rebalance-day top/bottom candidate bars plus daily mark-to-market closes
    # Group by date: store compact tuple arrays to keep JSON lightweight and fast
    rebalance_days: list[dict[str, Any]] = []
    for idx in range(0, len(dates) - 1, HOLDING_PERIOD_DAYS):
        dt = dates[idx]
        day_df = df[df["Date"] == dt].sort_values("pred_prob", ascending=False)
        exit_idx = min(idx + HOLDING_PERIOD_DAYS, len(dates) - 1)
        exit_dt = dates[exit_idx]
        candidates = []
        for _, r in day_df.iterrows():
            candidates.append(
                {
                    "t": str(r["Ticker"]).replace(".NS", ""),
                    "s": str(r["Sector"]),
                    "p": round(float(r["pred_prob"]), 4),
                    "r": round(float(r["target_ret_5d"]), 5),
                    "m": round(float(r["fwd_min_ret_5d"]), 5),
                    "v": round(float(r["realized_vol_20d"]), 4),
                }
            )
        bm_ret_5d = float(bm_series.iloc[exit_idx] / bm_series.iloc[idx] - 1.0)
        rebalance_days.append(
            {
                "d": dt.strftime("%Y-%m-%d"),
                "ed": exit_dt.strftime("%Y-%m-%d"),
                "vz": round(float(vix_series.iloc[idx]), 3),
                "bm": round(bm_ret_5d, 5),
                "c": candidates,
            }
        )

    return {
        "holding_period_days": HOLDING_PERIOD_DAYS,
        "initial_capital_inr": INITIAL_CAPITAL_INR,
        "rebalance_periods": rebalance_days,
    }


def run_pipeline(
    mode: Literal["live", "offline"] = "offline",
    incremental: bool = False,
    skip_tuning: bool = False,
) -> dict[str, Any]:
    """Execute the full Nifty Pulse research pipeline end-to-end and persist all outputs."""
    ensure_directories()
    logger.info(
        "Starting Nifty Pulse pipeline | mode=%s | incremental=%s | skip_tuning=%s | seed=%d",
        mode,
        incremental,
        skip_tuning,
        RANDOM_SEED,
    )

    # 1. Ingestion
    raw_data = load_all_data(mode=mode, incremental=incremental)

    # 2. Unified Feature Engineering & EDA
    unified_df, to_predict, numeric_cols, dummies_cols = build_unified_features(
        equities_df=raw_data["equities"],
        benchmark_df=raw_data["benchmark"],
        macro_df=raw_data["macro"],
        worldbank_df=raw_data["worldbank"],
        save=True,
    )
    eda_summary = run_eda(unified_df, numeric_cols, dummies_cols)
    with open(REPORTS_DIR / "eda_summary.json", "w", encoding="utf-8") as fh:
        json.dump(eda_summary, fh, indent=2)

    # 3. Modeling, Tuning & Predictions
    feature_cols = numeric_cols + dummies_cols
    model_output = train_and_evaluate_models(
        unified_df=unified_df,
        feature_cols=feature_cols,
        skip_tuning=skip_tuning,
    )

    # 4. Strategy Simulation & Metrics vs Nifty 50 Benchmark
    sim_output = run_all_strategies(
        test_pred_df=model_output["test_predictions_df"],
        threshold=model_output["best_threshold"],
    )

    # 5. Export Master Summary & Simulator Payload
    latest_signals = model_output["latest_signals_df"].copy()
    latest_signals["Date"] = latest_signals["Date"].dt.strftime("%Y-%m-%d")

    summary: dict[str, Any] = {
        "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "run_mode": mode,
        "incremental": incremental,
        "random_seed": RANDOM_SEED,
        "disclaimer": (
            "Educational research project for DataTalksClub Stock Markets Analytics Zoomcamp. "
            "Historical simulation results do not guarantee future performance and do not constitute investment advice."
        ),
        "config": {
            "initial_capital_inr": INITIAL_CAPITAL_INR,
            "transaction_cost_bps_per_side": TRANSACTION_COST_BPS_PER_SIDE,
            "holding_period_days": HOLDING_PERIOD_DAYS,
            "universe_size": int(unified_df["Ticker"].nunique()),
            "benchmark": "^NSEI (Nifty 50)",
        },
        "feature_groups": {
            "TO_PREDICT": to_predict,
            "NUMERIC": numeric_cols,
            "DUMMIES": dummies_cols,
        },
        "eda": eda_summary,
        "splits": model_output["splits"],
        "modeling": {
            "best_model_name": model_output["best_model_name"],
            "best_threshold": model_output["best_threshold"],
            "model_artifact_path": model_output["model_artifact_path"],
            "models": model_output["models"],
            "feature_importances": model_output["feature_importances"][:25],
        },
        "simulation": {
            "best_strategy_id": sim_output["best_strategy_id"],
            "benchmark": sim_output["benchmark"],
            "strategies": sim_output["strategies"],
            "equity_curves": sim_output["equity_curves"],
            "comparison_table": sim_output["comparison_table"],
        },
        "latest_signals_date": str(latest_signals["Date"].iloc[0]) if not latest_signals.empty else "",
        "latest_signals": latest_signals.head(25).round(4).to_dict(orient="records"),
    }

    report_path = REPORTS_DIR / "pipeline_summary.json"
    with open(report_path, "w", encoding="utf-8") as fh:
        json.dump(summary, fh, indent=2)

    sim_payload = _export_simulator_payload(model_output["test_predictions_df"])
    with open(REPORTS_DIR / "simulator_periods.json", "w", encoding="utf-8") as fh:
        json.dump(sim_payload, fh)

    logger.info("Pipeline finished cleanly. Summary written to %s", report_path)
    return summary
