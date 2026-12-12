"""Unit and anti-leakage integrity tests for the Nifty Pulse pipeline."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from src.features import NUMERIC, TO_PREDICT, build_unified_features
from src.metrics import compute_equity_metrics
from src.models import split_chronological
from src.strategies import run_exact_capital_simulation


def _make_synthetic_panel(n_days: int = 320, seed: int = 42) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Generate deterministic multi-ticker OHLCV, benchmark, and macro frames for unit tests."""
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
    for ticker, sector in [("RELIANCE.NS", "Energy"), ("TCS.NS", "IT"), ("HDFCBANK.NS", "Financials")]:
        rets = 0.6 * bm_rets + rng.normal(0.0003, 0.014, size=n_days)
        close = 1000.0 * np.cumprod(1.0 + rets)
        open_ = close * (1.0 + rng.normal(0.0, 0.003, size=n_days))
        high = np.maximum(open_, close) * (1.0 + rng.uniform(0.002, 0.012, size=n_days))
        low = np.minimum(open_, close) * (1.0 - rng.uniform(0.002, 0.012, size=n_days))
        vol = rng.integers(500_000, 5_000_000, size=n_days).astype(float)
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
    return pd.DataFrame(eq_rows), benchmark, macro


class TestPipelineIntegrity(unittest.TestCase):
    """Verify zero look-ahead bias, strict embargo splits, and exact capital accounting."""

    def test_zero_lookahead_future_mutation_invariance(self) -> None:
        """Mutating all prices strictly after cutoff date T must cause ZERO change in features at <= T."""
        eq, bm, mc = _make_synthetic_panel(n_days=280)
        df_orig, to_pred, numeric, dummies = build_unified_features(eq, bm, mc, save=False)

        self.assertGreaterEqual(len(numeric) + len(dummies), 20)
        self.assertIn("is_positive_growth_5d", to_pred)

        # Pick a cutoff date well after 200-day EMA warmup
        unique_dates = sorted(df_orig["Date"].unique())
        cutoff = unique_dates[-30]

        # Perturb all future equity, benchmark, and macro values strictly AFTER cutoff
        eq_mut = eq.copy()
        eq_mut.loc[eq_mut["Date"] > cutoff, ["Open", "High", "Low", "Close"]] *= 3.7
        bm_mut = bm.copy()
        bm_mut.loc[bm_mut["Date"] > cutoff, "nifty_close"] *= 2.5
        mc_mut = mc.copy()
        mc_mut.loc[mc_mut["Date"] > cutoff, ["india_vix", "usdinr", "brent", "us10y"]] *= 1.9

        df_mut, _, _, _ = build_unified_features(eq_mut, bm_mut, mc_mut, save=False)

        orig_slice = df_orig[df_orig["Date"] <= cutoff][["Date", "Ticker", *numeric, *dummies]].reset_index(drop=True)
        mut_slice = df_mut[df_mut["Date"] <= cutoff][["Date", "Ticker", *numeric, *dummies]].reset_index(drop=True)

        pd.testing.assert_frame_equal(orig_slice, mut_slice, check_exact=False, atol=1e-10)

    def test_chronological_embargo_split_separation(self) -> None:
        """Train, Validation, and Test splits must never overlap and must respect embargo gaps."""
        eq, bm, mc = _make_synthetic_panel(n_days=750)
        df, _, _, _ = build_unified_features(eq, bm, mc, save=False)
        dates = sorted(df.dropna(subset=["is_positive_growth_5d"])["Date"].unique())
        tr_end = dates[len(dates) // 2].strftime("%Y-%m-%d")
        va_start = dates[len(dates) // 2 + 6].strftime("%Y-%m-%d")
        va_end = dates[int(len(dates) * 0.75)].strftime("%Y-%m-%d")
        te_start = dates[int(len(dates) * 0.75) + 6].strftime("%Y-%m-%d")

        tr, va, te, _ = split_chronological(df, tr_end, va_start, va_end, te_start)
        self.assertLess(tr["Date"].max(), va["Date"].min())
        self.assertLess(va["Date"].max(), te["Date"].min())
        self.assertGreaterEqual((va["Date"].min() - tr["Date"].max()).days, 5)
        self.assertGreaterEqual((te["Date"].min() - va["Date"].max()).days, 5)

    def test_exact_capital_accounting_and_metrics(self) -> None:
        """Exact capital simulator must conserve capital accurately under zero-return / known-return cases."""
        dates = pd.bdate_range("2025-01-01", periods=15)
        # Flat price = 100.0 with 15 bps/side transaction cost should lose exactly ~30 bps per deployed round-trip
        rows = []
        for dt in dates:
            rows.append(
                {
                    "Date": dt,
                    "Ticker": "TCS.NS",
                    "Sector": "IT",
                    "Open": 100.0,
                    "High": 100.0,
                    "Low": 100.0,
                    "Close": 100.0,
                    "realized_vol_20d": 0.20,
                    "india_vix_regime_z": 0.0,
                    "nifty_close": 24000.0,
                    "nifty_sma50_ratio": 0.02,
                    "target_ret_5d": 0.0,
                    "target_excess_ret_5d": 0.0,
                    "is_positive_growth_5d": 0.0,
                    "fwd_min_ret_5d": 0.0,
                    "pred_prob": 0.70,
                }
            )
        test_df = pd.DataFrame(rows)
        res = run_exact_capital_simulation(
            test_df,
            strategy_id="prob_topk_momentum",
            threshold=0.55,
            initial_capital=1_000_000.0,
            cost_bps_per_side=15.0,
        )
        # Equity must strictly decrease by transaction costs on flat prices, never gain phantom money
        self.assertLess(res["metrics"]["final_equity_inr"], 1_000_000.0)
        self.assertGreater(res["metrics"]["final_equity_inr"], 985_000.0)

        # Verify metric math on known +10% monotonic curve
        eq_s = pd.Series(np.linspace(100.0, 110.0, 253), index=pd.bdate_range("2025-01-01", periods=253))
        m = compute_equity_metrics(eq_s)
        self.assertAlmostEqual(m["total_return_pct"], 10.0, places=2)
        self.assertAlmostEqual(m["max_drawdown_pct"], 0.0, places=2)


if __name__ == "__main__":
    unittest.main()
