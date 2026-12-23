"""Model training, magnitude regression, walk-forward refitting, tuning, and artifact persistence.

Strict anti-leakage controls:
- Chronological Train / Validation / Test split with >= 5-trading-day embargo gaps.
- Hyperparameter tuning uses date-grouped `TimeSeriesSplit` strictly on Train dates.
- Thresholds and model selection occur strictly on Validation, never peeking at Test.
- Walk-forward mode refits semi-annually using strictly settled (`<= refit_date - HORIZON_DAYS`)
  data and trailing validation windows so replay/as-of runs reproduce identically.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.ensemble import (
    HistGradientBoostingClassifier,
    RandomForestClassifier,
    RandomForestRegressor,
)
from sklearn.metrics import average_precision_score, brier_score_loss, mean_squared_error, roc_auc_score
from sklearn.model_selection import TimeSeriesSplit
from sklearn.tree import DecisionTreeClassifier
from xgboost import XGBClassifier, XGBRegressor

from src.config import (
    HORIZON_DAYS,
    KILL_SWITCH_PROB_FLOOR,
    MODELS_DIR,
    PREDICTIONS_DIR,
    RANDOM_SEED,
    TEST_START_DATE,
    THRESHOLD_GRID,
    TIME_SERIES_CV_SPLITS,
    TRAIN_END_DATE,
    VAL_END_DATE,
    VAL_START_DATE,
    WALK_FORWARD_REFIT_MONTHS,
    WALK_FORWARD_VAL_TRADING_DAYS,
    ensure_directories,
)
from src.features import MAGNITUDE_TARGET, PRIMARY_TARGET

logger = logging.getLogger(__name__)


def split_chronological(
    df: pd.DataFrame,
    train_end: str = TRAIN_END_DATE,
    val_start: str = VAL_START_DATE,
    val_end: str = VAL_END_DATE,
    test_start: str = TEST_START_DATE,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split unified dataframe into Train, Validation, Test (with embargo gaps) + latest live slice."""
    labeled = df.dropna(subset=[PRIMARY_TARGET, MAGNITUDE_TARGET, "target_ret_5d"]).copy()
    latest_date = df["Date"].max()
    latest_live = df[df["Date"] == latest_date].copy().reset_index(drop=True)

    train_df = labeled[labeled["Date"] <= pd.Timestamp(train_end)].copy().reset_index(drop=True)
    val_df = labeled[
        (labeled["Date"] >= pd.Timestamp(val_start))
        & (labeled["Date"] <= pd.Timestamp(val_end))
    ].copy().reset_index(drop=True)
    test_df = labeled[labeled["Date"] >= pd.Timestamp(test_start)].copy().reset_index(drop=True)

    if train_df.empty or val_df.empty:
        raise ValueError(
            f"Empty chronological split detected: train={len(train_df)}, val={len(val_df)}, test={len(test_df)}"
        )

    assert train_df["Date"].max() < val_df["Date"].min(), "Train/Validation date overlap detected!"
    if not test_df.empty:
        assert val_df["Date"].max() < test_df["Date"].min(), "Validation/Test date overlap detected!"

    return train_df, val_df, test_df, latest_live


def compute_daily_rank_score(
    dates: pd.Series,
    probs: np.ndarray,
    excess_mag: np.ndarray,
) -> np.ndarray:
    """Compute strictly same-day cross-sectional ranking blend of prob + excess magnitude."""
    tmp = pd.DataFrame(
        {
            "Date": pd.to_datetime(dates).values,
            "prob": probs,
            "mag": excess_mag,
        }
    )
    pct_prob = tmp.groupby("Date")["prob"].rank(pct=True)
    pct_mag = tmp.groupby("Date")["mag"].rank(pct=True)
    return (0.5 * pct_prob + 0.5 * pct_mag).to_numpy(dtype=float)


def _precision_at_top_k(
    df_eval: pd.DataFrame,
    scores: np.ndarray,
    k: int = 10,
    target_col: str = PRIMARY_TARGET,
) -> float:
    """Average daily precision among the top-K highest-scored tickers for a binary target."""
    if df_eval.empty or target_col not in df_eval.columns:
        return 0.0
    tmp = pd.DataFrame(
        {
            "Date": df_eval["Date"].values,
            "y": df_eval[target_col].values,
            "score": scores,
        }
    )
    top_k = tmp.sort_values(["Date", "score"], ascending=[True, False]).groupby("Date").head(k)
    return float(top_k["y"].mean())


def _evaluate_excess_vs_raw_precision(
    df_eval: pd.DataFrame,
    probs: np.ndarray,
    threshold: float,
    rank_scores: np.ndarray | None = None,
) -> dict[str, float]:
    """Compare test precision on `beats_nifty_5d` (excess-hit rate) vs `is_positive_growth_5d` (raw up/down)."""
    if df_eval.empty or len(probs) == 0:
        return {
            "raw_up_precision_at_top10_pct": 0.0,
            "raw_up_signal_precision_pct": 0.0,
            "excess_hit_rate_at_top10_pct": 0.0,
            "excess_hit_rate_signal_pct": 0.0,
        }
    scores_for_top = rank_scores if rank_scores is not None else probs
    mask = probs >= threshold

    y_raw = df_eval["is_positive_growth_5d"].astype(int).values
    y_ex = df_eval["beats_nifty_5d"].astype(int).values

    raw_top10 = _precision_at_top_k(df_eval, scores_for_top, k=10, target_col="is_positive_growth_5d")
    ex_top10 = _precision_at_top_k(df_eval, scores_for_top, k=10, target_col="beats_nifty_5d")
    raw_sig = float(y_raw[mask].mean()) if mask.sum() > 0 else 0.0
    ex_sig = float(y_ex[mask].mean()) if mask.sum() > 0 else 0.0

    return {
        "raw_up_precision_at_top10_pct": round(raw_top10 * 100.0, 2),
        "raw_up_signal_precision_pct": round(raw_sig * 100.0, 2),
        "excess_hit_rate_at_top10_pct": round(ex_top10 * 100.0, 2),
        "excess_hit_rate_signal_pct": round(ex_sig * 100.0, 2),
    }


