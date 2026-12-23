"""Unified dataframe construction, technical + NSE-specific feature engineering, and EDA.

Strict anti-leakage guarantee:
- Every column in `NUMERIC` and `DUMMIES` at date `t` is computed solely from
  information observable on or before date `t`.
- Forward target columns live exclusively in `TO_PREDICT` and `SIM_TARGET_COLS`.
"""

from __future__ import annotations

import calendar
import logging
from typing import Any

import numpy as np
import pandas as pd

from src.config import (
    ALL_SECTORS,
    HORIZON_DAYS,
    MIN_DELIVERY_COVERAGE_PCT,
    NIFTY50_SECTOR_MAP,
    UNIFIED_DATASET_PATH,
    ensure_directories,
)

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Explicit Feature Group Definitions
# ---------------------------------------------------------------------------
TO_PREDICT: list[str] = [
    "target_ret_5d",
    "target_excess_ret_5d",
    "is_positive_growth_5d",
    "beats_nifty_5d",
]

PRIMARY_TARGET: str = "beats_nifty_5d"
MAGNITUDE_TARGET: str = "target_excess_ret_5d"

# Auxiliary forward columns used strictly for capital simulation stop-loss checks,
# NEVER passed as model inputs.
SIM_TARGET_COLS: list[str] = [
    "fwd_min_ret_5d",
    "fwd_close_5d",
    "next_open",
]

META_COLS: list[str] = [
    "Date",
    "Ticker",
    "Sector",
    "Open",
    "High",
    "Low",
    "Close",
    "Volume",
    "nifty_close",
    "nifty_ret_1d",
    "nifty_sma50_ratio",
]

