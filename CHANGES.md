# Changelog — Nifty Pulse Quantitative Research Workbench

## Latest Updates (Turnover Reduction, Delivery Exclusion, Universe Expansion & Notebooks)

### 1. Forced Self-Churn Fix & Turnover Controls (`nifty-pulse/src/strategies.py`, `src/utils/simulator.ts`, `src/components/SimulatorView.tsx`)
- Identified and fixed forced exit+re-buy churn in `run_exact_capital_simulation()` where continuing holdings were sold at 15 bps and immediately re-bought at 15 bps (`₹3,07,643` exact cost vs `₹1,72,723` vectorized).
- Added `retain_held` (default `True`; `False` reproduces legacy forced-churn via `--legacy-forced-churn`), `holding_period_days` (`5/10/15/20`), `rank_exit_buffer` (`0/5/10/15`), and `run_turnover_ablation()`.
- Verified on the real 120-period `simulator_periods.json` (`2024-07-08 → 2026-12-04`): retaining held positions alone cuts friction `44.0%` (`₹2,98,662 → ₹1,67,310`); `10d buf=10` cuts `76.7%` (`₹69,582`, Net CAGR `+6.84%`, Net Sharpe `+0.094`); `15d buf=10` cuts `83.0%` (`₹50,685`, Net CAGR `+8.68%`, Net Sharpe `+0.196`).
- Synced `SimulatorView.tsx` with Holding Horizon (`5d/10d/15d/20d`), Rank Hysteresis Buffer (`+0/+5/+10/+15`), Retain Continuing Positions toggle, live Friction Paid / Cost Saved strip, and clickable Turnover Reduction Ablation table.

### 2. Blocked NSE Delivery Feature Exclusion (`nifty-pulse/src/features.py`, `nifty-pulse/src/data_download.py`, `src/components/ModelsFeaturesView.tsx`)
- Added `select_active_model_features()` to drop all 5 zero-variance delivery numeric columns + `has_delivery_data` when `coverage_pct < 5.0%` and log them in `excluded_features_detail` (wired in `src/pipeline.py` and `--keep-unavailable-delivery` override flag).
- Added `load_manual_delivery_csvs()` scanning `data/raw/nse_delivery_manual/` so user-downloaded NSE bhavdata/MTO files re-enable delivery features automatically with zero synthetic data.
- Added an honest **Unavailable Settlement Features Excluded from Model Inputs** notice inside `ModelsFeaturesView.tsx`.

### 3. Expandable Universe & Dataset Scale Math (`nifty-pulse/src/config.py`, `nifty-pulse/src/data_download.py`, `nifty-pulse/scripts/run_pipeline.py`)
- Added `--universe {core55,nifty200,nifty500}` backed by `load_nse_index_constituents()` (official `niftyindices.com` CSV or local CSV path) and sector mapping (`NSE_INDUSTRY_TO_BUCKET`), scaling download batch size when `len(universe) > 100`.
- Documented exact row math: `core55 = 138,784`, `nifty200 ≈ 504,600`, `nifty500 ≈ 1,261,500`, vs `yfinance 1h 55 stocks ≈ 192,500` (capped at 730 calendar days).

### 4. Notebook Rebuilds & Error Audit (`nifty-pulse/notebooks/01..05_*.ipynb`, `nifty-pulse/src/models.py`, `nifty-pulse/tests/test_pipeline_integrity.py`)
- Added `build_prediction_error_audit()` (top-10 FP/FN tables, sector error rates, 10-bin calibration curve) to `src/models.py`.
- Rebuilt all 5 notebooks (`nbformat 4.5`, 7–8 code cells each, clean `outputs: []` and `execution_count: null`, AST-verified) with target distribution histograms + KDE, lower-triangle top-20 correlation heatmap, ROC + reliability diagram, FP/FN error analysis, and holding-period × rank-buffer heatmaps.
- Added 5 new Python unit tests in `tests/test_pipeline_integrity.py` (syntax/AST-verified; scientific Python runtime execution unavailable in this stdlib-only container without `pip`).

