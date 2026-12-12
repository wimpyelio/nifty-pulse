<div align="center">

<img src="outputs/reports/figures/nifty_pulse_hero.jpg" alt="Nifty Pulse — NSE quantitative trading research system" width="100%" />

<br />

# NIFTY PULSE

### An End-to-End Predictive Trading Research System for NSE Equities

[![Python](https://img.shields.io/badge/Python-3.10%2B-0D1422?style=for-the-badge&logo=python&logoColor=38BDF8)](requirements.txt)
[![Market](https://img.shields.io/badge/Market-NSE%20India%20%7C%2055%20Equities-0D1422?style=for-the-badge&logo=googleanalytics&logoColor=10B981)](src/config.py)
[![Models](https://img.shields.io/badge/Models-Decision%20Tree%20%7C%20RF%20%7C%20XGBoost%20%7C%20HGBDT-0D1422?style=for-the-badge&logo=scikitlearn&logoColor=F59E0B)](src/models.py)
[![Integrity Tests](https://img.shields.io/badge/Leakage%20Tests-3%2F3%20Passing-047857?style=for-the-badge&logo=pytest&logoColor=F1F5F9)](tests/test_pipeline_integrity.py)
[![Zoomcamp](https://img.shields.io/badge/DataTalksClub-Stock%20Markets%20Zoomcamp-1E293B?style=for-the-badge)](README.md)
[![Workbench](https://img.shields.io/badge/Interactive%20Workbench-Netlify-00C7B7?style=for-the-badge&logo=netlify)](https://nifty-pulse.netlify.app/)

**Research pipeline · 55 NSE equities · 68 predictive features · 5 models · 3 strategies**

[Overview](#c--context) · [Methodology](#a--actions) · [Results](#r--results) · [Limitations](#l--limitations) · [Quick Start](#quick-start) · [Notebooks](#interactive-notebooks) · [Automation](#automation--scheduling)

[**Open the Interactive Workbench**](https://nifty-pulse.netlify.app/)

</div>

---

> **Research disclaimer**
>
> Nifty Pulse is an educational and quantitative-engineering research project developed in the context of the **DataTalksClub Stock Markets Analytics Zoomcamp**. All model probabilities, signals, backtests, and simulations are historical research outputs. They are not investment advice, trading recommendations, or guarantees of future performance.

## C · Context

Most public quantitative-trading examples focus on US large-cap markets. Nifty Pulse instead focuses on the **National Stock Exchange of India (NSE)** and incorporates selected Indian-market characteristics, cross-market macro indicators, and an explicit transaction-cost assumption.

| Market characteristic | Research consideration | Nifty Pulse implementation |
|---|---|---|
| **Foreign institutional investor (FII) sensitivity** | US interest-rate movements and rupee fluctuations can influence foreign capital flows and Indian equity sentiment. | Uses backward-aligned **US 10-year Treasury yield (`^TNX`)** and **USD/INR (`INR=X`)** changes as macro inputs. These are proxies; the pipeline does not directly measure FII flows. |
| **Energy-import exposure** | Changes in global crude prices can affect domestic costs, margins, and market sentiment. | Tracks **Brent crude (`BZ=F`) 10-day returns**, alongside point-in-time-lagged **World Bank India CPI and GDP** series. |
| **Futures and options expiry effects** | Derivatives expiry periods can concentrate short-term market activity and volatility. | Adds an `is_fo_expiry_week` calendar feature and an **India VIX (`^INDIAVIX`) z-score**. The expiry calendar should reflect the applicable exchange schedule for each date. |
| **Trading costs** | Taxes, exchange and regulatory charges, stamp duty, and slippage reduce the returns available to a strategy. | Applies a simplified **15 bps per side (30 bps round trip)** friction assumption in the ₹10,00,000 capital-aware simulations. This is a model assumption, not a charge-by-charge fee calculation. |

### Research objective

Build a reproducible, automated, leakage-controlled research pipeline for **55 liquid NSE equities** across more than ten years of market history, using free-to-access data sources.

| Scope | Project specification |
|---|---|
| Market universe | 55 equities: 45 selected Nifty 50 constituents and 10 liquid constituents from the Nifty Midcap 150 universe |
| Nominal historical coverage | 2016-01-01 to 2026-12-11 |
| First date in the stated training split | 2016-03-31, after feature lookback requirements |
| Out-of-sample test window | 2024-07-08 to 2026-12-04 |
| Starting simulation capital | ₹10,00,000 |
| Prediction horizon | 5 trading days |
| Random seed | `42` |
| Main tools | Python, pandas, scikit-learn, XGBoost, yfinance, World Bank data, Jupyter |

The nominal data-coverage window and the model-evaluation window are different: the reported out-of-sample test ends on **2026-12-04**, while the stated overall data coverage runs through **2026-12-11**.

---

## A · Actions

### 1. End-to-end architecture

The pipeline separates data ingestion, feature engineering, model training, strategy simulation, and performance reporting.

```mermaid
flowchart LR
    A[ yfinance: 55 NSE equities + Nifty 50<br/>Macro indicators + World Bank API ] -->|Fresh download / incremental / offline| B[src/data_download.py<br/>OHLC and corporate-action adjustment]
    B --> C[src/features.py<br/>138,784 rows · 68 predictive features]
    C -->|Train through 2022-12-30<br/>5-trading-day embargo| D[src/models.py<br/>4-fold TimeSeriesSplit CV]
    D -->|Validation: 2023–2024<br/>Freeze threshold τ* = 0.58| E[src/strategies.py<br/>3 strategies · vectorized and ₹10L capital-aware]
    E --> F[src/metrics.py + outputs/<br/>CAGR · Sharpe · Max Drawdown · Regime Attribution]
```

### 2. Data engineering and leakage controls

- **Multiple ingestion modes** — `src/data_download.py` supports a fresh historical download with `--live`, an incremental refresh with `--live --incremental`, and offline execution with `--offline` using cached Parquet files. Cached data is excluded from Git.
- **Corporate-action adjustment** — `Open`, `High`, `Low`, and `Close` are adjusted using the `Adj Close / Close` factor so that splits and dividends do not create artificial price discontinuities in the adjusted series.
- **Unified feature panel** — `src/features.py` builds a `(Date, Ticker)` DataFrame containing **138,784 rows**. It contains **68 predictive inputs** (`39` numeric features and `29` dummy features), plus **4 target/outcome columns** kept separately from the predictor count.
- **Future-mutation invariance test** — `tests/test_pipeline_integrity.py` changes equity, benchmark, and macro prices strictly after a cutoff date `T`, then checks that model features at dates `≤ T` remain numerically unchanged.
- **Chronological validation** — model fitting, threshold selection, and out-of-sample evaluation use chronological partitions with embargo gaps to reduce forward-label overlap.

The integrity badge reports **3/3 leakage tests passing**. These tests are evidence for the checks implemented in the repository; they should not be interpreted as a mathematical guarantee that every possible source of leakage has been eliminated.

<details>
<summary><strong>Feature groups and chronological data splits</strong></summary>

#### Chronological splits

Configuration: `HORIZON_DAYS = 5` and `EMBARGO_DAYS ≥ 5`.

| Partition | Date window | Trading days | Rows | Purpose |
|---|---|---:|---:|---|
| **Train** | 2016-03-31 to 2022-12-30 | 1,570 | 86,350 | Model fitting and 4-fold `TimeSeriesSplit` grid search |
| **Embargo** | 5 trading days | — | — | Reduces overlap from the 5-day forward label |
| **Validation** | 2023-01-09 to 2024-06-28 | 360 | 19,800 | Model selection and probability-threshold selection (`τ*`) |
| **Embargo** | 5 trading days | — | — | Reduces overlap from the 5-day forward label |
| **Test (out of sample)** | 2024-07-08 to 2026-12-04 | 597 | 31,809 | Held-out out-of-sample simulation |

#### Feature groups

- **`TO_PREDICT` — 4 outcome columns:** `target_ret_5d`, `target_excess_ret_5d`, `is_positive_growth_5d` (the primary binary label), and `beats_nifty_5d`. These are targets, not predictive inputs.
- **`NUMERIC` — 39 predictive features:** 9 multi-horizon backward returns and lags; 16 technical indicators; 7 NSE-specific engineered features; and 7 macro/World Bank series.
- **`DUMMIES` — 29 predictive features:** 5 day-of-week indicators (`dow_0..4`); 12 month indicators (`month_1..12`); 9 NSE sector indicators; `is_month_end`; `is_fo_expiry_week`; and `is_nifty50`.

The 16 technical indicators include RSI-14, MACD, Bollinger %B and width, ATR-14, ADX-14, Stochastic %K/%D, EMA 10/20/50/200 ratios, OBV momentum, 20-day realized volatility, and intraday range.

The 7 NSE-specific engineered features are:

1. `rel_strength_nifty_20d`
2. `rolling_beta_60d`
3. `idiosyncratic_vol_20d`
4. `volume_zscore_20d`
5. `overnight_gap_5d_mean`
6. `cs_mom_rank_20d`
7. `cs_vol_rank_20d`

</details>

### 3. Model training

Five seeded models are tuned in `src/models.py` using date-grouped `TimeSeriesSplit` validation. The configured random seed is `RANDOM_SEED = 42`.

| Model | Description |
|---|---|
| `DecisionTree` | Decision-tree baseline |
| `RandomForest` | Random-forest model; selected using validation performance |
| `XGBoost` | Gradient-boosted tree model |
| `HistGradientBoosting` | Histogram-based gradient boosting model |
| `Ensemble_RF_XGB` | 50/50 soft-probability blend of RandomForest and XGBoost |

The validation-selected probability threshold is **`τ* = 0.58`** for the selected RandomForest model. The test set is reserved for final out-of-sample reporting, not validation-time model or threshold selection.

### 4. Trading strategies

All three strategies are evaluated in **vectorized** and **capital-aware** simulation modes. Capital-aware simulations start with **₹10,00,000** and use fixed position slots with a per-ticker concentration cap of `≤ 1/K`.

1. **Probability Top-K Momentum** — Builds an equal-slot long portfolio of up to 10 NSE stocks with `P(up 5d) ≥ 0.58`, using a 5-trading-day holding horizon.
2. **Vol-Filtered Risk-Managed Long** — Uses inverse-volatility weighting, requires at least 3 qualifying stocks, applies a `-4.0%` protective stop-loss, and scales gross exposure to `0.5×` when `india_vix_regime_z > 1.5`.
3. **Market-Neutral Long-Short** — Takes equal-slot long positions in the 8 highest-probability stocks (`p ≥ 0.58`) and short positions in the 8 lowest-probability stocks (`p ≤ 0.42`).

---

## R · Results

> **How to read these results:** The figures below are the results reported by the project. They are historical backtest outputs, not live trading results. No independent rerun or recalculation is implied by this README.

### 1. Out-of-sample performance and drawdown

<p align="center">
  <img src="outputs/reports/figures/equity_drawdown_vs_nifty50.png" alt="Out-of-sample equity curves and drawdown compared with Nifty 50" width="100%" />
</p>

Across the **597-trading-day test period (2024-07-08 to 2026-12-04)**, the Nifty 50 benchmark recorded a reported **+2.36% CAGR** and **−15.77% maximum drawdown**. The capital-aware strategy simulations reported maximum drawdowns between **−2.89% and −7.75%**.

| Strategy | Simulation mode | CAGR | Annualized volatility | Sharpe (Rf = 0) | Sortino | Max drawdown | Win rate | Trades | Final equity |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Market-Neutral Long-Short** | Exact capital (₹10L) | **+0.03%** | 2.51% | **+0.025** | +0.021 | **−2.89%** | 49.57% | 115 | ₹10,00,297 |
| Market-Neutral Long-Short | Vectorized | +0.30% | 3.55% | +0.102 | — | −4.59% | 51.43% | — | ₹10,07,138 |
| **Probability Top-K Momentum** | Exact capital (₹10L) | −0.08% | 6.47% | +0.020 | +0.017 | −7.75% | 48.00% | 200 | ₹9,96,938 |
| Probability Top-K Momentum | Vectorized | +0.24% | 6.43% | +0.070 | — | −7.78% | 48.29% | — | ₹10,05,734 |
| **Vol-Filtered Risk-Managed Long** | Exact capital (₹10L) | −0.34% | 4.19% | −0.061 | −0.041 | **−5.03%** | 48.57% | 175 | ₹9,90,733 |
| Vol-Filtered Risk-Managed Long | Vectorized | −0.14% | 4.69% | −0.006 | — | −6.04% | 52.73% | — | ₹9,96,741 |
| **Nifty 50 Buy & Hold (`^NSEI`)** | Benchmark | **+2.36%** | 13.38% | **+0.241** | — | **−15.77%** | 50.17% | — | ₹10,56,674 |

The reported drawdown reduction is substantial, but it does not imply that the strategies outperform the benchmark on return: all three exact-capital strategy CAGR figures are below the benchmark CAGR in this test period.

### 2. Performance by market regime

<p align="center">
  <img src="outputs/reports/figures/regime_alpha_attribution.png" alt="Cumulative return by NSE market regime compared with Nifty 50" width="100%" />
</p>

| NSE market regime | Trading days | Nifty 50 | Top-K Momentum | Vol-Filtered Risk-Managed | Market-Neutral Long-Short |
|---|---:|---:|---:|---:|---:|
| **Bull trend (`Nifty > SMA50`)** | 290 | **+44.37%** | −4.30% | −1.33% | −1.69% |
| **Pullback / sideways (`Nifty < SMA50`)** | 193 | **−17.93%** | **+0.50%** (+18.43% alpha) | −2.66% (+15.28% alpha) | **+0.82%** (+18.76% alpha) |
| **High-VIX stress (`VIX z > 1.25`)** | 113 | **−10.81%** | **+3.78%** (Sharpe +0.845) | **+3.27%** (Sharpe **+1.496**) | **+0.97%** (Sharpe +0.571) |

The reported results show stronger relative performance during pullback/sideways and high-VIX periods than during the bull-trend regime. The regime rows are not necessarily mutually exclusive because the high-VIX condition can overlap with a trend regime.

### 3. Model generalization and feature importance

<p align="center">
  <img src="outputs/reports/figures/feature_importance_models.png" alt="Top model features and chronological ROC-AUC generalization" width="100%" />
</p>

- **Validation-based selection:** RandomForest was selected using validation ROC-AUC of **0.5360** and a validation-frozen threshold of **`τ* = 0.58`**. XGBoost recorded a slightly higher test ROC-AUC (**0.5393**) and test Top-10 precision (**51.35%**), but test results were not used to make the validation-time selection.
- **Pre-cost versus post-cost result:** At 0 bps friction and `τ = 0.53`, the Vol-Filtered strategy is reported to achieve **+5.17% CAGR** and a **0.522 Sharpe**, compared with the benchmark's reported **+2.36% CAGR**. With the model's 30 bps round-trip cost assumption, this gross result is substantially reduced. This is a sensitivity result, not proof of persistent or executable alpha.

<details>
<summary><strong>Full model comparison and ticker attribution</strong></summary>

#### Tuned model comparison (random seed = 42)

| Model | Model family / role | CV AUC | Validation AUC | Test AUC | Validation `τ*` | Test Top-10 precision | Test Brier score |
|---|---|---:|---:|---:|---:|---:|---:|
| `DecisionTree` | Lecture baseline | 0.4906 | 0.5186 | 0.5210 | 0.50 | 51.06% | 0.2512 |
| **`RandomForest` (validation winner)** | Lecture ensemble | 0.4971 | **0.5360** | 0.5340 | **0.58** | 49.89% | 0.2496 |
| `XGBoost` | Stretch GBDT | 0.4990 | 0.5313 | **0.5393** | 0.60 | **51.35%** | 0.2494 |
| `HistGradientBoosting` | Histogram GBDT | 0.4948 | 0.5329 | 0.5245 | 0.62 | 50.49% | 0.2514 |
| `Ensemble_RF_XGB` | 50/50 soft blend | 0.4980 | 0.5340 | 0.5389 | 0.60 | 50.35% | 0.2493 |

#### Ticker attribution (Top-K exact-capital simulation)

**Top reported contributors**

- `DIVISLAB.NS`: +₹15,241; 100.0% win rate
- `PIIND.NS`: +₹14,193; 71.4% win rate
- `BPCL.NS`: +₹12,220; 50.0% win rate

**Largest reported detractors**

- `M&M.NS`: −₹17,892; 25.0% win rate
- `COFORGE.NS`: −₹12,952; 33.3% win rate
- `HDFCBANK.NS`: −₹8,611; 33.3% win rate

</details>

---

## L · Limitations

The reported results should be interpreted in light of the following constraints:

1. **Survivorship bias** — The 55-stock universe is based on active Nifty 50 and selected liquid Midcap 150 constituents with historical data extending to 2016. Delisted or removed historical constituents, such as Yes Bank and Zee Entertainment, are absent because point-in-time historical NSE constituent lists are not freely available through the stated `yfinance` workflow.
2. **Short-selling mechanics** — The Market-Neutral Long-Short strategy models symmetric short legs with 15 bps per side. Real multi-day equity short exposure in India requires an appropriate instrument and borrowing/margin arrangement, such as stock futures or the Securities Lending and Borrowing Mechanism (SLBM); the simulated short leg is not equivalent to a cash-delivery short position.
3. **Transaction-cost sensitivity** — The 30 bps round-trip friction is a simplified assumption. Actual costs depend on the instrument, side of trade, turnover, applicable taxes and charges, broker fees, and execution slippage. Five-day rebalancing can make costs material; 15–20-day horizons or partial-turnover bands are possible areas for further research.
4. **Bull-regime cash drag** — The validation-frozen threshold (`τ* = 0.58`) reportedly left the strategies underinvested during some quiet bull-market periods. The Top-K strategy averaged 1.68 occupied slots out of 10 during the cited bull-rally conditions, while the benchmark gained 44.37% in that regime.
5. **Stop-loss gap risk** — Strategy 2 evaluates the `−4.0%` stop-loss using daily OHLC low prices. An overnight gap can result in an executable fill below the stop level.
6. **Expiry-calendar maintenance** — The `is_fo_expiry_week` feature depends on the exchange expiry calendar. Its implementation should account for schedule changes and historical dates rather than assuming one weekday applies to the entire sample.
7. **Data and model limitations** — The metrics depend on the downloaded historical data, feature definitions, simulation assumptions, and evaluation code. The backtest does not establish that the model will generalize to future market conditions or remain profitable after all real execution constraints.

---

## Quick Start

### Requirements

- Python **3.10 or later**
- Git
- Dependencies listed in `requirements.txt`

### 1. Clone the repository

```bash
git clone https://github.com/wimpyelio/nifty-pulse.git
cd nifty-pulse
```

### 2. Create and activate a virtual environment

```bash
python -m venv .venv
```

```bash
# Linux / macOS
source .venv/bin/activate

# Windows PowerShell
.venv\Scripts\Activate.ps1

# Windows Command Prompt
.venv\Scripts\activate.bat
```

### 3. Install dependencies

```bash
python -m pip install --upgrade pip
pip install -r requirements.txt
```

### 4. Run the pipeline integrity tests

```bash
python -m unittest tests/test_pipeline_integrity.py -v
```

These tests cover the repository's implemented pipeline-integrity checks, including future-mutation invariance, embargo handling, and capital-accounting behavior.

### 5. Run the full pipeline

```bash
# Fresh historical data download, feature engineering, model tuning, and backtest
python scripts/run_pipeline.py --live

# Re-run from locally cached data without network access
python scripts/run_pipeline.py

# Refresh the local cache with recent data
python scripts/run_pipeline.py --live --incremental
```

The offline command depends on the required local Parquet data and other pipeline artifacts already being present. Raw/processed data and generated model binaries are excluded from Git.

---

## Interactive Notebooks

The notebooks demonstrate the research workflow. Core processing logic is kept in reusable modules under `src/`.

| Notebook | Stage | Main module(s) |
|---|---|---|
| [`01_data_exploration.ipynb`](notebooks/01_data_exploration.ipynb) | Audit 55 NSE stocks, benchmark, macro data, and World Bank series | `src.data_download` |
| [`02_feature_engineering.ipynb`](notebooks/02_feature_engineering.ipynb) | Build and explore the 68-feature input panel and target columns | `src.features` |
| [`03_modeling.ipynb`](notebooks/03_modeling.ipynb) | Chronological embargo splits, 4-fold `TimeSeriesSplit` tuning, and threshold selection | `src.models` |
| [`04_strategy_simulation.ipynb`](notebooks/04_strategy_simulation.ipynb) | Vectorized and ₹10L capital-aware simulations with regime attribution | `src.strategies`, `src.metrics` |
| [`05_end_to_end.ipynb`](notebooks/05_end_to_end.ipynb) | Master notebook that mirrors the command-line pipeline | `src.pipeline` |

---

## Automation & Scheduling

### Local post-market cron job

The supplied schedule targets **17:00 IST (11:30 UTC), Monday to Friday**. It assumes the repository and its virtual environment are available at the specified local paths and that the machine has persistent access to the Parquet cache.

```cron
30 11 * * 1-5 cd /path/to/nifty-pulse && /path/to/nifty-pulse/.venv/bin/python scripts/run_pipeline.py --live --incremental >> outputs/reports/cron_run.log 2>&1
```

### GitHub Actions scheduled workflow

Save the following as `.github/workflows/daily_signals.yml`:

```yaml
name: Nifty Pulse Scheduled Run

on:
  schedule:
    - cron: "30 11 * * 1-5"
  workflow_dispatch:

jobs:
  run-pipeline:
    runs-on: ubuntu-latest
    steps:
      - name: Check out repository
        uses: actions/checkout@v4

      - name: Set up Python
        uses: actions/setup-python@v5
        with:
          python-version: "3.11"

      - name: Install dependencies
        run: pip install -r requirements.txt

      - name: Run pipeline
        run: python scripts/run_pipeline.py --live --skip-tuning
```

**Persistence note:** GitHub-hosted runners are ephemeral. This workflow runs the live pipeline but does not, by itself, preserve local Parquet caches or model artifacts between scheduled runs. Configure an appropriate cache or artifact-persistence mechanism before relying on incremental updates across separate runner instances.

### Repository layout

```text
nifty-pulse/
├── README.md
├── requirements.txt
├── .gitignore
├── data/
│   ├── raw/                       # Local raw-data cache (Git-ignored)
│   └── processed/                 # Local processed Parquet cache (Git-ignored)
├── notebooks/
│   ├── 01_data_exploration.ipynb
│   ├── 02_feature_engineering.ipynb
│   ├── 03_modeling.ipynb
│   ├── 04_strategy_simulation.ipynb
│   └── 05_end_to_end.ipynb
├── src/                           # Configuration, ingestion, features, models,
│                                  # strategies, metrics, and pipeline modules
├── models/                        # Saved joblib artifacts (Git-ignored)
├── outputs/
│   ├── predictions/               # latest_signals.csv
│   ├── simulations/               # Strategy comparisons and equity curves
│   └── reports/figures/           # Hero banner and report figures
├── scripts/
│   └── run_pipeline.py            # CLI entry point
└── tests/
    └── test_pipeline_integrity.py
```

Raw data, processed caches, and binary model artifacts are intended to remain local and are excluded from version control. Docker is not required by the documented workflow.

---

## Interactive Quantitative Workbench

The companion **React + TypeScript** workbench presents the generated out-of-sample research outputs in a dark-mode interface. The supplied project description states that its visualizations run client-side without external API calls.

**Workbench:** [https://nifty-pulse.netlify.app/](https://nifty-pulse.netlify.app/)

### Included views and analysis tools

- **Synchronized graph date ranges** — `Last 3 days`, `Last 3 months`, `Last 6 months`, and `Last 1 year` filters synchronized across the Overview and Simulator charts.
- **Risk and correlation matrices** — Historical 95% daily VaR, 95% CVaR (Expected Shortfall), Sortino, Calmar, maximum drawdown duration, beta versus `^NSEI`, regime excess-alpha matrix, and a 4×4 Pearson correlation heatmap.
- **Monthly returns calendar** — Year-by-month heatmap with January–December and YTD views, plus absolute-return and excess-versus-Nifty-50 modes.
- **Cost and threshold sensitivity** — A 4×4 break-even sensitivity grid covering 0–25 bps per side and `τ = 0.52–0.60`, with parameter loading into the Strategy Simulator.

---

## Author & Contact

- **Author:** Aditya Patel
- **GitHub:** [github.com/wimpyelio](https://github.com/wimpyelio)
- **Repository:** [github.com/wimpyelio/nifty-pulse](https://github.com/wimpyelio/nifty-pulse)
- **LinkedIn:** [linkedin.com/in/aditya-patel-75b4553b8](https://www.linkedin.com/in/aditya-patel-75b4553b8/)

---

<div align="center">

<sub>Built by <strong>Aditya Patel</strong> for the DataTalksClub Stock Markets Analytics Zoomcamp · Random Seed <code>42</code> · Educational Research Only</sub>

</div>