def _select_validation_threshold(
    val_df: pd.DataFrame,
    val_probs: np.ndarray,
) -> tuple[float, dict[str, float]]:
    """Select probability floor/threshold strictly on Validation using risk-adjusted excess return."""
    best_tau = KILL_SWITCH_PROB_FLOOR
    best_score = -1e9
    best_stats: dict[str, float] = {}

    tmp = pd.DataFrame(
        {
            "Date": val_df["Date"].values,
            "y": val_df[PRIMARY_TARGET].values,
            "ex_ret": val_df[MAGNITUDE_TARGET].values,
            "ret": val_df["target_ret_5d"].values,
            "prob": val_probs,
        }
    )

    for tau in THRESHOLD_GRID:
        sel = tmp[tmp["prob"] >= tau]
        # Require meaningful coverage (>= 8% of validation rows and >= 40 trading days)
        if len(sel) < max(200, int(0.08 * len(tmp))) or sel["Date"].nunique() < 40:
            continue
        daily_ex = sel.groupby("Date")["ex_ret"].mean()
        mean_ex = float(daily_ex.mean())
        std_ex = float(daily_ex.std()) if daily_ex.std() > 0 else 1e-6
        score = mean_ex / std_ex
        if score > best_score:
            best_score = score
            best_tau = tau
            best_stats = {
                "val_signal_precision": round(float(sel["y"].mean()) * 100.0, 2),
                "val_signal_mean_5d_excess_pct": round(mean_ex * 100.0, 3),
                "val_signal_mean_5d_ret_pct": round(float(sel["ret"].mean()) * 100.0, 3),
                "val_signal_coverage_pct": round(len(sel) / len(tmp) * 100.0, 2),
            }

    if not best_stats:
        sel = tmp[tmp["prob"] >= best_tau]
        best_stats = {
            "val_signal_precision": round(float(sel["y"].mean()) * 100.0, 2) if len(sel) else 0.0,
            "val_signal_mean_5d_excess_pct": round(float(sel["ex_ret"].mean()) * 100.0, 3) if len(sel) else 0.0,
            "val_signal_mean_5d_ret_pct": round(float(sel["ret"].mean()) * 100.0, 3) if len(sel) else 0.0,
            "val_signal_coverage_pct": round(len(sel) / max(len(tmp), 1) * 100.0, 2),
        }

    return best_tau, best_stats


def _evaluate_predictions(
    df_eval: pd.DataFrame,
    probs: np.ndarray,
    threshold: float,
    rank_scores: np.ndarray | None = None,
) -> dict[str, float]:
    """Compute classification and ranking metrics for a model split on PRIMARY_TARGET."""
    if df_eval.empty:
        return {
            "roc_auc": 0.5,
            "pr_auc": 0.5,
            "brier_score": 0.25,
            "precision_at_top10_pct": 0.0,
            "signal_precision_pct": 0.0,
            "signal_mean_5d_ret_pct": 0.0,
            "signal_mean_5d_excess_pct": 0.0,
            "signal_coverage_pct": 0.0,
        }

    y_true = df_eval[PRIMARY_TARGET].astype(int).values
    roc_auc = float(roc_auc_score(y_true, probs)) if len(np.unique(y_true)) > 1 else 0.5
    pr_auc = float(average_precision_score(y_true, probs)) if len(np.unique(y_true)) > 1 else 0.5
    brier = float(brier_score_loss(y_true, np.clip(probs, 0.0, 1.0)))
    scores_for_top = rank_scores if rank_scores is not None else probs
    prec_top10 = _precision_at_top_k(df_eval, scores_for_top, k=10)

    mask = probs >= threshold
    sig_prec = float(y_true[mask].mean()) if mask.sum() > 0 else 0.0
    sig_ret = float(df_eval["target_ret_5d"].values[mask].mean()) if mask.sum() > 0 else 0.0
    sig_ex = float(df_eval[MAGNITUDE_TARGET].values[mask].mean()) if mask.sum() > 0 else 0.0
    sig_cov = float(mask.mean())

    return {
        "roc_auc": round(roc_auc, 4),
        "pr_auc": round(pr_auc, 4),
        "brier_score": round(brier, 4),
        "precision_at_top10_pct": round(prec_top10 * 100.0, 2),
        "signal_precision_pct": round(sig_prec * 100.0, 2),
        "signal_mean_5d_ret_pct": round(sig_ret * 100.0, 3),
        "signal_mean_5d_excess_pct": round(sig_ex * 100.0, 3),
        "signal_coverage_pct": round(sig_cov * 100.0, 2),
    }


def _evaluate_magnitude(df_eval: pd.DataFrame, preds: np.ndarray) -> dict[str, float]:
    """Compute regression error and cross-sectional Rank IC against target_excess_ret_5d."""
    if df_eval.empty:
        return {"rmse_pct": 0.0, "rank_ic": 0.0, "top10_mean_excess_pct": 0.0}
    y_ex = df_eval[MAGNITUDE_TARGET].to_numpy(dtype=float)
    rmse = float(np.sqrt(mean_squared_error(y_ex, preds)))

    tmp = pd.DataFrame({"Date": df_eval["Date"].values, "y": y_ex, "pred": preds})
    ics: list[float] = []
    for _, grp in tmp.groupby("Date"):
        if grp["pred"].std() > 1e-12 and grp["y"].std() > 1e-12 and len(grp) >= 5:
            ic_val = float(spearmanr(grp["pred"], grp["y"]).statistic)
            if not np.isnan(ic_val):
                ics.append(ic_val)
    rank_ic = float(np.mean(ics)) if ics else 0.0

    top_k = tmp.sort_values(["Date", "pred"], ascending=[True, False]).groupby("Date").head(10)
    top10_ex = float(top_k["y"].mean()) if not top_k.empty else 0.0
    return {
        "rmse_pct": round(rmse * 100.0, 3),
        "rank_ic": round(rank_ic, 4),
        "top10_mean_excess_pct": round(top10_ex * 100.0, 3),
    }


