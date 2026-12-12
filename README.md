```markdown
<div align="center">

<img src="outputs/reports/figures/nifty_pulse_hero.jpg" alt="Nifty Pulse — NSE Quantitative Trading Research System Banner" width="100%" />

<br />
<br />

# NIFTY PULSE
### End-to-End Predictive Trading Research System for NSE Indian Equities

[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-0D1422?style=for-the-badge&logo=python&logoColor=38BDF8)](requirements.txt)
[![Market: NSE India](https://img.shields.io/badge/Market-NSE%20India%20(55%20Tickers)-0D1422?style=for-the-badge&logo=googleanalytics&logoColor=10B981)](src/config.py)
[![ML Stack](https://img.shields.io/badge/Models-RandomForest%20%7C%20XGBoost%20%7C%20HistGBDT-0D1422?style=for-the-badge&logo=scikitlearn&logoColor=F59E0B)](src/models.py)
[![Zero Look-Ahead](https://img.shields.io/badge/Leakage%20Tests-3%2F3%20Passing-047857?style=for-the-badge&logo=pytest&logoColor=F1F5F9)](tests/test_pipeline_integrity.py)
[![Zoomcamp Capstone](https://img.shields.io/badge/DataTalksClub-Stock%20Markets%20Zoomcamp-1E293B?style=for-the-badge)](README.md)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-nifty--pulse.netlify.app-00C7B7?style=for-the-badge&logo=netlify)](https://nifty-pulse.netlify.app/)

<br />

**Interactive Jump Navigation**

[![Context](https://img.shields.io/badge/C%20%C2%B7%20Context-0D1422?style=flat-square&labelColor=059669)](#c--context)
[![Actions](https://img.shields.io/badge/A%20%C2%B7%20Actions-0D1422?style=flat-square&labelColor=0284C7)](#a--actions)
[![Results](https://img.shields.io/badge/R%20%C2%B7%20Results-0D1422?style=flat-square&labelColor=D97706)](#r--results)
[![Limitations](https://img.shields.io/badge/L%20%C2%B7%20Limitations-0D1422?style=flat-square&labelColor=E11D48)](#l--limitations)
[![Quick Start](https://img.shields.io/badge/Quick%20Start-1E293B?style=flat-square)](#quick-start)
[![Notebooks](https://img.shields.io/badge/Notebooks%20(01–05)-1E293B?style=flat-square)](#interactive-notebooks)
[![Automation](https://img.shields.io/badge/Cron%20%26%20CI-1E293B?style=flat-square)](#automation--scheduling)

</div>

---

> **Research Disclaimer**  
> Built strictly for educational and quantitative engineering research under the **DataTalksClub Stock Markets Analytics Zoomcamp**.  
> Every simulation, model probability, and signal in this repository is historical research only and does **not** constitute investment advice.

---

## C · Context

Most public quantitative trading repositories replicate S&P 500 or Nasdaq large-cap examples. India's **National Stock Exchange (NSE)** behaves under fundamentally different microstructure and macro transmission channels:

| Structural NSE Reality              | Why US-Centric Pipelines Miss It                              | How Nifty Pulse Captures It                                                                 |
|-------------------------------------|---------------------------------------------------------------|---------------------------------------------------------------------------------------------|
| **FII Capital Flow Sensitivity**    | Foreign institutional flows rotate sharply on US rate shocks and rupee depreciation | Integrates backward-aligned **US 10Y Treasury Yield (`^TNX`)** and **USD/INR (`INR=X`)** shocks |
| **Energy Import Transmission**      | India imports >80% of crude oil; energy spikes compress domestic margins and sentiment | Tracks **Brent Crude (`BZ=F`)** 10-day returns + point-in-time lagged **World Bank India CPI & GDP** |
| **Monthly F&O Expiry Clustering**   | NSE monthly derivative expiry (last Thursday of every month) concentrates short-term volatility | Engineers an explicit `is_fo_expiry_week` calendar indicator and **India VIX (`^INDIAVIX`)** z-score |
| **High Delivery Transaction Friction** | NSE delivery STT (0.10%), exchange/SEBI fees, stamp duty, and slippage cost ~30 bps round-trip | Enforces **15 bps/side (30 bps RT)** friction in exact ₹10,00,000 capital-aware accounting |

**Objective:** Engineer a fully automated, reproducible, zero-look-ahead research pipeline across **55 liquid NSE equities** (45 Nifty 50 + 10 liquid Midcap 150) spanning **10+ years (2016-01-01 to 2026-12-11)** using 100% free data sources.

---

## A · Actions

### 1. Modular End-to-End Architecture

```mermaid
flowchart LR
    A[yfinance NSE 55 + ^NSEI<br/>Macro + World Bank API] -->|Live / Incremental / Offline| B[src/data_download.py<br/>OHLC Split & Div Adj]
    B --> C[src/features.py<br/>138,784 rows · 68 Features]
    C -->|Train ≤ 2022-12-30<br/>5d Embargo| D[src/models.py<br/>TimeSeriesSplit 4-Fold CV]
    D -->|Val 2023–2024<br/>Freeze τ* = 0.58| E[src/strategies.py<br/>3 Strategies · Vectorized + Exact INR 10L]
    E --> F[src/metrics.py & outputs/<br/>CAGR · Sharpe · MaxDD · Regime Attribution]