---

## Previous Updates (Sector Exposure Breakdown Chart & Quantitative Metrics)

### 0. Strategy Results Sector Exposure Breakdown (`src/components/SectorExposureChart.tsx`, `src/utils/sectorAllocation.ts`, `src/utils/sectorAllocation.test.ts`, `src/components/OverviewView.tsx`)
- Added **Fig 2. Sector Exposure & Capital Allocation Across NSE Industry Buckets** directly inside `01 — Results`, synced live with the `Last 3 days`, `Last 3 months`, `Last 6 months`, and `Last 1 year` date-range filter.
- Computes date-filtered capital weights across all 9 NSE industry buckets (`Financials`, `Consumer`, `IT`, `Pharma`, `Energy`, `Infra`, `Auto`, `Metals`, `Telecom`) for `Probability Top-K Momentum`, `Vol-Filtered Risk-Managed Long`, and `Market-Neutral Long-Short`, with toggles between **Deployed Equity %** (including NSE 55-stock universe baseline markers and active overweight/underweight tilts) and **Total Capital %** (with explicit Idle T-Bill Cash Reserve and 100%-cash empty-trigger notice).
- Added 4 `node:test` unit tests in `src/utils/sectorAllocation.test.ts` (23/23 TS tests passing).

### 1. Benchmark-Relative & Cost Metrics (`nifty-pulse/src/metrics.py`, `nifty-pulse/src/strategies.py`, `nifty-pulse/scripts/run_pipeline.py`)
- **Information Ratio vs Nifty 50 (`information_ratio`):** Added `(annualized strategy return - annualized Nifty 50 return) / annualized tracking error` on daily excess returns inside `compute_benchmark_relative_metrics()` and `compute_equity_metrics()`, returning explicit `None` whenever tracking error is zero (`empty-trades` / `100%-cash` / benchmark-identical curves). Included across Static Exact, Walk-Forward, Vectorized, Timing Rule, Benchmark, and Monte Carlo (`K=200`) median rows.
- **OLS Alpha, t-stat & 5% Significance (`alpha_ann_pct`, `alpha_t_stat`, `alpha_p_value`, `alpha_significant_5pct`):** Regresses daily strategy excess return (`r_s - r_f`) on Nifty 50 daily excess return (`r_m - r_f`) and reports annualized alpha, t-stat, two-sided p-value (`scipy.stats.t.sf`), and 5% significance across all strategy rows and Monte Carlo medians.
- **Monte Carlo Benchmark-Beating Probability (`benchmark_beating_prob`):** Reports the fraction of `K=200` exact-capital slot-randomized draws exceeding Nifty 50 buy-and-hold final equity (`₹10,56,674.28`) per strategy.
- **Cost Decomposition (`gross_cagr_pct`, `total_cost_paid_inr`, `cagr_pct`):** Reports `0 bps` Gross CAGR, cumulative transaction cost paid in `₹`, and Net CAGR (`15 bps/side`) on every strategy and Monte Carlo row by reusing existing simulation cost machinery with zero new simulator paths.

### 2. Walk-Forward Decay, Excess-Hit Rate & Tests (`nifty-pulse/src/models.py`, `nifty-pulse/src/pipeline.py`, `nifty-pulse/tests/test_pipeline_integrity.py`, `nifty-pulse/README.md`)
- **Walk-Forward Model Decay (`walk_forward.folds`):** Tracks `val_auc`, `val_auc_delta_from_fold1`, `val_to_test_gap`, `test_auc`, and `chosen_classifier` across the 5 semi-annual refit windows.
- **Chosen-Model Excess-Hit Rate (`chosen_model_precision_breakdown`):** Computes test precision on `beats_nifty_5d` alongside raw up/down precision (`is_positive_growth_5d`) strictly for the validation-selected model (`RandomForest`).
- **Tests & Documentation:** Extended `nifty-pulse/tests/test_pipeline_integrity.py` (6/6 passing) covering empty-trade / 100%-cash zero-tracking-error `None` guards, Information Ratio, Alpha t-stat/p-value, cost decomposition, MC benchmark-beating probability, walk-forward decay, and chosen-model excess-hit breakdown; updated `nifty-pulse/README.md` with all new tables, 5% significance flags, and one-sentence interpretation guidance per metric.

