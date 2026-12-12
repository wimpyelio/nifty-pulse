<div align="center">

<img src="public/figures/nifty_pulse_hero.jpg" alt="Nifty Pulse banner" width="100%" />

# NIFTY PULSE

**A leakage-tested machine-learning trading research pipeline for Indian equities (NSE)**

55 stocks · 68 features · 5 models · 3 strategies

[Live workbench](https://nifty-pulse.netlify.app/) · [Results](#results) · [Run it](#run-it) · [Author](#author)

</div>

> [!WARNING]
> **After costs, none of the three strategies beat the Nifty 50 or an assumed 6.5% cash return.** The model's edge is weak (test ROC-AUC 0.534, where 0.50 is a coin flip). This is an educational research project, not investment advice.

## Results

Out-of-sample: **2024-07-08 to 2026-12-04** (597 trading days). Start capital **₹10,00,000**, cost **15 bps per side**.

| Portfolio | CAGR | Sharpe (0% cash rate) | Sharpe (6.5% cash rate) | Max drawdown | Final equity |
|---|---:|---:|---:|---:|---:|
| Nifty 50 buy and hold | **+2.36%** | 0.241 | −0.245 | −15.77% | ₹10,56,674 |
| Market-Neutral Long-Short | +0.03% | 0.025 | −2.563 | −2.89% | ₹10,00,297 |
| Probability Top-K Momentum | −0.08% | 0.020 | −0.985 | −7.75% | ₹9,96,938 |
| Vol-Filtered Risk-Managed Long | −0.34% | −0.061 | −1.610 | −5.03% | ₹9,90,733 |

The smaller drawdowns come with very little market exposure: the strategies held only **0.96 to 1.68 positions on average**.

<p align="center">
  <img src="public/figures/equity_drawdown_vs_nifty50.png" alt="Out-of-sample equity and drawdown: three strategies against the Nifty 50" width="100%" />
</p>

## Run it

Needs Python 3.10+ and Git. The Python project sits in the inner `nifty-pulse/` folder.

```bash
git clone https://github.com/wimpyelio/nifty-pulse.git
cd nifty-pulse/nifty-pulse

python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt

python scripts/run_pipeline.py --live    # the first run must download data
```

## Details

Open what you need.

<details>
<summary><b>Context:</b> why NSE needs its own setup</summary>

<br>

| Market factor | How the pipeline handles it |
|---|---|
| Foreign capital flows | US 10-year yield (`^TNX`) and USD/INR (`INR=X`) changes as proxies. FII flows are not measured directly. |
| Energy imports | Brent crude (`BZ=F`) 10-day returns, plus lagged World Bank India CPI and GDP |
| Derivatives expiry | `is_fo_expiry_week` flag and India VIX (`^INDIAVIX`) z-score |
| Trading costs | Flat 15 bps per side (30 bps round trip), a simplification of real charges and slippage |

- **Universe:** 45 Nifty 50 constituents and 10 liquid Nifty Midcap 150 names
- **Data:** yfinance and World Bank API, from 2016-01-01 to 2026-12-11
- **Prediction target:** positive return over the next 5 trading days
- **Random seed:** 42

</details>

<details>
<summary><b>Architecture:</b> from raw prices to performance report</summary>

<br>

```mermaid
flowchart LR
    A["Market + macro data"] --> B["Ingestion<br/>data_download.py"]
    B --> C["Features<br/>features.py"]
    C --> D["Models<br/>models.py"]
    D --> E["Strategies<br/>strategies.py"]
    E --> F["Metrics<br/>metrics.py"]
```

All modules are in [`nifty-pulse/src/`](nifty-pulse/src/).

- **Ingestion modes:** full download (`--live`), incremental refresh (`--live --incremental`), or offline from cached Parquet files
- **Corporate actions:** OHLC prices are adjusted by the `Adj Close / Close` factor
- **Panel:** 138,784 `(Date, Ticker)` rows

</details>

<details>
<summary><b>Leakage controls:</b> chronological splits with embargo gaps</summary>

<br>

| Split | Dates | Trading days | Rows | Used for |
|---|---|---:|---:|---|
| Train | 2016-03-31 to 2022-12-30 | 1,570 | 86,350 | Fitting, 4-fold `TimeSeriesSplit` grid search |
| Validation | 2023-01-09 to 2024-06-28 | 360 | 19,800 | Model and threshold selection |
| Test | 2024-07-08 to 2026-12-04 | 597 | 31,809 | Final simulation only |

A 5-trading-day embargo separates the splits so forward labels do not overlap.

[`test_pipeline_integrity.py`](nifty-pulse/tests/test_pipeline_integrity.py) has three tests:

1. Changing prices after a cutoff date leaves earlier features unchanged.
2. Train, validation and test never overlap and respect the embargo.
3. The capital simulator accounts for money correctly.

Passing them does not prove that every possible source of leakage is gone.

</details>

<details>
<summary><b>Features:</b> 39 numeric and 29 dummy inputs</summary>

<br>

**Numeric (39)**

| Group | Count | Contents |
|---|---:|---|
| Returns and lags | 9 | Multi-horizon backward returns |
| Technical | 16 | RSI, MACD, Bollinger, ATR, ADX, Stochastic, EMA ratios, OBV momentum, realized volatility, intraday range |
| NSE-specific | 7 | Relative strength vs Nifty, rolling beta, idiosyncratic volatility, volume z-score, overnight gap, momentum rank, volatility rank |
| Macro | 7 | India VIX (level z-score and change), USD/INR, Brent, US 10-year, CPI, GDP |

**Dummies (29):** 5 weekdays, 12 months, 9 sectors, month-end, expiry week, Nifty 50 membership.

**Targets (4, never used as inputs):** `target_ret_5d`, `target_excess_ret_5d`, `is_positive_growth_5d` (the primary label), `beats_nifty_5d`.

</details>

<details>
<summary><b>Models:</b> RandomForest won on validation; every cross-validation AUC is below 0.50</summary>

<br>

| Model | CV AUC | Validation AUC | Test AUC | Threshold | Test top-10 precision | Test Brier |
|---|---:|---:|---:|---:|---:|---:|
| DecisionTree | 0.4906 | 0.5186 | 0.5210 | 0.50 | 51.06% | 0.2549 |
| **RandomForest** | 0.4971 | **0.5360** | 0.5340 | **0.58** | 49.89% | 0.2495 |
| XGBoost | 0.4990 | 0.5313 | 0.5393 | 0.60 | 51.35% | 0.2494 |
| HistGradientBoosting | 0.4948 | 0.5329 | 0.5245 | 0.62 | 50.49% | 0.2507 |
| RF + XGB ensemble (50/50) | 0.4980 | 0.5340 | 0.5389 | 0.60 | 50.35% | 0.2492 |

RandomForest and its threshold were chosen on validation data. XGBoost scored slightly higher on test, but test results were not used for selection.

<img src="public/figures/feature_importance_models.png" alt="Top features and ROC-AUC by model" width="100%" />

</details>

<details>
<summary><b>Strategies:</b> entry rules and risk controls</summary>

<br>

| Strategy | Rule |
|---|---|
| Probability Top-K Momentum | Long up to 10 stocks with `P(up) ≥ 0.58`, 10% each, 5-day hold |
| Vol-Filtered Risk-Managed Long | Needs at least 3 signals; inverse-volatility weights; −4% stop-loss; half exposure when VIX z > 1.5 |
| Market-Neutral Long-Short | Long up to 8 stocks with `p ≥ 0.58`, short up to 8 with `p ≤ 0.42` |

Each runs in two modes: vectorized, and capital-aware with ₹10,00,000 (the headline table).

</details>

<details>
<summary><b>More results:</b> vectorized mode, market regimes, costs, tickers</summary>

<br>

**Vectorized simulations**

| Strategy | CAGR | Volatility | Sharpe | Max drawdown | Win rate | Final equity |
|---|---:|---:|---:|---:|---:|---:|
| Market-Neutral Long-Short | +0.30% | 3.55% | 0.102 | −4.59% | 51.43% | ₹10,07,138 |
| Top-K Momentum | +0.24% | 6.43% | 0.070 | −7.78% | 48.29% | ₹10,05,734 |
| Vol-Filtered | −0.14% | 4.69% | −0.006 | −6.04% | 52.73% | ₹9,96,741 |

**Cumulative return by regime (capital-aware)**

| Regime | Days | Nifty 50 | Long-Short | Top-K | Vol-Filtered |
|---|---:|---:|---:|---:|---:|
| Bull (above 50-day average) | 290 | +44.37% | −1.69% | −4.30% | −1.33% |
| Pullback (below 50-day average) | 193 | −17.93% | +0.82% | +0.50% | −2.66% |
| High VIX (z > 1.25) | 113 | −10.81% | +0.97% | +3.78% | +3.27% |

High-VIX days are classified first and excluded from the other two rows. The strategies held up better in weak markets and missed the bull market.

<img src="public/figures/regime_alpha_attribution.png" alt="Cumulative return by market regime" width="100%" />

**Cost sensitivity (Vol-Filtered, threshold 0.53)**

| Cost per side | CAGR | Sharpe |
|---|---:|---:|
| 0 bps | +5.17% | 0.522 |
| 15 bps | −4.28% | −0.354 |

This comes from the web workbench simulator. The 0.53 threshold was not selected on validation data, so treat it as a stress test, not a result.

**Top-K ticker attribution**

| Largest gains | P&L | Largest losses | P&L |
|---|---:|---|---:|
| `DIVISLAB.NS` | +₹15,241 | `M&M.NS` | −₹17,892 |
| `PIIND.NS` | +₹14,193 | `COFORGE.NS` | −₹12,952 |
| `BPCL.NS` | +₹12,220 | `HDFCBANK.NS` | −₹8,611 |

</details>

<details>
<summary><b>Limitations:</b> read before trusting any number above</summary>

<br>

1. **Survivorship bias:** the universe is built from currently active stocks. Removed names such as Yes Bank and Zee Entertainment are missing.
2. **Short selling:** multi-day shorts in India need futures or SLBM. The simulated short leg ignores this.
3. **Costs:** a flat 15 bps per side does not capture real taxes, fees and slippage.
4. **Cash drag:** the 0.58 threshold left strategies mostly uninvested. Top-K averaged 1.68 of 10 slots over the test period.
5. **Stop-loss gaps:** the simulator fills at the −4% stop price. A real overnight gap can fill lower.
6. **Expiry calendar:** `is_fo_expiry_week` must follow exchange schedule changes over time.
7. **Generalization:** one test window does not show the model will work in future markets.

</details>

<details>
<summary><b>Commands:</b> tests, offline and incremental runs, notebooks</summary>

<br>

From the inner `nifty-pulse/` folder:

```bash
python -m unittest tests/test_pipeline_integrity.py -v
python scripts/run_pipeline.py                        # offline, after one --live run
python scripts/run_pipeline.py --live --incremental   # refresh cached data
```

| Notebook | Covers |
|---|---|
| `01_data_exploration` | Stocks, benchmark, macro data audit |
| `02_feature_engineering` | Feature panel and targets |
| `03_modeling` | Splits, tuning, threshold selection |
| `04_strategy_simulation` | Simulations and regime attribution |
| `05_end_to_end` | The whole pipeline |

</details>

<details>
<summary><b>Automation:</b> daily run at 17:00 IST via cron or GitHub Actions</summary>

<br>

**Cron** (assumes the machine clock is UTC)

```cron
30 11 * * 1-5 cd /path/to/nifty-pulse/nifty-pulse && .venv/bin/python scripts/run_pipeline.py --live --incremental >> outputs/reports/cron_run.log 2>&1
```

**GitHub Actions:** save as `.github/workflows/daily_signals.yml` at the repository root.

```yaml
name: Nifty Pulse Scheduled Run
on:
  schedule:
    - cron: "30 11 * * 1-5"
  workflow_dispatch:
jobs:
  run-pipeline:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: nifty-pulse
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.11"
      - run: pip install -r requirements.txt
      - run: python scripts/run_pipeline.py --live --skip-tuning
```

Hosted runners are ephemeral. Add artifact or cache storage if you need data or models to persist between runs.

</details>

<details>
<summary><b>Web workbench:</b> React app for exploring the outputs</summary>

<br>

[nifty-pulse.netlify.app](https://nifty-pulse.netlify.app/)

- Date-range filters (3 days, 3 months, 6 months, 1 year)
- VaR, CVaR, Sortino, Calmar, drawdown duration, beta and correlation matrix
- Monthly returns calendar, absolute or against the Nifty 50
- Cost and threshold sensitivity grid linked to a strategy simulator

To run it locally, from the repository root (Node 22):

```bash
npm install
npm run dev     # http://localhost:3000
```

</details>

<details>
<summary><b>Repository layout</b></summary>

<br>

```text
.
├── src/  public/            # React workbench
└── nifty-pulse/             # Python research pipeline
    ├── src/                 # ingestion, features, models, strategies, metrics
    ├── scripts/             # run_pipeline.py
    ├── notebooks/           # 01 to 05
    ├── tests/
    ├── outputs/             # reports, figures, predictions, simulations
    ├── data/                # local cache, not committed
    └── models/              # saved artifacts, not committed
```

</details>

## Author

**Aditya Patel** · [GitHub](https://github.com/wimpyelio) · [LinkedIn](https://www.linkedin.com/in/aditya-patel-75b4553b8/) · [MIT License](LICENSE)

Built for the DataTalksClub Stock Markets Analytics Zoomcamp.