```

### 2. Data Engineering & Strict Anti-Leakage Controls

- **Two Ingestion Modes** (`src/data_download.py`): Supports full historical `--live` downloads, trailing-window `--live --incremental` refreshes with deduplication, and deterministic `--offline` execution from cached parquet files (excluded from Git).
- **Corporate-Action Normalization:** Adjusts `Open`, `High`, `Low`, and `Close` uniformly via `Adj Close / Close` total-return factors so stock splits and dividends never create artificial return spikes.
- **Unified Feature Panel** (`src/features.py`): Combines all sources into one clean `(Date, Ticker)` dataframe (138,784 rows) explicitly partitioned into `TO_PREDICT` (4), `NUMERIC` (39), and `DUMMIES` (29) — including **7 custom NSE-specific engineered features** (`rel_strength_nifty_20d`, `rolling_beta_60d`, `idiosyncratic_vol_20d`, `volume_zscore_20d`, `overnight_gap_5d_mean`, `cs_mom_rank_20d`, `cs_vol_rank_20d`).
- **Automated Future-Mutation Invariance Test** (`tests/test_pipeline_integrity.py`): Programmatically mutates all equity, benchmark, and macro prices strictly after cutoff date `T` and asserts `0.0` numerical change in every model feature at `≤ T`.

<details>
<summary><strong>Click to expand: Complete 68-Feature Group Architecture & Chronological Embargo Splits</strong></summary>

#### Chronological Splits (`HORIZON_DAYS = 5`, `EMBARGO_DAYS ≥ 5`)

| Split            | Date Window                  | Trading Days | Rows    | Role                                              |
|------------------|------------------------------|--------------|---------|---------------------------------------------------|
| **Train**        | 2016-03-31 → 2022-12-30      | 1,570        | 86,350  | Model fitting & 4-fold `TimeSeriesSplit` grid search |
| *Embargo Gap*    | *5 trading days*             | —            | —       | Eliminates 5-day forward label overlap            |
| **Validation**   | 2023-01-09 → 2024-06-28      | 360          | 19,800  | Model selection & probability threshold (`τ*`) selection |
| *Embargo Gap*    | *5 trading days*             | —            | —       | Eliminates 5-day forward label overlap            |
| **Test (OOS)**   | 2024-07-08 → 2026-12-04      | 597          | 31,809  | Strictly untouched out-of-sample trading simulation |

#### Feature Groups

- **`TO_PREDICT` (4):** `target_ret_5d`, `target_excess_ret_5d`, `is_positive_growth_5d` *(primary binary label)*, `beats_nifty_5d`
- **`NUMERIC` (39):** 9 multi-horizon backward returns & lags · 16 pure-pandas technical indicators (RSI-14, MACD, Bollinger %B/width, ATR-14, ADX-14, Stochastic %K/%D, EMA 10/20/50/200 ratios, OBV momentum, 20d realized vol, intraday range) · 7 novel NSE engineered features · 7 macro & World Bank alternative series
- **`DUMMIES` (29):** `dow_0..4` · `month_1..12` · 9 NSE sector indicators · `is_month_end` · `is_fo_expiry_week` · `is_nifty50`

</details>

### 3. Multi-Model Training & Three Distinct Strategies

- **5 Tuned Models** (`src/models.py`): `DecisionTree`, `RandomForest`, `XGBoost`, `HistGradientBoosting`, and `Ensemble_RF_XGB` (50/50 soft blend), all seeded (`RANDOM_SEED = 42`) and tuned via date-grouped `TimeSeriesSplit`.
- **3 Trading Strategies** (`src/strategies.py`) evaluated in **both Vectorized and Exact Capital-Aware (₹10,00,000)** modes with fixed-slot single-stock concentration caps (`≤ 1/K` per ticker):
  1. **Probability Top-K Momentum:** Equal-slot long portfolio of up to 10 NSE stocks with `P(up 5d) ≥ 0.58`, 5-day holding horizon.
  2. **Vol-Filtered Risk-Managed Long:** Inverse-volatility weighting, `≥ 3` stock breadth confirmation gate, `-4.0%` protective stop-loss, and India VIX stress scaling (`0.5×` gross exposure when `india_vix_regime_z > 1.5`).
  3. **Market-Neutral Long-Short:** Cross-sectional long top-8 (`p ≥ 0.58`) vs short bottom-8 (`p ≤ 0.42`) equal-slot spread.

---

## R · Results

### 1. Out-of-Sample Capital Trajectory & Drawdown Protection

<p align="center">
  <img src="outputs/reports/figures/equity_drawdown_vs_nifty50.png" alt="Out-of-Sample Equity Curves and Underwater Drawdown vs Nifty 50" width="100%" />
</p>

Across the untouched **597-trading-day Test period (2024-07-08 to 2026-12-04)**, Nifty 50 experienced a choppy cycle (**+2.36% CAGR**, **–15.77% Max Drawdown**). Fixed-slot sizing and probability gating cut maximum drawdown by **51% to 82%**:

| Strategy                        | Simulation Mode       | CAGR    | Ann. Vol | Sharpe (Rf=0) | Sortino | Max DD   | Win Rate | Trades | Final Equity (₹) |
|--------------------------------|-----------------------|---------|----------|---------------|---------|----------|----------|--------|------------------|
| **Market-Neutral Long-Short**  | Exact Capital (₹10L)  | **+0.03%** | 2.51%   | **+0.025**    | +0.021  | **–2.89%** | 49.57%  | 115    | ₹10,00,297      |
| Market-Neutral Long-Short      | Vectorized            | +0.30%  | 3.55%    | +0.102        | —       | –4.59%   | 51.43%   | —      | ₹10,07,138      |
| **Probability Top-K Momentum** | Exact Capital (₹10L)  | –0.08%  | 6.47%    | +0.020        | +0.017  | –7.75%   | 48.00%   | 200    | ₹9,96,938       |
| Probability Top-K Momentum     | Vectorized            | +0.24%  | 6.43%    | +0.070        | —       | –7.78%   | 48.29%   | —      | ₹10,05,734      |
| **Vol-Filtered Risk-Managed Long** | Exact Capital (₹10L) | –0.34% | 4.19%   | –0.061        | –0.041  | **–5.03%** | 48.57% | 175    | ₹9,90,733       |
| Vol-Filtered Risk-Managed Long | Vectorized            | –0.14%  | 4.69%    | –0.006        | —       | –6.04%   | 52.73%   | —      | ₹9,96,741       |
| **Nifty 50 Buy & Hold (`^NSEI`)** | Benchmark          | **+2.36%** | 13.38% | **+0.241**    | —       | **–15.77%** | 50.17% | —      | ₹10,56,674      |

### 2. Where the Signal Works vs Fails — Regime Attribution

<p align="center">
  <img src="outputs/reports/figures/regime_alpha_attribution.png" alt="Cumulative Return by NSE Market Regime vs Nifty 50" width="100%" />
</p>

| NSE Market Regime (Test Period)          | Trading Days | Nifty 50   | Top-K Momentum              | Vol-Filtered Risk-Managed          | Market-Neutral L/S              |
|------------------------------------------|--------------|------------|-----------------------------|------------------------------------|---------------------------------|
| **Bull Trend (`Nifty > SMA50`)**         | 290          | **+44.37%** | –4.30%                      | –1.33%                             | –1.69%                          |
| **Pullback / Sideways (`Nifty < SMA50`)**| 193          | **–17.93%** | **+0.50%** *(+18.43% alpha)* | –2.66% *(+15.28% alpha)*          | **+0.82%** *(+18.76% alpha)*    |
| **High-VIX Stress (`VIX z > 1.25`)**     | 113          | **–10.81%** | **+3.78%** *(Sharpe +0.845)* | **+3.27%** *(Sharpe **+1.496**)* | **+0.97%** *(Sharpe +0.571)*    |

### 3. Model Generalization & Macro Feature Dominance

<p align="center">
  <img src="outputs/reports/figures/feature_importance_models.png" alt="Top 10 Model Features and Chronological ROC-AUC Generalization" width="100%" />
</p>

- **Validation Discipline:** `RandomForest` (Val ROC-AUC = 0.5360, `τ* = 0.58`) was selected automatically on Validation without touching Test — even though `XGBoost` achieved slightly higher Test ROC-AUC (0.5393) and Top-10 Precision (51.35%).
- **Gross vs Net Friction Proof:** At 0 bps friction and `τ = 0.53`, the Vol-Filtered strategy delivers **+5.17% CAGR** (Sharpe 0.522, beating Nifty 50's +2.36%), proving that the ML signal holds real gross directional lift that **30 bps weekly NSE delivery friction** absorbs at a 5-day rebalance cadence.

<details>
<summary><strong>Click to expand: Model Comparison Table & Ticker Attribution Highlights</strong></summary>

#### Tuned Model Comparison (Seed = 42)

| Model                    | Family            | CV AUC  | Val AUC  | Test AUC | Val `τ*` | Test Top-10 Prec | Test Brier |
|--------------------------|-------------------|---------|----------|----------|----------|------------------|------------|
| **DecisionTree**         | Lecture Baseline  | 0.4906  | 0.5186   | 0.5210   | 0.50     | 51.06%           | 0.2512     |
| **RandomForest** *(Val Winner)* | Lecture Ensemble | 0.4971 | **0.5360** | 0.5340 | **0.58** | 49.89%           | 0.2496     |
| **XGBoost**              | Stretch GBDT      | 0.4990  | 0.5313   | **0.5393** | 0.60   | **51.35%**       | 0.2494     |
| **HistGradientBoosting** | Histogram GBDT    | 0.4948  | 0.5329   | 0.5245   | 0.62     | 50.49%           | 0.2514     |
| **Ensemble_RF_XGB**      | 50/50 Soft Blend  | 0.4980  | 0.5340   | 0.5389   | 0.60     | 50.35%           | 0.2493     |

#### Top & Bottom NSE Tickers (Top-K Exact Capital)

- **Top Contributors:** `DIVISLAB.NS` (+₹15,241, 100.0% win rate), `PIIND.NS` (+₹14,193, 71.4% win rate), `BPCL.NS` (+₹12,220, 50.0% win rate)
- **Largest Detractors:** `M&M.NS` (–₹17,892, 25.0% win rate), `COFORGE.NS` (–₹12,952, 33.3% win rate), `HDFCBANK.NS` (–₹8,611, 33.3% win rate)

</details>

---

## L · Limitations

Honest quantitative engineering requires stating every structural constraint up front:

1. **Survivorship Bias:** The 55-stock universe uses active Nifty 50 + liquid Midcap 150 constituents with history back to 2016; delisted or removed historical constituents (e.g., Yes Bank, Zee Entertainment) are absent because point-in-time historical NSE constituent lists are not freely available via `yfinance`.
2. **Short-Selling Mechanics in India:** Strategy 3 (Market-Neutral Long-Short) models symmetric short legs at 15 bps/side. Real multi-day equity shorting on NSE requires Stock Futures (F&O lot sizing + margin) or SLBM borrowing fees rather than cash-delivery shorts.
3. **Weekly Turnover vs NSE Delivery Friction:** Rebalancing every 5 trading days incurs ~30 bps round-trip STT + slippage, eroding short-horizon gross alpha. Extending horizons to 15–20 trading days or using partial-turnover bands is the logical next research step.
4. **Bull-Regime Cash Drag:** The validation-frozen probability gate (`τ* = 0.58`) triggered heavily during High-VIX macro stress and sat mostly in cash (avg 1.68 slots / 10) during quiet low-volatility bull rallies (+44.37% benchmark move).
5. **Gap Slippage on Stop-Loss:** Strategy 2 evaluates `-4.0%` stop-loss triggers using daily OHLC low paths; real overnight gap-downs can fill below `-4.0%`.

---

## Quick Start

Reproduce the full pipeline and unit tests in under 15 minutes:

```bash
# 1. Clone and create virtual environment
git clone https://github.com/wimpyelio/nifty-pulse.git
cd nifty-pulse
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# 2. Verify zero look-ahead bias, embargo gaps & exact capital accounting
python -m unittest tests/test_pipeline_integrity.py -v