def build_prediction_error_audit(
    df_eval: pd.DataFrame,
    probs: np.ndarray,
    threshold: float,
    max_examples: int = 10,
) -> dict[str, Any]:
    """Return concrete OOS prediction errors (worst FP/FN), calibration bins, and sector error rates."""
    if df_eval.empty or len(probs) == 0 or PRIMARY_TARGET not in df_eval.columns:
        return {
            "total_evaluated": 0,
            "accuracy_pct": 0.0,
            "false_positives": [],
            "false_negatives": [],
            "sector_error_rates": [],
            "calibration_bins": [],
        }

    audit = df_eval[
        [
            c
            for c in ("Date", "Ticker", "Sector", "Close", "target_ret_5d", "target_excess_ret_5d", PRIMARY_TARGET)
            if c in df_eval.columns
        ]
    ].copy()
    audit["pred_prob"] = np.asarray(probs, dtype=float)
    audit["pred_label"] = (audit["pred_prob"] >= threshold).astype(int)
    audit["actual_label"] = audit[PRIMARY_TARGET].astype(int)
    audit["is_error"] = (audit["pred_label"] != audit["actual_label"]).astype(int)

    def _fmt_rows(sub: pd.DataFrame) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for _, r in sub.iterrows():
            out.append(
                {
                    "date": pd.Timestamp(r["Date"]).strftime("%Y-%m-%d"),
                    "ticker": str(r["Ticker"]),
                    "sector": str(r.get("Sector", "Unknown")),
                    "close_inr": round(float(r.get("Close", 0.0)), 2),
                    "pred_prob": round(float(r["pred_prob"]), 4),
                    "actual_label": int(r["actual_label"]),
                    "actual_ret_5d_pct": round(float(r.get("target_ret_5d", 0.0)) * 100.0, 2),
                    "actual_excess_5d_pct": round(float(r.get("target_excess_ret_5d", 0.0)) * 100.0, 2),
                }
            )
        return out

    # Highest-confidence False Positives (predicted LONG >= tau, lagged Nifty badly)
    fp_df = (
        audit[(audit["pred_label"] == 1) & (audit["actual_label"] == 0)]
        .sort_values(["pred_prob", "target_excess_ret_5d"], ascending=[False, True])
        .head(max_examples)
    )
    # Highest-confidence False Negatives (predicted NOT LONG < tau, beat Nifty strongly)
    fn_df = (
        audit[(audit["pred_label"] == 0) & (audit["actual_label"] == 1)]
        .sort_values(["pred_prob", "target_excess_ret_5d"], ascending=[True, False])
        .head(max_examples)
    )

    sec_rows: list[dict[str, Any]] = []
    if "Sector" in audit.columns:
        grouped = (
            audit.groupby("Sector")
            .agg(
                samples=("is_error", "count"),
                error_rate=("is_error", "mean"),
                fp_count=("pred_label", lambda s: int(((s == 1) & (audit.loc[s.index, "actual_label"] == 0)).sum())),
                fn_count=("pred_label", lambda s: int(((s == 0) & (audit.loc[s.index, "actual_label"] == 1)).sum())),
            )
            .reset_index()
            .sort_values("error_rate", ascending=False)
        )
        for _, r in grouped.iterrows():
            sec_rows.append(
                {
                    "sector": str(r["Sector"]),
                    "samples": int(r["samples"]),
                    "error_rate_pct": round(float(r["error_rate"]) * 100.0, 2),
                    "fp_count": int(r["fp_count"]),
                    "fn_count": int(r["fn_count"]),
                }
            )

    # 10 quantile calibration bins for reliability diagram
    cal_rows: list[dict[str, Any]] = []
    try:
        audit["_bin"] = pd.qcut(audit["pred_prob"], q=10, duplicates="drop")
        for _, grp in audit.groupby("_bin", observed=True):
            cal_rows.append(
                {
                    "mean_pred_prob": round(float(grp["pred_prob"].mean()), 4),
                    "observed_pos_rate": round(float(grp["actual_label"].mean()), 4),
                    "count": int(len(grp)),
                }
            )
    except ValueError:
        pass

    return {
        "total_evaluated": int(len(audit)),
        "accuracy_pct": round(float((1.0 - audit["is_error"].mean()) * 100.0), 2),
        "false_positives": _fmt_rows(fp_df),
        "false_negatives": _fmt_rows(fn_df),
        "sector_error_rates": sec_rows,
        "calibration_bins": cal_rows,
    }


def _time_series_cv_score(
    model_builder: Any,
    X_train: np.ndarray,
    y_train: np.ndarray,
    dates_train: pd.Series,
    params: dict[str, Any],
) -> float:
    """Evaluate a classification parameter setting using date-grouped expanding-window TimeSeriesSplit."""
    unique_dates = np.sort(dates_train.unique())
    tscv = TimeSeriesSplit(n_splits=TIME_SERIES_CV_SPLITS)
    scores: list[float] = []
    for tr_idx, va_idx in tscv.split(unique_dates):
        tr_end = unique_dates[tr_idx[-1]]
        va_end = unique_dates[va_idx[-1]]
        if va_idx[0] + HORIZON_DAYS >= len(unique_dates):
            continue
        va_start_embargo = unique_dates[min(va_idx[0] + HORIZON_DAYS, va_idx[-1])]
        tr_mask = (dates_train <= tr_end).values
        va_mask = ((dates_train >= va_start_embargo) & (dates_train <= va_end)).values
        if tr_mask.sum() < 500 or va_mask.sum() < 200:
            continue
        clf = model_builder(**params)
        clf.fit(X_train[tr_mask], y_train[tr_mask])
        p_va = clf.predict_proba(X_train[va_mask])[:, 1]
        if len(np.unique(y_train[va_mask])) > 1:
            scores.append(float(roc_auc_score(y_train[va_mask], p_va)))
    return float(np.mean(scores)) if scores else 0.5


def _train_magnitude_regressors(
    train_df: pd.DataFrame,
    val_df: pd.DataFrame,
    test_df: pd.DataFrame,
    latest_df: pd.DataFrame,
    feature_cols: list[str],
    skip_tuning: bool = False,
) -> dict[str, Any]:
    """Train companion magnitude regressors targeting `target_excess_ret_5d` for ranking."""
    X_train = train_df[feature_cols].to_numpy(dtype=np.float32)
    y_train = train_df[MAGNITUDE_TARGET].to_numpy(dtype=np.float32)
    X_val = val_df[feature_cols].to_numpy(dtype=np.float32)
    X_test = test_df[feature_cols].to_numpy(dtype=np.float32) if not test_df.empty else np.empty((0, len(feature_cols)), dtype=np.float32)
    X_latest = latest_df[feature_cols].to_numpy(dtype=np.float32) if not latest_df.empty else np.empty((0, len(feature_cols)), dtype=np.float32)

    rf_params = {"max_depth": 6, "min_samples_leaf": 120, "max_features": 0.35}
    xgb_params = (
        {"n_estimators": 120, "max_depth": 3, "learning_rate": 0.03, "subsample": 0.8, "colsample_bytree": 0.65, "reg_lambda": 10.0}
        if skip_tuning
        else {"n_estimators": 140, "max_depth": 3, "learning_rate": 0.025, "subsample": 0.75, "colsample_bytree": 0.65, "reg_lambda": 12.0}
    )

    rf_reg = RandomForestRegressor(n_estimators=120, n_jobs=-1, random_state=RANDOM_SEED, **rf_params)
    rf_reg.fit(X_train, y_train)

    xgb_reg = XGBRegressor(
        objective="reg:squarederror",
        tree_method="hist",
        n_jobs=-1,
        random_state=RANDOM_SEED,
        **xgb_params,
    )
    xgb_reg.fit(X_train, y_train)

    val_preds = {
        "RF_Magnitude": np.asarray(rf_reg.predict(X_val), dtype=float),
        "XGB_Magnitude": np.asarray(xgb_reg.predict(X_val), dtype=float),
    }
    val_preds["Blend_Magnitude"] = 0.5 * val_preds["RF_Magnitude"] + 0.5 * val_preds["XGB_Magnitude"]

    test_preds = {
        "RF_Magnitude": np.asarray(rf_reg.predict(X_test), dtype=float) if len(X_test) else np.array([], dtype=float),
        "XGB_Magnitude": np.asarray(xgb_reg.predict(X_test), dtype=float) if len(X_test) else np.array([], dtype=float),
    }
    test_preds["Blend_Magnitude"] = (
        0.5 * test_preds["RF_Magnitude"] + 0.5 * test_preds["XGB_Magnitude"]
        if len(X_test)
        else np.array([], dtype=float)
    )

    latest_preds = {
        "RF_Magnitude": np.asarray(rf_reg.predict(X_latest), dtype=float) if len(X_latest) else np.array([], dtype=float),
        "XGB_Magnitude": np.asarray(xgb_reg.predict(X_latest), dtype=float) if len(X_latest) else np.array([], dtype=float),
    }
    latest_preds["Blend_Magnitude"] = (
        0.5 * latest_preds["RF_Magnitude"] + 0.5 * latest_preds["XGB_Magnitude"]
        if len(X_latest)
        else np.array([], dtype=float)
    )

    reg_results: list[dict[str, Any]] = []
    for name in ("RF_Magnitude", "XGB_Magnitude", "Blend_Magnitude"):
        val_m = _evaluate_magnitude(val_df, val_preds[name])
        test_m = _evaluate_magnitude(test_df, test_preds[name])
        reg_results.append({"name": name, "validation": val_m, "test": test_m})

    # Choose best magnitude ranker strictly on Validation Spearman Rank IC
    best_reg_entry = max(reg_results, key=lambda r: r["validation"]["rank_ic"])
    best_reg_name = best_reg_entry["name"]

    return {
        "best_regressor_name": best_reg_name,
        "models": {"RF_Magnitude": rf_reg, "XGB_Magnitude": xgb_reg},
        "results": reg_results,
        "val_pred_excess": val_preds[best_reg_name],
        "test_pred_excess": test_preds[best_reg_name],
        "latest_pred_excess": latest_preds[best_reg_name],
    }


