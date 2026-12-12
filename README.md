<div align="center">

<img src="outputs/reports/figures/nifty_pulse_hero.jpg" alt="Nifty Pulse — NSE quantitative trading research system" width="100%" />

# NIFTY PULSE

### End-to-End Predictive Trading Research System for NSE Indian Equities

**55 NSE equities · 68 predictive features · 5 machine-learning models · 3 trading strategies**

[Interactive Workbench](https://nifty-pulse.netlify.app/) · [GitHub Repository](https://github.com/wimpyelio/nifty-pulse) · [Author](https://github.com/wimpyelio)

</div>

---

## Contents

- [C · Context](#c--context)
- [A · Actions](#a--actions)
  - [Architecture](#1-end-to-end-architecture)
  - [Data engineering and leakage controls](#2-data-engineering-and-leakage-controls)
  - [Feature groups and chronological splits](#3-feature-groups-and-chronological-splits)
  - [Model training](#4-model-training)
  - [Trading strategies](#5-trading-strategies)
- [R · Results](#r--results)
- [L · Limitations](#l--limitations)
- [Quick Start](#quick-start)
- [Interactive Notebooks](#interactive-notebooks)
- [Automation and Scheduling](#automation-and-scheduling)
- [Interactive Quantitative Workbench](#interactive-quantitative-workbench)
- [Author and Contact](#author-and-contact)

---

> **Research disclaimer**
>
> Nifty Pulse is an educational and quantitative-engineering research project developed in the context of the **DataTalksClub Stock Markets Analytics Zoomcamp**. All model probabilities, signals, backtests, and simulations are historical research outputs. They are not investment advice, trading recommendations, or guarantees of future performance.

## C · Context

Most public quantitative-trading examples focus on US large-cap markets. Nifty Pulse focuses on the **National Stock Exchange of India (NSE)** and incorporates selected Indian-market characteristics, cross-market macro indicators, and an explicit transaction-cost assumption.

### Market characteristics addressed

**Foreign institutional investor (FII) sensitivity**

US interest-rate movements and rupee fluctuations can influence foreign capital flows and Indian equity sentiment. The pipeline uses backward-aligned **US 10-year Treasury yield (`^TNX`)** and **USD/INR (`INR=X`)** changes as macro inputs. These are proxies; the pipeline does not directly measure FII flows.

**Energy-import exposure**

Changes in global crude prices can affect domestic costs, margins, and market sentiment. The pipeline tracks **Brent crude (`BZ=F`) 10-day returns**, alongside point-in-time-lagged **World Bank India CPI and GDP** series.

**Futures and options expiry effects**

Derivatives expiry periods can concentrate short-term market activity and volatility. The pipeline adds an `is_fo_expiry_week` calendar feature and an **India VIX (`^INDIAVIX`) z-score**. The expiry calendar should reflect the applicable exchange schedule for each date.

**Trading costs**

Taxes, exchange and regulatory charges, stamp duty, and slippage reduce strategy returns. The capital-aware simulations apply a simplified **15 bps per side (30 bps round trip)** assumption on a starting capital of **₹10,00,000**. This is a model assumption, not a charge-by-charge fee calculation.

### Research objective

Build a reproducible, automated, leakage-controlled research pipeline for **55 liquid NSE equities** across more than ten years of market history, using free-to-access data sources.

- **Universe:** 45 selected Nifty 50 constituents and 10 liquid constituents from the Nifty Midcap 150 universe.
- **Nominal historical coverage:** 2016-01-01 to 2026-12-11.
- **First date in the stated training split:** 2016-03-31, after feature lookback requirements.
- **Out-of-sample test window:** 2024-07-08 to 2026-12-04.
- **Starting simulation capital:** ₹10,00,000.
- **Prediction horizon:** 5 trading days.
- **Random seed:** `42`.
- **Main tools:** Python, pandas, scikit-learn, XGBoost, yfinance, World Bank data, and Jupyter.

The nominal data-coverage window and model-evaluation window are different: the reported out-of-sample test ends on **2026-12-04**, while the stated overall data coverage runs through **2026-12-11**.

---

## A · Actions

### 1. End-to-end architecture

The pipeline separates data ingestion, feature engineering, model training, strategy simulation, and performance reporting.

```mermaid
flowchart LR
    A["Market data<br/>55 NSE equities + Nifty 50"] --> B["Data ingestion<br/>src/data_download.py"]
    M["Macro data<br/>Market indicators + World Bank"] --> B
    B --> C["Feature engineering<br/>src/features.py<br/>138,784 rows · 68 predictors"]
    C --> D["Model training<br/>src/models.py<br/>Chronological CV + 5-day embargo"]
    D --> E["Strategy simulation<br/>src/strategies.py<br/>3 strategies · ₹10,00,000 capital"]
    E --> F["Performance reporting<br/>src/metrics.py + outputs/<br/>CAGR · Sharpe · Max Drawdown"]
```

1. **Data sources:** yfinance for 55 NSE equities and the Nifty 50 benchmark, plus macro indicators and the World Bank API.
2. **Data ingestion:** `src/data_download.py` handles fresh downloads, incremental updates, and offline cached-data execution.
3. **Feature engineering:** `src/features.py` builds the unified `(Date, Ticker)` panel with 138,784 rows and 68 predictive features.
4. **Model training:** `src/models.py` runs chronological training and 4-fold `TimeSeriesSplit` cross-validation with a 5-trading-day embargo.
5. **Strategy simulation:** `src/strategies.py` evaluates three strategies using vectorized and exact ₹10,00,000 capital-aware simulations.
6. **Reporting:** `src/metrics.py` and `outputs/` produce CAGR, Sharpe, maximum drawdown, and market-regime attribution reports.

### 2. Data engineering and leakage controls

- **Multiple ingestion modes** — `src/data_download.py` supports a fresh historical download with `--live`, an incremental refresh with `--live --incremental`, and offline execution with cached Parquet files. Cached data is excluded from Git.
- **Corporate-action adjustment** — `Open`, `High`, `Low`, and `Close` are adjusted using the `Adj Close / Close` factor so that splits and dividends do not create artificial price discontinuities in the adjusted series.
- **Unified feature panel** — `src/features.py` builds a `(Date, Ticker)` DataFrame containing **138,784 rows**. It contains **68 predictive inputs** (`39` numeric features and `29` dummy features), plus **4 target/outcome columns** kept separately from the predictor count.
- **Future-mutation invariance test** — `tests/test_pipeline_integrity.py` changes equity, benchmark, and macro prices strictly after a cutoff date `T`, then checks that model features at dates `≤ T` remain numerically unchanged.
- **Chronological validation** — model fitting, threshold selection, and out-of-sample evaluation use chronological partitions with embargo gaps to reduce forward-label overlap.

The repository badge reports **3/3 leakage tests passing**. These tests are evidence for the checks implemented in the repository; they should not be interpreted as a mathematical guarantee that every possible source of leakage has been eliminated.

### 3. Feature groups and chronological splits

The configured prediction horizon is `HORIZON_DAYS = 5`, with `EMBARGO_DAYS ≥ 5`.

**Training partition**

- Dates: 2016-03-31 to 2022-12-30
- Trading days: 1,570
- Rows: 86,350
- Purpose: model fitting and 4-fold `TimeSeriesSplit` grid search

**First embargo gap**

- Length: 5 trading days
- Purpose: reduce overlap from the 5-day forward label

**Validation partition**

- Dates: 2023-01-09 to 2024-06-28
- Trading days: 360
- Rows: 19,800
- Purpose: model selection and probability-threshold selection (`τ*`)

**Second embargo gap**

- Length: 5 trading days
- Purpose: reduce overlap from the 5-day forward label

**Out-of-sample test partition**

- Dates: 2024-07-08 to 2026-12-04
- Trading days: 597
- Rows: 31,809
- Purpose: held-out out-of-sample simulation

**Target/outcome columns — `TO_PREDICT` (4)**

- `target_ret_5d`
- `target_excess_ret_5d`
- `is_positive_growth_5d` — primary binary label
- `beats_nifty_5d`

These are target columns, not predictive inputs.

**Numeric predictive inputs — `NUMERIC` (39)**

- 9 multi-horizon backward returns and lags.
- 16 technical indicators: RSI-14, MACD, Bollinger %B and width, ATR-14, ADX-14, Stochastic %K/%D, EMA 10/20/50/200 ratios, OBV momentum, 20-day realized volatility, and intraday range.
- 7 NSE-specific engineered features:
  1. `rel_strength_nifty_20d`
  2. `rolling_beta_60d`
  3. `idiosyncratic_vol_20d`
  4. `volume_zscore_20d`
  5. `overnight_gap_5d_mean`
  6. `cs_mom_rank_20d`
  7. `cs_vol_rank_20d`
- 7 macro and World Bank series.

**Dummy predictive inputs — `DUMMIES` (29)**

- 5 day-of-week indicators: `dow_0..4`.
- 12 month indicators: `month_1..12`.
- 9 NSE sector indicators.
- `is_month_end`.
- `is_fo_expiry_week`.
- `is_nifty50`.

### 4. Model training

Five seeded models are tuned in `src/models.py` using date-grouped `TimeSeriesSplit` validation. The configured random seed is `RANDOM_SEED = 42`.

- **`DecisionTree`** — decision-tree baseline.
- **`RandomForest`** — random-forest model; selected using validation performance.
- **`XGBoost`** — gradient-boosted tree model.
- **`HistGradientBoosting`** — histogram-based gradient boosting model.
- **`Ensemble_RF_XGB`** — 50/50 soft-probability blend of RandomForest and XGBoost.

The validation-selected probability threshold is **`τ* = 0.58`** for the selected RandomForest model. The test set is reserved for final out-of-sample reporting, not validation-time model or threshold selection.

### 5. Trading strategies

All three strategies are evaluated in **vectorized** and **capital-aware** simulation modes. Capital-aware simulations start with **₹10,00,000** and use fixed position slots with a per-ticker concentration cap of `≤ 1/K`.

1. **Probability Top-K Momentum** — Builds an equal-slot long portfolio of up to 10 NSE stocks with `P(up 5d) ≥ 0.58`, using a 5-trading-day holding horizon.
2. **Vol-Filtered Risk-Managed Long** — Uses inverse-volatility weighting, requires at least 3 qualifying stocks, applies a `−4.0%` protective stop-loss, and scales gross exposure to `0.5×` when `india_vix_regime_z > 1.5`.
3. **Market-Neutral Long-Short** — Takes equal-slot long positions in the 8 highest-probability stocks (`p ≥ 0.58`) and short positions in the 8 lowest-probability stocks (`p ≤ 0.42`).

---

## R · Results

> **How to read these results:** The figures below are the results reported by the project. They are historical backtest outputs, not live trading results. No independent rerun or recalculation is implied by this README.

### 1. Out-of-sample performance and drawdown

<p align="center">
  <img src="outputs/reports/figures/equity_drawdown_vs_nifty50.png" alt="Out-of-sample equity curves and drawdown compared with Nifty 50" width="100%" />
</p>

Across the **597-trading-day test period (2024-07-08 to 2026-12-04)**, the Nifty 50 benchmark recorded a reported **+2.36% CAGR** and **−15.77% maximum drawdown**. The capital-aware strategy simulations reported maximum drawdowns between **−2.89% and −7.75%**.

**Exact capital-aware simulations (starting capital ₹10,00,000)**

- **Market-Neutral Long-Short:** CAGR **+0.03%** · annualized volatility 2.51% · Sharpe +0.025 · Sortino +0.021 · max drawdown **−2.89%** · win rate 49.57% · 115 trades · final equity **₹10,00,297**.
- **Probability Top-K Momentum:** CAGR **−0.08%** · annualized volatility 6.47% · Sharpe +0.020 · Sortino +0.017 · max drawdown **−7.75%** · win rate 48.00% · 200 trades · final equity **₹9,96,938**.
- **Vol-Filtered Risk-Managed Long:** CAGR **−0.34%** · annualized volatility 4.19% · Sharpe −0.061 · Sortino −0.041 · max drawdown **−5.03%** · win rate 48.57% · 175 trades · final equity **₹9,90,733**.

**Vectorized simulations**

- **Market-Neutral Long-Short:** CAGR +0.30% · annualized volatility 3.55% · Sharpe +0.102 · max drawdown −4.59% · win rate 51.43% · final equity ₹10,07,138.
- **Probability Top-K Momentum:** CAGR +0.24% · annualized volatility 6.43% · Sharpe +0.070 · max drawdown −7.78% · win rate 48.29% · final equity ₹10,05,734.
- **Vol-Filtered Risk-Managed Long:** CAGR −0.14% · annualized volatility 4.69% · Sharpe −0.006 · max drawdown −6.04% · win rate 52.73% · final equity ₹9,96,741.

**Nifty 50 buy-and-hold benchmark (`^NSEI`)**

- CAGR **+2.36%** · annualized volatility 13.38% · Sharpe +0.241 · max drawdown **−15.77%** · win rate 50.17% · final equity **₹10,56,674**.

The reported drawdown reduction is substantial, but it does not imply that the strategies outperform the benchmark on return: all three exact-capital strategy CAGR figures are below the benchmark CAGR in this test period.

### 2. Performance by market regime

<p align="center">
  <img src="outputs/reports/figures/regime_alpha_attribution.png" alt="Cumulative return by NSE market regime compared with Nifty 50" width="100%" />
</p>

**Bull trend (`Nifty > SMA50`) — 290 trading days**

- Nifty 50: **+44.37%**
- Top-K Momentum: −4.30%
- Vol-Filtered Risk-Managed: −1.33%
- Market-Neutral Long-Short: −1.69%

**Pullback / sideways (`Nifty < SMA50`) — 193 trading days**

- Nifty 50: **−17.93%**
- Top-K Momentum: **+0.50%** (+18.43% reported alpha)
- Vol-Filtered Risk-Managed: −2.66% (+15.28% reported alpha)
- Market-Neutral Long-Short: **+0.82%** (+18.76% reported alpha)

**High-VIX stress (`VIX z > 1.25`) — 113 trading days**

- Nifty 50: **−10.81%**
- Top-K Momentum: **+3.78%** (Sharpe +0.845)
- Vol-Filtered Risk-Managed: **+3.27%** (Sharpe **+1.496**)
- Market-Neutral Long-Short: **+0.97%** (Sharpe +0.571)

The reported results show stronger relative performance during pullback/sideways and high-VIX periods than during the bull-trend regime. The regime rows are not necessarily mutually exclusive because the high-VIX condition can overlap with a trend regime.

### 3. Model generalization and feature importance

<p align="center">
  <img src="outputs/reports/figures/feature_importance_models.png" alt="Top model features and chronological ROC-AUC generalization" width="100%" />
</p>

- **Validation-based selection:** RandomForest was selected using validation ROC-AUC of **0.5360** and a validation-frozen threshold of **`τ* = 0.58`**. XGBoost recorded a slightly higher test ROC-AUC (**0.5393**) and test Top-10 precision (**51.35%**), but test results were not used to make the validation-time selection.
- **Pre-cost versus post-cost result:** At 0 bps friction and `τ = 0.53`, the Vol-Filtered strategy is reported to achieve **+5.17% CAGR** and a **0.522 Sharpe**, compared with the benchmark's reported **+2.36% CAGR**. With the model's 30 bps round-trip cost assumption, this gross result is substantially reduced. This is a sensitivity result, not proof of persistent or executable alpha.

<details>
<summary><strong>Full model comparison and ticker attribution</strong></summary>

**Tuned model comparison (random seed = 42)**

- **DecisionTree:** CV AUC 0.4906 · validation AUC 0.5186 · test AUC 0.5210 · validation threshold 0.50 · test Top-10 precision 51.06% · Brier score 0.2512.
- **RandomForest (validation winner):** CV AUC 0.4971 · validation AUC **0.5360** · test AUC 0.5340 · validation threshold **0.58** · test Top-10 precision 49.89% · Brier score 0.2496.
- **XGBoost:** CV AUC 0.4990 · validation AUC 0.5313 · test AUC **0.5393** · validation threshold 0.60 · test Top-10 precision **51.35%** · Brier score 0.2494.
- **HistGradientBoosting:** CV AUC 0.4948 · validation AUC 0.5329 · test AUC 0.5245 · validation threshold 0.62 · test Top-10 precision 50.49% · Brier score 0.2514.
- **Ensemble_RF_XGB:** CV AUC 0.4980 · validation AUC 0.5340 · test AUC 0.5389 · validation threshold 0.60 · test Top-10 precision 50.35% · Brier score 0.2493.

**Top reported contributors — Top-K exact-capital simulation**

- `DIVISLAB.NS`: +₹15,241; 100.0% win rate.
- `PIIND.NS`: +₹14,193; 71.4% win rate.
- `BPCL.NS`: +₹12,220; 50.0% win rate.

**Largest reported detractors**

- `M&M.NS`: −₹17,892; 25.0% win rate.
- `COFORGE.NS`: −₹12,952; 33.3% win rate.
- `HDFCBANK.NS`: −₹8,611; 33.3% win rate.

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
```

```powershell
# Windows PowerShell
.venv\Scripts\Activate.ps1
```

```bat
:: Windows Command Prompt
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

1. **`01_data_exploration.ipynb`** — Audit 55 NSE stocks, benchmark, macro data, and World Bank series. Main module: `src.data_download`.
2. **`02_feature_engineering.ipynb`** — Build and explore the 68-feature input panel, target columns, and exploratory analysis. Main module: `src.features`.
3. **`03_modeling.ipynb`** — Chronological embargo splits, 4-fold `TimeSeriesSplit` tuning, and threshold selection. Main module: `src.models`.
4. **`04_strategy_simulation.ipynb`** — Vectorized and ₹10L capital-aware simulations with regime attribution. Main modules: `src.strategies`, `src.metrics`.
5. **`05_end_to_end.ipynb`** — Master notebook that mirrors the command-line pipeline. Main module: `src.pipeline`.

---

## Automation and Scheduling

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

**Live workbench:** [https://nifty-pulse.netlify.app/](https://nifty-pulse.netlify.app/)

### Included views and analysis tools

- **Synchronized graph date ranges** — `Last 3 days`, `Last 3 months`, `Last 6 months`, and `Last 1 year` filters synchronized across the Overview and Simulator charts.
- **Risk and correlation matrices** — Historical 95% daily VaR, 95% CVaR (Expected Shortfall), Sortino, Calmar, maximum drawdown duration, beta versus `^NSEI`, regime excess-alpha matrix, and a 4×4 Pearson correlation heatmap.
- **Monthly returns calendar** — Year-by-month heatmap with January–December and YTD views, plus absolute-return and excess-versus-Nifty-50 modes.
- **Cost and threshold sensitivity** — A 4×4 break-even sensitivity grid covering 0–25 bps per side and `τ = 0.52–0.60`, with parameter loading into the Strategy Simulator.

---

## Author and Contact

- **Author:** Aditya Patel
- **GitHub profile:** [github.com/wimpyelio](https://github.com/wimpyelio)
- **Repository:** [github.com/wimpyelio/nifty-pulse](https://github.com/wimpyelio/nifty-pulse)
- **LinkedIn:** [linkedin.com/in/aditya-patel-75b4553b8](https://www.linkedin.com/in/aditya-patel-75b4553b8/)

---

<div align="center">

<sub>Built by <strong>Aditya Patel</strong> for the DataTalksClub Stock Markets Analytics Zoomcamp · Random Seed <code>42</code> · Educational Research Only</sub>

</div>