# Feature catalog with descriptions and origin category (used for docs & EDA)
NUMERIC_FEATURE_CATALOG: dict[str, dict[str, str]] = {
    # Multi-horizon backward returns & lags
    "ret_1d": {"group": "Returns & Lags", "desc": "1-day backward close-to-close return"},
    "ret_3d": {"group": "Returns & Lags", "desc": "3-day backward cumulative return"},
    "ret_5d": {"group": "Returns & Lags", "desc": "5-day backward cumulative return"},
    "ret_10d": {"group": "Returns & Lags", "desc": "10-day backward cumulative return"},
    "ret_20d": {"group": "Returns & Lags", "desc": "20-day (~1 month) backward momentum return"},
    "ret_60d": {"group": "Returns & Lags", "desc": "60-day (~1 quarter) backward momentum return"},
    "ret_1d_lag1": {"group": "Returns & Lags", "desc": "Prior trading day 1-day return (t-1)"},
    "ret_1d_lag2": {"group": "Returns & Lags", "desc": "Two-day lagged 1-day return (t-2)"},
    "ret_5d_lag5": {"group": "Returns & Lags", "desc": "Prior week's 5-day return (t-5)"},
    # Technical indicators
    "rsi_14": {"group": "Technical Indicators", "desc": "14-day Wilder Relative Strength Index (0-100)"},
    "macd_line": {"group": "Technical Indicators", "desc": "Normalized MACD line (EMA12 - EMA26) / Close"},
    "macd_hist": {"group": "Technical Indicators", "desc": "Normalized MACD histogram (MACD - Signal9)"},
    "bb_pct_b": {"group": "Technical Indicators", "desc": "20-day Bollinger Band %B position"},
    "bb_bandwidth": {"group": "Technical Indicators", "desc": "20-day Bollinger Band width normalized by SMA20"},
    "atr_14_pct": {"group": "Technical Indicators", "desc": "14-day Average True Range as fraction of Close"},
    "adx_14": {"group": "Technical Indicators", "desc": "14-day Average Directional Index trend strength"},
    "stoch_k_14": {"group": "Technical Indicators", "desc": "14-day Stochastic oscillator %K"},
    "stoch_d_3": {"group": "Technical Indicators", "desc": "3-day smoothed Stochastic oscillator %D"},
    "ema10_ratio": {"group": "Technical Indicators", "desc": "Close / EMA(10) - 1 short-term trend extension"},
    "ema20_ratio": {"group": "Technical Indicators", "desc": "Close / EMA(20) - 1 medium-term trend extension"},
    "ema50_ratio": {"group": "Technical Indicators", "desc": "Close / EMA(50) - 1 intermediate trend slope"},
    "ema200_ratio": {"group": "Technical Indicators", "desc": "Close / EMA(200) - 1 secular bull/bear regime"},
    "obv_mom_10d": {"group": "Technical Indicators", "desc": "10-day normalized On-Balance Volume flow momentum"},
    "realized_vol_20d": {"group": "Technical Indicators", "desc": "20-day annualized realized return volatility"},
    "hl_range_pct": {"group": "Technical Indicators", "desc": "Intraday High-Low range normalized by Close"},
    # Novel engineered NSE & cross-market features
    "rel_strength_nifty_20d": {"group": "Novel NSE Engineered", "desc": "20-day excess return over Nifty 50 benchmark (^NSEI)"},
    "rolling_beta_60d": {"group": "Novel NSE Engineered", "desc": "60-day rolling OLS equity beta against Nifty 50"},
    "idiosyncratic_vol_20d": {"group": "Novel NSE Engineered", "desc": "20-day residual volatility after stripping Nifty 50 market beta"},
    "volume_zscore_20d": {"group": "Novel NSE Engineered", "desc": "20-day rolling log-volume z-score capturing institutional flow"},
    "overnight_gap_5d_mean": {"group": "Novel NSE Engineered", "desc": "5-day mean Open/PrevClose overnight gap (GIFT Nifty handover)"},
    "cs_mom_rank_20d": {"group": "Novel NSE Engineered", "desc": "Daily cross-sectional percentile rank of 20-day return in NSE universe"},
    "cs_vol_rank_20d": {"group": "Novel NSE Engineered", "desc": "Daily cross-sectional percentile rank of 20-day volatility in NSE universe"},
    # NSE Delivery Volume Microstructure features (strictly causal)
    "delivery_pct": {"group": "NSE Delivery Microstructure", "desc": "Daily NSE deliverable-to-traded share volume ratio [0-1]"},
    "delivery_zscore_20d": {"group": "NSE Delivery Microstructure", "desc": "20-day rolling z-score of ticker delivery % (0 when archive unavailable)"},
    "delivery_vol_divergence": {"group": "NSE Delivery Microstructure", "desc": "Delivery z-score minus total volume z-score (institutional accumulation)"},
    "market_delivery_breadth": {"group": "NSE Delivery Microstructure", "desc": "Daily share of NSE universe exhibiting positive 20-day delivery z-score"},
    "cs_delivery_sector_rank": {"group": "NSE Delivery Microstructure", "desc": "Daily cross-sectional delivery % percentile rank within NSE sector"},
    # Macro & Alternative Data features (yfinance cross-assets + World Bank India macro)
    "india_vix_regime_z": {"group": "Macro & Alternative", "desc": "India VIX (^INDIAVIX) 60-day rolling z-score stress indicator"},
    "india_vix_chg_5d": {"group": "Macro & Alternative", "desc": "5-day percentage change in India VIX"},
    "usdinr_ret_10d": {"group": "Macro & Alternative", "desc": "10-day USD/INR currency move (IT/exporter tailwind)"},
    "brent_ret_10d": {"group": "Macro & Alternative", "desc": "10-day Brent crude oil return (India import/margin driver)"},
    "us10y_chg_10d": {"group": "Macro & Alternative", "desc": "10-day change in US 10Y Treasury yield (FII allocation driver)"},
    "ind_cpi_yoy_lag": {"group": "Macro & Alternative", "desc": "Point-in-time lagged India CPI inflation from World Bank API (%)"},
    "ind_gdp_yoy_lag": {"group": "Macro & Alternative", "desc": "Point-in-time lagged India real GDP growth from World Bank API (%)"},
}

NUMERIC: list[str] = list(NUMERIC_FEATURE_CATALOG.keys())

DELIVERY_NUMERIC_FEATURES: list[str] = [
    "delivery_pct",
    "delivery_zscore_20d",
    "delivery_vol_divergence",
    "market_delivery_breadth",
    "cs_delivery_sector_rank",
]
DELIVERY_DUMMY_FEATURES: list[str] = ["has_delivery_data"]


