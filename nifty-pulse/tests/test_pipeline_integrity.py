"""Unit, cash-reconciliation, delivery, and as-of replay integrity tests for Nifty Pulse."""

from __future__ import annotations

import signal
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import src.data_download as data_download
from src.config import INDIA_RISK_FREE_RATE, TRADING_DAYS_PER_YEAR
from src.data_download import (
    load_manual_delivery_csvs,
    parse_nse_bhavdata_csv,
    parse_nse_index_constituents_csv,
    parse_nse_mto_dat,
)
from src.features import (
    DELIVERY_DUMMY_FEATURES,
    DELIVERY_NUMERIC_FEATURES,
    NUMERIC,
    PRIMARY_TARGET,
    TO_PREDICT,
    build_unified_features,
    select_active_model_features,
)
from src.metrics import compute_benchmark_relative_metrics, compute_equity_metrics
from src.models import build_prediction_error_audit, split_chronological
from src.pipeline import predict_as_of, run_pipeline
from src.strategies import (
    build_benchmark_equity,
    run_all_strategies,
    run_exact_capital_simulation,
    run_monte_carlo_slot_selection,
    run_turnover_ablation,
)


def _make_synthetic_panel(
    n_days: int = 320,
    seed: int = 42,
    include_delivery: bool = False,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Generate deterministic multi-ticker OHLCV, benchmark, macro, and optional delivery frames."""
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range("2022-01-03", periods=n_days)
    bm_rets = rng.normal(0.0005, 0.01, size=n_days)
    bm_close = 17500.0 * np.cumprod(1.0 + bm_rets)
    benchmark = pd.DataFrame({"Date": dates, "nifty_close": bm_close})

    macro = pd.DataFrame(
        {
            "Date": dates,
            "india_vix": 14.0 + np.cumsum(rng.normal(0.0, 0.3, size=n_days)).clip(-5, 25),
            "usdinr": 82.0 + np.cumsum(rng.normal(0.0, 0.05, size=n_days)),
            "brent": 80.0 + np.cumsum(rng.normal(0.0, 0.5, size=n_days)),
            "us10y": 4.0 + np.cumsum(rng.normal(0.0, 0.02, size=n_days)),
        }
    )

    eq_rows = []
    deliv_rows = []
    for ticker, sector in [("RELIANCE.NS", "Energy"), ("TCS.NS", "IT"), ("HDFCBANK.NS", "Financials")]:
        rets = 0.6 * bm_rets + rng.normal(0.0003, 0.014, size=n_days)
        close = 1000.0 * np.cumprod(1.0 + rets)
        open_ = close * (1.0 + rng.normal(0.0, 0.003, size=n_days))
        high = np.maximum(open_, close) * (1.0 + rng.uniform(0.002, 0.012, size=n_days))
        low = np.minimum(open_, close) * (1.0 - rng.uniform(0.002, 0.012, size=n_days))
        vol = rng.integers(500_000, 5_000_000, size=n_days).astype(float)
        deliv_pct = rng.uniform(0.32, 0.72, size=n_days)
        for i in range(n_days):
            eq_rows.append(
                {
                    "Date": dates[i],
                    "Ticker": ticker,
                    "Sector": sector,
                    "Open": open_[i],
                    "High": high[i],
                    "Low": low[i],
                    "Close": close[i],
                    "Volume": vol[i],
                    "Dividends": 0.0,
                    "Stock Splits": 0.0,
                }
            )
            if include_delivery:
                deliv_rows.append(
                    {
                        "Date": dates[i],
                        "Ticker": ticker,
                        "traded_qty": vol[i],
                        "deliverable_qty": vol[i] * deliv_pct[i],
                        "delivery_pct": deliv_pct[i],
                    }
                )
    deliv_df = pd.DataFrame(deliv_rows) if include_delivery else pd.DataFrame()
    return pd.DataFrame(eq_rows), benchmark, macro, deliv_df


def _make_mini_replay_panel(seed: int = 101) -> dict[str, pd.DataFrame]:
    """Generate a compact 15-ticker, multi-sector panel covering Train/Val/Test splits for fast replay tests."""
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range("2020-06-01", periods=1325)
    n_days = len(dates)
    bm_rets = rng.normal(0.0005, 0.01, size=n_days)
    bm_close = 11000.0 * np.cumprod(1.0 + bm_rets)
    benchmark = pd.DataFrame({"Date": dates, "nifty_close": bm_close})

    macro = pd.DataFrame(
        {
            "Date": dates,
            "india_vix": 15.0 + np.cumsum(rng.normal(0.0, 0.25, size=n_days)).clip(-4, 22),
            "usdinr": 76.0 + np.cumsum(rng.normal(0.0, 0.05, size=n_days)),
            "brent": 70.0 + np.cumsum(rng.normal(0.0, 0.5, size=n_days)),
            "us10y": 2.5 + np.cumsum(rng.normal(0.0, 0.02, size=n_days)),
        }
    )

    worldbank = pd.DataFrame(
        {
            "Year": [2020, 2021, 2022, 2023, 2024, 2025],
            "ind_cpi_yoy": [6.6, 5.1, 6.7, 5.6, 4.9, 4.5],
            "ind_gdp_yoy": [-5.8, 9.7, 7.0, 8.2, 6.5, 6.6],
        }
    )

    mini_universe = [
        ("RELIANCE.NS", "Energy"),
        ("ONGC.NS", "Energy"),
        ("TCS.NS", "IT"),
        ("INFY.NS", "IT"),
        ("HDFCBANK.NS", "Financials"),
        ("ICICIBANK.NS", "Financials"),
        ("HINDUNILVR.NS", "Consumer"),
        ("ITC.NS", "Consumer"),
        ("MARUTI.NS", "Auto"),
        ("M&M.NS", "Auto"),
        ("SUNPHARMA.NS", "Pharma"),
        ("CIPLA.NS", "Pharma"),
        ("TATASTEEL.NS", "Metals"),
        ("LT.NS", "Infra"),
        ("BHARTIARTL.NS", "Telecom"),
    ]

    eq_rows = []
    deliv_rows = []
    for ticker, sector in mini_universe:
        rets = 0.65 * bm_rets + rng.normal(0.0002, 0.015, size=n_days)
        close = 1200.0 * np.cumprod(1.0 + rets)
        open_ = close * (1.0 + rng.normal(0.0, 0.003, size=n_days))
        high = np.maximum(open_, close) * (1.0 + rng.uniform(0.002, 0.012, size=n_days))
        low = np.minimum(open_, close) * (1.0 - rng.uniform(0.002, 0.012, size=n_days))
        vol = rng.integers(400_000, 4_000_000, size=n_days).astype(float)
        deliv_pct = rng.uniform(0.30, 0.72, size=n_days)
        for i in range(n_days):
            eq_rows.append(
                {
                    "Date": dates[i],
                    "Ticker": ticker,
                    "Sector": sector,
                    "Open": open_[i],
                    "High": high[i],
                    "Low": low[i],
                    "Close": close[i],
                    "Volume": vol[i],
                    "Dividends": 0.0,
                    "Stock Splits": 0.0,
                }
            )
            deliv_rows.append(
                {
                    "Date": dates[i],
                    "Ticker": ticker,
                    "traded_qty": vol[i],
                    "deliverable_qty": vol[i] * deliv_pct[i],
                    "delivery_pct": deliv_pct[i],
                }
            )

    return {
        "equities": pd.DataFrame(eq_rows),
        "benchmark": benchmark,
        "macro": macro,
        "worldbank": worldbank,
        "delivery": pd.DataFrame(deliv_rows),
    }


class TestPipelineIntegrity(unittest.TestCase):
    """Verify zero look-ahead bias, delivery features, cash reconciliation, and as-of replay."""

    def test_zero_lookahead_future_mutation_invariance(self) -> None:
        """Mutating prices, macro, and delivery strictly after cutoff T causes ZERO change at <= T."""
        eq, bm, mc, dlv = _make_synthetic_panel(n_days=280, include_delivery=True)
        df_orig, to_pred, numeric, dummies = build_unified_features(
            eq, bm, mc, delivery_df=dlv, save=False
        )

        self.assertEqual(PRIMARY_TARGET, "beats_nifty_5d")
        self.assertGreaterEqual(len(numeric), 44)
        self.assertIn("beats_nifty_5d", to_pred)
        self.assertIn("target_excess_ret_5d", to_pred)
        for col in (
            "delivery_pct",
            "delivery_zscore_20d",
            "delivery_vol_divergence",
            "market_delivery_breadth",
            "cs_delivery_sector_rank",
        ):
            self.assertIn(col, numeric)

        unique_dates = sorted(df_orig["Date"].unique())
        cutoff = unique_dates[-30]

        eq_mut = eq.copy()
        eq_mut.loc[eq_mut["Date"] > cutoff, ["Open", "High", "Low", "Close"]] *= 3.7
        bm_mut = bm.copy()
        bm_mut.loc[bm_mut["Date"] > cutoff, "nifty_close"] *= 2.5
        mc_mut = mc.copy()
        mc_mut.loc[mc_mut["Date"] > cutoff, ["india_vix", "usdinr", "brent", "us10y"]] *= 1.9
        dlv_mut = dlv.copy()
        dlv_mut.loc[dlv_mut["Date"] > cutoff, "delivery_pct"] = 0.99

        df_mut, _, _, _ = build_unified_features(
            eq_mut, bm_mut, mc_mut, delivery_df=dlv_mut, save=False
        )

        orig_slice = df_orig[df_orig["Date"] <= cutoff][["Date", "Ticker", *numeric, *dummies]].reset_index(drop=True)
        mut_slice = df_mut[df_mut["Date"] <= cutoff][["Date", "Ticker", *numeric, *dummies]].reset_index(drop=True)

        pd.testing.assert_frame_equal(orig_slice, mut_slice, check_exact=False, atol=1e-10)

    def test_delivery_archive_parsers_and_features(self) -> None:
        """Both NSE sec_bhavdata_full CSV and legacy MTO DAT parsers produce accurate delivery_pct."""
        csv_sample = (
            "SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, "
            "CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER\n"
            "RELIANCE, EQ, 10-Dec-2025, 1300, 1305, 1315, 1298, 1310, 1310, 1308, 1000000, 13080, 50000, 550000, 55.00\n"
            "TCS, EQ, 10-Dec-2025, 4100, 4110, 4130, 4090, 4120, 4120, 4115, 500000, 20575, 25000, 310000, 62.00\n"
            "OTHER, SM, 10-Dec-2025, 100, 101, 102, 99, 100, 100, 100, 1000, 1, 10, 900, 90.00\n"
        )
        dt = pd.Timestamp("2025-12-10")
        parsed_csv = parse_nse_bhavdata_csv(csv_sample, dt, {"RELIANCE", "TCS"})
        self.assertEqual(len(parsed_csv), 2)
        rel_pct = float(parsed_csv.loc[parsed_csv["Ticker"] == "RELIANCE.NS", "delivery_pct"].iloc[0])
        self.assertAlmostEqual(rel_pct, 0.55, places=6)

        mto_sample = (
            "10,MTO,10122025\n"
            "20,1,HDFCBANK,EQ,2000000,1240000,62.00\n"
            "20,2,INFY,EQ,1500000,900000,60.00\n"
        )
        parsed_mto = parse_nse_mto_dat(mto_sample, dt, {"HDFCBANK", "INFY"})
        self.assertEqual(len(parsed_mto), 2)
        hdfc_pct = float(parsed_mto.loc[parsed_mto["Ticker"] == "HDFCBANK.NS", "delivery_pct"].iloc[0])
        self.assertAlmostEqual(hdfc_pct, 0.62, places=6)

    def test_chronological_embargo_split_separation(self) -> None:
        """Train, Validation, and Test splits must never overlap and must respect embargo gaps."""
        eq, bm, mc, _ = _make_synthetic_panel(n_days=750)
        df, _, _, _ = build_unified_features(eq, bm, mc, save=False)
        dates = sorted(df.dropna(subset=[PRIMARY_TARGET])["Date"].unique())
        tr_end = dates[len(dates) // 2].strftime("%Y-%m-%d")
        va_start = dates[len(dates) // 2 + 6].strftime("%Y-%m-%d")
        va_end = dates[int(len(dates) * 0.75)].strftime("%Y-%m-%d")
        te_start = dates[int(len(dates) * 0.75) + 6].strftime("%Y-%m-%d")

        tr, va, te, _ = split_chronological(df, tr_end, va_start, va_end, te_start)
        self.assertLess(tr["Date"].max(), va["Date"].min())
        self.assertLess(va["Date"].max(), te["Date"].min())
        self.assertGreaterEqual((va["Date"].min() - tr["Date"].max()).days, 5)
        self.assertGreaterEqual((te["Date"].min() - va["Date"].max()).days, 5)

    def test_cash_leg_paisa_reconciliation_and_ranking_allocation(self) -> None:
        """Verify 6.5% T-bill accrual, top-K ranked slot fill, and <= 0.01 INR reconciliation."""
        dates = pd.bdate_range("2025-01-01", periods=25)
        tickers = [f"STK{i}.NS" for i in range(10)]

        # Case A: Fewer than 3 stocks clear 0.50 -> stays 100% flat in T-bill cash earning exact 6.5% annualized
        rows_flat = []
        for dt in dates:
            for idx, t in enumerate(tickers):
                rows_flat.append(
                    {
                        "Date": dt,
                        "Ticker": t,
                        "Sector": "IT",
                        "Open": 100.0,
                        "High": 100.0,
                        "Low": 100.0,
                        "Close": 100.0,
                        "realized_vol_20d": 0.20,
                        "india_vix_regime_z": 0.0,
                        "nifty_close": 24000.0,
                        "nifty_sma50_ratio": -0.02,
                        "target_ret_5d": 0.0,
                        "target_excess_ret_5d": 0.0,
                        "is_positive_growth_5d": 0.0,
                        "beats_nifty_5d": 0.0,
                        "fwd_min_ret_5d": 0.0,
                        "pred_prob": 0.55 if idx < 2 else 0.42,  # only 2 clear 0.50 -> kill-switch triggers!
                        "rank_score": 1.0 - idx * 0.05,
                    }
                )
        df_flat = pd.DataFrame(rows_flat)
        idle_res = run_exact_capital_simulation(
            df_flat,
            strategy_id="prob_topk_momentum",
            threshold=0.50,
            initial_capital=1_000_000.0,
            cost_bps_per_side=15.0,
            cash_rate_annual=INDIA_RISK_FREE_RATE,
        )
        bm_flat = build_benchmark_equity(df_flat)
        idle_bm_metrics = compute_equity_metrics(
            idle_res["equity_curve"],
            trades_df=idle_res["trades_df"],
            benchmark_equity=bm_flat,
            total_cost_paid_inr=idle_res["metrics"]["total_cost_paid_inr"],
        )
        expected_idle_eq = 1_000_000.0 * ((1.0 + INDIA_RISK_FREE_RATE / TRADING_DAYS_PER_YEAR) ** (len(dates) - 1))
        self.assertEqual(idle_res["metrics"]["total_trades"], 0)
        self.assertEqual(idle_res["metrics"]["win_rate_pct"], 0.0)
        self.assertEqual(idle_res["metrics"]["avg_win_pct"], 0.0)
        self.assertEqual(idle_res["metrics"]["avg_loss_pct"], 0.0)
        self.assertEqual(idle_res["metrics"]["profit_factor"], 0.0)
        self.assertEqual(idle_res["metrics"]["total_cost_paid_inr"], 0.0)
        self.assertGreater(idle_res["metrics"]["cagr_pct"], 0.0)
        self.assertEqual(idle_bm_metrics["gross_cagr_pct"], idle_bm_metrics["cagr_pct"])
        self.assertIsNone(idle_bm_metrics["information_ratio"])
        self.assertAlmostEqual(idle_res["metrics"]["final_equity_inr"], expected_idle_eq, delta=0.01)
        self.assertLessEqual(idle_res["metrics"]["max_reconciliation_err_inr"], 0.01)

        # Case B: Exactly 3 stocks clear 0.50 -> kill-switch passes, ranked allocation fills all 10 slots!
        df_active = df_flat.copy()
        df_active.loc[df_active["Ticker"] == "STK2.NS", "pred_prob"] = 0.52
        active_res = run_exact_capital_simulation(
            df_active,
            strategy_id="prob_topk_momentum",
            threshold=0.50,
            initial_capital=1_000_000.0,
            cost_bps_per_side=15.0,
            cash_rate_annual=INDIA_RISK_FREE_RATE,
            allocation_mode="ranked",
        )
        self.assertTrue((active_res["open_positions_series"].iloc[:-1] == 10).all())
        self.assertAlmostEqual(active_res["metrics"]["avg_open_positions"], 9.6, places=2)
        self.assertGreater(active_res["metrics"]["total_cost_paid_inr"], 0.0)
        self.assertLessEqual(active_res["metrics"]["max_reconciliation_err_inr"], 0.01)

        # Case C: Zero-cash-rate flat equity strictly loses transaction costs & reconciles to paisa
        zero_cash_res = run_exact_capital_simulation(
            df_active,
            strategy_id="prob_topk_momentum",
            threshold=0.50,
            initial_capital=1_000_000.0,
            cost_bps_per_side=15.0,
            cash_rate_annual=0.0,
            allocation_mode="ranked",
        )
        self.assertLess(zero_cash_res["metrics"]["final_equity_inr"], 1_000_000.0)
        self.assertGreater(zero_cash_res["metrics"]["total_cost_paid_inr"], 0.0)
        self.assertLessEqual(zero_cash_res["metrics"]["max_reconciliation_err_inr"], 0.01)

        # Case D: Timing-rule Nifty 50 proxy reconciles to paisa
        timing_res = run_exact_capital_simulation(
            df_active,
            strategy_id="timing_rule_nifty50",
            initial_capital=1_000_000.0,
            cost_bps_per_side=15.0,
            cash_rate_annual=INDIA_RISK_FREE_RATE,
        )
        self.assertLessEqual(timing_res["metrics"]["max_reconciliation_err_inr"], 0.01)

        # Known +10% monotonic curve + explicit empty trades_df & zero-tracking-error IR None check
        eq_s = pd.Series(np.linspace(100.0, 110.0, 253), index=pd.bdate_range("2025-01-01", periods=253))
        m = compute_equity_metrics(eq_s)
        self.assertAlmostEqual(m["total_return_pct"], 10.0, places=2)
        self.assertAlmostEqual(m["max_drawdown_pct"], 0.0, places=2)
        self.assertEqual(m["total_trades"], 0)

        m_empty = compute_equity_metrics(eq_s, trades_df=pd.DataFrame(), benchmark_equity=eq_s)
        self.assertEqual(m_empty["total_trades"], 0)
        self.assertEqual(m_empty["win_rate_pct"], 0.0)
        self.assertEqual(m_empty["total_cost_paid_inr"], 0.0)
        self.assertEqual(m_empty["gross_cagr_pct"], m_empty["cagr_pct"])
        self.assertIsNone(m_empty["information_ratio"])
        self.assertAlmostEqual(m_empty["total_return_pct"], 10.0, places=2)

    def test_new_benchmark_alpha_cost_mc_and_empty_cash_metrics(self) -> None:
        """Verify Information Ratio, Alpha t-stat/p-value, cost decomposition, and Monte Carlo probability."""
        rng = np.random.default_rng(7)
        dates = pd.bdate_range("2025-01-01", periods=253)
        rf_daily = INDIA_RISK_FREE_RATE / float(TRADING_DAYS_PER_YEAR)
        bm_ret = rng.normal(0.0003, 0.01, size=252)
        bm_eq = pd.Series(1_000_000.0 * np.concatenate([[1.0], np.cumprod(1.0 + bm_ret)]), index=dates)

        # Significant positive-alpha strategy vs benchmark
        alpha_ret = rf_daily + 0.0012 + 0.7 * (bm_ret - rf_daily) + rng.normal(0.0, 0.002, size=252)
        strat_eq = pd.Series(1_000_000.0 * np.concatenate([[1.0], np.cumprod(1.0 + alpha_ret)]), index=dates)

        rel_sig = compute_benchmark_relative_metrics(strat_eq, bm_eq)
        expected_ir = round(
            ((float(np.mean(alpha_ret)) - float(np.mean(bm_ret))) * TRADING_DAYS_PER_YEAR)
            / (float(np.std(alpha_ret - bm_ret, ddof=1)) * np.sqrt(TRADING_DAYS_PER_YEAR)),
            3,
        )
        self.assertEqual(rel_sig["information_ratio"], expected_ir)
        self.assertGreater(rel_sig["alpha_ann_pct"], 0.0)
        self.assertGreater(rel_sig["alpha_t_stat"], 2.0)
        self.assertLess(rel_sig["alpha_p_value"], 0.05)
        self.assertTrue(rel_sig["alpha_significant_5pct"])

        # 100%-cash strategy earning exact rf_daily vs varying benchmark -> zero residual variance -> t-stat None
        cash_eq = pd.Series(
            1_000_000.0 * np.concatenate([[1.0], np.cumprod(np.full(252, 1.0 + rf_daily))]),
            index=dates,
        )
        cash_rel = compute_benchmark_relative_metrics(cash_eq, bm_eq)
        self.assertIsNotNone(cash_rel["information_ratio"])
        self.assertEqual(cash_rel["alpha_ann_pct"], 0.0)
        self.assertIsNone(cash_rel["alpha_t_stat"])
        self.assertIsNone(cash_rel["alpha_p_value"])

        # Monte Carlo + Cost Decomposition via run_all_strategies on synthetic OOS panel
        sim_dates = pd.bdate_range("2025-01-01", periods=35)
        tickers = [f"STK{i}.NS" for i in range(12)]
        sim_rows = []
        bm_lvl = 24000.0
        for d_idx, dt in enumerate(sim_dates):
            if d_idx > 0:
                bm_lvl *= 1.0 + float(rng.normal(0.0004, 0.008))
            for t_idx, t in enumerate(tickers):
                px = 500.0 * (1.0 + 0.001 * d_idx + 0.002 * (t_idx % 3))
                sim_rows.append(
                    {
                        "Date": dt,
                        "Ticker": t,
                        "Sector": "IT" if t_idx % 2 == 0 else "Financials",
                        "Open": px,
                        "High": px * 1.01,
                        "Low": px * 0.99,
                        "Close": px,
                        "realized_vol_20d": 0.18 + 0.01 * (t_idx % 4),
                        "india_vix_regime_z": 0.2,
                        "nifty_close": bm_lvl,
                        "nifty_sma50_ratio": 0.01,
                        "target_ret_5d": 0.005,
                        "target_excess_ret_5d": 0.002,
                        "is_positive_growth_5d": 1.0,
                        "beats_nifty_5d": 1.0,
                        "fwd_min_ret_5d": -0.005,
                        "pred_prob": 0.62 if t_idx < 6 else 0.35,
                        "rank_score": 1.0 - t_idx * 0.05,
                    }
                )
        sim_df = pd.DataFrame(sim_rows)
        with mock.patch("src.strategies.MONTE_CARLO_RUNS", 8):
            out = run_all_strategies(sim_df, threshold=0.50, run_monte_carlo=True, save_artifacts=False)
        for sid in ("prob_topk_momentum", "vol_filtered_risk_managed", "relative_strength_long_short"):
            ex_m = out["strategies"][sid]["exact_metrics"]
            mc_m = out["strategies"][sid]["monte_carlo"]
            self.assertIn("information_ratio", ex_m)
            self.assertIn("alpha_ann_pct", ex_m)
            self.assertIn("alpha_t_stat", ex_m)
            self.assertIn("alpha_p_value", ex_m)
            self.assertIsNotNone(ex_m["gross_cagr_pct"])
            self.assertGreater(ex_m["total_cost_paid_inr"], 0.0)
            self.assertGreaterEqual(ex_m["gross_cagr_pct"], ex_m["cagr_pct"])
            self.assertIn("information_ratio_median", mc_m)
            self.assertIn("alpha_t_stat_median", mc_m)
            self.assertIn("alpha_p_value_median", mc_m)
            self.assertIn("gross_cagr_median_pct", mc_m)
            self.assertIn("total_cost_paid_median_inr", mc_m)
            self.assertGreaterEqual(mc_m["benchmark_beating_prob"], 0.0)
            self.assertLessEqual(mc_m["benchmark_beating_prob"], 1.0)
        self.assertIsNone(out["benchmark"]["metrics"]["information_ratio"])
        self.assertEqual(out["benchmark"]["metrics"]["total_cost_paid_inr"], 0.0)

        # Standalone zero-trade 100%-cash Monte Carlo check -> undefined IR returns None
        flat_mc_df = sim_df.copy()
        flat_mc_df["pred_prob"] = 0.20
        flat_mc_df["nifty_close"] = 24000.0
        mc_flat = run_monte_carlo_slot_selection(flat_mc_df, "prob_topk_momentum", threshold=0.50, n_runs=4)
        self.assertIsNone(mc_flat["information_ratio_median"])
        self.assertEqual(mc_flat["total_cost_paid_median_inr"], 0.0)
        self.assertEqual(mc_flat["gross_cagr_median_pct"], mc_flat["cagr_median_pct"])

    def test_as_of_replay_mode_integrity_3_dates(self) -> None:
        """As-of replay across 3 historical dates must match full-run features & predictions identically.

        Contract: Runs on a reduced 15-ticker multi-sector fixture with a single offline pipeline
        execution plus `predict_as_of` inference per date. Replay causality and cross-sectional rank
        scoring are scale-invariant, so full-panel equivalence is guaranteed by determinism of the
        offline run. Guarded by a 120s fast-fail timeout.
        """
        timeout_seconds = 120
        prev_handler = None
        if hasattr(signal, "SIGALRM"):
            def _timeout_handler(signum: int, frame: object) -> None:
                raise TimeoutError(f"test_as_of_replay_mode_integrity_3_dates exceeded {timeout_seconds}s")
            prev_handler = signal.signal(signal.SIGALRM, _timeout_handler)
            signal.alarm(timeout_seconds)

        t0 = time.monotonic()
        try:
            fixture = _make_mini_replay_panel(seed=101)
            with tempfile.TemporaryDirectory() as tmp_dir_str:
                tmp_dir = Path(tmp_dir_str)
                raw_eq = tmp_dir / "nse_equities_ohlcv.parquet"
                raw_bm = tmp_dir / "nifty50_benchmark.parquet"
                raw_mc = tmp_dir / "macro_cross_assets.parquet"
                raw_wb = tmp_dir / "worldbank_india_macro.parquet"
                raw_dlv = tmp_dir / "nse_delivery.parquet"
                model_path = tmp_dir / "best_model.joblib"

                fixture["equities"].to_parquet(raw_eq, index=False)
                fixture["benchmark"].to_parquet(raw_bm, index=False)
                fixture["macro"].to_parquet(raw_mc, index=False)
                fixture["worldbank"].to_parquet(raw_wb, index=False)
                fixture["delivery"].to_parquet(raw_dlv, index=False)

                with mock.patch.multiple(
                    data_download,
                    RAW_EQUITIES_PATH=raw_eq,
                    RAW_BENCHMARK_PATH=raw_bm,
                    RAW_MACRO_PATH=raw_mc,
                    RAW_WORLDBANK_PATH=raw_wb,
                    RAW_DELIVERY_PATH=raw_dlv,
                ):
                    full_res = run_pipeline(
                        mode="offline",
                        skip_tuning=True,
                        as_of_date=None,
                        run_monte_carlo=False,
                        save_outputs=False,
                        model_artifact_path=model_path,
                    )
                    full_test_preds = full_res["artifacts"]["test_predictions_df"]
                    full_unified = full_res["artifacts"]["unified_features_df"]
                    feature_cols = (
                        full_res["feature_groups"]["NUMERIC"] + full_res["feature_groups"]["DUMMIES"]
                    )

                    # Verify Walk-Forward decay folds & Chosen-Model-Only Excess-Hit Breakdown
                    wf_folds = full_res["modeling"]["walk_forward"]["folds"]
                    self.assertGreaterEqual(len(wf_folds), 1)
                    self.assertIn("val_auc", wf_folds[0])
                    self.assertIn("val_auc_delta_from_fold1", wf_folds[0])
                    self.assertIn("val_to_test_gap", wf_folds[0])

                    best_model_name = full_res["modeling"]["best_model_name"]
                    breakdown = full_res["modeling"]["chosen_model_precision_breakdown"]
                    self.assertEqual(breakdown["model_name"], best_model_name)
                    for key in (
                        "raw_up_precision_at_top10_pct",
                        "raw_up_signal_precision_pct",
                        "excess_hit_rate_at_top10_pct",
                        "excess_hit_rate_signal_pct",
                    ):
                        self.assertIn(key, breakdown)
                    for m_entry in full_res["modeling"]["models"]:
                        if m_entry["name"] == best_model_name:
                            self.assertIn("excess_hit_rate_at_top10_pct", m_entry["test"])
                            self.assertIn("raw_up_precision_at_top10_pct", m_entry["test"])
                        else:
                            self.assertNotIn("excess_hit_rate_at_top10_pct", m_entry["test"])

                    # Pick 3 distinct historical test dates (early, mid, late inside OOS window)
                    test_dates = sorted(pd.to_datetime(full_test_preds["Date"]).unique())
                    self.assertGreaterEqual(len(test_dates), 6)
                    sample_indices = [len(test_dates) // 6, len(test_dates) // 2, (5 * len(test_dates)) // 6]
                    sample_dates = [pd.Timestamp(test_dates[idx]).strftime("%Y-%m-%d") for idx in sample_indices]

                    for dt_str in sample_dates:
                        dt_ts = pd.Timestamp(dt_str)
                        replay_res = predict_as_of(
                            as_of_date=dt_str,
                            mode="offline",
                            model_artifact_path=model_path,
                            save_outputs=False,
                        )
                        rep_unified = replay_res["unified_features_df"]
                        rep_latest = replay_res["latest_signals_df"]

                        self.assertEqual(pd.Timestamp(rep_unified["Date"].max()), dt_ts)
                        self.assertEqual(pd.Timestamp(rep_latest["Date"].max()), dt_ts)

                        # Assert all feature values match identically on Date == dt_str
                        full_feat_slice = (
                            full_unified[full_unified["Date"] == dt_ts]
                            .sort_values("Ticker")[["Ticker", *feature_cols]]
                            .reset_index(drop=True)
                        )
                        rep_feat_slice = (
                            rep_unified[rep_unified["Date"] == dt_ts]
                            .sort_values("Ticker")[["Ticker", *feature_cols]]
                            .reset_index(drop=True)
                        )
                        pd.testing.assert_frame_equal(full_feat_slice, rep_feat_slice, check_exact=False, atol=1e-10)

                        # Assert predicted probability, magnitude, and rank_score match identically on Date == dt_str
                        full_pred_slice = (
                            full_test_preds[full_test_preds["Date"] == dt_ts]
                            .sort_values("Ticker")[["Ticker", "pred_prob", "pred_excess_ret", "rank_score"]]
                            .reset_index(drop=True)
                        )
                        rep_pred_slice = (
                            rep_latest.sort_values("Ticker")[["Ticker", "pred_prob", "pred_excess_ret", "rank_score"]]
                            .reset_index(drop=True)
                        )
                        pd.testing.assert_frame_equal(full_pred_slice, rep_pred_slice, check_exact=False, atol=1e-10)
        finally:
            if hasattr(signal, "SIGALRM"):
                signal.alarm(0)
                if prev_handler is not None:
                    signal.signal(signal.SIGALRM, prev_handler)

        elapsed = time.monotonic() - t0
        self.assertLess(elapsed, timeout_seconds)

    def test_select_active_model_features_excludes_unavailable_delivery(self) -> None:
        """All 5 delivery features + has_delivery_data are excluded when blocked (0% coverage) and kept when valid."""
        eq_no, bm_no, mc_no, dlv_empty = _make_synthetic_panel(n_days=260, include_delivery=False)
        df_no, _, num_cols, dum_cols = build_unified_features(
            eq_no, bm_no, mc_no, delivery_df=dlv_empty, save=False
        )
        act_num, act_dum, excluded = select_active_model_features(
            df_no, num_cols, dum_cols, min_delivery_coverage_pct=5.0
        )
        excluded_names = {item["feature"] for item in excluded}
        for col in (*DELIVERY_NUMERIC_FEATURES, *DELIVERY_DUMMY_FEATURES):
            self.assertIn(col, excluded_names)
            self.assertNotIn(col, act_num)
            self.assertNotIn(col, act_dum)

        eq_ok, bm_ok, mc_ok, dlv_ok = _make_synthetic_panel(n_days=260, include_delivery=True)
        eq_ok["Sector"] = "Energy"
        df_ok, _, num_cols_ok, dum_cols_ok = build_unified_features(
            eq_ok, bm_ok, mc_ok, delivery_df=dlv_ok, save=False
        )
        act_num_ok, act_dum_ok, excluded_ok = select_active_model_features(
            df_ok, num_cols_ok, dum_cols_ok, min_delivery_coverage_pct=5.0
        )
        excluded_ok_names = {item["feature"] for item in excluded_ok}
        for col in DELIVERY_NUMERIC_FEATURES:
            self.assertIn(col, act_num_ok)
            self.assertNotIn(col, excluded_ok_names)
        for col in DELIVERY_DUMMY_FEATURES:
            self.assertIn(col, act_dum_ok)
            self.assertNotIn(col, excluded_ok_names)

    def test_turnover_hysteresis_and_retain_held_reduce_cost(self) -> None:
        """Retaining continuing positions and adding rank hysteresis strictly reduce cost & churn vs legacy forced-churn."""
        dates = pd.bdate_range("2025-01-01", periods=40)
        tickers = [f"STK{i:02d}.NS" for i in range(25)]
        rows = []
        for d_idx, dt in enumerate(dates):
            for t_idx, t in enumerate(tickers):
                # Mild rank drift so top names swap edges around rank 10
                drift = 0.03 * ((d_idx + t_idx) % 3 - 1) if 8 <= t_idx <= 13 else 0.0
                score = 1.0 - t_idx * 0.025 + drift
                rows.append(
                    {
                        "Date": dt,
                        "Ticker": t,
                        "Sector": "IT" if t_idx % 2 == 0 else "Financials",
                        "Open": 100.0 + d_idx * 0.1,
                        "High": 101.0 + d_idx * 0.1,
                        "Low": 99.0 + d_idx * 0.1,
                        "Close": 100.0 + d_idx * 0.1,
                        "realized_vol_20d": 0.20,
                        "india_vix_regime_z": 0.0,
                        "nifty_close": 24000.0 + d_idx * 10.0,
                        "nifty_sma50_ratio": 0.02,
                        "target_ret_5d": 0.005,
                        "target_excess_ret_5d": 0.001,
                        "is_positive_growth_5d": 1.0,
                        "beats_nifty_5d": 1.0,
                        "fwd_min_ret_5d": -0.005,
                        "pred_prob": 0.58 if t_idx < 12 else 0.44,
                        "rank_score": score,
                    }
                )
        panel = pd.DataFrame(rows)
        bm = build_benchmark_equity(panel)

        legacy = run_exact_capital_simulation(
            panel, "prob_topk_momentum", holding_period_days=5, rank_exit_buffer=0, retain_held=False, benchmark_equity=bm
        )
        retain_b0 = run_exact_capital_simulation(
            panel, "prob_topk_momentum", holding_period_days=5, rank_exit_buffer=0, retain_held=True, benchmark_equity=bm
        )
        retain_b10 = run_exact_capital_simulation(
            panel, "prob_topk_momentum", holding_period_days=5, rank_exit_buffer=10, retain_held=True, benchmark_equity=bm
        )

        self.assertLess(retain_b0["metrics"]["total_cost_paid_inr"], legacy["metrics"]["total_cost_paid_inr"])
        self.assertLess(retain_b10["metrics"]["total_cost_paid_inr"], retain_b0["metrics"]["total_cost_paid_inr"])
        self.assertLess(retain_b10["metrics"]["total_trades"], legacy["metrics"]["total_trades"])
        for res in (legacy, retain_b0, retain_b10):
            self.assertLessEqual(res["metrics"]["max_reconciliation_err_inr"], 0.01)

    def test_holding_period_sweep_and_turnover_ablation(self) -> None:
        """run_turnover_ablation returns legacy baseline plus full holding x buffer grid with cost savings."""
        dates = pd.bdate_range("2025-01-01", periods=45)
        tickers = [f"STK{i:02d}.NS" for i in range(18)]
        rng = np.random.default_rng(19)
        rows = []
        for d_idx, dt in enumerate(dates):
            for t_idx, t in enumerate(tickers):
                px = 200.0 * (1.0 + 0.001 * d_idx)
                rows.append(
                    {
                        "Date": dt,
                        "Ticker": t,
                        "Sector": "Energy",
                        "Open": px,
                        "High": px * 1.01,
                        "Low": px * 0.99,
                        "Close": px,
                        "realized_vol_20d": 0.22,
                        "india_vix_regime_z": 0.1,
                        "nifty_close": 23500.0 + d_idx * 12.0,
                        "nifty_sma50_ratio": 0.01,
                        "target_ret_5d": 0.004,
                        "target_excess_ret_5d": 0.001,
                        "is_positive_growth_5d": 1.0,
                        "beats_nifty_5d": 1.0,
                        "fwd_min_ret_5d": -0.004,
                        "pred_prob": 0.56 if t_idx < 10 else 0.42,
                        "rank_score": float(rng.uniform(0.3, 0.8)),
                    }
                )
        panel = pd.DataFrame(rows)
        ablation = run_turnover_ablation(
            panel,
            strategy_id="prob_topk_momentum",
            holding_periods=[5, 10],
            rank_exit_buffers=[0, 5],
        )
        self.assertEqual(len(ablation["rows"]), 5)  # 1 legacy + 2x2 grid
        self.assertFalse(ablation["rows"][0]["retain_held"])
        self.assertIn("Validation", ablation["selection_warning"])
        for row in ablation["rows"]:
            self.assertLessEqual(row["max_reconciliation_err_inr"], 0.01)
            self.assertIsNotNone(row["net_sharpe"])
        self.assertGreater(ablation["rows"][-1]["cost_saved_vs_legacy_inr"], 0.0)

    def test_nse_index_constituents_csv_and_manual_delivery_loader(self) -> None:
        """Official NIFTY index CSV parser maps sectors cleanly; manual delivery loader ingests dropped files."""
        idx_csv = (
            "Company Name,Industry,Symbol,Series,ISIN Code\n"
            "Reliance Industries Ltd.,Oil Gas & Consumable Fuels,RELIANCE,EQ,INE002A01018\n"
            "Infosys Ltd.,Information Technology,INFY,EQ,INE009A01021\n"
            "HDFC Bank Ltd.,Financial Services,HDFCBANK,EQ,INE040A01034\n"
            "Dummy BE,Textiles,DUMMYBE,BE,INE999A01010\n"
        )
        mapping = parse_nse_index_constituents_csv(idx_csv)
        tickers, sector_map = mapping
        self.assertEqual(sector_map["RELIANCE.NS"], "Energy")
        self.assertEqual(sector_map["INFY.NS"], "IT")
        self.assertEqual(sector_map["HDFCBANK.NS"], "Financials")
        self.assertNotIn("DUMMYBE.NS", tickers)
        self.assertNotIn("DUMMYBE.NS", sector_map)

        with tempfile.TemporaryDirectory() as tmp_str:
            man_dir = Path(tmp_str)
            (man_dir / "sec_bhavdata_full_10122025.csv").write_text(
                "SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, "
                "CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER\n"
                "RELIANCE, EQ, 10-Dec-2025, 1300, 1305, 1315, 1298, 1310, 1310, 1308, 1000000, 13080, 50000, 580000, 58.00\n",
                encoding="utf-8",
            )
            dlv_df = load_manual_delivery_csvs(manual_dir=man_dir)
            self.assertEqual(len(dlv_df), 1)
            self.assertAlmostEqual(float(dlv_df["delivery_pct"].iloc[0]), 0.58, places=6)

    def test_prediction_error_audit_structure_and_calibration(self) -> None:
        """build_prediction_error_audit emits top FP/FN examples, sector error rates, and calibration bins."""
        rng = np.random.default_rng(5)
        n = 60
        df = pd.DataFrame(
            {
                "Date": pd.bdate_range("2025-01-01", periods=n),
                "Ticker": [f"T{i % 6}.NS" for i in range(n)],
                "Sector": ["IT" if i % 2 == 0 else "Financials" for i in range(n)],
                "pred_prob": np.linspace(0.25, 0.78, n),
                "beats_nifty_5d": rng.integers(0, 2, size=n).astype(float),
                "target_ret_5d": rng.normal(0.0, 0.03, size=n),
                "target_excess_ret_5d": rng.normal(0.0, 0.025, size=n),
                "india_vix_regime_z": rng.normal(0.0, 1.0, size=n),
            }
        )
        audit = build_prediction_error_audit(
            df,
            df["pred_prob"].to_numpy(),
            threshold=0.50,
            max_examples=5,
        )
        self.assertIn("false_positives", audit)
        self.assertIn("false_negatives", audit)
        self.assertIn("sector_error_rates", audit)
        self.assertIn("calibration_bins", audit)
        self.assertLessEqual(len(audit["false_positives"]), 5)
        self.assertLessEqual(len(audit["false_negatives"]), 5)
        self.assertGreaterEqual(len(audit["sector_error_rates"]), 2)
        self.assertGreaterEqual(len(audit["calibration_bins"]), 5)


if __name__ == "__main__":
    unittest.main()