def _run_walk_forward(
    unified_df: pd.DataFrame,
    feature_cols: list[str],
    latest_df: pd.DataFrame,
) -> dict[str, Any]:
    """Semi-annual walk-forward refit strictly on settled data (< refit_date) with 5d embargo.

    Every refit boundary only reads labels whose 5-day horizon has already settled on or
    before `refit_date`, guaranteeing bit-exact reproducibility in as-of replay runs.
    """
    labeled = unified_df.dropna(subset=[PRIMARY_TARGET, MAGNITUDE_TARGET, "target_ret_5d"]).copy()
    labeled = labeled.sort_values(["Date", "Ticker"]).reset_index(drop=True)

    test_dates = np.sort(labeled.loc[labeled["Date"] >= pd.Timestamp(TEST_START_DATE), "Date"].unique())
    latest_date = pd.Timestamp(latest_df["Date"].max()) if not latest_df.empty else None

    if len(test_dates) == 0 and (latest_date is None or latest_date < pd.Timestamp(TEST_START_DATE)):
        return {
            "enabled": False,
            "folds": [],
            "test_predictions_df": pd.DataFrame(),
            "latest_predictions": np.array([], dtype=float),
            "latest_excess": np.array([], dtype=float),
            "metrics": {},
        }

    max_dt = max(
        pd.Timestamp(test_dates[-1]) if len(test_dates) else pd.Timestamp(TEST_START_DATE),
        latest_date if latest_date is not None else pd.Timestamp(TEST_START_DATE),
    )

    refit_anchors: list[pd.Timestamp] = []
    cur = pd.Timestamp(TEST_START_DATE)
    while cur <= max_dt:
        refit_anchors.append(cur)
        cur = cur + pd.DateOffset(months=WALK_FORWARD_REFIT_MONTHS)

    fold_summaries: list[dict[str, Any]] = []
    wf_test_chunks: list[pd.DataFrame] = []
    latest_wf_prob = np.full(len(latest_df), 0.5, dtype=float)
    latest_wf_mag = np.zeros(len(latest_df), dtype=float)

    for idx, refit_dt in enumerate(refit_anchors):
        next_refit_dt = refit_anchors[idx + 1] if idx + 1 < len(refit_anchors) else max_dt + pd.Timedelta(days=1)

        # Strictly observe ONLY dates <= refit_dt, and keep only labels settled >= HORIZON_DAYS before refit_dt
        observed_dates = np.sort(unified_df.loc[unified_df["Date"] <= refit_dt, "Date"].unique())
        if len(observed_dates) <= WALK_FORWARD_VAL_TRADING_DAYS + HORIZON_DAYS + 100:
            continue
        settled_cutoff = pd.Timestamp(observed_dates[-(HORIZON_DAYS + 1)])
        avail = labeled[labeled["Date"] <= settled_cutoff].copy()
        avail_dates = np.sort(avail["Date"].unique())
        if len(avail_dates) <= WALK_FORWARD_VAL_TRADING_DAYS + HORIZON_DAYS + 60:
            continue

        val_start_dt = pd.Timestamp(avail_dates[-WALK_FORWARD_VAL_TRADING_DAYS])
        train_end_dt = pd.Timestamp(avail_dates[-(WALK_FORWARD_VAL_TRADING_DAYS + HORIZON_DAYS + 1)])

        wf_train = avail[avail["Date"] <= train_end_dt]
        wf_val = avail[avail["Date"] >= val_start_dt]
        wf_test_slice = labeled[
            (labeled["Date"] >= refit_dt) & (labeled["Date"] < next_refit_dt)
        ].copy()
        in_latest_fold = bool(
            latest_date is not None and latest_date >= refit_dt and latest_date < next_refit_dt
        )
        if wf_test_slice.empty and not in_latest_fold:
            continue

        X_tr = wf_train[feature_cols].to_numpy(dtype=np.float32)
        y_tr_cls = wf_train[PRIMARY_TARGET].astype(int).to_numpy()
        y_tr_reg = wf_train[MAGNITUDE_TARGET].to_numpy(dtype=np.float32)
        X_va = wf_val[feature_cols].to_numpy(dtype=np.float32)

        rf_cls = RandomForestClassifier(
            n_estimators=120,
            max_depth=7,
            min_samples_leaf=100,
            max_features="sqrt",
            n_jobs=-1,
            random_state=RANDOM_SEED,
        )
        xgb_cls = XGBClassifier(
            n_estimators=130,
            max_depth=3,
            learning_rate=0.03,
            subsample=0.8,
            colsample_bytree=0.7,
            reg_lambda=6.0,
            objective="binary:logistic",
            eval_metric="logloss",
            tree_method="hist",
            n_jobs=-1,
            random_state=RANDOM_SEED,
        )
        rf_cls.fit(X_tr, y_tr_cls)
        xgb_cls.fit(X_tr, y_tr_cls)

        rf_reg = RandomForestRegressor(
            n_estimators=100,
            max_depth=6,
            min_samples_leaf=120,
            max_features=0.35,
            n_jobs=-1,
            random_state=RANDOM_SEED,
        )
        xgb_reg = XGBRegressor(
            n_estimators=120,
            max_depth=3,
            learning_rate=0.03,
            subsample=0.8,
            colsample_bytree=0.65,
            reg_lambda=10.0,
            objective="reg:squarederror",
            tree_method="hist",
            n_jobs=-1,
            random_state=RANDOM_SEED,
        )
        rf_reg.fit(X_tr, y_tr_reg)
        xgb_reg.fit(X_tr, y_tr_reg)

        p_va_rf = rf_cls.predict_proba(X_va)[:, 1]
        p_va_xgb = xgb_cls.predict_proba(X_va)[:, 1]
        p_va_ens = 0.5 * p_va_rf + 0.5 * p_va_xgb

        y_va = wf_val[PRIMARY_TARGET].astype(int).to_numpy()
        auc_candidates = {
            "RandomForest": float(roc_auc_score(y_va, p_va_rf)) if len(np.unique(y_va)) > 1 else 0.5,
            "XGBoost": float(roc_auc_score(y_va, p_va_xgb)) if len(np.unique(y_va)) > 1 else 0.5,
            "Ensemble_RF_XGB": float(roc_auc_score(y_va, p_va_ens)) if len(np.unique(y_va)) > 1 else 0.5,
        }
        chosen_cls = max(auc_candidates, key=lambda k: auc_candidates[k])
        val_probs_chosen = {"RandomForest": p_va_rf, "XGBoost": p_va_xgb, "Ensemble_RF_XGB": p_va_ens}[chosen_cls]
        wf_tau, _ = _select_validation_threshold(wf_val, val_probs_chosen)

        def _predict_chosen_cls(X_arr: np.ndarray) -> np.ndarray:
            if chosen_cls == "RandomForest":
                return rf_cls.predict_proba(X_arr)[:, 1]
            if chosen_cls == "XGBoost":
                return xgb_cls.predict_proba(X_arr)[:, 1]
            return 0.5 * rf_cls.predict_proba(X_arr)[:, 1] + 0.5 * xgb_cls.predict_proba(X_arr)[:, 1]

        def _predict_blend_reg(X_arr: np.ndarray) -> np.ndarray:
            return 0.5 * rf_reg.predict(X_arr) + 0.5 * xgb_reg.predict(X_arr)

        if not wf_test_slice.empty:
            X_te = wf_test_slice[feature_cols].to_numpy(dtype=np.float32)
            p_te = _predict_chosen_cls(X_te)
            mag_te = _predict_blend_reg(X_te)
            rank_te = compute_daily_rank_score(wf_test_slice["Date"], p_te, mag_te)
            fold_eval = _evaluate_predictions(wf_test_slice, p_te, wf_tau, rank_scores=rank_te)

            out_chunk = wf_test_slice[
                [
                    "Date",
                    "Ticker",
                    "Sector",
                    "Open",
                    "High",
                    "Low",
                    "Close",
                    "realized_vol_20d",
                    "india_vix_regime_z",
                    "nifty_close",
                    "nifty_sma50_ratio",
                    "target_ret_5d",
                    "target_excess_ret_5d",
                    "is_positive_growth_5d",
                    "beats_nifty_5d",
                    "fwd_min_ret_5d",
                ]
            ].copy()
            out_chunk["pred_prob"] = p_te
            out_chunk["pred_excess_ret"] = mag_te
            out_chunk["rank_score"] = rank_te
            out_chunk["wf_threshold"] = wf_tau
            wf_test_chunks.append(out_chunk)

            fold_val_auc = round(auc_candidates[chosen_cls], 4)
            first_val_auc = fold_summaries[0]["val_auc"] if fold_summaries else fold_val_auc
            fold_summaries.append(
                {
                    "fold": len(fold_summaries) + 1,
                    "refit_date": refit_dt.strftime("%Y-%m-%d"),
                    "train_end": train_end_dt.strftime("%Y-%m-%d"),
                    "val_start": val_start_dt.strftime("%Y-%m-%d"),
                    "val_end": settled_cutoff.strftime("%Y-%m-%d"),
                    "test_start": wf_test_slice["Date"].min().strftime("%Y-%m-%d"),
                    "test_end": wf_test_slice["Date"].max().strftime("%Y-%m-%d"),
                    "test_days": int(wf_test_slice["Date"].nunique()),
                    "chosen_classifier": chosen_cls,
                    "val_auc": fold_val_auc,
                    "val_auc_delta_from_fold1": round(fold_val_auc - first_val_auc, 4),
                    "val_to_test_gap": round(float(fold_eval["roc_auc"]) - fold_val_auc, 4),
                    "val_auc_candidates": {k: round(v, 4) for k, v in auc_candidates.items()},
                    "test_auc": fold_eval["roc_auc"],
                    "test_top10_prec_pct": fold_eval["precision_at_top10_pct"],
                    "val_tau": wf_tau,
                }
            )

        if in_latest_fold and not latest_df.empty:
            X_lat = latest_df[feature_cols].to_numpy(dtype=np.float32)
            latest_wf_prob = _predict_chosen_cls(X_lat)
            latest_wf_mag = _predict_blend_reg(X_lat)

    wf_test_df = (
        pd.concat(wf_test_chunks, ignore_index=True).sort_values(["Date", "Ticker"]).reset_index(drop=True)
        if wf_test_chunks
        else pd.DataFrame()
    )
    overall_metrics = (
        _evaluate_predictions(
            wf_test_df,
            wf_test_df["pred_prob"].to_numpy(),
            float(wf_test_df["wf_threshold"].median()),
            rank_scores=wf_test_df["rank_score"].to_numpy(),
        )
        if not wf_test_df.empty
        else {}
    )
    mag_metrics = (
        _evaluate_magnitude(wf_test_df, wf_test_df["pred_excess_ret"].to_numpy())
        if not wf_test_df.empty
        else {}
    )

    return {
        "enabled": True,
        "folds": fold_summaries,
        "test_predictions_df": wf_test_df,
        "latest_predictions": latest_wf_prob,
        "latest_excess": latest_wf_mag,
        "metrics": {**overall_metrics, **mag_metrics},
    }