def select_active_model_features(
    unified_df: pd.DataFrame,
    numeric_cols: list[str],
    dummies_cols: list[str],
    exclude_unavailable_delivery: bool = True,
    min_delivery_coverage_pct: float = MIN_DELIVERY_COVERAGE_PCT,
) -> tuple[list[str], list[str], list[dict[str, Any]]]:
    """Filter dead/zero-variance settlement features out of model inputs when NSE archive is blocked.

    Returns `(active_numeric, active_dummies, excluded_features_ledger)` so callers never feed
    neutral 0.0 placeholder columns into tree splits or feature-sampling budgets.
    """
    excluded: list[dict[str, Any]] = []
    drop_set: set[str] = set()

    if exclude_unavailable_delivery:
        if "has_delivery_data" in unified_df.columns and len(unified_df) > 0:
            cov_pct = float(unified_df["has_delivery_data"].mean() * 100.0)
        else:
            cov_pct = 0.0
        if cov_pct < min_delivery_coverage_pct:
            reason = (
                "archive_blocked_403_zero_coverage"
                if cov_pct == 0.0
                else f"delivery_coverage_below_{min_delivery_coverage_pct:.1f}pct"
            )
            for col in (*DELIVERY_NUMERIC_FEATURES, *DELIVERY_DUMMY_FEATURES):
                if col in numeric_cols or col in dummies_cols:
                    drop_set.add(col)
                    excluded.append(
                        {
                            "feature": col,
                            "group": "NUMERIC" if col in numeric_cols else "DUMMIES",
                            "coverage_pct": round(cov_pct, 2),
                            "reason": reason,
                        }
                    )

    # Also guard against any other strictly constant numeric feature (std == 0)
    for col in numeric_cols:
        if col in drop_set or col not in unified_df.columns:
            continue
        series = unified_df[col].dropna()
        if len(series) == 0 or float(series.std()) == 0.0:
            drop_set.add(col)
            excluded.append(
                {
                    "feature": col,
                    "group": "NUMERIC",
                    "coverage_pct": round(float(len(series) / max(len(unified_df), 1) * 100.0), 2),
                    "reason": "zero_variance",
                }
            )

    active_numeric = [c for c in numeric_cols if c not in drop_set]
    active_dummies = [c for c in dummies_cols if c not in drop_set]
    return active_numeric, active_dummies, excluded


def _is_nse_fo_expiry_week(dates: pd.Series) -> pd.Series:
    """Flag the calendar week containing the last Thursday of the month (NSE monthly F&O expiry)."""
    flags = np.zeros(len(dates), dtype=int)
    for i, dt in enumerate(dates):
        last_day = calendar.monthrange(dt.year, dt.month)[1]
        # Walk backward from month end to find the last Thursday (weekday == 3)
        last_thu = last_day - ((pd.Timestamp(dt.year, dt.month, last_day).weekday() - 3) % 7)
        diff = last_thu - dt.day
        if 0 <= diff <= 4:
            flags[i] = 1
    return pd.Series(flags, index=dates.index)