---

## Editorial Monograph Workbench Redesign & Dual Light/Dark Themes

### 1. Numbered Spec-Sheet Monograph Layout & Editorial Navigation (`src/App.tsx`, `src/components/SpecSheetSection.tsx`, `src/components/EditorialNav.tsx`)
- Restructured the web workbench as a continuous, numbered research monograph (`01 — Results`, `02 — Pipeline Architecture`, `03 — Strategy Comparison`, `04 — Risk Matrix & Correlations`, `05 — Monthly Returns Calendar`, `06 — Strategy Simulator & Cost Sensitivity`, `07 — Models, Features & Regimes`) using dashed `Spec Sheet` dividers and hairline tabular layouts instead of heavy boxed cards.
- Added a single-row 56px sticky top bar (`EditorialHeader`), a sticky desktop mini-TOC with scroll-spy & `ArrowUp`/`ArrowDown` keyboard support (`StickyToc`), and a compact horizontal jump strip for smaller viewports (`< xl`).
- Removed unused legacy repository UI module (`src/components/RepositoryView.tsx`) while keeping all project files, notebooks, and tests intact on disk.

### 2. Self-Hosted Editorial Typography & Dual Theme Tokens (`index.html`, `src/index.css`, `public/fonts/`)
- Bundled self-hosted `.woff2` subsets (`Fraunces`, `DM Sans`, `JetBrains Mono`) in `public/fonts/` and preloaded critical font faces in `index.html`.
- Implemented dual semantic CSS variable palettes for **Light Paper** (`#FAF9F6`/`#FFFFFF` + `#1E3A5F` deep lapis accent) and **Dark Ink** (`#0D0F12`/`#13161B` + `#7BA6D9` steel accent), defaulting to `prefers-color-scheme` with a pre-paint FOUC guard and persistent `Light Paper` / `Dark Ink` toggle.

### 3. Interactive Stepped Pipeline Diagram & Unit Tests (`src/components/PipelineDiagram.tsx`, `src/utils/pipelineStages.ts`, `src/utils/editorialNavigation.ts`)
- Built an interactive 5-stage execution diagram (`01 Loading → 02 Features → 03 Models → 04 Strategies → 05 Metrics`) supporting pointer selection, `ArrowLeft`/`ArrowRight` keyboard stepping, and stage-by-stage Spec Sheet details grounded in `pipelineSummary.json`.
- Added unit tests in `src/utils/editorialNavigation.test.ts` (bringing the TypeScript suite to 19/19 passing tests) and captured Light & Dark workbench showcase screenshots in `nifty-pulse/outputs/reports/figures/workbench_light.png` and `workbench_dark.png`.

---

## Pipeline Integrity & Fast As-Of Inference

### 1. Empty Trade-Log Metrics Fix (`nifty-pulse/src/metrics.py`)
- Removed the `total_trades = int(n_days)` fallback from `compute_equity_metrics()`.
- Empty `trades_df` (such as 100% T-bill cash / kill-switch periods) now explicitly returns `total_trades = 0` and zeroes per-trade stats (`win_rate_pct`, `avg_win_pct`, `avg_loss_pct`, `profit_factor`) while continuing to compute all portfolio-level metrics (`cagr_pct`, `sharpe_ratio`, `sortino_ratio`, `max_drawdown_pct`, `final_equity_inr`).

