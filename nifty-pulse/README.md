<div align="center">

<img src="outputs/reports/figures/nifty_pulse_hero.jpg" alt="Nifty Pulse quantitative research banner" width="100%" />

# NIFTY PULSE
### Reproducible, out-of-sample research on NSE equities

**55 stocks · 74 model features · 5 candidate models · 4 strategies (3 ML + 1 timing rule)**

[Results](#01--results) · [Run it](#03--run-it) · [Details](#04--details) · [Python source](src/) · [Pipeline outputs](outputs/reports/)

</div>

> [!WARNING]
> **The strategies do not beat Nifty 50 after costs.** The best strategy is the rule-only timing baseline at **2.32% CAGR**, below the benchmark's **2.36%**. The validation-selected RandomForest has **0.5109 test ROC-AUC**. The ensemble's test AUC is 0.5113, but the model-selection rule uses validation data, not test results.

Research and engineering demonstration only; this project is not investment advice.

## 01 — Results

All rows use the generated out-of-sample simulation report. The risk-adjusted Sharpe column is `sharpe_excess_inr`: daily portfolio returns less the configured annual cash rate, annualized. Information Ratio (`IR`) is relative to Nifty 50. `n/a` for the index's IR and alpha statistics means the benchmark is not tested against itself (zero tracking error).

| Strategy | Simulation mode | CAGR | IR vs Nifty | Sharpe vs 6.5% cash rate | Alpha t (p-value) | Max drawdown | Final equity |
|---|---|---:|---:|---:|---:|---:|---:|
| Probability Top-K Momentum | Static exact | -6.50% | -0.810 | -0.690 | -1.242 (0.2145) | -32.61% | ₹851,809.15 |
| Probability Top-K Momentum | Walk-forward | -5.83% | -0.713 | -0.647 | -1.105 (0.2698) | -32.25% | ₹866,377.03 |
| Probability Top-K Momentum | Vectorized | +0.50% | -0.126 | -0.270 | -0.191 (0.8486) | -25.06% | ₹1,011,850.22 |
| Vol-Filtered Risk-Managed Long | Static exact | -5.35% | -0.829 | -0.836 | -1.513 (0.1309) | -28.14% | ₹876,840.46 |
| Vol-Filtered Risk-Managed Long | Walk-forward | -5.60% | -0.825 | -0.882 | -1.560 (0.1192) | -31.29% | ₹871,382.95 |
| Vol-Filtered Risk-Managed Long | Vectorized | -2.05% | -0.451 | -0.524 | -0.808 (0.4195) | -26.14% | ₹952,138.06 |
| Market-Neutral Long-Short | Static exact | -4.17% | -0.548 | -1.700 | -2.598 (0.0096) | -12.49% | ₹903,338.88 |
| Market-Neutral Long-Short | Walk-forward | +0.23% | -0.210 | -1.006 | -1.500 (0.1342) | -9.60% | ₹1,004,503.84 |
| Market-Neutral Long-Short | Vectorized | -7.46% | -0.783 | -1.759 | -2.700 (0.0071) | -18.03% | ₹832,561.61 |
| Rule-Only Nifty 50 Timing | Exact capital | +2.32% | -0.056 | -0.451 | -0.592 (0.5541) | -11.27% | ₹1,054,169.87 |
| Nifty 50 Buy & Hold | Benchmark | +2.36% | n/a | -0.245 | n/a (benchmark) | -15.77% | ₹1,056,674.28 |

**Source:** `outputs/simulations/strategy_comparison.csv`; fields `strategy`, `simulation_mode`, `cagr_pct`, `information_ratio`, `sharpe_excess_inr`, `alpha_t_stat`, `alpha_p_value`, `max_drawdown_pct`, and `final_equity_inr`.

Every strategy mode has a negative Information Ratio versus Nifty 50. Only Market-Neutral Static Exact and Market-Neutral Vectorized have `|alpha t| > 2`; both are significantly negative, not positive. No positive-CAGR strategy is statistically significant at the 5% level.

![Generated out-of-sample equity and drawdown comparison](outputs/reports/figures/equity_drawdown_vs_nifty50.png)

### Monte Carlo spread

| Strategy | CAGR p05 | CAGR median | CAGR p95 | Draws beating Nifty 50 |
|---|---:|---:|---:|---:|
| Probability Top-K Momentum | -11.51% | -5.75% | +0.10% | 0.5% |
| Vol-Filtered Risk-Managed Long | -9.11% | -5.17% | -0.34% | 0.0% |
| Market-Neutral Long-Short | -9.01% | -5.26% | -0.91% | 0.0% |

The pipeline ran 200 slot-selection draws for each ML strategy. The timing rule and buy-and-hold benchmark do not have Monte Carlo outputs; the pipeline does not compute those entries.

**Source:** `outputs/reports/pipeline_summary.json`; fields `simulation.strategies.*.monte_carlo.runs`, `cagr_p05_pct`, `cagr_median_pct`, `cagr_p95_pct`, and `benchmark_beating_prob`.

### Cost decomposition

Gross CAGR is the zero-cost simulation; net CAGR includes the simulated transaction costs. Every simulation mode emitted by the comparison report is shown.

| Strategy | Mode | Gross CAGR (0 bps) | Cost paid | Net CAGR |
|---|---|---:|---:|---:|
| Probability Top-K Momentum | Static exact | +8.20% | ₹305,045.39 | -6.50% |
| Probability Top-K Momentum | Walk-forward | +8.98% | ₹308,618.19 | -5.83% |
| Probability Top-K Momentum | Vectorized | +8.30% | ₹170,452.79 | +0.50% |
| Vol-Filtered Risk-Managed Long | Static exact | +8.36% | ₹291,276.78 | -5.35% |
| Vol-Filtered Risk-Managed Long | Walk-forward | +8.08% | ₹289,278.73 | -5.60% |
| Vol-Filtered Risk-Managed Long | Vectorized | +5.71% | ₹167,329.62 | -2.05% |
| Market-Neutral Long-Short | Static exact | +4.98% | ₹209,600.73 | -4.17% |
| Market-Neutral Long-Short | Walk-forward | +9.80% | ₹217,764.48 | +0.23% |
| Market-Neutral Long-Short | Vectorized | -0.27% | ₹160,126.16 | -7.46% |
| Rule-Only Nifty 50 Timing | Exact capital | +3.88% | ₹37,073.24 | +2.32% |
| Nifty 50 Buy & Hold | Benchmark | +2.36% | ₹0.00 | +2.36% |

**Source:** `outputs/simulations/strategy_comparison.csv`; fields `gross_cagr_pct`, `total_cost_paid_inr`, and `cagr_pct`.

### Walk-forward validation decay

| Refit date | Chosen classifier | Validation AUC | Following test AUC |
|---|---|---:|---:|
| 2024-07-08 | RandomForest | 0.4963 | 0.4961 |
| 2025-01-08 | XGBoost | 0.4972 | 0.5463 |
| 2025-07-08 | XGBoost | 0.5200 | 0.4894 |
| 2026-01-08 | XGBoost | 0.5189 | 0.4992 |
| 2026-07-08 | XGBoost | 0.4990 | 0.5238 |

Validation AUC varies by refit window and does not consistently carry into the following test window.

**Source:** `outputs/reports/pipeline_summary.json`; fields `modeling.walk_forward.folds[].refit_date`, `chosen_classifier`, `val_auc`, and `test_auc`.

## 02 — What changed in v3.0

This comparison uses the older v2 results recorded in Git history and the current static exact-capital simulation. The historical README values are not outputs of this session; the current column is from the generated comparison CSV.

| Strategy | v2 README CAGR | Current v3.0 CAGR |
|---|---:|---:|
| Probability Top-K Momentum | -0.08% | -6.50% |
| Vol-Filtered Risk-Managed Long | -0.34% | -5.35% |
| Market-Neutral Long-Short | +0.03% | -4.17% |
| Nifty 50 Buy & Hold | +2.36% | +2.36% |

**Sources:** historical values from `git show 0de8be2:nifty-pulse/README.md`; current values from `outputs/simulations/strategy_comparison.csv`, selecting the `Static Exact` rows and the benchmark row. The current strategy results are worse than the historical README figures; this README reports that change rather than carrying forward the older claims.

## 03 — Run it

Run these commands from the `nifty-pulse/` directory, with dependencies from `requirements.txt` installed:

```bash
# Run the integrity suite
python -m unittest tests/test_pipeline_integrity.py -v

# Rebuild reports and simulations from the local cache (offline)
python scripts/run_pipeline.py

# Replay a real semi-annual refit date using the saved model
python scripts/run_pipeline.py --as-of 2025-01-08 --predict-only
```

All three commands were run successfully in this session. The integrity suite contains six tests, not five. The `--as-of` command uses the saved model and writes `outputs/predictions/latest_signals.csv`. Use `--live` to download data when a local cache is unavailable. The generated plots are in `outputs/reports/figures/`; this project does not have an `outputs/figures/` directory.

## 04 — Details

<details>
<summary>Context and data</summary>

This is a research pipeline for cross-sectional prediction of whether a stock beats the Nifty 50 over the forward five-trading-day target window. The offline run covered 55 tickers from 2016-03-31 through 2026-12-11. There are 138,784 `(Date, Ticker)` rows and all pairs are unique; 138,509 rows are labeled and 275 are unlabeled live rows.

The loaded delivery data has no observations: the report records zero delivery rows, zero covered trading days, and 0.0% coverage, with status `archive_blocked_403_neutral_fallback`. The delivery-cache start date is **n/a (not computed by the pipeline because no delivery frame was loaded)**. Do not interpret delivery features as measured delivery signals in this run.

**Sources:** `outputs/reports/eda_summary.json` fields `total_rows`, `labeled_rows`, `unlabeled_live_rows`, `unique_tickers`, `date_start`, `date_end`, and `delivery_coverage`; `data/processed/unified_nse_features.parquet` for unique `(Date, Ticker)` pairs. `data/raw/nse_delivery.parquet` was absent.

</details>

<details>
<summary>Architecture</summary>

```mermaid
flowchart LR
    A[Local or live market data] --> B[data_download.py]
    B --> C[features.py]
    C --> D[models.py]
    D --> E[strategies.py]
    E --> F[metrics.py]
    F --> G[Reports, simulations, predictions]
    H[config.py] --> B
    H --> C
    H --> D
    H --> E
    H --> F
    I[scripts/run_pipeline.py] --> J[pipeline.py]
    J --> B
    J --> C
    J --> D
    J --> E
    J --> F
```

`pipeline.py` orchestrates the stages; `scripts/run_pipeline.py` exposes offline, live, incremental, and historical replay modes. `config.py` holds shared settings. Core implementation files are `src/data_download.py`, `src/features.py`, `src/models.py`, `src/strategies.py`, and `src/metrics.py`.

</details>

<details>
<summary>Leakage controls and data splits</summary>

The integrity suite verifies these six behaviors; all six passed:

- `test_zero_lookahead_future_mutation_invariance`: changing prices, macro, and delivery observations after a cutoff leaves earlier feature rows unchanged.
- `test_delivery_archive_parsers_and_features`: checks the NSE CSV and MTO parsers and delivery-ratio values.
- `test_chronological_embargo_split_separation`: requires chronological, non-overlapping splits with embargo gaps.
- `test_cash_leg_paisa_reconciliation_and_ranking_allocation`: checks cash accrual, ranking allocation, and capital reconciliation.
- `test_new_benchmark_alpha_cost_mc_and_empty_cash_metrics`: checks benchmark-relative statistics, costs, Monte Carlo fields, and undefined cash-only metrics.
- `test_as_of_replay_mode_integrity_3_dates`: checks historical replay consistency across dates.

The actual panel split emitted by the pipeline is:

| Split | Date range | Rows | Trading days |
|---|---|---:|---:|
| Train | 2016-03-31 to 2022-12-30 | 86,350 | 1,570 |
| Validation | 2023-01-09 to 2024-06-28 | 19,800 | 360 |
| Test | 2024-07-08 to 2026-12-04 | 31,809 | 597 |

**Sources:** test names and behavior from `tests/test_pipeline_integrity.py`; split fields `splits.train`, `splits.validation`, and `splits.test` in `outputs/reports/pipeline_summary.json`.

</details>

<details>
<summary>Features</summary>

The panel has 44 numeric inputs and 30 dummy inputs, for 74 model features. Four target columns are carried separately and are not included in that feature total.

| Numeric feature group | Count |
|---|---:|
| Returns & Lags | 9 |
| Technical Indicators | 16 |
| Novel NSE Engineered | 7 |
| NSE Delivery Microstructure | 5 |
| Macro & Alternative | 7 |
| **Numeric total** | **44** |
| Dummy variables | 30 |
| **Total model inputs** | **74** |

Groups include backward returns and lags, technical indicators, Nifty-relative and cross-sectional signals, delivery-derived features, cross-market macro data, calendar indicators, and sector dummies. The delivery-derived columns in this run use the documented neutral fallback because the delivery archive had no observations.

**Sources:** `outputs/reports/eda_summary.json` field `feature_counts`; `src/features.py` catalog `NUMERIC_FEATURE_CATALOG`; `outputs/reports/pipeline_summary.json` field `feature_groups`.

</details>

<details>
<summary>Models</summary>

The primary target is `beats_nifty_5d`. Excess-hit rate below is top-decile precision on that target. The threshold is each model's reported `optimal_threshold`; Brier score and excess-hit rate are from the test split.

| Model | CV AUC | Validation AUC | Test AUC | Threshold | Test excess-hit rate | Test Brier |
|---|---:|---:|---:|---:|---:|---:|
| DecisionTree | 0.5025 | 0.4964 | 0.5065 | 0.48 | 51.25% | 0.2514 |
| RandomForest | 0.5123 | 0.4976 | 0.5109 | 0.48 | 51.47% | 0.2500 |
| XGBoost | 0.5082 | 0.4886 | 0.5111 | 0.48 | 51.78% | 0.2501 |
| HistGradientBoosting | 0.5067 | 0.4928 | 0.5061 | 0.50 | 51.60% | 0.2503 |
| Ensemble_RF_XGB | 0.5102 | 0.4924 | 0.5113 | 0.48 | 51.46% | 0.2500 |

RandomForest is the validation-selected model. The ensemble's slightly higher test AUC is reported for completeness and was not used to select the model. The test AUCs are close to 0.5; the observed classification results provide little evidence of strong predictive discrimination.

![Model feature importance and validation results](outputs/reports/figures/feature_importance_models.png)

**Source:** `outputs/reports/pipeline_summary.json`; fields `modeling.best_model_name`, `modeling.models[].cv_roc_auc`, `validation.roc_auc`, `test.roc_auc`, `optimal_threshold`, `test.precision_at_top10_pct`, and `test.brier_score`.

</details>

<details>
<summary>Strategies and simulation rules</summary>

All capital-aware simulations start with ₹1,000,000. The configured cash rate is 6.5% annualized; transaction costs are 15 basis points per side; the rebalance and holding cadence is five trading days.

- **Probability Top-K Momentum:** ranks eligible stocks by the model score and allocates up to ten concurrent positions. New entries require at least three names with predicted probability of at least 0.50; otherwise capital stays in the cash leg.
- **Vol-Filtered Risk-Managed Long:** applies the same entry gate, volatility-aware sizing, a -4% trade-level stop, and halves exposure when India VIX z-score exceeds 1.5.
- **Market-Neutral Long-Short:** ranks long and short sides with up to eight names on each side, subject to the entry breadth gate.
- **Rule-Only Nifty 50 Timing:** holds the Nifty proxy when its SMA50 ratio is non-negative; uses half exposure above the VIX stress threshold and otherwise holds the cash leg when below the SMA50.

The saved test predictions contain 597 trading dates. The breadth gate blocked new entries on 4 of 120 rebalance opportunities. Mean open positions in static exact-capital simulations were 9.65 for Top-K, 8.85 for Vol-Filtered, and 9.65 for Market-Neutral.

**Sources:** parameters from `src/config.py` and `outputs/reports/pipeline_summary.json` field `config`; rules from `src/strategies.py`; gate count computed from `outputs/predictions/test_predictions.parquet` using the configured probability floor, minimum breadth, and holding cadence; mean positions from `outputs/simulations/strategy_comparison.csv` field `avg_open_positions`.

</details>

<details>
<summary>More results: regime, ticker, and vectorized simulations</summary>

Regime returns are cumulative strategy and benchmark returns within each reported test-period regime.

| Strategy | Regime | Days | Strategy return | Nifty return | Excess |
|---|---|---:|---:|---:|---:|
| Top-K Momentum | Bull Trend | 290 | +40.17% | +44.37% | -4.21% |
| Top-K Momentum | Pullback / Sideways | 193 | -21.64% | -17.93% | -3.70% |
| Top-K Momentum | High-VIX Stress | 113 | -22.33% | -10.81% | -11.52% |
| Vol-Filtered | Bull Trend | 290 | +30.73% | +44.37% | -13.64% |
| Vol-Filtered | Pullback / Sideways | 193 | -25.72% | -17.93% | -7.79% |
| Vol-Filtered | High-VIX Stress | 113 | -9.57% | -10.81% | +1.25% |
| Market-Neutral L/S | Bull Trend | 290 | +1.73% | +44.37% | -42.64% |
| Market-Neutral L/S | Pullback / Sideways | 193 | -3.23% | -17.93% | +14.71% |
| Market-Neutral L/S | High-VIX Stress | 113 | -8.16% | -10.81% | +2.66% |
| Timing baseline | Bull Trend | 290 | +15.94% | +44.37% | -28.43% |
| Timing baseline | Pullback / Sideways | 193 | -13.36% | -17.93% | +4.58% |
| Timing baseline | High-VIX Stress | 113 | +5.09% | -10.81% | +15.91% |

**Source:** `outputs/reports/pipeline_summary.json`; fields `simulation.strategies.*.regime_attribution[].regime`, `trading_days`, `strategy_cum_return_pct`, `benchmark_cum_return_pct`, and `excess_return_pct`.

The following rows show the two largest and two smallest ticker P&L contributions in each ML strategy's attribution output:

| Strategy | Attribution | Ticker | Trades | Win rate | Total P&L |
|---|---|---|---:|---:|---:|
| Top-K Momentum | Highest | SHRIRAMFIN.NS | 37 | 54.05% | ₹51,944.71 |
| Top-K Momentum | Highest | TRENT.NS | 56 | 46.43% | ₹38,237.02 |
| Top-K Momentum | Lowest | PIIND.NS | 40 | 37.50% | -₹42,853.67 |
| Top-K Momentum | Lowest | ASIANPAINT.NS | 27 | 33.33% | -₹32,403.23 |
| Vol-Filtered | Highest | SHRIRAMFIN.NS | 37 | 54.05% | ₹30,752.83 |
| Vol-Filtered | Highest | TRENT.NS | 56 | 44.64% | ₹28,722.25 |
| Vol-Filtered | Lowest | ASIANPAINT.NS | 27 | 33.33% | -₹29,897.75 |
| Vol-Filtered | Lowest | HEROMOTOCO.NS | 18 | 16.67% | -₹26,796.63 |
| Market-Neutral L/S | Highest | TRENT.NS | 49 | 46.94% | ₹16,518.50 |
| Market-Neutral L/S | Highest | BPCL.NS | 11 | 81.82% | ₹12,885.14 |
| Market-Neutral L/S | Lowest | DIVISLAB.NS | 57 | 35.09% | -₹38,287.41 |
| Market-Neutral L/S | Lowest | AUROPHARMA.NS | 73 | 46.58% | -₹18,703.31 |

**Source:** `outputs/reports/pipeline_summary.json`; fields `simulation.strategies.*.ticker_attribution[].ticker`, `trades`, `win_rate_pct`, and `total_pnl_inr`.

The vectorized table is included separately for direct comparison with the capital-aware results:

| Strategy | Gross CAGR | Cost paid | Net CAGR | Max drawdown | Final equity |
|---|---:|---:|---:|---:|---:|
| Probability Top-K Momentum | +8.30% | ₹170,452.79 | +0.50% | -25.06% | ₹1,011,850.22 |
| Vol-Filtered Risk-Managed Long | +5.71% | ₹167,329.62 | -2.05% | -26.14% | ₹952,138.06 |
| Market-Neutral Long-Short | -0.27% | ₹160,126.16 | -7.46% | -18.03% | ₹832,561.61 |

**Source:** `outputs/simulations/strategy_comparison.csv`; rows with `simulation_mode=Vectorized` and fields `gross_cagr_pct`, `total_cost_paid_inr`, `cagr_pct`, `max_drawdown_pct`, and `final_equity_inr`.

![Regime attribution](outputs/reports/figures/regime_alpha_attribution.png)

</details>

<details>
<summary>Limitations</summary>

- **Survivorship bias:** the current 55-ticker universe does not provide point-in-time historical membership for delisted or removed securities.
- **Short-selling mechanics:** the market-neutral simulation models short legs at the configured per-side cost. Real multi-day NSE shorts require futures or securities lending and borrowing; margin, lot sizing, and borrow fees are not modeled.
- **Turnover and transaction costs:** the five-day cadence incurs the costs shown in the cost table. Gross returns do not establish that the net strategy is tradable or profitable.
- **Static versus walk-forward models:** the single fitted model and periodically refitted models have different results; neither has a positive, significant net alpha in this run.
- **Stop execution:** the Vol-Filtered stop uses daily OHLC observations. Overnight gaps and real execution below the stop price are not modeled.
- **Delivery data:** no delivery archive rows were loaded, so delivery coverage start is unavailable and delivery-derived features use the neutral fallback.
- **Cash return assumption:** idle cash is credited at the configured 6.5% annual rate, so it is not treated as zero-return cash drag. This is a fixed proxy, not a realized T-bill account; the benchmark does not receive a cash allocation.

</details>

### Automation

The following are templates only; no scheduled workflow is tracked in this repository. The flags below are present in `scripts/run_pipeline.py`. Live scheduling requires network access. A GitHub-hosted runner has no persistent local parquet cache unless one is configured.

Cron example for a persistent checkout:

```cron
30 11 * * 1-5 cd /path/to/repository/nifty-pulse && python scripts/run_pipeline.py --live --incremental >> outputs/reports/cron_run.log 2>&1
```

GitHub Actions job step after checkout and dependency installation:

```yaml
- name: Run live pipeline
  run: cd nifty-pulse && python scripts/run_pipeline.py --live --skip-tuning
```

The CLI also supports `--no-monte-carlo`, `--as-of YYYY-MM-DD`, and `--predict-only` (the last requires `--as-of`). `--incremental` is intended for a checkout with an existing local cache.

### Web workbench

The companion React and TypeScript workbench is at the repository root, outside this Python project: [frontend entry](../src/App.tsx), with its checked-in report snapshots in [frontend data](../src/data/). The Python project's tracked screenshots are:

| Theme | Screenshot |
|---|---|
| Light | ![Light workbench screenshot](outputs/reports/figures/workbench_light.png) |
| Dark | ![Dark workbench screenshot](outputs/reports/figures/workbench_dark.png) |

The screenshots are existing workbench assets; the three quantitative charts above were regenerated from this session's pipeline outputs.

### Repository layout

```text
nifty-pulse/
├── CHANGES.md
├── README.md
├── requirements.txt
├── data/
│   ├── raw/                 # Local market-data cache; not committed
│   └── processed/           # Generated feature panel; not committed
├── models/                  # Saved model artifact; not committed
├── notebooks/
│   ├── 01_data_exploration.ipynb
│   ├── 02_feature_engineering.ipynb
│   ├── 03_modeling.ipynb
│   ├── 04_strategy_simulation.ipynb
│   └── 05_end_to_end.ipynb
├── outputs/
│   ├── predictions/
│   ├── reports/
│   │   └── figures/
│   └── simulations/
├── scripts/
│   └── run_pipeline.py
├── src/
│   ├── config.py
│   ├── data_download.py
│   ├── features.py
│   ├── metrics.py
│   ├── models.py
│   ├── pipeline.py
│   └── strategies.py
└── tests/
    └── test_pipeline_integrity.py
```

This layout follows the tracked Python project tree. The generated model and parquet data are local artifacts, not tracked source files.

### Author

Aditya Patel · [GitHub](https://github.com/wimpyelio) · [Repository](https://github.com/wimpyelio/nifty-pulse)