def _compute_ticker_indicators(g: pd.DataFrame) -> pd.DataFrame:
    """Compute strictly backward-looking technical indicators and returns for one NSE ticker."""
    g = g.sort_values("Date").copy()
    close = g["Close"].astype(float)
    high = g["High"].astype(float)
    low = g["Low"].astype(float)
    open_ = g["Open"].astype(float)
    volume = g["Volume"].astype(float)
    prev_close = close.shift(1)

    # Multi-horizon backward returns & lags
    g["ret_1d"] = close / prev_close - 1.0
    g["ret_3d"] = close / close.shift(3) - 1.0
    g["ret_5d"] = close / close.shift(5) - 1.0
    g["ret_10d"] = close / close.shift(10) - 1.0
    g["ret_20d"] = close / close.shift(20) - 1.0
    g["ret_60d"] = close / close.shift(60) - 1.0
    g["ret_1d_lag1"] = g["ret_1d"].shift(1)
    g["ret_1d_lag2"] = g["ret_1d"].shift(2)
    g["ret_5d_lag5"] = g["ret_5d"].shift(5)

    # Wilder RSI(14)
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = (-delta).clip(lower=0.0)
    avg_gain = gain.ewm(alpha=1.0 / 14.0, min_periods=14, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1.0 / 14.0, min_periods=14, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    g["rsi_14"] = 100.0 - (100.0 / (1.0 + rs))
    g["rsi_14"] = g["rsi_14"].fillna(50.0)

    # MACD (12, 26, 9) normalized by Close for cross-stock comparability
    ema12 = close.ewm(span=12, adjust=False).mean()
    ema26 = close.ewm(span=26, adjust=False).mean()
    macd_raw = ema12 - ema26
    macd_sig = macd_raw.ewm(span=9, adjust=False).mean()
    g["macd_line"] = macd_raw / close
    g["macd_hist"] = (macd_raw - macd_sig) / close

    # Bollinger Bands (20, 2)
    sma20 = close.rolling(20, min_periods=20).mean()
    std20 = close.rolling(20, min_periods=20).std()
    upper_bb = sma20 + 2.0 * std20
    lower_bb = sma20 - 2.0 * std20
    bb_span = (upper_bb - lower_bb).replace(0.0, np.nan)
    g["bb_pct_b"] = (close - lower_bb) / bb_span
    g["bb_bandwidth"] = bb_span / sma20.replace(0.0, np.nan)

    # ATR(14) & ADX(14)
    tr = pd.concat(
        [
            high - low,
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    atr14 = tr.ewm(alpha=1.0 / 14.0, min_periods=14, adjust=False).mean()
    g["atr_14_pct"] = atr14 / close

    up_move = high.diff()
    down_move = -low.diff()
    plus_dm = np.where((up_move > down_move) & (up_move > 0), up_move, 0.0)
    minus_dm = np.where((down_move > up_move) & (down_move > 0), down_move, 0.0)
    plus_di = 100.0 * pd.Series(plus_dm, index=g.index).ewm(alpha=1.0 / 14.0, min_periods=14, adjust=False).mean() / atr14.replace(0.0, np.nan)
    minus_di = 100.0 * pd.Series(minus_dm, index=g.index).ewm(alpha=1.0 / 14.0, min_periods=14, adjust=False).mean() / atr14.replace(0.0, np.nan)
    di_sum = (plus_di + minus_di).replace(0.0, np.nan)
    dx = 100.0 * (plus_di - minus_di).abs() / di_sum
    g["adx_14"] = dx.ewm(alpha=1.0 / 14.0, min_periods=14, adjust=False).mean()

    # Stochastic Oscillator (14, 3)
    low14 = low.rolling(14, min_periods=14).min()
    high14 = high.rolling(14, min_periods=14).max()
    g["stoch_k_14"] = 100.0 * (close - low14) / (high14 - low14).replace(0.0, np.nan)
    g["stoch_d_3"] = g["stoch_k_14"].rolling(3, min_periods=3).mean()

    # EMA trend ratios
    for span in (10, 20, 50, 200):
        ema_val = close.ewm(span=span, adjust=False).mean()
        g[f"ema{span}_ratio"] = close / ema_val - 1.0

    # On-Balance Volume 10-day normalized flow
    signed_vol = np.sign(close.diff().fillna(0.0)) * volume
    obv = signed_vol.cumsum()
    vol_scale = volume.rolling(20, min_periods=10).mean().replace(0.0, np.nan) * 10.0
    g["obv_mom_10d"] = (obv - obv.shift(10)) / vol_scale

    # Volatility & Intraday Range
    g["realized_vol_20d"] = g["ret_1d"].rolling(20, min_periods=20).std() * np.sqrt(252.0)
    g["hl_range_pct"] = (high - low) / close

    # Novel Engineered Features (per ticker, strictly backward)
    log_vol = np.log1p(volume)
    log_vol_mean = log_vol.rolling(20, min_periods=20).mean()
    log_vol_std = log_vol.rolling(20, min_periods=20).std().replace(0.0, np.nan)
    g["volume_zscore_20d"] = ((log_vol - log_vol_mean) / log_vol_std).clip(-5.0, 5.0)

    overnight_gap = open_ / prev_close - 1.0
    g["overnight_gap_5d_mean"] = overnight_gap.rolling(5, min_periods=5).mean()

    # Relative strength, rolling beta & idiosyncratic vol against Nifty 50 (strictly backward)
    nifty_ret_1d = g["nifty_ret_1d"]
    g["rel_strength_nifty_20d"] = g["ret_20d"] - g["nifty_ret_20d"]

    cov_60 = g["ret_1d"].rolling(60, min_periods=40).cov(nifty_ret_1d)
    var_60 = nifty_ret_1d.rolling(60, min_periods=40).var().replace(0.0, np.nan)
    g["rolling_beta_60d"] = (cov_60 / var_60).clip(-2.0, 4.0)

    residual_ret = g["ret_1d"] - g["rolling_beta_60d"] * nifty_ret_1d
    g["idiosyncratic_vol_20d"] = residual_ret.rolling(20, min_periods=20).std() * np.sqrt(252.0)

    # Strictly causal NSE delivery % microstructure features
    if "_raw_delivery_pct" in g.columns:
        raw_deliv = pd.to_numeric(g["_raw_delivery_pct"], errors="coerce")
        has_deliv = raw_deliv.notna()
        deliv_mean20 = raw_deliv.rolling(20, min_periods=5).mean()
        deliv_std20 = raw_deliv.rolling(20, min_periods=5).std().replace(0.0, np.nan)
        deliv_z = ((raw_deliv - deliv_mean20) / deliv_std20).clip(-5.0, 5.0)
        g["has_delivery_data"] = has_deliv.astype(int)
        g["delivery_pct"] = raw_deliv.fillna(0.0).clip(0.0, 1.0)
        g["delivery_zscore_20d"] = np.where(has_deliv, deliv_z.fillna(0.0), 0.0)
        g["delivery_vol_divergence"] = np.where(
            has_deliv,
            g["delivery_zscore_20d"] - g["volume_zscore_20d"].fillna(0.0),
            0.0,
        )
    else:
        g["has_delivery_data"] = 0
        g["delivery_pct"] = 0.0
        g["delivery_zscore_20d"] = 0.0
        g["delivery_vol_divergence"] = 0.0

    # -----------------------------------------------------------------------
    # Forward Labels (STRICTLY isolated to TO_PREDICT & SIM_TARGET_COLS)
    # -----------------------------------------------------------------------
    fwd_close = close.shift(-HORIZON_DAYS)
    g["fwd_close_5d"] = fwd_close
    g["next_open"] = open_.shift(-1)
    g["target_ret_5d"] = fwd_close / close - 1.0
    g["target_excess_ret_5d"] = g["target_ret_5d"] - g["nifty_fwd_ret_5d"]
    g["is_positive_growth_5d"] = np.where(
        g["target_ret_5d"].notna(),
        (g["target_ret_5d"] > 0.0).astype(float),
        np.nan,
    )
    g["beats_nifty_5d"] = np.where(
        g["target_excess_ret_5d"].notna(),
        (g["target_excess_ret_5d"] > 0.0).astype(float),
        np.nan,
    )

    # Worst intraday low drawdown during the next HORIZON_DAYS bars (for stop-loss evaluation ONLY)
    future_lows = pd.concat([low.shift(-step) for step in range(1, HORIZON_DAYS + 1)], axis=1)
    g["fwd_min_ret_5d"] = future_lows.min(axis=1) / close - 1.0

    return g


def build_unified_features(
    equities_df: pd.DataFrame,
    benchmark_df: pd.DataFrame,
    macro_df: pd.DataFrame,
    worldbank_df: pd.DataFrame | None = None,
    delivery_df: pd.DataFrame | None = None,
    save: bool = True,
) -> tuple[pd.DataFrame, list[str], list[str], list[str]]:
    """Combine all data sources into ONE unified dataframe and return (df, TO_PREDICT, NUMERIC, DUMMIES)."""
    ensure_directories()

    eq = equities_df.copy()
    eq["Date"] = pd.to_datetime(eq["Date"]).dt.normalize()
    eq = eq.sort_values(["Ticker", "Date"]).reset_index(drop=True)

    # Prepare Nifty 50 benchmark backward features & forward return (for target_excess_ret_5d)
    bm = benchmark_df.copy()
    bm["Date"] = pd.to_datetime(bm["Date"]).dt.normalize()
    bm = bm.sort_values("Date").drop_duplicates("Date").reset_index(drop=True)
    bm["nifty_ret_1d"] = bm["nifty_close"] / bm["nifty_close"].shift(1) - 1.0
    bm["nifty_ret_20d"] = bm["nifty_close"] / bm["nifty_close"].shift(20) - 1.0
    bm["nifty_sma50_ratio"] = bm["nifty_close"] / bm["nifty_close"].rolling(50, min_periods=20).mean() - 1.0
    bm["nifty_fwd_ret_5d"] = bm["nifty_close"].shift(-HORIZON_DAYS) / bm["nifty_close"] - 1.0

    # Prepare Cross-Asset Macro features (aligned via backward-only merge_asof to NSE calendar)
    mc = macro_df.copy()
    mc["Date"] = pd.to_datetime(mc["Date"]).dt.normalize()
    mc = mc.sort_values("Date").drop_duplicates("Date").reset_index(drop=True)

    cal_dates = pd.DataFrame({"Date": sorted(eq["Date"].unique())})
    mc_aligned = pd.merge_asof(cal_dates, mc, on="Date", direction="backward")
    for col in ("india_vix", "usdinr", "brent", "us10y"):
        if col not in mc_aligned.columns:
            mc_aligned[col] = np.nan
        mc_aligned[col] = mc_aligned[col].ffill()

    vix_mean60 = mc_aligned["india_vix"].rolling(60, min_periods=20).mean()
    vix_std60 = mc_aligned["india_vix"].rolling(60, min_periods=20).std().replace(0.0, np.nan)
    mc_aligned["india_vix_regime_z"] = ((mc_aligned["india_vix"] - vix_mean60) / vix_std60).clip(-4.0, 5.0).fillna(0.0)
    mc_aligned["india_vix_chg_5d"] = (mc_aligned["india_vix"] / mc_aligned["india_vix"].shift(5) - 1.0).fillna(0.0)
    mc_aligned["usdinr_ret_10d"] = (mc_aligned["usdinr"] / mc_aligned["usdinr"].shift(10) - 1.0).fillna(0.0)
    mc_aligned["brent_ret_10d"] = (mc_aligned["brent"] / mc_aligned["brent"].shift(10) - 1.0).fillna(0.0)
    mc_aligned["us10y_chg_10d"] = (mc_aligned["us10y"] - mc_aligned["us10y"].shift(10)).fillna(0.0)

    # Merge Benchmark + Cross-Asset Macro onto equities panel
    panel = eq.merge(
        bm[["Date", "nifty_close", "nifty_ret_1d", "nifty_ret_20d", "nifty_sma50_ratio", "nifty_fwd_ret_5d"]],
        on="Date",
        how="left",
    )
    panel = panel.merge(
        mc_aligned[
            [
                "Date",
                "india_vix_regime_z",
                "india_vix_chg_5d",
                "usdinr_ret_10d",
                "brent_ret_10d",
                "us10y_chg_10d",
            ]
        ],
        on="Date",
        how="left",
    )

    # Merge point-in-time lagged World Bank India macro indicators (by Year)
    panel["Year"] = panel["Date"].dt.year.astype("int64")
    if worldbank_df is not None and not worldbank_df.empty and "Year" in worldbank_df.columns:
        wb = worldbank_df.sort_values("Year").copy()
        wb["Year"] = wb["Year"].astype("int64")
        wb["ind_cpi_yoy_lag"] = wb.get("ind_cpi_yoy", pd.Series(dtype=float)).ffill()
        wb["ind_gdp_yoy_lag"] = wb.get("ind_gdp_yoy", pd.Series(dtype=float)).ffill()
        panel = pd.merge_asof(
            panel.sort_values("Year"),
            wb[["Year", "ind_cpi_yoy_lag", "ind_gdp_yoy_lag"]].sort_values("Year"),
            on="Year",
            direction="backward",
        )
        panel["ind_cpi_yoy_lag"] = panel["ind_cpi_yoy_lag"].ffill().fillna(5.5)
        panel["ind_gdp_yoy_lag"] = panel["ind_gdp_yoy_lag"].ffill().fillna(6.8)
    else:
        panel["ind_cpi_yoy_lag"] = 5.5
        panel["ind_gdp_yoy_lag"] = 6.8

    # Merge NSE delivery volume % series by exact (Date, Ticker) when present
    if delivery_df is not None and not delivery_df.empty and "delivery_pct" in delivery_df.columns:
        dlv = delivery_df[["Date", "Ticker", "delivery_pct"]].copy()
        dlv["Date"] = pd.to_datetime(dlv["Date"]).dt.normalize()
        dlv = dlv.drop_duplicates(subset=["Date", "Ticker"], keep="last").rename(
            columns={"delivery_pct": "_raw_delivery_pct"}
        )
        panel = panel.merge(dlv, on=["Date", "Ticker"], how="left")
    else:
        panel["_raw_delivery_pct"] = np.nan

    # Compute per-ticker technical & engineered features (strictly isolated per ticker)
    parts: list[pd.DataFrame] = []
    for _, grp in panel.groupby("Ticker", sort=False):
        parts.append(_compute_ticker_indicators(grp))
    unified = pd.concat(parts, ignore_index=True)

    # Cross-sectional daily ranks & delivery breadth (strictly per Date using causal features)
    unified["cs_mom_rank_20d"] = unified.groupby("Date")["ret_20d"].rank(pct=True)
    unified["cs_vol_rank_20d"] = unified.groupby("Date")["realized_vol_20d"].rank(pct=True)

    # Market-wide delivery breadth: daily share of observed tickers with positive 20d delivery z-score
    unified["_pos_deliv_z"] = np.where(
        unified["has_delivery_data"] == 1,
        (unified["delivery_zscore_20d"] > 0.0).astype(float),
        np.nan,
    )
    unified["market_delivery_breadth"] = (
        unified.groupby("Date")["_pos_deliv_z"].transform("mean").fillna(0.0)
    )

    # Intra-sector delivery rank on observed tickers (0.0 when delivery archive absent on Date)
    sec_rank = unified.groupby(["Date", "Sector"])["_raw_delivery_pct"].rank(pct=True)
    unified["cs_delivery_sector_rank"] = np.where(
        unified["has_delivery_data"] == 1,
        sec_rank.fillna(0.5),
        0.0,
    )

    # Calendar & NSE-specific DUMMIES
    unified["is_month_end"] = unified["Date"].dt.is_month_end.astype(int)
    unified["is_fo_expiry_week"] = _is_nse_fo_expiry_week(unified["Date"]).astype(int)
    unified["is_nifty50"] = unified["Ticker"].isin(NIFTY50_SECTOR_MAP).astype(int)

    dow_dummies = pd.get_dummies(unified["Date"].dt.day_of_week, prefix="dow", dtype=int)
    for d in range(5):
        col = f"dow_{d}"
        if col not in dow_dummies.columns:
            dow_dummies[col] = 0
    dow_dummies = dow_dummies[[f"dow_{d}" for d in range(5)]]

    month_dummies = pd.get_dummies(unified["Date"].dt.month, prefix="month", dtype=int)
    for m in range(1, 13):
        col = f"month_{m}"
        if col not in month_dummies.columns:
            month_dummies[col] = 0
    month_dummies = month_dummies[[f"month_{m}" for m in range(1, 13)]]

    sector_dummies = pd.get_dummies(unified["Sector"], prefix="sector", dtype=int)
    all_sector_cols = sorted(
        {f"sector_{s}" for s in ALL_SECTORS} | set(sector_dummies.columns.tolist())
    )
    for col in all_sector_cols:
        if col not in sector_dummies.columns:
            sector_dummies[col] = 0
    sector_dummies = sector_dummies[all_sector_cols]

    unified = pd.concat([unified, dow_dummies, month_dummies, sector_dummies], axis=1)

    dummies_cols: list[str] = (
        ["is_month_end", "is_fo_expiry_week", "is_nifty50", "has_delivery_data"]
        + dow_dummies.columns.tolist()
        + month_dummies.columns.tolist()
        + all_sector_cols
    )

    # Drop warmup rows where backward numeric indicators are still NaN
    # (keep the latest unlabeled HORIZON_DAYS rows so live signals can be scored!)
    unified = unified.replace([np.inf, -np.inf], np.nan)
    unified = unified.dropna(subset=NUMERIC).sort_values(["Date", "Ticker"]).reset_index(drop=True)

    # Clean up helper columns not needed in final schema
    drop_helpers = [
        c
        for c in ("nifty_ret_20d", "nifty_fwd_ret_5d", "Year", "_raw_delivery_pct", "_pos_deliv_z")
        if c in unified.columns
    ]
    if drop_helpers:
        unified = unified.drop(columns=drop_helpers)

    if save:
        unified.to_parquet(UNIFIED_DATASET_PATH, index=False)
        logger.info(
            "Saved unified feature dataset: %d rows, %d NUMERIC, %d DUMMIES, %d TO_PREDICT",
            len(unified),
            len(NUMERIC),
            len(dummies_cols),
            len(TO_PREDICT),
        )

    return unified, TO_PREDICT, NUMERIC, dummies_cols


def run_eda(
    unified_df: pd.DataFrame,
    numeric_cols: list[str],
    dummies_cols: list[str],
    target_col: str = PRIMARY_TARGET,
) -> dict[str, Any]:
    """Compute structured Exploratory Data Analysis summary (target balance, missingness, correlations)."""
    labeled = unified_df.dropna(subset=[target_col, "target_ret_5d", "target_excess_ret_5d"]).copy()

    # Target distribution
    pos_rate = float(labeled[target_col].mean())
    raw_up_rate = float(labeled["is_positive_growth_5d"].mean())
    beats_nifty_rate = float(labeled["beats_nifty_5d"].mean())
    ret_stats = labeled["target_ret_5d"].describe(percentiles=[0.05, 0.25, 0.5, 0.75, 0.95])
    ex_stats = labeled["target_excess_ret_5d"].describe(percentiles=[0.05, 0.25, 0.5, 0.75, 0.95])

    # Feature-to-target correlations on labeled rows
    correlations: list[dict[str, Any]] = []
    for col in numeric_cols:
        s = labeled[col]
        corr_bin = float(s.corr(labeled[target_col])) if s.std() > 0 else 0.0
        corr_ret = float(s.corr(labeled[MAGNITUDE_TARGET])) if s.std() > 0 else 0.0
        meta = NUMERIC_FEATURE_CATALOG.get(col, {"group": "Other", "desc": col})
        correlations.append(
            {
                "feature": col,
                "group": meta["group"],
                "description": meta["desc"],
                "corr_target_binary": round(corr_bin, 5),
                "corr_target_return": round(corr_ret, 5),
                "mean": round(float(s.mean()), 5),
                "std": round(float(s.std()), 5),
                "missing_pct": round(float(unified_df[col].isna().mean() * 100.0), 3),
            }
        )
    correlations.sort(key=lambda x: abs(x["corr_target_return"]), reverse=True)

    # Delivery coverage summary
    deliv_rows = int(unified_df["has_delivery_data"].sum()) if "has_delivery_data" in unified_df.columns else 0
    deliv_days = (
        int(unified_df.loc[unified_df["has_delivery_data"] == 1, "Date"].nunique())
        if deliv_rows > 0
        else 0
    )

    # Sector coverage summary
    sector_counts = (
        labeled.groupby("Sector")
        .agg(
            tickers=("Ticker", "nunique"),
            rows=("Date", "count"),
            positive_rate=(target_col, "mean"),
            mean_5d_ret=("target_ret_5d", "mean"),
            mean_5d_excess=("target_excess_ret_5d", "mean"),
        )
        .reset_index()
    )
    sector_summary = [
        {
            "sector": str(row["Sector"]),
            "tickers": int(row["tickers"]),
            "rows": int(row["rows"]),
            "positive_rate_pct": round(float(row["positive_rate"]) * 100.0, 2),
            "mean_5d_ret_pct": round(float(row["mean_5d_ret"]) * 100.0, 3),
            "mean_5d_excess_pct": round(float(row["mean_5d_excess"]) * 100.0, 3),
        }
        for _, row in sector_counts.iterrows()
    ]

    active_numeric, active_dummies, excluded_features = select_active_model_features(
        unified_df, numeric_cols, dummies_cols, exclude_unavailable_delivery=True
    )

    # Histogram summaries for target distribution plotting (no fabricated data)
    ret_vals = labeled["target_ret_5d"].clip(-0.15, 0.15).to_numpy(dtype=float) * 100.0
    ex_vals = labeled["target_excess_ret_5d"].clip(-0.15, 0.15).to_numpy(dtype=float) * 100.0
    ret_counts, ret_edges = np.histogram(ret_vals, bins=24, range=(-15.0, 15.0))
    ex_counts, ex_edges = np.histogram(ex_vals, bins=24, range=(-15.0, 15.0))

    # Top-12 active numeric feature-to-feature correlation matrix
    top_corr_cols = [
        c["feature"]
        for c in correlations
        if c["feature"] in active_numeric
    ][:12]
    if len(top_corr_cols) >= 2:
        corr_df = labeled[top_corr_cols].corr().fillna(0.0).round(3)
        corr_matrix = {
            "features": top_corr_cols,
            "values": corr_df.to_numpy(dtype=float).tolist(),
        }
    else:
        corr_matrix = {"features": [], "values": []}

    return {
        "primary_target": target_col,
        "magnitude_target": MAGNITUDE_TARGET,
        "total_rows": int(len(unified_df)),
        "labeled_rows": int(len(labeled)),
        "unlabeled_live_rows": int(len(unified_df) - len(labeled)),
        "unique_tickers": int(unified_df["Ticker"].nunique()),
        "date_start": unified_df["Date"].min().strftime("%Y-%m-%d"),
        "date_end": unified_df["Date"].max().strftime("%Y-%m-%d"),
        "feature_counts": {
            "NUMERIC": len(numeric_cols),
            "DUMMIES": len(dummies_cols),
            "TO_PREDICT": len(TO_PREDICT),
            "TOTAL_MODEL_FEATURES": len(numeric_cols) + len(dummies_cols),
            "ACTIVE_NUMERIC": len(active_numeric),
            "ACTIVE_DUMMIES": len(active_dummies),
            "ACTIVE_MODEL_FEATURES": len(active_numeric) + len(active_dummies),
            "EXCLUDED_FEATURES": len(excluded_features),
        },
        "excluded_features": excluded_features,
        "delivery_coverage": {
            "observed_rows": deliv_rows,
            "observed_trading_days": deliv_days,
            "coverage_pct": round(float(deliv_rows / max(len(unified_df), 1) * 100.0), 2),
            "status": (
                "live_partial_or_full"
                if deliv_rows > 0
                else "archive_blocked_403_excluded_from_model"
            ),
        },
        "target_distribution": {
            "primary_target_positive_pct": round(pos_rate * 100.0, 2),
            "positive_growth_5d_pct": round(raw_up_rate * 100.0, 2),
            "beats_nifty_5d_pct": round(beats_nifty_rate * 100.0, 2),
            "target_ret_5d_mean_pct": round(float(ret_stats["mean"]) * 100.0, 3),
            "target_ret_5d_median_pct": round(float(ret_stats["50%"]) * 100.0, 3),
            "target_ret_5d_std_pct": round(float(ret_stats["std"]) * 100.0, 3),
            "target_ret_5d_p05_pct": round(float(ret_stats["5%"]) * 100.0, 3),
            "target_ret_5d_p95_pct": round(float(ret_stats["95%"]) * 100.0, 3),
            "target_excess_ret_5d_mean_pct": round(float(ex_stats["mean"]) * 100.0, 3),
            "target_excess_ret_5d_median_pct": round(float(ex_stats["50%"]) * 100.0, 3),
            "target_excess_ret_5d_std_pct": round(float(ex_stats["std"]) * 100.0, 3),
        },
        "target_histograms": {
            "target_ret_5d": {
                "bin_edges_pct": [round(float(x), 2) for x in ret_edges.tolist()],
                "counts": [int(c) for c in ret_counts.tolist()],
            },
            "target_excess_ret_5d": {
                "bin_edges_pct": [round(float(x), 2) for x in ex_edges.tolist()],
                "counts": [int(c) for c in ex_counts.tolist()],
            },
        },
        "correlation_matrix": corr_matrix,
        "feature_correlations": correlations,
        "sector_summary": sector_summary,
    }
