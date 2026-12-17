<div align="center">

<img src="outputs/reports/figures/nifty_pulse_hero.jpg" alt="Nifty Pulse quantitative research banner" width="100%" />

**Can machine learning beat the Nifty 50 after costs?**<br>
A reproducible, leakage-tested answer on 55 NSE stocks. Short answer: not yet, and here is exactly why.

![Python 3.10+](https://img.shields.io/badge/python-3.10%2B-1E3A5F?style=flat-square)
![Tests](https://img.shields.io/badge/integrity%20tests-6%20passing-2E7D32?style=flat-square)

55 stocks · 74 model features · 5 candidate models · 4 strategies · 597 out-of-sample trading days

[Results](#results) · [Run it](#run-it) · [Details](#details) · [Python source](nifty-pulse/src/) · [Pipeline outputs](nifty-pulse/outputs/reports/)

</div>

> [!WARNING]
> **After costs, none of the four strategies beat the Nifty 50.** The best one, a simple rule with no machine learning, earned **2.32% a year** against the index's **2.36%**. The selected model's test ROC-AUC is **0.5109**, barely above a coin flip (0.50).
>
> **Five of the 74 features are placeholders.** The NSE delivery archive returned an access error (HTTP 403), so those features hold neutral values in this run.

Research and engineering project. Not investment advice.

## Why this project exists

A trading idea can look profitable on a chart and still fail in real conditions. Nifty Pulse puts ideas through the checks that charts skip.

| Out-of-sample by design | Honest about costs | Open to inspection |
|---|---|---|
| Train, validation and test data are split by time, with embargo gaps and a test that catches future data leaking into past features. | Every trade pays 15 bps per side. Idle cash earns 6.5%. Every strategy is compared with the Nifty 50. | One script rebuilds everything. Seed 42, six integrity tests, and a web workbench for exploring the results. |

## Results

Test period: **2024-07-08 to 2026-12-04**. Start capital **₹10,00,000**. Cost **15 bps per side**. Idle cash earns **6.5% a year**. Each model is fitted once on past data, then tested on later data it never saw (the "static exact" simulation).

| Portfolio | CAGR | Sharpe vs 6.5% cash | Max drawdown | Final equity |
|---|---:|---:|---:|---:|
| Probability Top-K Momentum | −6.50% | −0.690 | −32.61% | ₹8,51,809 |
| Vol-Filtered Risk-Managed Long | −5.35% | −0.836 | −28.14% | ₹8,76,840 |
| Market-Neutral Long-Short | −4.17% | −1.700 | −12.49% | ₹9,03,339 |
| Rule-Only Nifty 50 Timing (no ML) | **+2.32%** | −0.451 | −11.27% | ₹10,54,170 |
| **Nifty 50 buy and hold** | **+2.36%** | −0.245 | −15.77% | ₹10,56,674 |

<p align="center">
  <img src="nifty-pulse/outputs/reports/figures/equity_drawdown_vs_nifty50.png" alt="Out-of-sample equity and drawdown for every strategy against the Nifty 50" width="100%" />
</p>

### What the test found

1. **Costs decided the outcome.** Before costs, Top-K Momentum earned +8.20% a year. It then paid ₹3,05,045 in trading costs and finished at −6.50%.
2. **The signal is close to noise.** Test ROC-AUC across the five models is 0.506 to 0.511. Validation AUC is below 0.50 for all five (0.4886 to 0.4976).
3. **A simple rule matched the index.** The timing rule tied the Nifty 50 on return and had a smaller drawdown (−11.27% against −15.77%).
4. **Re-rolling the portfolio does not rescue them.** In 200 Monte Carlo draws per strategy, at most 0.5% beat the Nifty 50.
5. **No positive result is significant.** No strategy with a positive CAGR is statistically significant at 5%. The only two significant alphas, both from the market-neutral strategy, are negative.

## Run it

Needs Python 3.10+ and Git. The Python project is in the inner `nifty-pulse/` folder.

```bash
# Run the integrity suite
python -m unittest tests/test_pipeline_integrity.py -v

# Rebuild reports and simulations from the local cache (offline)
python scripts/run_pipeline.py

python scripts/run_pipeline.py --live    # first run: download data (needs internet)
python scripts/run_pipeline.py           # later runs: rebuild from the local cache
python -m unittest tests/test_pipeline_integrity.py -v
```

Prefer a visual tour? From the repository root, run `npm install` then `npm run dev` and open `http://localhost:3000`.

## Details

Open what you need.

<details>
<summary><b>All 11 simulation rows:</b> static, walk-forward and vectorized modes</summary>

This is a research pipeline for cross-sectional prediction of whether a stock beats the Nifty 50 over the forward five-trading-day target window. The offline run covered 55 tickers from 2016-03-31 through 2026-12-11. There are 138,784 `(Date, Ticker)` rows and all pairs are unique; 138,509 rows are labeled and 275 are unlabeled live rows.

Sharpe is `sharpe_excess_inr`: daily returns less the 6.5% cash rate, annualized. IR is the Information Ratio against the Nifty 50. `n/a` means the benchmark is not tested against itself.

| Strategy | Mode | CAGR | IR vs Nifty | Sharpe vs 6.5% cash | Alpha t (p-value) | Max drawdown | Final equity |
|---|---|---:|---:|---:|---:|---:|---:|
| Probability Top-K Momentum | Static exact | −6.50% | −0.810 | −0.690 | −1.242 (0.2145) | −32.61% | ₹8,51,809 |
| Probability Top-K Momentum | Walk-forward | −5.83% | −0.713 | −0.647 | −1.105 (0.2698) | −32.25% | ₹8,66,377 |
| Probability Top-K Momentum | Vectorized | +0.50% | −0.126 | −0.270 | −0.191 (0.8486) | −25.06% | ₹10,11,850 |
| Vol-Filtered Risk-Managed Long | Static exact | −5.35% | −0.829 | −0.836 | −1.513 (0.1309) | −28.14% | ₹8,76,840 |
| Vol-Filtered Risk-Managed Long | Walk-forward | −5.60% | −0.825 | −0.882 | −1.560 (0.1192) | −31.29% | ₹8,71,383 |
| Vol-Filtered Risk-Managed Long | Vectorized | −2.05% | −0.451 | −0.524 | −0.808 (0.4195) | −26.14% | ₹9,52,138 |
| Market-Neutral Long-Short | Static exact | −4.17% | −0.548 | −1.700 | −2.598 (0.0096) | −12.49% | ₹9,03,339 |
| Market-Neutral Long-Short | Walk-forward | +0.23% | −0.210 | −1.006 | −1.500 (0.1342) | −9.60% | ₹10,04,504 |
| Market-Neutral Long-Short | Vectorized | −7.46% | −0.783 | −1.759 | −2.700 (0.0071) | −18.03% | ₹8,32,562 |
| Rule-Only Nifty 50 Timing | Exact capital | +2.32% | −0.056 | −0.451 | −0.592 (0.5541) | −11.27% | ₹10,54,170 |
| Nifty 50 Buy and Hold | Benchmark | +2.36% | n/a | −0.245 | n/a | −15.77% | ₹10,56,674 |

Every mode has a negative Information Ratio against the Nifty 50.

</details>

<details>
<summary><b>Cost breakdown:</b> static gross returns of +5% to +8% turned negative after costs</summary>

<br>

Gross CAGR is the zero-cost simulation. Net CAGR includes 15 bps per side.

| Strategy | Mode | Gross CAGR | Cost paid | Net CAGR |
|---|---|---:|---:|---:|
| Probability Top-K Momentum | Static exact | +8.20% | ₹3,05,045 | −6.50% |
| Probability Top-K Momentum | Walk-forward | +8.98% | ₹3,08,618 | −5.83% |
| Probability Top-K Momentum | Vectorized | +8.30% | ₹1,70,453 | +0.50% |
| Vol-Filtered Risk-Managed Long | Static exact | +8.36% | ₹2,91,277 | −5.35% |
| Vol-Filtered Risk-Managed Long | Walk-forward | +8.08% | ₹2,89,279 | −5.60% |
| Vol-Filtered Risk-Managed Long | Vectorized | +5.71% | ₹1,67,330 | −2.05% |
| Market-Neutral Long-Short | Static exact | +4.98% | ₹2,09,601 | −4.17% |
| Market-Neutral Long-Short | Walk-forward | +9.80% | ₹2,17,764 | +0.23% |
| Market-Neutral Long-Short | Vectorized | −0.27% | ₹1,60,126 | −7.46% |
| Rule-Only Nifty 50 Timing | Exact capital | +3.88% | ₹37,073 | +2.32% |
| Nifty 50 Buy and Hold | Benchmark | +2.36% | ₹0 | +2.36% |

</details>

<details>
<summary><b>Monte Carlo:</b> at most 0.5% of 200 random draws beat the Nifty 50</summary>

<br>

| Strategy | CAGR p05 | CAGR median | CAGR p95 | Draws beating Nifty 50 |
|---|---:|---:|---:|---:|
| Probability Top-K Momentum | −11.51% | −5.75% | +0.10% | 0.5% |
| Vol-Filtered Risk-Managed Long | −9.11% | −5.17% | −0.34% | 0.0% |
| Market-Neutral Long-Short | −9.01% | −5.26% | −0.91% | 0.0% |

Each ML strategy ran 200 slot-selection draws. The timing rule and the benchmark have no Monte Carlo output.

</details>

<details>
<summary><b>Walk-forward check:</b> validation AUC does not reliably carry into the next test window</summary>

<br>

The model is refitted every six months and tested on the window that follows.

| Refit date | Chosen classifier | Validation AUC | Following test AUC |
|---|---|---:|---:|
| 2024-07-08 | RandomForest | 0.4963 | 0.4961 |
| 2025-01-08 | XGBoost | 0.4972 | 0.5463 |
| 2025-07-08 | XGBoost | 0.5200 | 0.4894 |
| 2026-01-08 | XGBoost | 0.5189 | 0.4992 |
| 2026-07-08 | XGBoost | 0.4990 | 0.5238 |

</details>

<details>
<summary><b>Market regimes and tickers:</b> every strategy lagged in bull markets</summary>

<br>

**Cumulative return by regime**

| Regime | Days | Nifty 50 | Top-K | Vol-Filtered | Market-Neutral | Timing rule |
|---|---:|---:|---:|---:|---:|---:|
| Bull trend | 290 | +44.37% | +40.17% | +30.73% | +1.73% | +15.94% |
| Pullback / sideways | 193 | −17.93% | −21.64% | −25.72% | −3.23% | −13.36% |
| High-VIX stress | 113 | −10.81% | −22.33% | −9.57% | −8.16% | +5.09% |

In bull markets every strategy lagged the index. In pullbacks only the market-neutral strategy and the timing rule beat it. In high-VIX stress, the Vol-Filtered, market-neutral and timing strategies beat it.

<img src="nifty-pulse/outputs/reports/figures/regime_alpha_attribution.png" alt="Regime attribution" width="100%" />

**Largest and smallest ticker P&L (static exact)**

| Strategy | Best | P&L | Worst | P&L |
|---|---|---:|---|---:|
| Top-K Momentum | `SHRIRAMFIN.NS` | ₹51,945 | `PIIND.NS` | −₹42,854 |
| Top-K Momentum | `TRENT.NS` | ₹38,237 | `ASIANPAINT.NS` | −₹32,403 |
| Vol-Filtered | `SHRIRAMFIN.NS` | ₹30,753 | `ASIANPAINT.NS` | −₹29,898 |
| Vol-Filtered | `TRENT.NS` | ₹28,722 | `HEROMOTOCO.NS` | −₹26,797 |
| Market-Neutral | `TRENT.NS` | ₹16,519 | `DIVISLAB.NS` | −₹38,287 |
| Market-Neutral | `BPCL.NS` | ₹12,885 | `AUROPHARMA.NS` | −₹18,703 |

</details>

<details>
<summary><b>Models:</b> five candidates, RandomForest selected on validation data</summary>

<br>

The target is `beats_nifty_5d`: does the stock beat the Nifty 50 over the next five trading days? Brier score and excess-hit rate (top-decile precision) are from the test split.

| Model | CV AUC | Validation AUC | Test AUC | Threshold | Excess-hit rate | Brier |
|---|---:|---:|---:|---:|---:|---:|
| DecisionTree | 0.5025 | 0.4964 | 0.5065 | 0.48 | 51.25% | 0.2514 |
| **RandomForest** | 0.5123 | 0.4976 | 0.5109 | 0.48 | 51.47% | 0.2500 |
| XGBoost | 0.5082 | 0.4886 | 0.5111 | 0.48 | 51.78% | 0.2501 |
| HistGradientBoosting | 0.5067 | 0.4928 | 0.5061 | 0.50 | 51.60% | 0.2503 |
| Ensemble (RandomForest + XGBoost) | 0.5102 | 0.4924 | 0.5113 | 0.48 | 51.46% | 0.2500 |

The ensemble's test AUC is slightly higher, but selection uses validation data only. All test AUCs sit close to 0.5, which is little evidence of real predictive power.

<img src="nifty-pulse/outputs/reports/figures/feature_importance_models.png" alt="Model feature importance and validation results" width="100%" />

</details>

<details>
<summary><b>Strategies:</b> entry rules, sizing and risk limits</summary>

<br>

All capital-aware simulations start with ₹10,00,000, charge 15 bps per side and rebalance every five trading days. Idle cash earns 6.5% a year.

| Strategy | Rule |
|---|---|
| Probability Top-K Momentum | Ranks eligible stocks by model score and holds up to 10 positions. New entries need at least 3 names with predicted probability of 0.50 or more, otherwise capital stays in cash. |
| Vol-Filtered Risk-Managed Long | Same entry gate, volatility-aware sizing, a −4% stop per trade, and half exposure when the India VIX z-score is above 1.5. |
| Market-Neutral Long-Short | Up to 8 long and 8 short names, subject to the same breadth gate. |
| Rule-Only Nifty 50 Timing | Holds the Nifty when its SMA50 ratio is zero or positive, half exposure above the VIX stress level, and cash when below the SMA50. No ML. |

The test predictions cover 597 trading dates. The breadth gate blocked new entries on 4 of 120 rebalance opportunities. Average open positions in the static exact simulations: 9.65 (Top-K), 8.85 (Vol-Filtered) and 9.65 (Market-Neutral).

</details>

<details>
<summary><b>Features:</b> 44 numeric and 30 dummy inputs, five of them placeholders</summary>

<br>

| Numeric group | Count |
|---|---:|
| Returns and lags | 9 |
| Technical indicators | 16 |
| NSE-specific engineered | 7 |
| NSE delivery microstructure | 5 |
| Macro and alternative | 7 |
| **Numeric total** | **44** |
| Dummy variables (calendar, sector) | 30 |
| **Total model inputs** | **74** |

Four target columns are carried separately and are not model inputs.

**Delivery data:** the archive returned HTTP 403, so the report records 0 delivery rows, 0 covered trading days and 0.0% coverage. The five delivery features use a neutral fallback and carry no measured signal.

</details>

<details>
<summary><b>Data, splits and leakage controls:</b> chronological splits with embargo gaps</summary>

<br>

The offline run covers 55 tickers from 2016-03-31 to 2026-12-11: 138,784 unique `(Date, Ticker)` rows, of which 138,509 are labeled and 275 are live rows without labels.

| Split | Dates | Trading days | Rows |
|---|---|---:|---:|
| Train | 2016-03-31 to 2022-12-30 | 1,570 | 86,350 |
| Validation | 2023-01-09 to 2024-06-28 | 360 | 19,800 |
| Test | 2024-07-08 to 2026-12-04 | 597 | 31,809 |

The six integrity tests in [`test_pipeline_integrity.py`](nifty-pulse/tests/test_pipeline_integrity.py) check:

1. Changing prices, macro or delivery data after a cutoff leaves earlier feature rows unchanged.
2. The NSE delivery file parsers and delivery ratios.
3. Splits are chronological and non-overlapping, with embargo gaps.
4. Cash accrual, ranking allocation and capital reconcile to the paisa.
5. Benchmark-relative statistics, costs, Monte Carlo fields, and undefined metrics for cash-only portfolios.
6. Historical replay gives consistent results across three dates.

</details>

<details>
<summary><b>How it works:</b> from raw data to simulation report</summary>

<br>

```mermaid
flowchart LR
    A["Market data<br/>local or live"] --> B["data_download.py"]
    B --> C["features.py"]
    C --> D["models.py"]
    D --> E["strategies.py"]
    E --> F["metrics.py"]
    F --> G["Reports, simulations,<br/>predictions"]
    H["config.py"] -.-> B
    H -.-> C
    H -.-> D
    H -.-> E
    H -.-> F
```

`pipeline.py` runs the stages in order, and `scripts/run_pipeline.py` is the command-line entry point. `config.py` holds the shared settings.

| Option | What it does |
|---|---|
| `--live` | Download fresh data |
| `--incremental` | Refresh an existing cache (use with `--live`) |
| `--skip-tuning` | Skip hyperparameter search |
| `--no-monte-carlo` | Skip the Monte Carlo runs |
| `--as-of YYYY-MM-DD --predict-only` | Score a past date with the saved model and write `outputs/predictions/latest_signals.csv` |

`--as-of` needs a model saved by an earlier run, because the `models/` folder is not committed.

</details>

<details>
<summary>Limitations</summary>

<br>

- **Survivorship bias:** the 55-stock universe has no point-in-time membership, so removed or delisted securities are missing.
- **Short selling:** the market-neutral simulation charges the normal per-side cost on short legs. Real multi-day NSE shorts need futures or securities lending, and margin, lot sizes and borrow fees are not modeled.
- **Turnover:** the five-day cadence generates the costs shown above. Gross returns do not show that a strategy can be traded profitably.
- **Static against walk-forward:** a single fitted model and periodically refitted models give different results. Neither has a significant positive net alpha.
- **Stop-loss execution:** the stop uses daily OHLC data. Overnight gaps and fills below the stop price are not modeled.
- **Delivery data:** no delivery rows were loaded, so the delivery features are placeholders.
- **Cash assumption:** idle cash earns a fixed 6.5%, which is a proxy and not a real T-bill account. The Nifty benchmark gets no cash allocation.
- **One test window:** a single period does not show how the models would behave in other markets.

</details>

<details>
<summary><b>What changed from v2 to v3.0:</b> results got worse, and the README says so</summary>

The following are templates only; no scheduled workflow is tracked in this repository. The flags below are present in `scripts/run_pipeline.py`. Live scheduling requires network access. A GitHub-hosted runner has no persistent local parquet cache unless one is configured.

| Strategy | v2 README CAGR | v3.0 CAGR (static exact) |
|---|---:|---:|
| Probability Top-K Momentum | −0.08% | −6.50% |
| Vol-Filtered Risk-Managed Long | −0.34% | −5.35% |
| Market-Neutral Long-Short | +0.03% | −4.17% |
| Nifty 50 Buy and Hold | +2.36% | +2.36% |

The v2 figures come from Git history (`git show 0de8be2:nifty-pulse/README.md`). v3.0 changed the target from "stock rises" to "stock beats the Nifty 50", added cash interest, new benchmark-relative statistics, walk-forward refits and a timing-rule baseline. The older claims are not carried forward.

</details>

<details>
<summary><b>Automation:</b> templates for a daily run (no workflow is committed)</summary>

<br>

Live scheduling needs network access. A GitHub-hosted runner has no local data cache unless you configure one.

**Cron** (assumes a persistent checkout and a UTC clock, so 11:30 UTC is 17:00 IST)

```cron
30 11 * * 1-5 cd /path/to/nifty-pulse/nifty-pulse && python scripts/run_pipeline.py --live --incremental >> outputs/reports/cron_run.log 2>&1
```

**GitHub Actions** step, after checkout and dependency installation

```yaml
- name: Run live pipeline
  run: cd nifty-pulse && python scripts/run_pipeline.py --live --skip-tuning
```

</details>

<details>
<summary><b>Web workbench:</b> React and TypeScript app for exploring the results</summary>

| Theme | Screenshot |
|---|---|
| Light | ![Light workbench screenshot](outputs/reports/figures/workbench_light.png) |
| Dark | ![Dark workbench screenshot](outputs/reports/figures/workbench_dark.png) |

The workbench lives at the repository root, outside the Python project: [`src/App.tsx`](src/App.tsx), with report snapshots in [`src/data/`](src/data/). Run it from the repository root:

```bash
npm install
npm run dev     # http://localhost:3000
```

| Light theme | Dark theme |
|---|---|
| <img src="nifty-pulse/outputs/reports/figures/workbench_light.png" alt="Workbench, light theme" width="100%" /> | <img src="nifty-pulse/outputs/reports/figures/workbench_dark.png" alt="Workbench, dark theme" width="100%" /> |

Hosted version: [nifty-pulse.netlify.app](https://nifty-pulse.netlify.app/)

</details>

<details>
<summary><b>Notebooks and repository layout</b></summary>

<br>

| Notebook | Covers |
|---|---|
| `01_data_exploration` | Stocks, benchmark and macro data audit |
| `02_feature_engineering` | Feature panel and targets |
| `03_modeling` | Splits, tuning, threshold selection |
| `04_strategy_simulation` | Simulations and regime attribution |
| `05_end_to_end` | The whole pipeline |

```text
.
├── src/  public/              # React workbench
└── nifty-pulse/               # Python research pipeline
    ├── src/                   # config, data_download, features, models,
    │                          # strategies, metrics, pipeline
    ├── scripts/run_pipeline.py
    ├── notebooks/             # 01 to 05
    ├── tests/test_pipeline_integrity.py
    ├── outputs/               # predictions, reports, figures, simulations
    ├── data/                  # local cache, not committed
    └── models/                # saved model, not committed
```

This layout follows the tracked Python project tree. The generated model and parquet data are local artifacts, not tracked source files.

<details>
<summary><b>Where each number comes from</b></summary>

<br>

| Section | File | Fields |
|---|---|---|
| Results, cost breakdown, simulation rows | `nifty-pulse/outputs/simulations/strategy_comparison.csv` | `cagr_pct`, `gross_cagr_pct`, `total_cost_paid_inr`, `information_ratio`, `sharpe_excess_inr`, `alpha_t_stat`, `alpha_p_value`, `max_drawdown_pct`, `final_equity_inr`, `avg_open_positions` |
| Monte Carlo | `nifty-pulse/outputs/reports/pipeline_summary.json` | `simulation.strategies.*.monte_carlo` |
| Models, walk-forward | `nifty-pulse/outputs/reports/pipeline_summary.json` | `modeling.models[]`, `modeling.walk_forward.folds[]` |
| Regimes, tickers | `nifty-pulse/outputs/reports/pipeline_summary.json` | `regime_attribution[]`, `ticker_attribution[]` |
| Data, features, delivery | `nifty-pulse/outputs/reports/eda_summary.json` | `total_rows`, `labeled_rows`, `feature_counts`, `delivery_coverage` |
| Settings | `nifty-pulse/src/config.py` | cash rate, costs, holding period, seed |

</details>

## Author

**Aditya Patel** · [GitHub](https://github.com/wimpyelio) · [LinkedIn](https://www.linkedin.com/in/aditya-patel-75b4553b8/)

Built for the DataTalksClub Stock Markets Analytics Zoomcamp.