# 3. Run full live download + feature engineering + tuning + backtest
python scripts/run_pipeline.py --live

# 4. Subsequent reproducible offline run (zero network calls)
python scripts/run_pipeline.py

# 5. Daily incremental refresh (merges only latest bars onto local parquet cache)
python scripts/run_pipeline.py --live --incremental
```

---

## Interactive Notebooks

All heavy logic lives in modular `src/` scripts; notebooks orchestrate and demonstrate every stage cleanly:

| Notebook | Stage Covered | Module Invoked |
|----------|---------------|----------------|
| [`01_data_exploration.ipynb`](notebooks/01_data_exploration.ipynb) | 55 NSE stocks, benchmark, macro & World Bank audit | `src.data_download` |
| [`02_feature_engineering.ipynb`](notebooks/02_feature_engineering.ipynb) | Unified 68-feature dataframe, `TO_PREDICT` / `NUMERIC` / `DUMMIES` & EDA | `src.features` |
| [`03_modeling.ipynb`](notebooks/03_modeling.ipynb) | Chronological embargo splits, 4-fold `TimeSeriesSplit` tuning & `τ*` | `src.models` |
| [`04_strategy_simulation.ipynb`](notebooks/04_strategy_simulation.ipynb) | Vectorized vs exact ₹10L capital simulation & regime attribution | `src.strategies`, `src.metrics` |
| [`05_end_to_end.ipynb`](notebooks/05_end_to_end.ipynb) | Single master orchestration notebook mirroring CLI run | `src.pipeline` |

---

## Automation & Scheduling

<details>
<summary><strong>Click to expand: Daily Post-Market Cron & GitHub Actions Templates + Repository Tree</strong></summary>

### Daily Post-Market Cron (17:00 IST / 11:30 UTC, Mon–Fri)

```cron
30 11 * * 1-5 cd /path/to/nifty-pulse && /path/to/nifty-pulse/.venv/bin/python scripts/run_pipeline.py --live --incremental >> outputs/reports/cron_run.log 2>&1
```

### GitHub Actions Scheduled Workflow (`.github/workflows/daily_signals.yml`)

```yaml
name: Nifty Pulse Daily Incremental Run
on:
  schedule:
    - cron: '30 11 * * 1-5'
  workflow_dispatch:
