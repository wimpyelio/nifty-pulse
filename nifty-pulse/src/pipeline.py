"""End-to-end orchestration pipeline for Nifty Pulse.

Runs the full workflow without opening any notebook:
  1. Data Ingestion (offline cache or live/incremental + NSE delivery volume + World Bank)
  2. Unified Feature Engineering & EDA (`beats_nifty_5d` + `target_excess_ret_5d` + 5 delivery features)
  3. Chronological Splits, Classifier + Magnitude Regressor Training & Walk-Forward Retraining
  4. Exact Capital Simulation (6.5% Cash Leg, Top-K Ranked Allocation, Timing-Rule Baseline, Monte Carlo K=200)
  5. Export structured JSON/CSV reports and latest NSE trading signals (supports `--as-of` replay)
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

import pandas as pd

from src.config import (
    HOLDING_PERIOD_DAYS,
    INDIA_RISK_FREE_RATE,
    INITIAL_CAPITAL_INR,
    KILL_SWITCH_MIN_BREADTH,
    KILL_SWITCH_PROB_FLOOR,
    MIN_DELIVERY_COVERAGE_PCT,
    MONTE_CARLO_RUNS,
    PREDICTIONS_DIR,
    RANDOM_SEED,
    RANK_EXIT_BUFFER_DEFAULT,
    REPORTS_DIR,
    TRANSACTION_COST_BPS_PER_SIDE,
    UNIVERSE_TIER_DEFAULT,
    ensure_directories,
)
from src.data_download import load_all_data
from src.features import (
    MAGNITUDE_TARGET,
    PRIMARY_TARGET,
    build_unified_features,
    run_eda,
    select_active_model_features,
)
from src.models import predict_with_saved_model, train_and_evaluate_models
from src.strategies import run_all_strategies

logger = logging.getLogger(__name__)


def _export_simulator_payload(test_pred_df: pd.DataFrame) -> dict[str, Any]:
    """Build a compact out-of-sample bar payload for interactive client-side strategy simulation."""
    if test_pred_df.empty:
        return {
            "holding_period_days": HOLDING_PERIOD_DAYS,
            "initial_capital_inr": INITIAL_CAPITAL_INR,
            "rebalance_periods": [],
        }
    df = test_pred_df.sort_values(["Date", "Ticker"]).copy()
    dates = sorted(df["Date"].unique())
    bm_series = df.groupby("Date")["nifty_close"].first().reindex(dates).ffill()
    vix_series = df.groupby("Date")["india_vix_regime_z"].first().reindex(dates).fillna(0.0)
    score_col = "rank_score" if "rank_score" in df.columns else "pred_prob"

    rebalance_days: list[dict[str, Any]] = []
    for idx in range(0, len(dates) - 1, HOLDING_PERIOD_DAYS):
        dt = dates[idx]
        day_df = df[df["Date"] == dt].sort_values(score_col, ascending=False)
        exit_idx = min(idx + HOLDING_PERIOD_DAYS, len(dates) - 1)
        exit_dt = dates[exit_idx]
        candidates = []
        for _, r in day_df.iterrows():
            candidates.append(
                {
                    "t": str(r["Ticker"]).replace(".NS", ""),
                    "s": str(r["Sector"]),
                    "p": round(float(r["pred_prob"]), 4),
                    "rs": round(float(r[score_col]), 4),
                    "ex": round(float(r.get("pred_excess_ret", 0.0)), 5),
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


def predict_as_of(
    as_of_date: str,
    mode: Literal["live", "offline"] = "offline",
    universe_tier: str = UNIVERSE_TIER_DEFAULT,
    model_artifact_path: Path | None = None,
    save_outputs: bool = False,
) -> dict[str, Any]:
    """Build causal features strictly <= as_of_date and score using saved model artifacts without retraining."""
    ensure_directories()
    raw_data = load_all_data(
        mode=mode,
        incremental=False,
        as_of_date=as_of_date,
        universe_tier=universe_tier,
    )
    unified_df, to_predict, numeric_cols, dummies_cols = build_unified_features(
        equities_df=raw_data["equities"],
        benchmark_df=raw_data["benchmark"],
        macro_df=raw_data["macro"],
        worldbank_df=raw_data["worldbank"],
        delivery_df=raw_data.get("delivery"),
        save=False,
    )
    if unified_df.empty:
        return {
            "as_of_date": as_of_date,
            "latest_signals_date": "",
            "feature_groups": {
                "TO_PREDICT": to_predict,
                "NUMERIC": numeric_cols,
                "DUMMIES": dummies_cols,
            },
            "unified_features_df": unified_df,
            "latest_signals_df": pd.DataFrame(),
        }

    latest_date = unified_df["Date"].max()
    latest_df = unified_df[unified_df["Date"] == latest_date].copy().reset_index(drop=True)
    latest_signals_df = predict_with_saved_model(
        latest_df,
        model_artifact_path=model_artifact_path,
    )
    if save_outputs and not latest_signals_df.empty:
        latest_signals_df.to_csv(PREDICTIONS_DIR / "latest_signals.csv", index=False)

    return {
        "as_of_date": as_of_date,
        "latest_signals_date": pd.Timestamp(latest_date).strftime("%Y-%m-%d"),
        "feature_groups": {
            "TO_PREDICT": to_predict,
            "NUMERIC": numeric_cols,
            "DUMMIES": dummies_cols,
        },
        "unified_features_df": unified_df,
        "latest_signals_df": latest_signals_df,
    }


def run_pipeline(
    mode: Literal["live", "offline"] = "offline",
    incremental: bool = False,
    skip_tuning: bool = False,
    as_of_date: str | None = None,
    universe_tier: str = UNIVERSE_TIER_DEFAULT,
    holding_period_days: int = HOLDING_PERIOD_DAYS,
    rank_exit_buffer: int = RANK_EXIT_BUFFER_DEFAULT,
    retain_held: bool = True,
    exclude_unavailable_delivery: bool = True,
    run_monte_carlo: bool = True,
    include_turnover_ablation: bool = True,
    save_outputs: bool = True,
    model_artifact_path: Path | None = None,
) -> dict[str, Any]:
    """Execute the full Nifty Pulse research pipeline end-to-end and persist outputs."""
    ensure_directories()
    logger.info(
        "Starting Nifty Pulse pipeline | mode=%s | universe=%s | incremental=%s | "
        "hold=%dd | buf=%d | retain=%s | excl_deliv=%s | skip_tuning=%s | as_of=%s | seed=%d",
        mode,
        universe_tier,
        incremental,
        holding_period_days,
        rank_exit_buffer,
        retain_held,
        exclude_unavailable_delivery,
        skip_tuning,
        as_of_date or "latest",
        RANDOM_SEED,
    )

    # 1. Ingestion (optionally truncated to Date <= as_of_date)
    raw_data = load_all_data(
        mode=mode,
        incremental=incremental,
        as_of_date=as_of_date,
        universe_tier=universe_tier,
    )

    # 2. Unified Feature Engineering & EDA
    unified_df, to_predict, numeric_cols, dummies_cols = build_unified_features(
        equities_df=raw_data["equities"],
        benchmark_df=raw_data["benchmark"],
        macro_df=raw_data["macro"],
        worldbank_df=raw_data["worldbank"],
        delivery_df=raw_data.get("delivery"),
        save=save_outputs,
    )
    active_numeric, active_dummies, excluded_features = select_active_model_features(
        unified_df,
        numeric_cols,
        dummies_cols,
        min_delivery_coverage_pct=(
            MIN_DELIVERY_COVERAGE_PCT if exclude_unavailable_delivery else 0.0
        ),
    )
    eda_summary = run_eda(unified_df, numeric_cols, dummies_cols)
    if save_outputs:
        with open(REPORTS_DIR / "eda_summary.json", "w", encoding="utf-8") as fh:
            json.dump(eda_summary, fh, indent=2)

    # 3. Modeling, Magnitude Ranking & Semi-Annual Walk-Forward Retraining
    if exclude_unavailable_delivery:
        feature_cols = active_numeric + active_dummies
    else:
        feature_cols = numeric_cols + dummies_cols
    logger.info(
        "Model feature matrix: %d active (%d numeric + %d dummies), %d excluded",
        len(feature_cols),
        len(active_numeric) if exclude_unavailable_delivery else len(numeric_cols),
        len(active_dummies) if exclude_unavailable_delivery else len(dummies_cols),
        len(excluded_features) if exclude_unavailable_delivery else 0,
    )
    model_output = train_and_evaluate_models(
        unified_df=unified_df,
        feature_cols=feature_cols,
        skip_tuning=skip_tuning,
        save_artifacts=save_outputs,
        model_artifact_path=model_artifact_path,
    )

    # 4. Strategy Simulation vs Nifty 50 Benchmark & Timing-Rule Baseline
    test_pred_df = model_output["test_predictions_df"]
    wf_test_pred_df = model_output["walk_forward"]["test_predictions_df"]
    sim_output: dict[str, Any] = {}
    if not test_pred_df.empty and test_pred_df["Date"].nunique() >= 2:
        sim_output = run_all_strategies(
            test_pred_df=test_pred_df,
            threshold=model_output["best_threshold"],
            wf_test_pred_df=wf_test_pred_df,
            holding_period_days=holding_period_days,
            rank_exit_buffer=rank_exit_buffer,
            retain_held=retain_held,
            run_monte_carlo=run_monte_carlo,
            include_turnover_ablation=include_turnover_ablation,
            save_artifacts=save_outputs,
        )

    # 5. Export Master Summary & Simulator Payload
    latest_signals = model_output["latest_signals_df"].copy()
    if not latest_signals.empty:
        latest_signals["Date"] = pd.to_datetime(latest_signals["Date"]).dt.strftime("%Y-%m-%d")

    summary: dict[str, Any] = {
        "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "run_mode": mode,
        "incremental": incremental,
        "as_of_date": as_of_date,
        "random_seed": RANDOM_SEED,
        "disclaimer": (
            "Educational research project for DataTalksClub Stock Markets Analytics Zoomcamp. "
            "Historical simulation results do not guarantee future performance and do not constitute investment advice."
        ),
        "config": {
            "primary_target": PRIMARY_TARGET,
            "magnitude_target": MAGNITUDE_TARGET,
            "universe_tier": universe_tier,
            "initial_capital_inr": INITIAL_CAPITAL_INR,
            "cash_rate_annual": INDIA_RISK_FREE_RATE,
            "transaction_cost_bps_per_side": TRANSACTION_COST_BPS_PER_SIDE,
            "holding_period_days": holding_period_days,
            "rank_exit_buffer": rank_exit_buffer,
            "retain_held": retain_held,
            "exclude_unavailable_delivery": exclude_unavailable_delivery,
            "kill_switch_prob_floor": KILL_SWITCH_PROB_FLOOR,
            "kill_switch_min_breadth": KILL_SWITCH_MIN_BREADTH,
            "monte_carlo_runs": MONTE_CARLO_RUNS if run_monte_carlo else 0,
            "universe_size": int(unified_df["Ticker"].nunique()),
            "benchmark": "^NSEI (Nifty 50)",
        },
        "feature_groups": {
            "TO_PREDICT": to_predict,
            "NUMERIC": numeric_cols,
            "DUMMIES": dummies_cols,
            "ACTIVE_NUMERIC": active_numeric,
            "ACTIVE_DUMMIES": active_dummies,
            "ACTIVE_MODEL_FEATURES": feature_cols,
            "EXCLUDED_FEATURES": [item["feature"] for item in excluded_features],
            "excluded_features_detail": excluded_features,
        },
        "eda": eda_summary,
        "splits": model_output["splits"],
        "modeling": {
            "primary_target": model_output["primary_target"],
            "magnitude_target": model_output["magnitude_target"],
            "best_model_name": model_output["best_model_name"],
            "best_threshold": model_output["best_threshold"],
            "best_regressor_name": model_output["best_regressor_name"],
            "magnitude_models": model_output["magnitude_models"],
            "model_artifact_path": model_output["model_artifact_path"],
            "models": model_output["models"],
            "chosen_model_precision_breakdown": model_output["chosen_model_precision_breakdown"],
            "prediction_error_audit": model_output.get("prediction_error_audit", {}),
            "walk_forward": {
                "enabled": model_output["walk_forward"]["enabled"],
                "metrics": model_output["walk_forward"]["metrics"],
                "folds": model_output["walk_forward"]["folds"],
            },
            "feature_importances": model_output["feature_importances"][:25],
        },
        "simulation": sim_output,
        "latest_signals_date": str(latest_signals["Date"].iloc[0]) if not latest_signals.empty else "",
        "latest_signals": latest_signals.head(25).round(4).to_dict(orient="records"),
        "artifacts": {
            "unified_features_df": unified_df,
            "test_predictions_df": test_pred_df,
            "wf_test_predictions_df": wf_test_pred_df,
            "latest_signals_df": model_output["latest_signals_df"],
        },
    }

    if save_outputs:
        # Exclude bulky DataFrame objects when serializing JSON
        json_summary = {k: v for k, v in summary.items() if k != "artifacts"}
        report_path = REPORTS_DIR / "pipeline_summary.json"
        with open(report_path, "w", encoding="utf-8") as fh:
            json.dump(json_summary, fh, indent=2)

        sim_payload = _export_simulator_payload(test_pred_df)
        with open(REPORTS_DIR / "simulator_periods.json", "w", encoding="utf-8") as fh:
            json.dump(sim_payload, fh)

        logger.info("Pipeline finished cleanly. Summary written to %s", report_path)

    return summary
