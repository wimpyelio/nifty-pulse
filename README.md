# Nifty Pulse

**A predictive trading research system for NSE Indian equities: Python pipeline plus interactive web workbench.**

[![CI](https://github.com/wimpyelio/nifty-pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/wimpyelio/nifty-pulse/actions/workflows/ci.yml)
[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](nifty-pulse/requirements.txt)
[![pandas 2.2+](https://img.shields.io/badge/pandas-2.2%2B-150458?logo=pandas&logoColor=white)](nifty-pulse/requirements.txt)
[![scikit-learn 1.5+](https://img.shields.io/badge/scikit--learn-1.5%2B-F7931E?logo=scikitlearn&logoColor=white)](nifty-pulse/src/models.py)
[![XGBoost 2.1+](https://img.shields.io/badge/XGBoost-2.1%2B-1F77B4)](nifty-pulse/src/models.py)
[![React 19](https://img.shields.io/badge/React-19-087EA4?logo=react&logoColor=white)](package.json)
[![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![Vite 8](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](vite.config.ts)
[![Live demo](https://img.shields.io/badge/Vercel-live%20demo-000000?logo=vercel&logoColor=white)](https://nifty-pulse-three.vercel.app/)
[![DataTalksClub SMA Zoomcamp](https://img.shields.io/badge/DataTalksClub-SMA%20Zoomcamp-8A2BE2)](#certificate)

**[Live workbench](https://nifty-pulse-three.vercel.app/)** · **[Results](#results)** · **[Quick start](#quick-start)** · **[Notebooks](#notebooks)** · **[Limitations](#limitations)**

> [!IMPORTANT]
> Educational research only, not investment advice. All results are historical simulations.

## Key findings

Out-of-sample test: **8 July 2024 to 4 December 2026** (597 trading days), ₹10,00,000 starting capital, 15 bps cost per side.

| Question | Answer |
| :--- | :--- |
| Did any ML strategy show significant positive alpha? | **No.** None reaches it at the 5% level. |
| Best ML result after costs | Walk-forward Top-K: **+2.15% CAGR** (Vol-Filtered: +2.24%) |
| Nifty 50 buy and hold | **+2.36% CAGR** |
| What did costs do? | Walk-forward Top-K fell from **+17.89% gross** to **+2.15% net** |
| How strong is the classifier? | Weak. Test ROC-AUC is **0.5104**, close to a coin flip (0.5). |

## Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Results](#results)
- [Quick start](#quick-start)
- [Command reference](#command-reference)
- [Notebooks](#notebooks)
- [Web workbench](#web-workbench)
- [Testing and automation](#testing-and-automation)
- [Project structure](#project-structure)
- [Limitations](#limitations)
- [Certificate](#certificate)
- [License](#license)
- [Author](#author)

## Overview

Nifty Pulse studies 5-day stock selection on **55 liquid NSE stocks** (45 Nifty 50 names and 10 midcaps) using free data from 2016 to December 2026. The main target is whether a stock beats the Nifty 50 over the next 5 trading days.

| NSE factor | How the pipeline handles it |
| :--- | :--- |
| Foreign flow sensitivity | US 10-year yield and USD/INR changes |
| Oil import exposure | Brent crude returns, lagged India CPI and GDP (World Bank) |
| F&O expiry and volatility | `is_fo_expiry_week` flag and India VIX z-score |
| Delivery trading costs | 30 bps round trip in capital-aware accounting |

## Architecture

```mermaid
flowchart LR
    A["Yahoo Finance<br/>World Bank API"] --> B["data_download.py<br/>adjusted OHLC"]
    B --> C["features.py<br/>138,784 rows, 68 inputs"]
    C --> D["models.py<br/>time-series CV"]
    D --> E["strategies.py<br/>exact-capital simulation"]
    E --> F["metrics.py<br/>reports"]
    F --> G["React workbench"]
```

<details>
<summary><b>Detailed architecture</b></summary>

```mermaid
flowchart TB
    subgraph S1["1. Data: data_download.py"]
        A1["Yahoo Finance<br/>55 stocks, Nifty 50, VIX, macro"]
        A2["World Bank<br/>India CPI and GDP"]
        A3["Price adjustment and local cache"]
        A1 --> A3
        A2 --> A3
    end

    subgraph S2["2. Features: features.py"]
        B1["138,784 rows, 68 active inputs"]
        B2["Target: beats Nifty over 5 days"]
    end

    subgraph S3["3. Modeling: models.py"]
        C1["Train: 2016 to 2022<br/>4-fold time-series CV"]
        C2["Validation: 2023 to mid-2024<br/>choose model and threshold"]
        C3["Test: July 2024 to December 2026"]
        C1 -->|"5-day gap"| C2
        C2 -->|"5-day gap"| C3
    end

    subgraph S4["4. Simulation: strategies.py"]
        D1["3 ML strategies"]
        D2["Nifty timing baseline, no ML"]
        D3["Capital: ₹10 lakh<br/>Cost: 15 bps per side"]
        D1 --> D3
        D2 --> D3
    end

    subgraph S5["5. Reporting: metrics.py"]
        E1["CAGR, Sharpe, alpha, drawdown"]
        E2["Regimes and Monte Carlo"]
    end

    S1 --> S2
    S2 --> S3
    S3 --> S4
    S4 --> S5
    S5 --> W["React workbench<br/>uses its own result snapshot"]
```

Walk-forward mode repeats model selection every six months using only earlier data.

</details>

### Leakage controls

| Split | Window | Rows | Purpose |
| :--- | :--- | ---: | :--- |
| Train | 2016-03-31 to 2022-12-30 | 86,350 | Fitting and 4-fold `TimeSeriesSplit` |
| Validation | 2023-01-09 to 2024-06-28 | 19,800 | Model and threshold selection |
| Test | 2024-07-08 to 2026-12-04 | 31,809 | Out-of-sample simulation |

- A gap of at least 5 trading days separates the splits, so forward labels do not overlap.
- A test changes all data after a cutoff date and confirms that earlier features do not move.
- All random seeds are fixed at `42`.

<details>
<summary><b>Features (68 active inputs)</b></summary>

- **39 numeric:** returns and lags, technical indicators (RSI, MACD, Bollinger, ATR, ADX, stochastic, EMA ratios, OBV), NSE-specific cross-sectional features, and macro series.
- **29 dummies:** weekday, month, sector, month end, F&O expiry week, and Nifty 50 membership.
- **6 excluded:** the NSE delivery fields. The archive returned HTTP 403, so coverage is 0%. To enable them, put `sec_bhavdata_full_DDMMYYYY.csv` or `MTO_DDMMYYYY.DAT` files in `nifty-pulse/data/raw/nse_delivery_manual/`.

</details>

<details>
<summary><b>Models and strategies</b></summary>

**Classifiers:** Decision Tree, Random Forest, XGBoost, HistGradientBoosting, and a 50/50 Random Forest + XGBoost ensemble.

| Strategy | Rule |
| :--- | :--- |
| Probability Top-K Momentum | Top 10 ranked stocks, equal slots, when at least 3 clear P ≥ 0.50 |
| Vol-Filtered Risk-Managed Long | Inverse-volatility weights, −4% stop-loss, half exposure when VIX z > 1.5 |
| Market-Neutral Long-Short | Long top 8, short bottom 8 |
| Nifty 50 Timing (no ML) | Nifty above its 50-day average and VIX z ≤ 1.25 |

Idle cash earns 6.5% a year.

</details>

## Results

### Strategy comparison

*Static* uses one frozen model. *Walk-forward* refits every six months. Full output: [`strategy_comparison.csv`](nifty-pulse/outputs/simulations/strategy_comparison.csv).

| Strategy | Mode | Gross CAGR | Cost (₹) | Net CAGR | Sharpe | Alpha p-value | Max drawdown |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| Probability Top-K Momentum | Static | +8.75% | 307,643 | **-5.90%** | -0.267 | 0.2666 | -29.03% |
| Probability Top-K Momentum | Walk-forward | +17.89% | 336,543 | **+2.15%** | +0.210 | 0.9743 | -26.44% |
| Probability Top-K Momentum | Vectorized | +8.84% | 172,723 | **+1.05%** | +0.146 | 0.9180 | -23.26% |
| Vol-Filtered Risk-Managed Long | Static | +10.82% | 301,024 | **-3.07%** | -0.166 | 0.2822 | -24.99% |
| Vol-Filtered Risk-Managed Long | Walk-forward | +16.75% | 311,790 | **+2.24%** | +0.235 | 0.8486 | -22.62% |
| Vol-Filtered Risk-Managed Long | Vectorized | +7.57% | 174,775 | **-0.34%** | +0.049 | 0.6154 | -24.08% |
| Market-Neutral Long-Short | Static | +1.12% | 194,662 | **-7.62%** | -1.257 | 0.0004 [^neg] | -18.10% |
| Market-Neutral Long-Short | Walk-forward | +8.60% | 216,596 | **-0.71%** | -0.089 | 0.0783 | -13.73% |
| Market-Neutral Long-Short | Vectorized | +2.25% | 162,450 | **-4.81%** | -0.568 | 0.0377 [^neg] | -15.62% |
| Rule-Only Nifty 50 Timing | Exact capital | +3.88% | 37,073 | **+2.32%** | +0.312 | 0.5541 | -11.27% |
| Nifty 50 Buy & Hold | Benchmark | +2.36% | 0 | **+2.36%** | +0.241 | n/a | -15.77% |

[^neg]: Statistically significant, but the alpha is **negative**.

<details>
<summary><b>Monte Carlo robustness (200 slot-selection draws)</b></summary>

| Strategy | Median net CAGR | 5th to 95th percentile | Chance of beating Nifty 50 |
| :--- | ---: | ---: | ---: |
| Probability Top-K Momentum | −6.00% | −10.65% to −1.69% | 0.0% |
| Vol-Filtered Risk-Managed Long | −4.86% | −8.79% to −1.12% | 0.5% |
| Market-Neutral Long-Short | −5.14% | −8.94% to −0.98% | 0.5% |

</details>

<details>
<summary><b>Market regimes (static model, cumulative net return)</b></summary>

| Regime | Days | Nifty 50 | Top-K | Vol-Filtered | Long-Short |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Nifty above 50-day average | 290 | +44.37% | +43.06% | +36.87% | −1.73% |
| Nifty below 50-day average | 193 | −17.93% | −22.20% | −24.83% | −7.49% |
| High VIX (z > 1.25) | 113 | −10.81% | −22.19% | −9.72% | −8.80% |

</details>

<details>
<summary><b>Model comparison</b></summary>

Random Forest was chosen on validation data. Every validation AUC is below 0.5.

| Model | CV AUC | Validation AUC | Test AUC |
| :--- | ---: | ---: | ---: |
| Decision Tree | 0.4991 | 0.4968 | 0.5059 |
| **Random Forest** | 0.5121 | 0.4977 | 0.5104 |
| XGBoost | 0.5058 | 0.4839 | 0.5073 |
| HistGradientBoosting | 0.5067 | 0.4927 | 0.5097 |
| RF + XGBoost ensemble | 0.5090 | 0.4894 | 0.5084 |

</details>

<details>
<summary><b>Walk-forward folds</b></summary>

| Fold | Test window | Model | Validation AUC | Test AUC | Top-10 precision |
| :---: | :--- | :--- | ---: | ---: | ---: |
| 1 | 2024-07-08 to 2025-01-07 | Random Forest | 0.4963 | 0.4961 | 48.25% |
| 2 | 2025-01-08 to 2025-07-07 | XGBoost | 0.4972 | 0.5507 | 53.66% |
| 3 | 2025-07-08 to 2026-01-07 | XGBoost | 0.5212 | 0.4948 | 50.08% |
| 4 | 2026-01-08 to 2026-07-07 | XGBoost | 0.5227 | 0.4983 | 50.83% |
| 5 | 2026-07-08 to 2026-12-04 | XGBoost | 0.4998 | 0.5201 | 53.88% |

</details>

### Reducing turnover

The original simulator sold and rebought stocks it meant to keep. Keeping them, holding longer, and adding a rank buffer all cut costs. Top-K Momentum, static model:

| Holding period and rank buffer | Gross CAGR | Net CAGR | Cost (₹) |
| :--- | ---: | ---: | ---: |
| 5 days, forced churn (old behaviour) | +8.75% | −5.90% | 3,07,643 |
| 5 days, keep holdings | +8.51% | +0.78% | 1,73,067 |
| 5 days, buffer 10 | +9.26% | +4.31% | 1,13,147 |
| 10 days, buffer 10 | +9.90% | +6.90% | 69,923 |
| 15 days, buffer 10 | +10.94% | +8.80% | 50,957 |
| 20 days, buffer 10 | +0.94% | −0.72% | 41,184 |

> [!WARNING]
> This comparison uses the **test period**, so choosing the best row would be hindsight bias. Select settings on validation data first.

## Quick start

**Requirements:** Git, Python 3.12, and Node.js 22 for the web app.

```bash
git clone https://github.com/wimpyelio/nifty-pulse.git
cd nifty-pulse

# Add the cached market data and saved model from the bundled archive
unzip -n deliverables/nifty-pulse-complete-project.zip

cd nifty-pulse
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt

python -m unittest tests/test_pipeline_integrity.py -v
python scripts/run_pipeline.py   # offline run
```

> [!TIP]
> On Windows without `unzip`, run `tar -xkf deliverables/nifty-pulse-complete-project.zip` from the repository root.

The full run tunes several models and can take well over 5 minutes. Newer library versions can shift model scores slightly from the published snapshot.

## Command reference

Run these inside `nifty-pulse/`, after `python scripts/run_pipeline.py`.

| Goal | Flags |
| :--- | :--- |
| Download fresh data | `--live` |
| Refresh only the latest bars | `--live --incremental` |
| Skip hyperparameter tuning | `--skip-tuning` |
| Skip Monte Carlo | `--no-monte-carlo` |
| Score a past date with the saved model | `--as-of 2025-06-16 --predict-only` |
| Lower turnover | `--holding-period 10 --rank-exit-buffer 10` |
| Reproduce the old churn behaviour | `--legacy-forced-churn` |
| Use a larger universe (needs a download) | `--live --universe nifty500` |

## Notebooks

| Notebook | Covers |
| :--- | :--- |
| [01 Data exploration](nifty-pulse/notebooks/01_data_exploration.ipynb) | Missing data, sectors, benchmark and VIX history |
| [02 Feature engineering](nifty-pulse/notebooks/02_feature_engineering.ipynb) | Targets, correlations, look-ahead check |
| [03 Modeling](nifty-pulse/notebooks/03_modeling.ipynb) | ROC, calibration, importances, error audit |
| [04 Strategy simulation](nifty-pulse/notebooks/04_strategy_simulation.ipynb) | Equity, drawdown, cost sensitivity |
| [05 End to end](nifty-pulse/notebooks/05_end_to_end.ipynb) | Full run with configurable settings |

## Web workbench

The React and TypeScript app explores the published results in the browser: strategy curves, risk metrics, monthly returns, regimes, sector exposure, and a cost simulator, in light and dark themes.

```bash
# from the repository root
npm install --legacy-peer-deps
npm run dev                      # http://localhost:3000
```

> [!NOTE]
> `--legacy-peer-deps` is needed because the pinned `esbuild` range conflicts with what Vite 8 expects.

The workbench uses its own snapshot in `src/data/` and a simplified browser simulator, so its what-if figures can differ from the Python tables above.

## Testing and automation

[GitHub Actions](.github/workflows/ci.yml) runs on pushes to `main` and on pull requests.

| Suite | Checks |
| :--- | :--- |
| Python (11 tests) | Look-ahead safety, split gaps, capital reconciliation, metrics, turnover |
| TypeScript (37 tests) | Simulator, risk analytics, date ranges, navigation, search |
| Lint and build | Type check and production bundle |

<details>
<summary><b>Optional: daily data refresh with cron</b></summary>

This is a template and is not installed by the repository. It runs at 17:00 IST on a machine set to UTC, Monday to Friday.

```cron
30 11 * * 1-5 cd /path/to/nifty-pulse/nifty-pulse && .venv/bin/python scripts/run_pipeline.py --live --incremental
```

</details>

## Project structure

```text
.
├── .github/workflows/ci.yml   # Automated tests and build
├── src/                       # React workbench
├── public/                    # Fonts and static assets
├── deliverables/              # Complete project archive with cached data
├── package.json
├── LICENSE
└── nifty-pulse/               # Python research project
    ├── src/                   # Download, features, models, strategies, metrics
    ├── scripts/run_pipeline.py
    ├── notebooks/             # 01 to 05
    ├── tests/
    ├── outputs/               # Published reports and simulations
    └── requirements.txt
```

See [CHANGES.md](CHANGES.md) for the change history.

## Limitations

1. **Survivorship bias.** The universe uses current constituents, so removed or delisted stocks are missing.
2. **Benchmark mismatch.** Stock prices are dividend-adjusted but `^NSEI` is a price index, which flatters the strategies relative to it.
3. **Short selling.** The long-short strategy assumes simple shorts. In India, multi-day shorts need futures or SLBM, with different costs.
4. **Costs.** Frequent rebalancing consumes most of the gross return.
5. **Stop-loss gaps.** Real overnight gaps can fill below the −4% level.
6. **Weak signal.** Low AUC and insignificant alpha mean these results do not demonstrate a tradable edge.

## Certificate

<p align="center">
  <a href="https://datatalks.club/certificates/sma-zoomcamp/2026/a22f66652ba4d6cae5b8ec9f5ddf07162fb48a1f">
    <img src="https://certificate.datatalks.club/sma-zoomcamp/2026/a22f66652ba4d6cae5b8ec9f5ddf07162fb48a1f.png" alt="Stock Markets Analytics Zoomcamp 2026 certificate from DataTalks.Club" width="480">
  </a>
  <br>
  <sub>Stock Markets Analytics Zoomcamp 2026, DataTalks.Club. Click the certificate to verify it.</sub>
</p>

## License

The source code is released under the [MIT License](LICENSE).

The license does not cover third-party material, including market data from Yahoo Finance, World Bank data, the bundled fonts, or the course certificate. Each remains under its own terms.

## Author

**Aditya Patel** · [GitHub](https://github.com/wimpyelio) · [LinkedIn](https://www.linkedin.com/in/aditya-patel-75b4553b8/)

Built for the DataTalksClub Stock Markets Analytics Zoomcamp.