jobs:
  run-pipeline:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      - run: pip install -r requirements.txt
      - run: python scripts/run_pipeline.py --live --skip-tuning
```

### Repository Layout (Zero Raw Data · Zero Docker)

```text
nifty-pulse/
├── README.md                      # CARL-structured project report with embedded figures
├── requirements.txt               # Pinned Python 3.10+ dependencies
├── .gitignore                     # Excludes raw/processed data, binary models & input specs
├── data/{raw,processed}/          # Local parquet caches (gitignored; .gitkeep tracked)
├── notebooks/01..05_*.ipynb       # Research & orchestration Jupyter notebooks
├── src/                           # Modular pipeline (config, download, features, models, strategies, metrics, pipeline)
├── models/                        # Saved .joblib artifacts (gitignored; .gitkeep tracked)
├── outputs/
│   ├── predictions/               # latest_signals.csv (lightweight)
│   ├── simulations/               # strategy_comparison.csv & equity_curves.csv
│   └── reports/figures/           # Dark-mode hero banner & quantitative figures
├── scripts/run_pipeline.py        # CLI entry point (--live, --incremental, --skip-tuning)
└── tests/test_pipeline_integrity.py
```

</details>

---

## Interactive Quantitative Workbench (Zero-API Dark Mode UI)

The companion React + TypeScript workbench visualizes the executed out-of-sample outputs strictly client-side with zero external API calls:

**Live site:** [https://nifty-pulse.netlify.app/](https://nifty-pulse.netlify.app/)

- **Synced Graph Date-Range Filters:** Google-style `Last 3 days`, `Last 3 months`, `Last 6 months`, and `Last 1 year` selectors synchronized across Overview and Simulator charts.
- **Risk Matrix & Pairwise Correlation Matrix:** Historical 95% Daily VaR, 95% CVaR (Expected Shortfall), Sortino, Calmar, Max Drawdown Duration, Beta vs `^NSEI`, Regime Excess Alpha Matrix, and 4×4 Pearson correlation heatmap.
- **Monthly Returns Calendar Heatmap:** Year × Month (Jan–Dec + YTD) tearsheet grid with absolute return and excess-vs-Nifty-50 toggle.
- **Cost × Threshold Break-Even Sensitivity Heatmap:** Live 4×4 grid (0–25 bps/side × `τ = 0.52–0.60`) with one-click parameter loading into the Strategy Simulator.

---

## Author & Contact

- **Name:** Aditya Patel
- **GitHub Profile:** [github.com/wimpyelio](https://github.com/wimpyelio)
- **GitHub Repository:** [github.com/wimpyelio/nifty-pulse](https://github.com/wimpyelio/nifty-pulse)
- **LinkedIn:** [linkedin.com/in/aditya-patel-75b4553b8](https://www.linkedin.com/in/aditya-patel-75b4553b8/)

---

<div align="center">

<sub>Built by <strong>Aditya Patel</strong> for the DataTalksClub Stock Markets Analytics Zoomcamp · Fixed Seed <code>42</code> · Educational Research Only</sub>

</div>
```
