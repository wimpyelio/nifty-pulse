"""Model training, time-series CV hyperparameter tuning, probability threshold selection, and artifact persistence.

Strict anti-leakage controls:
- Chronological Train / Validation / Test split with >= 5-trading-day embargo gaps.
- Hyperparameter tuning uses sklearn `TimeSeriesSplit` strictly on Train dates.
- Probability threshold `tau*` is selected strictly on Validation, then frozen for Test.
"""

from __future__ import annotations

import logging
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.model_selection import TimeSeriesSplit
from sklearn.tree import DecisionTreeClassifier
from xgboost import XGBClassifier

from src.config import (
    MODELS_DIR,
    PREDICTIONS_DIR,
    RANDOM_SEED,
    TEST_START_DATE,
    THRESHOLD_GRID,
    TIME_SERIES_CV_SPLITS,
    TRAIN_END_DATE,
    VAL_END_DATE,
    VAL_START_DATE,
    ensure_directories,
)
from src.features import PRIMARY_TARGET

logger = logging.getLogger(__name__)


def split_chronological(
    df: pd.DataFrame,
    train_end: str = TRAIN_END_DATE,
    val_start: str = VAL_START_DATE,
    val_end: str = VAL_END_DATE,
    test_start: str = TEST_START_DATE,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split unified dataframe into Train, Validation, Test (with embargo gaps) + latest live slice."""
    labeled = df.dropna(subset=[PRIMARY_TARGET, "target_ret_5d"]).copy()
    latest_date = df["Date"].max()
    latest_live = df[df["Date"] == latest_date].copy().reset_index(drop=True)

    train_df = labeled[labeled["Date"] <= pd.Timestamp(train_end)].copy().reset_index(drop=True)
    val_df = labeled[
        (labeled["Date"] >= pd.Timestamp(val_start))
        & (labeled["Date"] <= pd.Timestamp(val_end))
    ].copy().reset_index(drop=True)
    test_df = labeled[labeled["Date"] >= pd.Timestamp(test_start)].copy().reset_index(drop=True)

    if train_df.empty or val_df.empty or test_df.empty:
        raise ValueError(
            f"Empty chronological split detected: train={len(train_df)}, val={len(val_df)}, test={len(test_df)}"
        )

    assert train_df["Date"].max() < val_df["Date"].min(), "Train/Validation date overlap detected!"
    assert val_df["Date"].max() < test_df["Date"].min(), "Validation/Test date overlap detected!"

    return train_df, val_df, test_df, latest_live


def _precision_at_top_k(df_eval: pd.DataFrame, probs: np.ndarray, k: int = 10) -> float:
    """Average daily precision among the top-K highest-probability tickers."""
    tmp = pd.DataFrame(
        {
            "Date": df_eval["Date"].values,
            "y": df_eval[PRIMARY_TARGET].values,
            "prob": probs,
        }
    )
    top_k = tmp.sort_values(["Date", "prob"], ascending=[True, False]).groupby("Date").head(k)
    return float(top_k["y"].mean())


def _select_validation_threshold(
    val_df: pd.DataFrame,
    val_probs: np.ndarray,
) -> tuple[float, dict[str, float]]:
    """Select the probability decision threshold strictly on Validation using risk-adjusted forward return."""
    best_tau = 0.54
    best_score = -1e9
    best_stats: dict[str, float] = {}

    tmp = pd.DataFrame(
        {
            "Date": val_df["Date"].values,
            "y": val_df[PRIMARY_TARGET].values,
            "ret": val_df["target_ret_5d"].values,
            "prob": val_probs,
        }
    )

    for tau in THRESHOLD_GRID:
        sel = tmp[tmp["prob"] >= tau]
        # Require meaningful coverage (>= 5% of validation rows and >= 40 trading days)
        if len(sel) < max(200, int(0.05 * len(tmp))) or sel["Date"].nunique() < 40:
            continue
        daily_ret = sel.groupby("Date")["ret"].mean()
        mean_ret = float(daily_ret.mean())
        std_ret = float(daily_ret.std()) if daily_ret.std() > 0 else 1e-6
        # Validation Sharpe-like objective on 5-day non-overlapping proxy
        score = mean_ret / std_ret
        if score > best_score:
            best_score = score
            best_tau = tau
            best_stats = {
                "val_signal_precision": round(float(sel["y"].mean()) * 100.0, 2),
                "val_signal_mean_5d_ret_pct": round(mean_ret * 100.0, 3),
                "val_signal_coverage_pct": round(len(sel) / len(tmp) * 100.0, 2),
            }

    if not best_stats:
        sel = tmp[tmp["prob"] >= best_tau]
        best_stats = {
            "val_signal_precision": round(float(sel["y"].mean()) * 100.0, 2) if len(sel) else 0.0,
            "val_signal_mean_5d_ret_pct": round(float(sel["ret"].mean()) * 100.0, 3) if len(sel) else 0.0,
            "val_signal_coverage_pct": round(len(sel) / len(tmp) * 100.0, 2),
        }

    return best_tau, best_stats


def _evaluate_predictions(
    df_eval: pd.DataFrame,
    probs: np.ndarray,
    threshold: float,
) -> dict[str, float]:
    """Compute classification and ranking metrics for a model split."""
    y_true = df_eval[PRIMARY_TARGET].astype(int).values
    roc_auc = float(roc_auc_score(y_true, probs))
    pr_auc = float(average_precision_score(y_true, probs))
    brier = float(brier_score_loss(y_true, probs))
    prec_top10 = _precision_at_top_k(df_eval, probs, k=10)

    mask = probs >= threshold
    sig_prec = float(y_true[mask].mean()) if mask.sum() > 0 else 0.0
    sig_ret = float(df_eval["target_ret_5d"].values[mask].mean()) if mask.sum() > 0 else 0.0
    sig_cov = float(mask.mean())

    return {
        "roc_auc": round(roc_auc, 4),
        "pr_auc": round(pr_auc, 4),
        "brier_score": round(brier, 4),
        "precision_at_top10_pct": round(prec_top10 * 100.0, 2),
        "signal_precision_pct": round(sig_prec * 100.0, 2),
        "signal_mean_5d_ret_pct": round(sig_ret * 100.0, 3),
        "signal_coverage_pct": round(sig_cov * 100.0, 2),
    }


def _time_series_cv_score(
    model_builder: Any,
    X_train: np.ndarray,
    y_train: np.ndarray,
    dates_train: pd.Series,
    params: dict[str, Any],
) -> float:
    """Evaluate a parameter setting using date-grouped expanding-window TimeSeriesSplit."""
    unique_dates = np.sort(dates_train.unique())
    tscv = TimeSeriesSplit(n_splits=TIME_SERIES_CV_SPLITS)
    scores: list[float] = []
    for tr_idx, va_idx in tscv.split(unique_dates):
        tr_end = unique_dates[tr_idx[-1]]
        va_start = unique_dates[va_idx[0]]
        va_end = unique_dates[va_idx[-1]]
        # Leave 5-day gap between CV train and CV val
        if va_idx[0] + 5 >= len(unique_dates):
            continue
        va_start_embargo = unique_dates[min(va_idx[0] + 5, va_idx[-1])]
        tr_mask = (dates_train <= tr_end).values
        va_mask = ((dates_train >= va_start_embargo) & (dates_train <= va_end)).values
        if tr_mask.sum() < 500 or va_mask.sum() < 200:
            continue
        clf = model_builder(**params)
        clf.fit(X_train[tr_mask], y_train[tr_mask])
        p_va = clf.predict_proba(X_train[va_mask])[:, 1]
        scores.append(float(roc_auc_score(y_train[va_mask], p_va)))
    return float(np.mean(scores)) if scores else 0.5


def train_and_evaluate_models(
    unified_df: pd.DataFrame,
    feature_cols: list[str],
    skip_tuning: bool = False,
) -> dict[str, Any]:
    """Train, tune (via TimeSeriesSplit), compare, and persist NSE predictive models."""
    ensure_directories()
    train_df, val_df, test_df, latest_df = split_chronological(unified_df)

    # Sort train chronologically by Date before TimeSeriesSplit
    train_df = train_df.sort_values(["Date", "Ticker"]).reset_index(drop=True)
    X_train = train_df[feature_cols].to_numpy(dtype=np.float32)
    y_train = train_df[PRIMARY_TARGET].astype(int).to_numpy()
    X_val = val_df[feature_cols].to_numpy(dtype=np.float32)
    X_test = test_df[feature_cols].to_numpy(dtype=np.float32)
    X_latest = latest_df[feature_cols].to_numpy(dtype=np.float32)

    # Candidate model grids (small, well-regularized to combat equity return noise)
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
        p_test = clf.predict_proba(X_test)[:, 1]
        p_latest = clf.predict_proba(X_latest)[:, 1]

        tau_star, val_thresh_stats = _select_validation_threshold(val_df, p_val)
        val_metrics = _evaluate_predictions(val_df, p_val, tau_star)
        test_metrics = _evaluate_predictions(test_df, p_test, tau_star)

        trained_models[name] = clf
        val_probs_map[name] = p_val
        test_probs_map[name] = p_test
        latest_probs_map[name] = p_latest
        thresholds_map[name] = tau_star

        logger.info(
            "Model %-22s | CV AUC=%.4f | Val AUC=%.4f | Test AUC=%.4f | tau*=%.2f | Test Top10=%.2f%%",
            name,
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

    # Add Equal-Weight Soft Ensemble (RandomForest + XGBoost) to reduce model variance
    ens_name = "Ensemble_RF_XGB"
    p_val_ens = 0.5 * val_probs_map["RandomForest"] + 0.5 * val_probs_map["XGBoost"]
    p_test_ens = 0.5 * test_probs_map["RandomForest"] + 0.5 * test_probs_map["XGBoost"]
    p_latest_ens = 0.5 * latest_probs_map["RandomForest"] + 0.5 * latest_probs_map["XGBoost"]
    tau_ens, val_ens_stats = _select_validation_threshold(val_df, p_val_ens)
    val_ens_metrics = _evaluate_predictions(val_df, p_val_ens, tau_ens)
    test_ens_metrics = _evaluate_predictions(test_df, p_test_ens, tau_ens)
    val_probs_map[ens_name] = p_val_ens
    test_probs_map[ens_name] = p_test_ens
    latest_probs_map[ens_name] = p_latest_ens
    thresholds_map[ens_name] = tau_ens

    rf_cv = next(m["cv_roc_auc"] for m in model_results if m["name"] == "RandomForest")
    xgb_cv = next(m["cv_roc_auc"] for m in model_results if m["name"] == "XGBoost")
    ens_cv = round(0.5 * (rf_cv + xgb_cv), 4)
    logger.info(
        "Model %-22s | CV AUC=%.4f | Val AUC=%.4f | Test AUC=%.4f | tau*=%.2f | Test Top10=%.2f%%",
        ens_name,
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

    # Select best model strictly by Validation ROC-AUC (never peek at Test metrics!)
    best_entry = max(model_results, key=lambda m: m["validation"]["roc_auc"])
    best_name = best_entry["name"]
    best_threshold = thresholds_map[best_name]
    best_model = (
        {"RandomForest": trained_models["RandomForest"], "XGBoost": trained_models["XGBoost"]}
        if best_name == ens_name
        else trained_models[best_name]
    )

    # Save best model bundle (model + feature columns + validation threshold)
    model_artifact_path = MODELS_DIR / "best_model.joblib"
    joblib.dump(
        {
            "model_name": best_name,
            "model": best_model,
            "feature_cols": feature_cols,
            "optimal_threshold": best_threshold,
            "train_end": TRAIN_END_DATE,
            "val_end": VAL_END_DATE,
        },
        model_artifact_path,
    )

    # Extract feature importances (blend RF + XGB if ensemble won)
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

    # Attach predictions to test_df and persist
    test_pred_df = test_df[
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
            "fwd_min_ret_5d",
        ]
    ].copy()
    test_pred_df["pred_prob"] = test_probs_map[best_name]
    for m_name, probs in test_probs_map.items():
        test_pred_df[f"prob_{m_name.lower()}"] = probs
    test_pred_df.to_parquet(PREDICTIONS_DIR / "test_predictions.parquet", index=False)

    # Generate latest trading-day signals CSV
    latest_signals_df = latest_df[
        [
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
    ].copy()
    latest_signals_df["pred_prob"] = latest_probs_map[best_name]
    latest_signals_df["signal"] = np.where(
        latest_signals_df["pred_prob"] >= best_threshold,
        "LONG",
        np.where(latest_signals_df["pred_prob"] <= (1.0 - best_threshold), "AVOID / SHORT", "HOLD / NEUTRAL"),
    )
    latest_signals_df = latest_signals_df.sort_values("pred_prob", ascending=False).reset_index(drop=True)
    latest_signals_df.to_csv(PREDICTIONS_DIR / "latest_signals.csv", index=False)

    return {
        "best_model_name": best_name,
        "best_threshold": best_threshold,
        "model_artifact_path": str(model_artifact_path.relative_to(MODELS_DIR.parent)),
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
            "test": {
                "start": test_df["Date"].min().strftime("%Y-%m-%d"),
                "end": test_df["Date"].max().strftime("%Y-%m-%d"),
                "rows": int(len(test_df)),
                "trading_days": int(test_df["Date"].nunique()),
            },
        },
        "models": model_results,
        "feature_importances": feature_importances,
        "test_predictions_df": test_pred_df,
        "latest_signals_df": latest_signals_df,
    }
