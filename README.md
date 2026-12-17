<div align="center">

<img src="public/figures/nifty_pulse_banner.jpg" alt="Nifty Pulse" width="100%" />

**A leakage-tested machine-learning trading research pipeline for Indian equities (NSE)**

55 stocks · 74 features · 5 models · 3 strategies + 2 baselines · Monte Carlo robustness

[Live workbench](https://nifty-pulse.netlify.app/) · [Results](#results) · [What changed](#what-changed-in-v30) · [Run it](#run-it) · [Author](#author)

</div>

> [!WARNING]
> **After costs, ⟨fill: confirm — none of the strategies beat the Nifty 50 / N now beats on IR⟩.** The model's edge is weak (test ROC-AUC ⟨fill⟩, where 0.50 is a coin flip). This is an educational research project, not investment advice.

## 01 — Results

Out-of-sample: **2024-07-08 to 2026-12-04** (597 trading days). Start capital **₹10,00,000**, cost **15 bps per side**, idle cash earns **6.5% annualized** (India 91-day T-bill).

| Portfolio | CAGR | IR vs Nifty | Sharpe (6.5% cash) | Alpha t-stat | Max drawdown | Final equity |
|---|---:|---:|---:|---:|---:|---:|
| Nifty 50 buy and hold | +2.36% | — | −0.245 | — | −15.77% | ₹10,56,674 |
| Timing-rule baseline (no ML) | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ |
| Market-Neutral Long-Short | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ |
| Probability Top-K (ranked) | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ |
| Vol-Filtered Risk-Managed Long | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ |

**How to read this table:**
- **IR vs Nifty** (return − index return, divided by tracking error) is the headline number: it measures the strategy against the thing it claims to beat, not against cash. Above 0 means it beat the index; above ~0.5 is good for a weekly strategy.
- **Alpha t-stat** answers "is this skill or luck?" — values beyond ±2 are conventionally significant. ⟨fill: one line stating which strategies clear 2⟩.
- The timing-rule baseline trades the index with the same slots, costs and regime filters as the ML strategies, but with **no model at all**. If a strategy's IR is not clearly above the baseline's, the ML is not adding anything.

<p align="center">
  <img src="public/figures/equity_drawdown_vs_nifty50.png" alt="Out-of-sample equity and drawdown: three strategies against the Nifty 50" width="100%" />
</p>

## 02 — What changed in v3.0

This version fixes the two failure modes of v2: the model timed the market instead of picking stocks, and one backtest path was treated as a result.

| | v2.0 | v3.0 | Why |
|---|---|---|---|
| Prediction target | `is_positive_growth_5d` (up or down) | **`beats_nifty_5d`** (beats Nifty 50) + `target_excess_ret_5d` magnitude for ranking | Raw up/down is a market-timing signal in disguise |
| Slot allocation | Fixed probability threshold (0.58), 1.68 of 10 slots filled on average | **Ranking**: top-N by predicted excess return, kill-switch stays flat unless ≥3 stocks clear p ≥ 0.50 | The threshold filter was throwing away the strategy |
| Idle cash | Earned 0% | Earns **6.5% annualized** | Cash drag made Sharpe unfair |
| Model | Static fit | **Semi-annual walk-forward** refits, thresholds re-derived on trailing validation | One static model over 2.5 test years is weak evidence |
| New data | Macro proxies only | **NSE delivery data** (5 features + availability flag) | Delivery % is real India-specific buying behavior |
| Robustness | One path per strategy | **200-draw Monte Carlo** over slot selection + a no-ML timing baseline | Which signals get picked is mostly luck; one path hides it |

**Monte Carlo spread (200 draws, seeded `42 + run_idx`):**

| Strategy | 5th pct CAGR | Median CAGR | 95th pct CAGR | Draws beating Nifty 50 |
|---|---:|---:|---:|---:|
| Top-K (ranked) | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩% |
| Vol-Filtered | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩% |
| Long-Short | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩ | ⟨fill⟩% |

The single-path numbers in the results table are one draw from these distributions. "Draws beating Nifty 50" is the most honest robustness stat here: it is the probability that random slot allocation still beats the index.

**Cost decomposition (where the money went):**

| Strategy | Gross CAGR (0 bps) | Costs paid | Net CAGR |
|---|---:|---:|---:|
| ⟨fill all rows⟩ | | | |

**Model decay across walk-forward refits** (validation AUC per window):

| Refit window | Val AUC |
|---|---:|
| ⟨fill one row per semi-annual window⟩ | |

A falling trend across windows is the earliest honest signal that the edge is decaying.

## 03 — Run it

Needs Python 3.10+ and Git. The Python project sits in the inner `nifty-pulse/` folder.

```bash
git clone https://github.com/wimpyelio/nifty-pulse.git
cd nifty-pulse/nifty-pulse

python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt

python scripts/run_pipeline.py --live    # the first run must download data
python scripts/run_pipeline.py --as-of YYYY-MM-DD   # replay: predict as if on that date
```

## 04 — Details

<details>
<summary><b>Context:</b> why NSE needs its own setup</summary>

<br>

| Market factor | How the pipeline handles it |
|---|---|
| Foreign capital flows | US 10-year yield (`^TNX`) and USD/INR (`INR=X`) changes as proxies. FII flows are not measured directly. |
| Energy imports | Brent crude (`BZ=F`) 10-day returns, plus lagged World Bank India CPI and GDP |
| Domestic buying behavior | **New in v3.0:** NSE delivery % — how much of each day's volume was actually kept by buyers |
| Derivatives expiry | `is_fo_expiry_week` flag and India VIX (`^INDIAVIX`) z-score |
| Trading costs | Flat 15 bps per side (30 bps round trip), a simplification of real charges and slippage |

- **Universe:** 45 Nifty 50 constituents and 10 liquid Nifty Midcap 150 names
- **Data:** yfinance, World Bank API, NSE delivery archive; ⟨fill: coverage window⟩
- **Prediction target (v3.0):** outperformance vs the Nifty 50 over the next 5 trading days
- **Random seed:** 42

</details>

<details>
<summary><b>Architecture:</b> from raw prices to performance report</summary>

<br>

```mermaid
flowchart LR
    A["Market + macro data"] --> B["Ingestion<br/>data_download.py"]
    A2["NSE delivery archive"] --> B
    B --> C["Features<br/>features.py"]
    C --> D["Models<br/>models.py"]
    D --> E["Strategies<br/>strategies.py"]
    E --> F["Metrics<br/>metrics.py"]
```

All modules are in [`nifty-pulse/src/`](nifty-pulse/src/).

- **Ingestion modes:** full download (`--live`), incremental refresh (`--live --incremental`), offline from cached Parquet, or as-of replay (`--as-of`) that sees only data available on a past date
- **Corporate actions:** OHLC prices are adjusted by the `Adj Close / Close` factor
- **Panel:** ⟨fill: row count⟩ `(Date, Ticker)` rows; delivery data degrades gracefully when the archive is unavailable (`has_delivery_data` flag)

</details>

<details>
<summary><b>Leakage controls:</b> five integrity tests</summary>

<br>

| Split | Dates | Trading days | Rows | Used for |
|---|---|---:|---:|---|
| Train | 2016-03-31 to 2022-12-30 | 1,570 | ⟨fill⟩ | Fitting, 4-fold `TimeSeriesSplit` grid search |
| Validation | 2023-01-09 to 2024-06-28 | 360 | ⟨fill⟩ | Model, threshold and strategy selection |
| Test | 2024-07-08 to 2026-12-04 | 597 | ⟨fill⟩ | Final simulation only |

A 5-trading-day embargo separates the splits so forward labels do not overlap.

[`test_pipeline_integrity.py`](nifty-pulse/tests/test_pipeline_integrity.py) now runs **five** tests:

1. **Future-price mutation:** changing prices after a cutoff date leaves earlier features unchanged.
2. **Delivery parsing and features:** the NSE delivery parsers and the five derived signals compute correctly.
3. **Embargo separation:** train, validation and test never overlap and respect the embargo.
4. **Cash and allocation accounting:** the capital simulator reconciles to the paisa, including the 6.5% idle-cash leg and the no-trade (100% cash) case.
5. **As-of replay:** running the pipeline "as if" on 3 historical dates (on a reduced 15-ticker fixture, 120s timeout) produces the same predictions the split-based run produced.

Passing them does not prove that every possible source of leakage is gone.

</details>

<details>
<summary><b>Features:</b> 44 numeric and 30 dummy inputs</summary>

<br>

**Numeric (44)**

| Group | Count | Contents |
|---|---:|---|
| Returns and lags | 9 | Multi-horizon backward returns |
| Technical | 16 | RSI, MACD, Bollinger, ATR, ADX, Stochastic, EMA ratios, OBV momentum, realized volatility, intraday range |
| NSE-specific | 7 | Relative strength vs Nifty, rolling beta, idiosyncratic volatility, volume z-score, overnight gap, momentum rank, volatility rank |
| **Delivery (new)** | 5 | `delivery_pct`, `delivery_zscore_20d` (vs its own 20-day average), `delivery_vol_divergence`, `market_delivery_breadth`, `cs_delivery_sector_rank` |
| Macro | 7 | India VIX (level z-score and change), USD/INR, Brent, US 10-year, CPI, GDP |

**Dummies (30):** 5 weekdays, 12 months, 9 sectors, month-end, expiry week, Nifty 50 membership, `has_delivery_data` availability flag.

**Targets (4, never used as inputs):** `beats_nifty_5d` (**primary classifier label in v3.0**), `target_excess_ret_5d` (magnitude, used for ranking), `target_ret_5d`, `is_positive_growth_5d` (kept for comparison only).

</details>

<details>
<summary><b>Models:</b> excess-return target, semi-annual walk-forward</summary>

<br>

| Model | CV AUC | Validation AUC | Test AUC | Threshold | Excess-hit rate | Brier |
|---|---:|---:|---:|---:|---:|---:|
| DecisionTree | ⟨fill⟩ | | | | | |
| **RandomForest** | ⟨fill⟩ | | | | | |
| XGBoost | ⟨fill⟩ | | | | | |
| HistGradientBoosting | ⟨fill⟩ | | | | | |
| RF + XGB ensemble (50/50) | ⟨fill⟩ | | | | | |

- **Excess-hit rate** is test precision on `beats_nifty_5d`: of the stocks flagged, how many actually beat the index. Raw up/down precision is kept alongside for comparison.
- Selection is on validation only; the test column is reported but never used to choose.
- Every model is refit semi-annually on data before each refit date (see the decay table in section 02).

</details>

<details>
<summary><b>Strategies:</b> ranking allocation, kill-switch, cash leg</summary>

<br>

| Strategy | Rule |
|---|---|
| Probability Top-K (ranked) | Every day, long the **top-N ranked** stocks by predicted excess-return magnitude, 10% each, 5-day hold. **Kill-switch:** if fewer than 3 stocks clear p ≥ 0.50, stay flat. |
| Vol-Filtered Risk-Managed Long | Ranked entry as above; needs ≥3 qualifying signals; inverse-volatility weights; −4% stop-loss; half exposure when VIX z > 1.5 |
| Market-Neutral Long-Short | Long top-ranked stocks with `p ≥ 0.58`, short bottom-ranked with `p ≤ 0.42` |
| **Timing-rule baseline (new, no ML)** | No model: when the regime condition fires, hold the Nifty 50 basket with identical slots, costs and cash leg. It exists to answer one question: does the ML add anything? |

All capital-aware runs pay 6.5% annualized on uninvested cash and enter at the next day's open. The short leg is a simulation simplification (see limitations).

</details>

<details>
<summary><b>More results:</b> vectorized mode, market regimes, tickers</summary>

<br>

**Vectorized simulations** — ⟨fill: table, same structure as v2⟩

**Cumulative return by regime (capital-aware, excess vs Nifty 50)** — ⟨fill: bull / pullback / high-VIX table, now reported as excess alpha⟩

**Ticker attribution** — ⟨fill: largest gains/losses table⟩

</details>

<details>
<summary><b>Limitations:</b> read before trusting any number above</summary>

<br>

1. **Survivorship bias:** the universe is built from currently active stocks. Removed names such as Yes Bank and Zee Entertainment are missing.
2. **Short selling:** multi-day shorts in India need futures or SLBM. The simulated short leg ignores this.
3. **Costs:** a flat 15 bps per side does not capture real taxes, fees and slippage.
4. **Delivery data coverage:** ⟨fill: start date of the NSE delivery archive⟩. Rows before that date carry `has_delivery_data = 0`, so the delivery features contribute nothing to early history — the model's edge may differ across the coverage boundary.
5. **Stop-loss gaps:** the simulator fills at the −4% stop price. A real overnight gap can fill lower.
6. **Expiry calendar:** `is_fo_expiry_week` must follow exchange schedule changes over time.
7. **Generalization:** one test window does not show the model will work in future markets. The walk-forward refits and Monte Carlo spread reduce, but do not remove, this risk.
8. **Monte Carlo scope:** the 200 draws randomize slot selection only. They do not capture parameter uncertainty, regime shifts or data revisions.

*(v2's "cash drag" limitation is resolved: idle cash now earns 6.5% in every capital-aware run.)*

</details>

<details>
<summary><b>Commands:</b> tests, offline, incremental, replay, notebooks</summary>

<br>

From the inner `nifty-pulse/` folder:

```bash
python -m unittest tests/test_pipeline_integrity.py -v
python scripts/run_pipeline.py                                  # offline, after one --live run
python scripts/run_pipeline.py --live --incremental             # refresh cached data
python scripts/run_pipeline.py --as-of 2025-06-30               # predict as if on that date
python scripts/run_pipeline.py --live --skip-tuning             # fast daily run
```

| Notebook | Covers |
|---|---|
| `01_data_exploration` | Stocks, benchmark, macro and delivery data audit |
| `02_feature_engineering` | Feature panel and targets |
| `03_modeling` | Splits, tuning, threshold selection, walk-forward |
| `04_strategy_simulation` | Simulations, regime attribution, Monte Carlo |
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

Editorial, typography-first redesign (v3.0): numbered sections, hairline dividers, tabular figures, stepped pipeline diagram, light and dark themes.

- Date-range filters (3 days, 3 months, 6 months, 1 year)
- IR, alpha t-stat, VaR, CVaR, Sortino, Calmar, drawdown duration, beta, correlation matrix
- Monthly returns calendar, absolute or against the Nifty 50
- Monte Carlo spread explorer and cost/threshold sensitivity grid linked to the strategy simulator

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
    ├── tests/               # five integrity tests
    ├── outputs/             # reports, figures, predictions, simulations
    ├── data/                # local cache, not committed
    └── models/              # saved artifacts, not committed
```

</details>

## Author

**Aditya Patel** · [GitHub](https://github.com/wimpyelio) · [LinkedIn](https://www.linkedin.com/in/aditya-patel-75b4553b8/) · [MIT License](LICENSE)

Built for the DataTalksClub Stock Markets Analytics Zoomcamp.
