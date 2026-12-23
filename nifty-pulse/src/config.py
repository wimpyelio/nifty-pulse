"""Single source of truth for Nifty Pulse paths, NSE universe, dates, seeds, and parameters."""

from __future__ import annotations

from pathlib import Path

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
DATA_DIR: Path = PROJECT_ROOT / "data"
RAW_DATA_DIR: Path = DATA_DIR / "raw"
PROCESSED_DATA_DIR: Path = DATA_DIR / "processed"
MODELS_DIR: Path = PROJECT_ROOT / "models"
OUTPUTS_DIR: Path = PROJECT_ROOT / "outputs"
PREDICTIONS_DIR: Path = OUTPUTS_DIR / "predictions"
SIMULATIONS_DIR: Path = OUTPUTS_DIR / "simulations"
REPORTS_DIR: Path = OUTPUTS_DIR / "reports"

# Canonical cached artifact paths
RAW_EQUITIES_PATH: Path = RAW_DATA_DIR / "nse_equities_ohlcv.parquet"
RAW_BENCHMARK_PATH: Path = RAW_DATA_DIR / "nifty50_benchmark.parquet"
RAW_MACRO_PATH: Path = RAW_DATA_DIR / "macro_cross_assets.parquet"
RAW_WORLDBANK_PATH: Path = RAW_DATA_DIR / "worldbank_india_macro.parquet"
RAW_DELIVERY_PATH: Path = RAW_DATA_DIR / "nse_delivery.parquet"
RAW_DELIVERY_MANUAL_DIR: Path = RAW_DATA_DIR / "nse_delivery_manual"
UNIFIED_DATASET_PATH: Path = PROCESSED_DATA_DIR / "unified_nse_features.parquet"

# ---------------------------------------------------------------------------
# Reproducibility
# ---------------------------------------------------------------------------
RANDOM_SEED: int = 42

# ---------------------------------------------------------------------------
# NSE Equity Universe (55 liquid NSE stocks: 45 Nifty 50 + 10 liquid Midcaps)
# Each ticker uses Yahoo Finance's '.NS' NSE suffix and is mapped to its sector.
# ---------------------------------------------------------------------------
NIFTY50_SECTOR_MAP: dict[str, str] = {
    # Financials
    "HDFCBANK.NS": "Financials",
    "ICICIBANK.NS": "Financials",
    "SBIN.NS": "Financials",
    "KOTAKBANK.NS": "Financials",
    "AXISBANK.NS": "Financials",
    "BAJFINANCE.NS": "Financials",
    "BAJAJFINSV.NS": "Financials",
    "INDUSINDBK.NS": "Financials",
    "SHRIRAMFIN.NS": "Financials",
    # Information Technology
    "TCS.NS": "IT",
    "INFY.NS": "IT",
    "HCLTECH.NS": "IT",
    "WIPRO.NS": "IT",
    "TECHM.NS": "IT",
    # Energy & Utilities
    "RELIANCE.NS": "Energy",
    "ONGC.NS": "Energy",
    "NTPC.NS": "Energy",
    "POWERGRID.NS": "Energy",
    "COALINDIA.NS": "Energy",
    "BPCL.NS": "Energy",
    # Consumer Staples & Discretionary
    "HINDUNILVR.NS": "Consumer",
    "ITC.NS": "Consumer",
    "NESTLEIND.NS": "Consumer",
    "BRITANNIA.NS": "Consumer",
    "TATACONSUM.NS": "Consumer",
    "TITAN.NS": "Consumer",
    "ASIANPAINT.NS": "Consumer",
    "TRENT.NS": "Consumer",
    # Automobiles
    "MARUTI.NS": "Auto",
    "M&M.NS": "Auto",
    "BAJAJ-AUTO.NS": "Auto",
    "EICHERMOT.NS": "Auto",
    "HEROMOTOCO.NS": "Auto",
    # Pharmaceuticals & Healthcare
    "SUNPHARMA.NS": "Pharma",
    "DRREDDY.NS": "Pharma",
    "CIPLA.NS": "Pharma",
    "DIVISLAB.NS": "Pharma",
    "APOLLOHOSP.NS": "Pharma",
    # Metals, Materials & Infrastructure
    "TATASTEEL.NS": "Metals",
    "HINDALCO.NS": "Metals",
    "JSWSTEEL.NS": "Metals",
    "LT.NS": "Infra",
    "ULTRACEMCO.NS": "Infra",
    "GRASIM.NS": "Infra",
    # Telecom
    "BHARTIARTL.NS": "Telecom",
}

LIQUID_MIDCAP_SECTOR_MAP: dict[str, str] = {
    "PERSISTENT.NS": "IT",
    "COFORGE.NS": "IT",
    "FEDERALBNK.NS": "Financials",
    "IDFCFIRSTB.NS": "Financials",
    "CUMMINSIND.NS": "Infra",
    "BEL.NS": "Infra",
    "PIIND.NS": "Consumer",
    "VOLTAS.NS": "Consumer",
    "LUPIN.NS": "Pharma",
    "AUROPHARMA.NS": "Pharma",
}

UNIVERSE_SECTOR_MAP: dict[str, str] = {
    **NIFTY50_SECTOR_MAP,
    **LIQUID_MIDCAP_SECTOR_MAP,
}
NSE_TICKERS: list[str] = sorted(UNIVERSE_SECTOR_MAP.keys())
ALL_SECTORS: list[str] = sorted(set(UNIVERSE_SECTOR_MAP.values()))