### 2. Dedicated As-Of Inference & Fast Replay Test (`nifty-pulse/src/models.py`, `nifty-pulse/src/pipeline.py`, `nifty-pulse/scripts/run_pipeline.py`, `nifty-pulse/tests/test_pipeline_integrity.py`)
- Added `predict_with_saved_model()` and `predict_as_of()` (plus CLI `--as-of YYYY-MM-DD --predict-only`) to score strictly causal `<= as_of_date` features from saved model artifacts (`best_model.joblib`) without retraining.
- Refactored `test_as_of_replay_mode_integrity_3_dates` to run once on a reduced 15-ticker multi-sector fixture followed by 3 `predict_as_of` replay checks with a 120-second timeout guard; all 5 Python integrity tests now execute in ~29 seconds with zero skips.

---

## Risk Analytics & Interactive Tearsheet

### 1. Risk Matrix & Pairwise Strategy Correlation Matrix (`src/components/RiskMatrixView.tsx`, `src/utils/riskAnalytics.ts`)
- Added a dedicated **Risk Matrix** view computing institutional tail-risk metrics purely client-side (zero external APIs) over the real 597-day out-of-sample equity curves:
  - Historical 95% Daily VaR & 95% Daily CVaR (Expected Shortfall)
  - Sortino Ratio, Calmar Ratio, Max Drawdown, Max Drawdown Duration (longest consecutive underwater trading days)
  - Market Beta vs Nifty 50 (`^NSEI`) and quantitative Risk Tier (`Low`, `Moderate`, `Elevated`)
  - Window scope toggle between **Full OOS (597d)** and the active **Date-Range Filter**
- Added a **4×4 Pairwise Strategy Correlation Matrix** (Pearson daily return correlation across Market-Neutral Long-Short, Top-K Momentum, Vol-Filtered Risk-Managed, and Nifty 50) highlighting low-correlation diversification (`|r| < 0.20`).
- Added a **Strategy × Market Regime Excess Alpha Matrix** comparing all three strategies side-by-side across Bull Trend, Sideways, and High-VIX Stress regimes.

### 2. Monthly Returns Calendar Heatmap (`src/components/RiskMatrixView.tsx`)
- Added a Year × Month institutional returns calendar (`Jan–Dec` + `YTD` across 2024–2026) with strategy switcher (`Long-Short`, `Top-K Long`, `Vol-Filtered`, `Nifty 50`) and toggle between **Return (%)** and **vs Nifty 50** excess return.

### 3. Cost × Threshold Break-Even Sensitivity Heatmap (`src/components/SimulatorView.tsx`)
- Added a live 4×4 stress grid across NSE transaction-cost tiers (`0, 10, 15, 25` bps/side) and probability thresholds (`τ = 0.52, 0.55, 0.58, 0.60`), dynamically recomputed via `simulateCustomStrategy()` whenever strategy parameters change.
- Clicking any heatmap cell immediately loads that `(cost, τ)` pair into the Strategy Simulator controls, live KPI strip, equity curve, and trade ledger.

### 4. Prior Updates Included in This Complete Package
- **Graph Date-Range Filters (`src/utils/dateRange.ts`):** Shared `Last 3 days`, `Last 3 months`, `Last 6 months`, and `Last 1 year` filters synced consistently across all graphs, with unit tests (`src/utils/dateRange.test.ts`).
- **Web UI Cleanup:** Removed the Repository, Notebooks, and ZIP export panels from the web UI while keeping all repository files, notebooks, tests, and docs intact on disk.
- **Author & Contact Section (`src/components/AuthorContactSection.tsx`):** Displays Aditya Patel's verified GitHub (`https://github.com/wimpyelio`), repository (`https://github.com/wimpyelio/nifty-pulse`), and LinkedIn (`https://www.linkedin.com/in/aditya-patel-75b4553b8/`).
- **Unit Tests:** Added `src/utils/riskAnalytics.test.ts` (6 tests) alongside `src/utils/dateRange.test.ts` (4 tests), `src/utils/simulator.test.ts` (5 tests), and `nifty-pulse/tests/test_pipeline_integrity.py` (3 tests).