def _predict_classifier_probs(model_name: str, model: Any, X: np.ndarray) -> np.ndarray:
    """Generate class-1 probabilities from a single classifier or RF+XGB blend dictionary."""
    if len(X) == 0:
        return np.array([], dtype=float)
    if isinstance(model, dict):
        return (
            0.5 * model["RandomForest"].predict_proba(X)[:, 1]
            + 0.5 * model["XGBoost"].predict_proba(X)[:, 1]
        )
    if model_name == "Ensemble_RF_XGB":
        raise ValueError("Ensemble_RF_XGB model bundle must contain RandomForest and XGBoost members.")
    return model.predict_proba(X)[:, 1]


def _predict_magnitude_excess(
    mag_name: str,
    mag_models: dict[str, Any],
    X: np.ndarray,
) -> np.ndarray:
    """Generate 5-day excess return forecasts from the selected magnitude regressor."""
    if len(X) == 0:
        return np.array([], dtype=float)
    if mag_name == "RF_Magnitude":
        return np.asarray(mag_models["RF_Magnitude"].predict(X), dtype=float)
    if mag_name == "XGB_Magnitude":
        return np.asarray(mag_models["XGB_Magnitude"].predict(X), dtype=float)
    return 0.5 * np.asarray(mag_models["RF_Magnitude"].predict(X), dtype=float) + 0.5 * np.asarray(
        mag_models["XGB_Magnitude"].predict(X), dtype=float
    )