# Expandable free NSE universe tiers (official NIFTY Indices constituent CSVs)
UNIVERSE_TIER_DEFAULT: str = "core55"
UNIVERSE_TIERS: tuple[str, ...] = ("core55", "nifty200", "nifty500")
NSE_INDEX_CSV_URLS: dict[str, str] = {
    "nifty200": "https://www.niftyindices.com/IndexConstituent/ind_nifty200list.csv",
    "nifty500": "https://www.niftyindices.com/IndexConstituent/ind_nifty500list.csv",
}
# Free yfinance intraday limit: 1h bars are capped at 730 calendar days (~500 NSE sessions)
YFINANCE_HOURLY_MAX_DAYS: int = 730
MIN_DELIVERY_COVERAGE_PCT: float = 5.0

# Benchmark & Cross-Asset Macro Tickers (free Yahoo Finance symbols)
BENCHMARK_TICKER: str = "^NSEI"  # Nifty 50 Index
MACRO_TICKERS: dict[str, str] = {
    "india_vix": "^INDIAVIX",   # NSE India VIX volatility gauge
    "usdinr": "INR=X",          # USD/INR exchange rate (IT/exporter driver)
    "brent": "BZ=F",            # Brent crude futures (India macro / OMC driver)
    "us10y": "^TNX",            # US 10Y Treasury yield (FII flow sensitivity)
}

# Non-yfinance free alternative data source: World Bank Open Data API (India)
WORLDBANK_INDICATORS: dict[str, str] = {
    "ind_cpi_yoy": "FP.CPI.TOTL.ZG",   # India CPI annual inflation (%)
    "ind_gdp_yoy": "NY.GDP.MKTP.KD.ZG",  # India real GDP annual growth (%)
}

# ---------------------------------------------------------------------------
# Date Ranges & Strict Chronological Splits (with 5-day Embargo Buffer)
# ---------------------------------------------------------------------------
# 10+ years of NSE daily bars covering multiple volatility and rate regimes.
DATA_START_DATE: str = "2016-01-01"

# Target prediction horizon: 5 trading days (~1 calendar week).
HORIZON_DAYS: int = 5

# Embargo gap of >= HORIZON_DAYS trading days between splits guarantees zero
# target-window overlap between Train -> Validation and Validation -> Test.
TRAIN_END_DATE: str = "2022-12-30"
VAL_START_DATE: str = "2023-01-09"
VAL_END_DATE: str = "2024-06-28"
TEST_START_DATE: str = "2024-07-08"

# Minimum valid trading days required for a ticker to stay in the panel
MIN_HISTORY_DAYS: int = 500

# Incremental update overlap window (days) to verify corporate-action adjustments
INCREMENTAL_OVERLAP_DAYS: int = 10

# ---------------------------------------------------------------------------
# Modeling, Ranking & Walk-Forward Rules
# ---------------------------------------------------------------------------
# Threshold search grid evaluated strictly on the Validation split.
THRESHOLD_GRID: list[float] = [0.48, 0.50, 0.52, 0.54, 0.56, 0.58, 0.60]
TIME_SERIES_CV_SPLITS: int = 4

# Walk-forward retraining settings (semi-annual refit on strictly < refit_date data)
WALK_FORWARD_REFIT_MONTHS: int = 6
WALK_FORWARD_VAL_TRADING_DAYS: int = 252  # ~12 months trailing validation window

# Ranking kill-switch defaults: pick Top-K ranked stocks when at least MIN_BREADTH
# candidates clear PROB_FLOOR; otherwise hold 6.5% T-bill cash.
KILL_SWITCH_PROB_FLOOR: float = 0.50
KILL_SWITCH_MIN_BREADTH: int = 3

# ---------------------------------------------------------------------------
# Strategy & Capital Simulation Constants
# ---------------------------------------------------------------------------
# Initial capital in INR (10 Lakhs = ₹1,000,000)
INITIAL_CAPITAL_INR: float = 1_000_000.0

# Round-trip transaction cost = 2 * 15 bps = 30 bps (0.30%):
# Accounts for NSE delivery STT (0.10%), exchange/SEBI fees, stamp duty,
# and realistic bid-ask slippage on liquid Nifty 50 + Midcap names.
TRANSACTION_COST_BPS_PER_SIDE: float = 15.0

# Strategy 1 (Top-K Momentum) & Strategy 2 (Vol-Filtered Risk Managed)
HOLDING_PERIOD_DAYS: int = 5
HOLDING_PERIOD_GRID: list[int] = [5, 10, 15, 20]
RANK_EXIT_BUFFER_DEFAULT: int = 0
RANK_EXIT_BUFFER_GRID: list[int] = [0, 5, 10, 15]
TOP_K_POSITIONS: int = 10
MAX_CONCURRENT_POSITIONS: int = 10
STOP_LOSS_PCT: float = -0.04  # -4.0% trade-level protective stop-loss
VIX_STRESS_ZSCORE: float = 1.5  # Cut gross exposure to 50% when India VIX z > 1.5
VIX_STRESS_SCALE: float = 0.5

# Strategy 3 (Market-Neutral Long-Short)
LONG_SHORT_TOP_K: int = 8
LONG_SHORT_BOTTOM_K: int = 8

# Risk metrics & T-bill idle cash convention
TRADING_DAYS_PER_YEAR: int = 252
INDIA_RISK_FREE_RATE: float = 0.065  # 6.5% India 91-day T-bill benchmark

# Monte Carlo slot selection draws
MONTE_CARLO_RUNS: int = 200


def ensure_directories() -> None:
    """Create all project runtime directories if they do not exist."""
    for directory in (
        RAW_DATA_DIR,
        RAW_DELIVERY_MANUAL_DIR,
        PROCESSED_DATA_DIR,
        MODELS_DIR,
        PREDICTIONS_DIR,
        SIMULATIONS_DIR,
        REPORTS_DIR,
    ):
        directory.mkdir(parents=True, exist_ok=True)
