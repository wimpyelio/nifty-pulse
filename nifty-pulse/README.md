<div align="center">

<img src="outputs/reports/figures/nifty_pulse_hero.jpg" alt="Nifty Pulse — NSE Quantitative Trading Research System Banner" width="100%" />

<br />
<br />

# NIFTY PULSE
### End-to-End Predictive Trading Research System for NSE Indian Equities

[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-0D1422?style=for-the-badge&logo=python&logoColor=38BDF8)](requirements.txt)
[![Market: NSE India](https://img.shields.io/badge/Market-NSE%20India%20(55%20Tickers)-0D1422?style=for-the-badge)](src/config.py)
[![ML Stack](https://img.shields.io/badge/Models-RandomForest%20%7C%20XGBoost%20%7C%20HistGBDT-0D1422?style=for-the-badge&logo=scikitlearn&logoColor=F59E0B)](src/models.py)
[![Zero Look-Ahead](https://img.shields.io/badge/Integrity%20Tests-6%2F6%20Passing-047857?style=for-the-badge&logo=pytest&logoColor=F1F5F9)](tests/test_pipeline_integrity.py)
[![Zoomcamp Capstone](https://img.shields.io/badge/DataTalksClub-Stock%20Markets%20Zoomcamp-1E293B?style=for-the-badge)](README.md)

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

> **Research Disclaimer:** Built strictly for educational and quantitative engineering research under the **DataTalksClub Stock Markets Analytics Zoomcamp**. Every simulation, model probability, and signal in this repository is historical research only and does **not** constitute investment advice.

---

## C · Context

Most public quantitative trading repositories replicate S&P 500 or Nasdaq large-cap examples. India's **National Stock Exchange (NSE)** behaves under fundamentally different microstructure and macro transmission channels:

| Structural NSE Reality | Why US-Centric Pipelines Miss It | How Nifty Pulse Captures It |
| :--- | :--- | :--- |
| **FII Capital Flow Sensitivity** | Foreign institutional flows rotate sharply on US rate shocks and rupee depreciation | Integrates backward-aligned **US 10Y Treasury Yield (`^TNX`)** and **USD/INR (`INR=X`)** shocks |
| **Energy Import Transmission** | India imports >80% of crude oil; energy spikes compress domestic margins and sentiment | Tracks **Brent Crude (`BZ=F`)** 10-day returns + point-in-time lagged **World Bank India CPI & GDP** |
| **Monthly F&O Expiry Clustering** | NSE monthly derivative expiry (last Thursday of every month) concentrates short-term volatility | Engineers an explicit **`is_fo_expiry_week`** calendar indicator and **India VIX (`^INDIAVIX`)** z-score |
| **High Delivery Transaction Friction** | NSE delivery STT (0.10%), exchange/SEBI fees, stamp duty, and slippage cost ~30 bps round-trip | Enforces **15 bps/side (30 bps RT)** friction in exact ₹10,00,000 capital-aware accounting |

**Objective:** Engineer a fully automated, reproducible, zero-look-ahead research pipeline across **55 liquid NSE equities** (`45 Nifty 50 + 10 liquid Midcap 150`) spanning **10+ years (`2016-01-01` to `2026-12-11`)** using 100% free data sources.

---

## A · Actions

### 1. Modular End-to-End Architecture

```mermaid
flowchart LR
    A[yfinance NSE 55 + ^NSEI<br/>Macro + World Bank API] -->|Live / Incremental / Offline| B[src/data_download.py<br/>OHLC Split & Div Adj]
    B --> C[src/features.py<br/>138,784 rows · 68 Features]
    C -->|Train <= 2022-12-30<br/>5d Embargo| D[src/models.py<br/>TimeSeriesSplit 4-Fold CV]
    D -->|Val 2023–2024<br/>Freeze tau* = 0.48| E[src/strategies.py<br/>3 ML Strategies + Timing Baseline]
    E --> F[src/metrics.py & outputs/<br/>IR · Alpha t-stat · Gross/Net Cost · MC K=200]
```

### 2. Data Engineering & Strict Anti-Leakage Controls
- **Two Ingestion Modes (`src/data_download.py`):** Supports full historical `--live` downloads, trailing-window `--live --incremental` refreshes with deduplication, and deterministic `--offline` execution from cached parquet files (excluded from Git).
- **Corporate-Action Normalization:** Adjusts `Open`, `High`, `Low`, and `Close` uniformly via `Adj Close / Close` total-return factors so stock splits and dividends never create artificial return spikes.
- **Unified Feature Panel (`src/features.py`):** Combines all 4 sources into one clean `(Date, Ticker)` dataframe (`138,784` rows) explicitly partitioned into **`TO_PREDICT` (4)**, **`NUMERIC` (39)**, and **`DUMMIES` (29)** — including **7 custom NSE-specific engineered features** (`rel_strength_nifty_20d`, `rolling_beta_60d`, `idiosyncratic_vol_20d`, `volume_zscore_20d`, `overnight_gap_5d_mean`, `cs_mom_rank_20d`, `cs_vol_rank_20d`).
- **Automated Future-Mutation Invariance Test (`tests/test_pipeline_integrity.py`):** Programmatically mutates all equity, benchmark, and macro prices strictly after cutoff date `T` and asserts `0.0` numerical change in every model feature at `<= T`.
- **Blocked NSE Delivery Features (`HTTP 403` Exclusion):** When `delivery_coverage_pct < 5.0%` or feature variance is zero, `select_active_model_features()` programmatically excludes all 5 delivery numeric columns (`delivery_pct`, `delivery_zscore_20d`, `delivery_vol_divergence`, `market_delivery_breadth`, `cs_delivery_sector_rank`) plus `has_delivery_data` from model inputs and logs them in `excluded_features_detail` (leaving `39` numeric + `29` dummies = `68` active inputs). To supply real settlement data manually without changing code, place `sec_bhavdata_full_DDMMYYYY.csv` or `MTO_DDMMYYYY.DAT` files in `data/raw/nse_delivery_manual/`.
- **Dataset Scale Math & Universe Expansion (`--universe`):**

| Universe Tier | Tickers | Est. Daily Rows (`2016–2026`, `~2,523` days) | Full 10+ Year Regimes? | Notes |
| :--- | ---: | ---: | :---: | :--- |
| **`core55` (cached default)** | 55 | `138,784` | Yes | 45 Nifty 50 + 10 liquid midcaps |
| **`nifty200`** (`--universe nifty200`) | 200 | `~504,600` | Yes | Official `ind_nifty200list.csv` (current constituents; survivorship caveat) |
| **`nifty500`** (`--universe nifty500`) | 500 | `~1,261,500` | Yes | Exceeds 1M rows while keeping 2016–2026 macro regimes |
| **`yfinance 1h` (55 stocks)** | 55 | `~192,500` | No | Hard 730-calendar-day cap drops 2016–2024 regimes |

<details>
<summary><strong>Click to expand: Complete 68-Feature Group Architecture & Chronological Embargo Splits</strong></summary>

#### Chronological Splits (`HORIZON_DAYS = 5`, `EMBARGO_DAYS >= 5`)
| Split | Date Window | Trading Days | Rows | Role |
| :--- | :--- | ---: | ---: | :--- |
| **Train** | `2016-03-31` → `2022-12-30` | 1,570 | 86,350 | Model fitting & 4-fold `TimeSeriesSplit` grid search |
| *Embargo Gap* | *5 trading days* | — | — | Eliminates 5-day forward label overlap |
| **Validation** | `2023-01-09` → `2024-06-28` | 360 | 19,800 | Model selection & probability threshold (`tau*`) selection |
| *Embargo Gap* | *5 trading days* | — | — | Eliminates 5-day forward label overlap |
| **Test (OOS)** | `2024-07-08` → `2026-12-04` | 597 | 31,809 | Strictly untouched out-of-sample trading simulation |

#### Feature Groups
- **`TO_PREDICT` (4):** `target_ret_5d`, `target_excess_ret_5d`, `is_positive_growth_5d` *(primary binary label)*, `beats_nifty_5d`
- **`NUMERIC` (39):** 9 multi-horizon backward returns & lags · 16 pure-pandas technical indicators (RSI-14, MACD, Bollinger %B/width, ATR-14, ADX-14, Stochastic %K/%D, EMA 10/20/50/200 ratios, OBV momentum, 20d realized vol, intraday range) · 7 novel NSE engineered features · 7 macro & World Bank alternative series
- **`DUMMIES` (29):** `dow_0..4` · `month_1..12` · 9 NSE sector indicators · `is_month_end` · `is_fo_expiry_week` · `is_nifty50`

</details>

### 3. Multi-Model Training & Three Distinct Strategies
- **5 Tuned Models (`src/models.py`):** `DecisionTree`, `RandomForest`, `XGBoost`, `HistGradientBoosting`, and `Ensemble_RF_XGB` (50/50 soft blend), all seeded (`RANDOM_SEED = 42`) and tuned via date-grouped `TimeSeriesSplit`.
- **3 Trading Strategies (`src/strategies.py`)** + **1 Rule-Only Benchmark Timing Baseline** evaluated in **Vectorized**, **Static Exact Capital (`₹10,00,000`)**, **Semi-Annual Walk-Forward Exact Capital**, and **`K = 200` Monte Carlo** modes with fixed-slot single-stock concentration caps (`<= 1/K` per ticker) and `6.5%` T-bill cash yield on idle capital:
  1. **Probability Top-K Momentum:** Equal-slot long portfolio of Top-10 daily ranked NSE stocks (active when `>= 3` stocks clear `P >= 0.48`), 5-day holding horizon.
  2. **Vol-Filtered Risk-Managed Long:** Inverse-volatility weighting across Top-10 ranked candidates, `>= 3` stock breadth confirmation gate, `-4.0%` protective stop-loss, and India VIX stress scaling (`0.5x` gross exposure when `india_vix_regime_z > 1.5`).
  3. **Market-Neutral Long-Short:** Cross-sectional long top-8 vs short bottom-8 ranked equal-slot spread with T-bill yield on idle capital.
  4. **Rule-Only Nifty 50 Timing (No ML):** Deterministic `Nifty > SMA50` + `VIX z <= 1.25` regime baseline for non-ML comparison.

---

## R · Results

### 1. Out-of-Sample Strategy Comparison, Cost Decomposition, Information Ratio & Alpha Significance

<p align="center">
  <img src="outputs/reports/figures/equity_drawdown_vs_nifty50.png" alt="Out-of-Sample Equity Curves and Underwater Drawdown vs Nifty 50" width="100%" />
</p>

Across the untouched **597-trading-day Test period (`2024-07-08` to `2026-12-04`)**, Nifty 50 returned **`+2.36%` CAGR (`-15.77%` Max Drawdown, `₹10,56,674` Final Equity)**. Every strategy is reported with its full **Cost Decomposition** (`Gross CAGR` at `0 bps`, total transaction friction paid in `₹`, and `Net CAGR` at `15 bps/side`), **Information Ratio vs Nifty 50**, and **OLS Alpha t-test (`Rf = 6.5%`)**:

| Strategy | Simulation Mode | Gross CAGR (0 bps) | Cost Paid (₹) | Net CAGR | Sharpe | IR vs Nifty 50 | Alpha (Ann.) | Alpha t-stat (`p`-value) | 5% Alpha Sig? | Max DD | Final Equity (₹) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- | ---: | ---: |
| **Probability Top-K Momentum** | Static Exact (Ranked + Cash) | +8.75% | ₹3,07,643 | -5.90% | -0.267 | -0.725 | -7.81% | -1.112 (`0.2666`) | **FLAG: Not sig (p>=0.05)** | -29.03% | ₹8,64,760 |
| Probability Top-K Momentum | Walk-Forward (Ranked + Cash) | **+17.89%** | ₹3,36,543 | +2.15% | +0.210 | **+0.029** | +0.22% | +0.032 (`0.9743`) | **FLAG: Not sig (p>=0.05)** | -26.44% | ₹10,49,911 |
| Probability Top-K Momentum | Vectorized | +8.84% | ₹1,72,723 | +1.05% | +0.146 | -0.069 | -0.71% | -0.103 (`0.9180`) | **FLAG: Not sig (p>=0.05)** | -23.26% | ₹10,24,944 |
| **Vol-Filtered Risk-Managed Long** | Static Exact (Ranked + Cash) | +10.82% | ₹3,01,024 | -3.07% | -0.166 | -0.566 | -6.30% | -1.076 (`0.2822`) | **FLAG: Not sig (p>=0.05)** | -24.99% | ₹9,27,472 |
| Vol-Filtered Risk-Managed Long | Walk-Forward (Ranked + Cash) | **+16.75%** | ₹3,11,790 | +2.24% | +0.235 | -0.015 | -1.13% | -0.191 (`0.8486`) | **FLAG: Not sig (p>=0.05)** | -22.62% | ₹10,52,320 |
| Vol-Filtered Risk-Managed Long | Vectorized | +7.57% | ₹1,74,775 | -0.34% | +0.049 | -0.258 | -3.09% | -0.503 (`0.6154`) | **FLAG: Not sig (p>=0.05)** | -24.08% | ₹9,91,916 |
| **Market-Neutral Long-Short** | Static Exact (Ranked + Cash) | +1.12% | ₹1,94,662 | -7.62% | -1.257 | -0.826 | -13.86% | -3.571 (`0.0004`) | Yes *(negative net alpha)* | -18.10% | ₹8,28,224 |
| Market-Neutral Long-Short | Walk-Forward (Ranked + Cash) | +8.60% | ₹2,16,596 | -0.71% | -0.089 | -0.280 | -6.72% | -1.764 (`0.0783`) | **FLAG: Not sig (p>=0.05)** | -13.73% | ₹9,82,331 |
| Market-Neutral Long-Short | Vectorized | +2.25% | ₹1,62,450 | -4.81% | -0.568 | -0.574 | -10.57% | -2.082 (`0.0377`) | Yes *(negative net alpha)* | -15.62% | ₹8,89,916 |
| **Rule-Only Nifty 50 Timing** | Exact Capital (6.5% Cash) | +3.88% | **₹37,073** | **+2.32%** | **+0.312** | -0.056 | -2.48% | -0.592 (`0.5541`) | **FLAG: Not sig (p>=0.05)** | **-11.27%** | ₹10,54,170 |
| **Nifty 50 Buy & Hold (`^NSEI`)** | Benchmark | +2.36% | ₹0 | +2.36% | +0.241 | `None` *(TE=0)* | 0.00% | `None` | — *(Benchmark)* | -15.77% | **₹10,56,674** |

> **Alpha Significance Flags (`p < 0.05`):** Every non-benchmark strategy row **except** Market-Neutral Long-Short Static Exact (`p = 0.0004`) and Vectorized (`p = 0.0377`)—both of which exhibit statistically significant **negative** net alpha caused by `30 bps` round-trip turnover drag—is **not statistically significant at the 5% level** (`p >= 0.05`). Semi-annual walk-forward refitting raises **Gross CAGR** to **`+17.89%`** (Top-K) and **`+16.75%`** (Vol-Filtered), confirming strong gross ML ranking edge that `₹3.1L–₹3.4L` in cumulative NSE delivery friction reduces back near benchmark level.

#### Turnover Reduction Ablation (`prob_topk_momentum`, 120 Real 5-Day OOS Periods `2024-07-08 → 2026-12-04`)

Root cause identified in `src/strategies.py`: the legacy exact simulator unconditionally sold every open position at `bars_held >= 5` and immediately re-bought retained tickers on the same bar (`₹3,07,643` exact cost vs `₹1,72,723` vectorized). Retaining continuing positions (`retain_held=True`) removes that self-churn, and combining retention with a rank hysteresis buffer or longer holding horizon lowers friction further:

| Configuration | Gross CAGR | Net CAGR | Cost Drag | Cost Paid (₹) | Saved vs Legacy | Gross Sharpe | Net Sharpe | Max DD | Entries | Final Equity (₹) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `5d forced-churn (legacy)` | +7.62% | -6.85% | 14.47% | ₹2,98,662 | 0.0% | 0.134 | -0.698 | -27.49% | 1,150 | ₹8,44,544 |
| `5d retain buf=0` | +7.42% | -0.21% | 7.63% | ₹1,67,310 | 44.0% | 0.122 | -0.311 | -21.41% | 588 | ₹9,94,993 |
| `5d retain buf=5` | +6.71% | +0.61% | 6.10% | ₹1,37,463 | 54.0% | 0.080 | -0.277 | -19.69% | 469 | ₹10,14,604 |
| `5d retain buf=10` | +9.46% | +4.40% | 5.06% | ₹1,14,424 | 61.7% | 0.236 | -0.049 | -17.97% | 378 | ₹11,07,871 |
| `5d retain buf=15` | +9.92% | +6.16% | 3.76% | ₹87,865 | 70.6% | 0.260 | +0.055 | -18.50% | 279 | ₹11,52,942 |
| `10d retain buf=0` | +10.13% | +5.43% | 4.70% | ₹1,04,373 | 65.1% | 0.271 | +0.014 | -19.64% | 348 | ₹11,34,271 |
| `10d retain buf=10` | +9.93% | +6.84% | 3.09% | ₹69,582 | 76.7% | 0.260 | +0.094 | -18.53% | 228 | ₹11,70,641 |
| `15d retain buf=0` | +7.49% | +4.15% | 3.34% | ₹73,260 | 75.5% | 0.123 | -0.079 | -20.43% | 251 | ₹11,01,594 |
| `15d retain buf=10` | +10.88% | +8.68% | 2.20% | ₹50,685 | 83.0% | 0.316 | +0.196 | -17.85% | 161 | ₹12,19,079 |
| `20d retain buf=0` | +4.59% | +2.10% | 2.48% | ₹57,222 | 80.8% | -0.055 | -0.206 | -16.34% | 190 | ₹10,50,840 |
| `20d retain buf=10` | +0.98% | -0.72% | 1.70% | ₹40,070 | 86.6% | -0.285 | -0.390 | -16.44% | 136 | ₹9,82,873 |

*Hindsight Caution:* This table runs on the Test window (`2024-07-08 → 2026-12-04`) using `simulator_periods.json` solely to quantify turnover friction. Select production `(holding_period_days, rank_exit_buffer)` strictly on **Validation (`2023–2024`)**. Note also the 20-day signal decay where gross CAGR drops below `+1.2%`.

#### Monte Carlo Slot-Selection Robustness (`K = 200` Draws, Exact Capital ₹10L)

| Strategy | Gross CAGR (Med) | Cost Paid (Med ₹) | Net CAGR (Med) | Net CAGR (P5–P95) | Sharpe (Med) | IR vs Nifty 50 (Med) | Alpha (Med) | Alpha t-stat (`p`-val) | 5% Alpha Sig? | Beat Nifty 50 Prob | Max DD (Med) | Final Eq (Med ₹) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- | ---: | ---: | ---: |
| **Probability Top-K Momentum** | +8.63% | ₹3,13,312 | -6.00% | -10.65% .. -1.69% | -0.337 | -0.993 | -8.44% | -1.555 (`0.1204`) | **FLAG: Not sig (p>=0.05)** | **0.0%** (`0.0000`) | -28.12% | ₹8,62,457 |
| **Vol-Filtered Risk-Managed Long** | +8.79% | ₹2,93,292 | -4.86% | -8.79% .. -1.12% | -0.354 | -0.857 | -8.50% | -1.707 (`0.0885`) | **FLAG: Not sig (p>=0.05)** | **0.5%** (`0.0050`) | -26.30% | ₹8,87,591 |
| **Market-Neutral Long-Short** | +3.84% | ₹1,99,912 | -5.14% | -8.94% .. -0.98% | -1.091 | -0.615 | -11.51% | -3.750 (`0.0002`) | Yes *(negative net alpha)* | **0.5%** (`0.0050`) | **-14.02%** | ₹8,81,911 |

#### Metric Interpretation Guide (What Good Values Look Like)
1. **Information Ratio vs Nifty 50:** An Information Ratio strictly above `+0.50` indicates consistent risk-adjusted outperformance over Nifty 50 per unit of tracking error, while `+1.00` or higher reflects institutional-grade active skill (explicit `None` when tracking error is zero).
2. **Alpha & Alpha t-stat (`p`-value):** Positive annualized alpha with `|t-stat| >= 1.96` (`p < 0.05`) demonstrates statistically significant excess return beyond passive Nifty 50 beta exposure rather than market noise.
3. **Benchmark-Beating Probability (`K = 200` Monte Carlo):** A fraction comfortably above `0.50` (`50%`) indicates the strategy beats Nifty 50 buy-and-hold final equity consistently across tie-break draws instead of relying on a fortunate allocation seed.
4. **Cost Decomposition (`Gross CAGR` vs `Cost Paid ₹` vs `Net CAGR`):** A sustainable live trading system retains the majority of its `0 bps` Gross CAGR after friction, keeping cumulative `₹` transaction cost small relative to gross compounding.
5. **Walk-Forward Model Decay (`Val ROC-AUC` per Refit Window):** Stable or rising Validation ROC-AUC (`> 0.52`) across sequential semi-annual refits with a near-zero validation-to-test gap confirms that learned features retain predictive power without overfitting or regime decay.
6. **Excess-Hit Rate (`beats_nifty_5d` vs Raw Up/Down Precision):** An excess-hit rate above `52%–55%` on the chosen model's top-ranked decile proves genuine cross-sectional stock-picking skill above broad market drift (`is_positive_growth_5d`).

### 2. Where the Signal Works vs Fails — Regime Attribution (Exact Capital Net Return)

<p align="center">
  <img src="outputs/reports/figures/regime_alpha_attribution.png" alt="Cumulative Return by NSE Market Regime vs Nifty 50" width="100%" />
</p>

| NSE Market Regime (Test Period) | Trading Days | Nifty 50 | Top-K Momentum | Vol-Filtered Risk-Managed | Market-Neutral L/S |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Bull Trend (`Nifty > SMA50`)** | 290 | **+44.37%** | +43.06% *(Sharpe +2.127)* | +36.87% *(Sharpe +2.147)* | -1.73% *(Sharpe -0.252)* |
| **Pullback / Sideways (`Nifty < SMA50`)** | 193 | **-17.93%** | -22.20% *(Top10 Prec 52.03%)* | -24.83% *(Top10 Prec 52.03%)* | **-7.49%** *(+10.44% vs Nifty)* |
| **High-VIX Stress (`VIX z > 1.25`)** | 113 | **-10.81%** | -22.19% *(Sharpe -2.574)* | **-9.72%** *(+1.09% vs Nifty)* | **-8.80%** *(+2.01% vs Nifty)* |

### 3. Modeling, Excess-Hit Rate & Walk-Forward Model Decay

<p align="center">
  <img src="outputs/reports/figures/feature_importance_models.png" alt="Top 10 Model Features and Chronological ROC-AUC Generalization" width="100%" />
</p>

- **Validation Discipline:** `RandomForest` (`Val ROC-AUC = 0.4977`, `tau* = 0.48`, `Test ROC-AUC = 0.5104`, `Top-10 Precision = 51.51%`) was selected automatically on Validation on the cross-sectional `beats_nifty_5d` target without peeking at Test.
- **Gross vs Net Friction Proof:** Across all three ML strategies in Walk-Forward mode, gross `0 bps` alpha (`+17.89%` Top-K, `+16.75%` Vol-Filtered, `+8.60%` Long-Short) proves the ML cross-sectional ranking carries genuine directional lift that weekly `30 bps` NSE delivery friction consumes.

#### Tuned Model Comparison (`beats_nifty_5d`, Seed = 42)
| Model | Family | CV AUC | Val AUC | Test AUC | Val `tau*` | Test Top-10 Prec | Test Signal Prec | Test Brier |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **DecisionTree** | Lecture Baseline | 0.4991 | 0.4968 | 0.5059 | 0.48 | 50.99% | 49.75% | 0.2515 |
| **RandomForest** *(Val Winner)* | Lecture Ensemble | **0.5121** | **0.4977** | **0.5104** | **0.48** | **51.51%** | 49.70% | **0.2500** |
| **XGBoost** | Stretch GBDT | 0.5058 | 0.4839 | 0.5073 | 0.48 | 51.06% | 49.60% | 0.2501 |
| **HistGradientBoosting** | Histogram GBDT | 0.5067 | 0.4927 | 0.5097 | 0.50 | 51.10% | **50.26%** | 0.2502 |
| **Ensemble_RF_XGB** | 50/50 Soft Blend | 0.5090 | 0.4894 | 0.5084 | 0.48 | 51.20% | 49.65% | **0.2500** |

#### Chosen-Model Excess-Hit Rate vs Raw Up/Down Precision (`RandomForest` Only, `tau* = 0.48`)
| Evaluation Target | Top-10 Decile Precision | Signal Precision (`P >= 0.48`) | Interpretation |
| :--- | ---: | ---: | :--- |
| **Excess-Hit Rate (`beats_nifty_5d`)** | **51.51%** | 49.70% | Cross-sectional outperformance hit rate vs `^NSEI` over 5 trading days |
| **Raw Up/Down Precision (`is_positive_growth_5d`)** | 50.66% | **51.15%** | Absolute 5-day positive return hit rate including broad market drift |

#### Walk-Forward Model Decay (5 Semi-Annual Refit Folds, Trailing 252d Validation)
| Fold | Refit Date | Test Window | Days | Chosen Classifier | Val AUC | `Δ` vs Fold 1 | Test AUC | Val → Test Gap | Test Top-10 Prec | Val `tau*` |
| :---: | :---: | :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **1** | `2024-07-08` | `2024-07-08` → `2025-01-07` | 126 | `RandomForest` | 0.4963 | `0.0000` | 0.4961 | -0.0002 | 48.25% | 0.48 |
| **2** | `2025-01-08` | `2025-01-08` → `2025-07-07` | 123 | `XGBoost` | 0.4972 | +0.0009 | **0.5507** | +0.0535 | 53.66% | 0.48 |
| **3** | `2025-07-08` | `2025-07-08` → `2026-01-07` | 126 | `XGBoost` | 0.5212 | +0.0249 | 0.4948 | -0.0264 | 50.08% | 0.48 |
| **4** | `2026-01-08` | `2026-01-08` → `2026-07-07` | 119 | `XGBoost` | **0.5227** | **+0.0264** | 0.4983 | -0.0244 | 50.83% | 0.50 |
| **5** | `2026-07-08` | `2026-07-08` → `2026-12-04` | 103 | `XGBoost` | 0.4998 | +0.0035 | 0.5201 | +0.0203 | **53.88%** | 0.48 |

*Pooled OOS Walk-Forward Metrics across all 597 test days:* `ROC-AUC = 0.5153`, `PR-AUC = 0.5118`, `Brier = 0.2498`, `Top-10 Excess Precision = 51.25%`, `Signal Precision = 49.86%`.

<details>
<summary><strong>Click to expand: Exact-Capital Ticker Attribution Highlights (Top & Bottom Contributors)</strong></summary>

- **Top-K Momentum Contributors:** `SHRIRAMFIN.NS` (`+₹39,542`, 56.7% win rate), `TRENT.NS` (`+₹32,755`, 47.3% win rate), `COFORGE.NS` (`+₹25,777`, 55.9% win rate)
- **Top-K Momentum Detractors:** `PIIND.NS` (`-₹52,328`, 33.3% win rate), `HEROMOTOCO.NS` (`-₹38,911`, 10.5% win rate), `ASIANPAINT.NS` (`-₹33,699`, 33.3% win rate)
- **Market-Neutral L/S Contributors:** `TATASTEEL.NS` (`+₹13,750`, 63.0% win rate), `BPCL.NS` (`+₹12,112`, 81.8% win rate), `BRITANNIA.NS` (`+₹11,311`, 66.7% win rate)
- **Market-Neutral L/S Detractors:** `DIVISLAB.NS` (`-₹45,639`, 33.8% win rate), `PIIND.NS` (`-₹20,249`, 34.4% win rate), `LUPIN.NS` (`-₹19,070`, 39.7% win rate)

</details>

---

## L · Limitations

Honest quantitative engineering requires stating every structural constraint up front:

1. **Survivorship Bias:** The 55-stock universe uses active Nifty 50 + liquid Midcap 150 constituents with history back to 2016; delisted or removed historical constituents (e.g., Yes Bank, Zee Entertainment) are absent because point-in-time historical NSE constituent lists are not freely available via `yfinance`.
2. **Short-Selling Mechanics in India:** Strategy 3 (Market-Neutral Long-Short) models symmetric short legs at 15 bps/side. Real multi-day equity shorting on NSE requires Stock Futures (F&O lot sizing + margin) or SLBM borrowing fees rather than cash-delivery shorts.
3. **Weekly Turnover vs NSE Delivery Friction:** Rebalancing every 5 trading days incurs `₹1.62L–₹3.37L` in cumulative 30 bps RT friction, flipping `+8.60%` to `+17.89%` gross walk-forward CAGR down to `-0.71%` to `+2.24%` net CAGR and keeping active alpha statistically insignificant (`p >= 0.05`) on all net positive-CAGR variants. Extending horizons to 15–20 trading days or using partial-turnover hysteresis bands is the logical next step.
4. **Static Threshold vs Walk-Forward Refitting:** Freezing a single 2016–2024 model lags regime shifts, whereas semi-annual walk-forward refitting captures +7–9% extra annual gross return without peeking at test labels.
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

# 6. Fast as-of historical signal inference using saved model artifact
python scripts/run_pipeline.py --as-of 2025-06-16 --predict-only

# 7. Scale to Nifty 500 (~1.26M rows) with reduced turnover (10d hold, +10 rank buffer)
python scripts/run_pipeline.py --live --universe nifty500 --holding-period 10 --rank-exit-buffer 10

# 8. Reproduce legacy forced-churn baseline for before/after comparison
python scripts/run_pipeline.py --legacy-forced-churn
```

---

## Interactive Notebooks

All five notebooks follow nbformat 4.5, contain 7–8 code cells each, and ship with clean unexecuted state (`outputs: []`, `execution_count: null`) so stale metrics cannot drift from `src/`:

| Notebook | Code Cells | Stage & Visualizations Covered | Module Invoked |
| :--- | :---: | :--- | :--- |
| [`01_data_exploration.ipynb`](notebooks/01_data_exploration.ipynb) | 8 | Missingness bars, sector counts, Nifty 50/VIX timeline, return outliers, delivery 403 audit, scale math | `src.data_download` |
| [`02_feature_engineering.ipynb`](notebooks/02_feature_engineering.ipynb) | 8 | Active-vs-excluded ledger, target histograms + KDE, lower-triangle top-20 correlation heatmap, VIX slices, zero-lookahead check | `src.features` |
| [`03_modeling.ipynb`](notebooks/03_modeling.ipynb) | 8 | Embargo split timeline, model AUC chart, ROC + 10-bin calibration diagram, walk-forward decay, top-20 importances, FP/FN error audit | `src.models` |
| [`04_strategy_simulation.ipynb`](notebooks/04_strategy_simulation.ipynb) | 8 | Equity/drawdown plots, holding-period × rank-buffer heatmaps, Cost × Threshold break-even grid, regimes, Monte Carlo K=200, sector P&L | `src.strategies`, `src.metrics` |
| [`05_end_to_end.ipynb`](notebooks/05_end_to_end.ipynb) | 7 | Configurable `UNIVERSE_TIER` / turnover parameters, 2×2 diagnostic dashboard, ablation summary, integrity assertions | `src.pipeline` |

---

## Automation & Scheduling

<details>
<summary><strong>Click to expand: Daily Post-Market Cron & GitHub Actions Templates + Repository Tree</strong></summary>

### Daily Post-Market Cron (17:00 IST / 11:30 UTC, Mon–Fri)
```cron
30 11 * * 1-5 cd /path/to/nifty-pulse && /path/to/nifty-pulse/.venv/bin/python scripts/run_pipeline.py --live --incremental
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

## Interactive Quantitative Workbench (Editorial Dual-Theme · Zero-API)

The companion React + TypeScript workbench renders the executed out-of-sample outputs as a numbered research monograph strictly client-side with zero external API calls, complete with self-hosted typography (`Fraunces`, `DM Sans`, `JetBrains Mono`), system-matched **Light Paper** and **Dark Ink** themes, and keyboard navigation:

- **§01 · Results & Synced Date-Range Filters:** `Last 3 days`, `Last 3 months`, `Last 6 months`, and `Last 1 year` selectors synchronized across Fig 1 (Benchmark & Strategies) and Fig 2 (Interactive Simulator), alongside Equity (`₹`) / Drawdown (`%`) toggles and series isolation.
- **§02 · Interactive Stepped Pipeline Architecture:** Five-stage clickable and `ArrowLeft`/`ArrowRight`-navigable execution diagram (`Loading → Features → Models → Strategies → Metrics`) grounded in live `pipeline_summary.json` outputs.
- **§03–§05 · Risk Matrix, Correlations & Monthly Returns Calendar:** Client-side Historical 95% Daily VaR, 95% CVaR (Expected Shortfall), Sortino, Calmar, Max Drawdown Duration, Beta vs `^NSEI`, Regime Excess Alpha Matrix, 4×4 Pearson correlation heatmap, and Year × Month (`Jan–Dec` + `YTD`) returns calendar with absolute and excess-vs-Nifty-50 modes.
- **§06 · Cost × Threshold Break-Even Sensitivity Heatmap & Strategy Simulator:** Live 4×4 grid (`0–25` bps/side × `τ = 0.52–0.60`) with one-click parameter loading into the Strategy Simulator, trade ledger, and capital curve.

<table>
  <tr>
    <td width="50%" align="center">
      <strong>Light Editorial Paper Theme</strong><br /><br />
      <img src="outputs/reports/figures/workbench_light.png" alt="Nifty Pulse Editorial Research Workbench — Light Paper Theme" width="100%" />
    </td>
    <td width="50%" align="center">
      <strong>Dark Editorial Ink Theme</strong><br /><br />
      <img src="outputs/reports/figures/workbench_dark.png" alt="Nifty Pulse Editorial Research Workbench — Dark Ink Theme" width="100%" />
    </td>
  </tr>
</table>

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