def _build_signals_df(
    target_df: pd.DataFrame,
    probs: np.ndarray,
    excess_ret: np.ndarray,
) -> pd.DataFrame:
    """Format ranked daily trading signals identically across full training and as-of inference."""
    signals_cols = [
        "Date",
        "Ticker",
        "Sector",
        "Close",
        "ret_5d",
        "ret_20d",
        "rsi_14",
        "realized_vol_20d",
        "india_vix_regime_z",
        "rel_strength_nifty_20d",
    ]
    out_df = target_df[signals_cols].copy()
    if out_df.empty:
        return out_df
    out_df["pred_prob"] = probs
    out_df["pred_excess_ret"] = excess_ret
    out_df["rank_score"] = compute_daily_rank_score(
        out_df["Date"],
        out_df["pred_prob"].to_numpy(),
        out_df["pred_excess_ret"].to_numpy(),
    )
    out_df["signal"] = np.where(
        out_df["pred_prob"] >= KILL_SWITCH_PROB_FLOOR,
        "LONG",
        np.where(out_df["pred_prob"] <= (1.0 - KILL_SWITCH_PROB_FLOOR), "AVOID / SHORT", "HOLD / NEUTRAL"),
    )
    return out_df.sort_values("rank_score", ascending=False).reset_index(drop=True)


def predict_with_saved_model(
    features_df: pd.DataFrame,
    model_artifact_path: Path | None = None,
) -> pd.DataFrame:
    """Score a pre-engineered feature slice using a persisted best_model.joblib without retraining."""
    artifact_path = model_artifact_path or (MODELS_DIR / "best_model.joblib")
    if not artifact_path.exists():
        raise FileNotFoundError(
            f"Saved model bundle not found at {artifact_path}. Run training before predict_as_of."
        )
    bundle = joblib.load(artifact_path)
    feature_cols: list[str] = bundle["feature_cols"]
    X = features_df[feature_cols].to_numpy(dtype=np.float32)
    probs = _predict_classifier_probs(bundle["model_name"], bundle["model"], X)
    excess = _predict_magnitude_excess(bundle["magnitude_regressor_name"], bundle["magnitude_models"], X)
    return _build_signals_df(features_df, probs, excess)


def train_and_evaluate_models(
    unified_df: pd.DataFrame,
    feature_cols: list[str],
    skip_tuning: bool = False,
    save_artifacts: bool = True,
    model_artifact_path: Path | None = None,
) -> dict[str, Any]:
    """Train classifiers (`beats_nifty_5d`), magnitude regressors (`target_excess_ret_5d`), and walk-forward engine."""
    ensure_directories()
    train_df, val_df, test_df, latest_df = split_chronological(unified_df)

    # Sort train chronologically by Date before TimeSeriesSplit
    train_df = train_df.sort_values(["Date", "Ticker"]).reset_index(drop=True)
    X_train = train_df[feature_cols].to_numpy(dtype=np.float32)
    y_train = train_df[PRIMARY_TARGET].astype(int).to_numpy()
    X_val = val_df[feature_cols].to_numpy(dtype=np.float32)
    X_test = test_df[feature_cols].to_numpy(dtype=np.float32) if not test_df.empty else np.empty((0, len(feature_cols)), dtype=np.float32)
    X_latest = latest_df[feature_cols].to_numpy(dtype=np.float32) if not latest_df.empty else np.empty((0, len(feature_cols)), dtype=np.float32)

    # Train companion excess-return magnitude regressors strictly on Train
    mag_bundle = _train_magnitude_regressors(
        train_df=train_df,
        val_df=val_df,
        test_df=test_df,
        latest_df=latest_df,
        feature_cols=feature_cols,
        skip_tuning=skip_tuning,
    )

    model_specs: list[dict[str, Any]] = [
        {
            "name": "DecisionTree",
            "family": "Lecture Baseline (Single Tree)",
            "builder": lambda **kw: DecisionTreeClassifier(random_state=RANDOM_SEED, **kw),
            "grid": (
                [{"max_depth": 5, "min_samples_leaf": 150}]
                if skip_tuning
                else [
                    {"max_depth": 4, "min_samples_leaf": 150},
                    {"max_depth": 5, "min_samples_leaf": 200},
                    {"max_depth": 6, "min_samples_leaf": 250},
                ]
            ),
        },
        {
            "name": "RandomForest",
            "family": "Lecture Ensemble (Bagged Trees)",
            "builder": lambda **kw: RandomForestClassifier(
                n_estimators=160,
                n_jobs=-1,
                random_state=RANDOM_SEED,
                **kw,
            ),
            "grid": (
                [{"max_depth": 7, "min_samples_leaf": 100, "max_features": "sqrt"}]
                if skip_tuning
                else [
                    {"max_depth": 6, "min_samples_leaf": 120, "max_features": "sqrt"},
                    {"max_depth": 8, "min_samples_leaf": 100, "max_features": "sqrt"},
                    {"max_depth": 8, "min_samples_leaf": 150, "max_features": 0.35},
                ]
            ),
        },
        {
            "name": "XGBoost",
            "family": "Stretch Model (Gradient Boosted Trees)",
            "builder": lambda **kw: XGBClassifier(
                objective="binary:logistic",
                eval_metric="logloss",
                tree_method="hist",
                n_jobs=-1,
                random_state=RANDOM_SEED,
                **kw,
            ),
            "grid": (
                [{"n_estimators": 140, "max_depth": 3, "learning_rate": 0.03, "subsample": 0.8, "colsample_bytree": 0.7, "reg_lambda": 5.0}]
                if skip_tuning
                else [
                    {"n_estimators": 120, "max_depth": 3, "learning_rate": 0.03, "subsample": 0.8, "colsample_bytree": 0.7, "reg_lambda": 5.0},
                    {"n_estimators": 160, "max_depth": 4, "learning_rate": 0.025, "subsample": 0.75, "colsample_bytree": 0.65, "reg_lambda": 8.0},
                    {"n_estimators": 100, "max_depth": 3, "learning_rate": 0.04, "subsample": 0.85, "colsample_bytree": 0.6, "reg_lambda": 10.0},
                ]
            ),
        },
        {
            "name": "HistGradientBoosting",
            "family": "Regularized Histogram GBDT",
            "builder": lambda **kw: HistGradientBoostingClassifier(
                random_state=RANDOM_SEED,
                **kw,
            ),
            "grid": (
                [{"max_iter": 120, "max_depth": 4, "learning_rate": 0.03, "min_samples_leaf": 120, "l2_regularization": 5.0}]
                if skip_tuning
                else [
                    {"max_iter": 100, "max_depth": 3, "learning_rate": 0.03, "min_samples_leaf": 150, "l2_regularization": 5.0},
                    {"max_iter": 140, "max_depth": 4, "learning_rate": 0.025, "min_samples_leaf": 120, "l2_regularization": 8.0},
                ]
            ),
        },
    ]

    model_results: list[dict[str, Any]] = []
    trained_models: dict[str, Any] = {}
    val_probs_map: dict[str, np.ndarray] = {}
    test_probs_map: dict[str, np.ndarray] = {}
    latest_probs_map: dict[str, np.ndarray] = {}
    thresholds_map: dict[str, float] = {}

    for spec in model_specs:
        name = spec["name"]
        best_params = spec["grid"][0]
        best_cv = -1.0

        for params in spec["grid"]:
            cv_auc = _time_series_cv_score(
                spec["builder"],
                X_train,
                y_train,
                train_df["Date"],
                params,
            )
            if cv_auc > best_cv:
                best_cv = cv_auc
                best_params = params

        clf = spec["builder"](**best_params)
        clf.fit(X_train, y_train)

        p_val = clf.predict_proba(X_val)[:, 1]
        p_test = clf.predict_proba(X_test)[:, 1] if len(X_test) else np.array([], dtype=float)
        p_latest = clf.predict_proba(X_latest)[:, 1] if len(X_latest) else np.array([], dtype=float)

        val_rank = compute_daily_rank_score(val_df["Date"], p_val, mag_bundle["val_pred_excess"])
        test_rank = compute_daily_rank_score(test_df["Date"], p_test, mag_bundle["test_pred_excess"]) if len(X_test) else np.array([], dtype=float)

        tau_star, val_thresh_stats = _select_validation_threshold(val_df, p_val)
        val_metrics = _evaluate_predictions(val_df, p_val, tau_star, rank_scores=val_rank)
        test_metrics = _evaluate_predictions(test_df, p_test, tau_star, rank_scores=test_rank)

        trained_models[name] = clf
        val_probs_map[name] = p_val
        test_probs_map[name] = p_test
        latest_probs_map[name] = p_latest
        thresholds_map[name] = tau_star

        logger.info(
            "Model %-22s | target=%s | CV AUC=%.4f | Val AUC=%.4f | Test AUC=%.4f | tau*=%.2f | Test Top10=%.2f%%",
            name,
            PRIMARY_TARGET,
            best_cv,
            val_metrics["roc_auc"],
            test_metrics["roc_auc"],
            tau_star,
            test_metrics["precision_at_top10_pct"],
        )

        model_results.append(
            {
                "name": name,
                "family": spec["family"],
                "best_params": best_params,
                "cv_roc_auc": round(best_cv, 4),
                "optimal_threshold": tau_star,
                "validation": val_metrics,
                "test": test_metrics,
                "val_threshold_selection": val_thresh_stats,
            }
        )

    # Equal-Weight Soft Ensemble (RandomForest + XGBoost)
    ens_name = "Ensemble_RF_XGB"
    p_val_ens = 0.5 * val_probs_map["RandomForest"] + 0.5 * val_probs_map["XGBoost"]
    p_test_ens = (
        0.5 * test_probs_map["RandomForest"] + 0.5 * test_probs_map["XGBoost"]
        if len(X_test)
        else np.array([], dtype=float)
    )
    p_latest_ens = (
        0.5 * latest_probs_map["RandomForest"] + 0.5 * latest_probs_map["XGBoost"]
        if len(X_latest)
        else np.array([], dtype=float)
    )
    val_rank_ens = compute_daily_rank_score(val_df["Date"], p_val_ens, mag_bundle["val_pred_excess"])
    test_rank_ens = compute_daily_rank_score(test_df["Date"], p_test_ens, mag_bundle["test_pred_excess"]) if len(X_test) else np.array([], dtype=float)
    tau_ens, val_ens_stats = _select_validation_threshold(val_df, p_val_ens)
    val_ens_metrics = _evaluate_predictions(val_df, p_val_ens, tau_ens, rank_scores=val_rank_ens)
    test_ens_metrics = _evaluate_predictions(test_df, p_test_ens, tau_ens, rank_scores=test_rank_ens)
    val_probs_map[ens_name] = p_val_ens
    test_probs_map[ens_name] = p_test_ens
    latest_probs_map[ens_name] = p_latest_ens
    thresholds_map[ens_name] = tau_ens

    rf_cv = next(m["cv_roc_auc"] for m in model_results if m["name"] == "RandomForest")
    xgb_cv = next(m["cv_roc_auc"] for m in model_results if m["name"] == "XGBoost")
    ens_cv = round(0.5 * (rf_cv + xgb_cv), 4)
    logger.info(
        "Model %-22s | target=%s | CV AUC=%.4f | Val AUC=%.4f | Test AUC=%.4f | tau*=%.2f | Test Top10=%.2f%%",
        ens_name,
        PRIMARY_TARGET,
        ens_cv,
        val_ens_metrics["roc_auc"],
        test_ens_metrics["roc_auc"],
        tau_ens,
        test_ens_metrics["precision_at_top10_pct"],
    )
    model_results.append(
        {
            "name": ens_name,
            "family": "Soft-Voting Blend (50% RF + 50% XGBoost)",
            "best_params": {"weights": [0.5, 0.5], "members": ["RandomForest", "XGBoost"]},
            "cv_roc_auc": ens_cv,
            "optimal_threshold": tau_ens,
            "validation": val_ens_metrics,
            "test": test_ens_metrics,
            "val_threshold_selection": val_ens_stats,
        }
    )

    # Select best classifier strictly by Validation ROC-AUC (never peek at Test!)
    best_entry = max(model_results, key=lambda m: m["validation"]["roc_auc"])
    best_name = best_entry["name"]
    best_threshold = thresholds_map[best_name]
    best_model = (
        {"RandomForest": trained_models["RandomForest"], "XGBoost": trained_models["XGBoost"]}
        if best_name == ens_name
        else trained_models[best_name]
    )

    # Chosen-model only: report test precision on beats_nifty_5d alongside raw up/down precision
    best_test_probs = test_probs_map[best_name]
    best_test_rank = (
        compute_daily_rank_score(test_df["Date"], best_test_probs, mag_bundle["test_pred_excess"])
        if not test_df.empty
        else None
    )
    chosen_precision_breakdown = {
        "model_name": best_name,
        "threshold": best_threshold,
        **_evaluate_excess_vs_raw_precision(
            test_df,
            best_test_probs,
            best_threshold,
            rank_scores=best_test_rank,
        ),
    }
    prediction_error_audit = build_prediction_error_audit(
        test_df,
        best_test_probs,
        best_threshold,
        max_examples=10,
    )
    best_entry["test"].update(
        {
            "raw_up_precision_at_top10_pct": chosen_precision_breakdown["raw_up_precision_at_top10_pct"],
            "raw_up_signal_precision_pct": chosen_precision_breakdown["raw_up_signal_precision_pct"],
            "excess_hit_rate_at_top10_pct": chosen_precision_breakdown["excess_hit_rate_at_top10_pct"],
            "excess_hit_rate_signal_pct": chosen_precision_breakdown["excess_hit_rate_signal_pct"],
        }
    )

    # Persist best model bundle + magnitude regressors
    artifact_path = model_artifact_path or (MODELS_DIR / "best_model.joblib")
    if save_artifacts or model_artifact_path is not None:
        artifact_path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(
            {
                "primary_target": PRIMARY_TARGET,
                "magnitude_target": MAGNITUDE_TARGET,
                "model_name": best_name,
                "model": best_model,
                "magnitude_regressor_name": mag_bundle["best_regressor_name"],
                "magnitude_models": mag_bundle["models"],
                "feature_cols": feature_cols,
                "optimal_threshold": best_threshold,
                "train_end": TRAIN_END_DATE,
                "val_end": VAL_END_DATE,
            },
            artifact_path,
        )

    # Extract feature importances
    if best_name == ens_name:
        rf_imp = trained_models["RandomForest"].feature_importances_
        xgb_imp = trained_models["XGBoost"].feature_importances_
        raw_imp = 0.5 * (rf_imp / (rf_imp.sum() or 1.0)) + 0.5 * (xgb_imp / (xgb_imp.sum() or 1.0))
    else:
        imp_source = best_model if hasattr(best_model, "feature_importances_") else trained_models["RandomForest"]
        raw_imp = getattr(imp_source, "feature_importances_", np.zeros(len(feature_cols)))
    total_imp = float(np.sum(raw_imp)) or 1.0
    feature_importances = sorted(
        [
            {"feature": col, "importance": round(float(val) / total_imp, 5)}
            for col, val in zip(feature_cols, raw_imp)
        ],
        key=lambda x: x["importance"],
        reverse=True,
    )

    # Build Test Predictions dataframe
    base_test_cols = [
        "Date",
        "Ticker",
        "Sector",
        "Open",
        "High",
        "Low",
        "Close",
        "realized_vol_20d",
        "india_vix_regime_z",
        "nifty_close",
        "nifty_sma50_ratio",
        "target_ret_5d",
        "target_excess_ret_5d",
        "is_positive_growth_5d",
        "beats_nifty_5d",
        "fwd_min_ret_5d",
    ]
    test_pred_df = test_df[base_test_cols].copy()
    if not test_pred_df.empty:
        test_pred_df["pred_prob"] = test_probs_map[best_name]
        test_pred_df["pred_excess_ret"] = mag_bundle["test_pred_excess"]
        test_pred_df["rank_score"] = compute_daily_rank_score(
            test_pred_df["Date"],
            test_pred_df["pred_prob"].to_numpy(),
            test_pred_df["pred_excess_ret"].to_numpy(),
        )
        for m_name, probs in test_probs_map.items():
            test_pred_df[f"prob_{m_name.lower()}"] = probs
        if save_artifacts:
            test_pred_df.to_parquet(PREDICTIONS_DIR / "test_predictions.parquet", index=False)

    # Build Latest Signals dataframe (strictly scored using features at latest_date)
    latest_signals_df = _build_signals_df(
        latest_df,
        latest_probs_map[best_name] if not latest_df.empty else np.array([], dtype=float),
        mag_bundle["latest_pred_excess"] if not latest_df.empty else np.array([], dtype=float),
    )
    if save_artifacts and not latest_signals_df.empty:
        latest_signals_df.to_csv(PREDICTIONS_DIR / "latest_signals.csv", index=False)

    # Run Semi-Annual Walk-Forward Retraining Evaluation
    wf_output = _run_walk_forward(unified_df=unified_df, feature_cols=feature_cols, latest_df=latest_df)

    test_split_meta = (
        {
            "start": test_df["Date"].min().strftime("%Y-%m-%d"),
            "end": test_df["Date"].max().strftime("%Y-%m-%d"),
            "rows": int(len(test_df)),
            "trading_days": int(test_df["Date"].nunique()),
        }
        if not test_df.empty
        else {"start": "", "end": "", "rows": 0, "trading_days": 0}
    )

    try:
        rel_artifact_path = str(artifact_path.relative_to(MODELS_DIR.parent))
    except ValueError:
        rel_artifact_path = str(artifact_path)

    return {
        "primary_target": PRIMARY_TARGET,
        "magnitude_target": MAGNITUDE_TARGET,
        "best_model_name": best_name,
        "best_threshold": best_threshold,
        "best_regressor_name": mag_bundle["best_regressor_name"],
        "magnitude_models": mag_bundle["results"],
        "model_artifact_path": rel_artifact_path,
        "splits": {
            "train": {
                "start": train_df["Date"].min().strftime("%Y-%m-%d"),
                "end": train_df["Date"].max().strftime("%Y-%m-%d"),
                "rows": int(len(train_df)),
                "trading_days": int(train_df["Date"].nunique()),
            },
            "validation": {
                "start": val_df["Date"].min().strftime("%Y-%m-%d"),
                "end": val_df["Date"].max().strftime("%Y-%m-%d"),
                "rows": int(len(val_df)),
                "trading_days": int(val_df["Date"].nunique()),
            },
            "test": test_split_meta,
        },
        "models": model_results,
        "chosen_model_precision_breakdown": chosen_precision_breakdown,
        "prediction_error_audit": prediction_error_audit,
        "feature_importances": feature_importances,
        "test_predictions_df": test_pred_df,
        "latest_signals_df": latest_signals_df,
        "walk_forward": wf_output,
    }
