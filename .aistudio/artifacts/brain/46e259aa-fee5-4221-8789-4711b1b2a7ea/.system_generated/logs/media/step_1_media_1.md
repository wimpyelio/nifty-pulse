# Requirements Document
## Project: Nifty Pulse – Predictive Trading System for NSE Indian Equities

**Course:** DataTalksClub Stock Markets Analytics Zoomcamp  
**Aligned with official project evaluation criteria**  
**Version:** 1.0  

---

## 1. Functional Requirements

### 1.1 Data Sources & Ingestion
- [ ] Select a clear universe of NSE stocks (minimum: Nifty 50 constituents; stretch: + selected mid/small-cap liquid names).
- [ ] Use `yfinance` (or equivalent free source) to download historical OHLCV data.
- [ ] Support both full historical download and incremental update modes.
- [ ] Optionally add at least one non-yfinance / non-FRED data source (e.g., free economic indicators, NSE India reports, or alternative free provider).
- [ ] Handle missing data, stock splits, dividends, and delistings appropriately.
- [ ] Do **not** commit large raw data files to GitHub; provide download scripts or external storage links.

### 1.2 Data Transformation & Feature Engineering
- [ ] Combine all sources into **one unified dataframe**.
- [ ] Explicitly define feature groups: `TO_PREDICT`, `NUMERIC`, `DUMMIES` (and any other relevant sets).
- [ ] Generate derived features, including at minimum:
  - Multi-horizon returns / growth rates
  - Technical indicators (via TA-Lib or pandas-ta)
  - Calendar / seasonal features (day-of-week, month, etc.)
  - Lagged features
- [ ] Create at least 5 new relevant engineered features beyond basic lecture examples.
- [ ] Aim for 20+ features total with clear documentation of each.
- [ ] Perform basic Exploratory Data Analysis (distribution of target, correlation with features, missing-value analysis).

### 1.3 Modeling
- [ ] Train at least one model from the course lectures (Decision Tree or Random Forest).
- [ ] Prefer multiple models for comparison.
- [ ] Implement custom decision rules based on predicted probabilities (e.g., only trade when probability exceeds a threshold).
- [ ] Perform hyperparameter tuning (GridSearch / RandomizedSearch / Optuna).
- [ ] (Stretch) Introduce at least one additional model family (XGBoost, LightGBM, simple neural net, etc.).
- [ ] Strictly avoid look-ahead bias; use proper time-series cross-validation or expanding/rolling windows.

### 1.4 Trading Strategy & Simulation
- [ ] Define at least one clear trading strategy that converts model predictions into positions.
- [ ] Prefer two or more strategies (e.g., long-only momentum, mean-reversion, long-short, probability-threshold variants).
- [ ] Implement vectorized simulation for quick evaluation.
- [ ] Implement (or approximate) exact simulation with capital reinvestment and position sizing constraints.
- [ ] Calculate and report standard performance metrics:
  - Total return / CAGR
  - Sharpe ratio (or Sortino)
  - Maximum drawdown
  - Win rate / average win-loss
  - Comparison vs a realistic benchmark (Nifty 50 buy-and-hold)
- [ ] (Stretch) Add risk-management rules (stop-loss, max concurrent positions, volatility filter, etc.).
- [ ] Provide deep analysis of where the strategy works / fails (by ticker, market regime, month, etc.).

### 1.5 Automation & Deployment Readiness
- [ ] Convert research notebooks into modular `.py` scripts (download, transform, train, predict, simulate).
- [ ] Provide one master notebook or script that orchestrates the full end-to-end workflow.
- [ ] Manage dependencies via `requirements.txt` or `Pipfile` + clear installation instructions.
- [ ] Support two run modes:
  1. Offline / file-based (reproducible without re-downloading)
  2. Live download of latest data
- [ ] Document how to schedule the pipeline (cron, GitHub Actions, or similar).
- [ ] (Stretch) Incremental data loading + persistent storage (local files or simple SQLite).
- [ ] **No Docker / containerization** – this is only a bonus point and is deliberately excluded from the plan.

---

## 2. Non-Functional Requirements

| Category              | Requirement                                                                 |
|-----------------------|-----------------------------------------------------------------------------|
| Reproducibility       | Fixed seeds, clear environment file, documented data version / date range   |
| Code Quality          | Modular structure, meaningful names, comments on non-obvious logic          |
| Documentation         | High-quality README covering problem, data, models, strategies, how-to-run  |
| Performance           | Pipeline should complete in reasonable time on a standard laptop / Colab    |
| Honesty & Ethics      | Explicit discussion of limitations, biases, and that this is not advice     |
| Data Privacy / Legal  | Only free / publicly available data; respect API rate limits and ToS        |

---

## 3. Official Deliverables Checklist (from course projects/README)

These are the exact items expected by the course:

- [ ] Public GitHub repository
- [ ] `README.md` with problem description, setup instructions, and key findings
- [ ] Notebooks (research outcomes in Colab or Jupyter)
- [ ] `.py` files with scripts for each step
- [ ] Data workflow and command list to run it automatically
- [ ] `pipenv` or `requirements.txt`
- [ ] Other files required for the project
- [ ] **Do not** submit data files to GitHub (use Drive link or download-on-demand)

**Explicitly NOT required:** Dockerfile / containerization (only a bonus point).

---

## 4. Evaluation Criteria Alignment (from official projects/README)

This plan is designed to cover **all minimum (bold) points** and most of the higher points:

**1. Problem Description (up to 4 pts)**  
- Clear README with context and end goal  
- New problem definition (NSE Indian market instead of only US large-caps)  
- Clear step-by-step description + findings + how to reproduce  

**2. Data Sources (up to 4 pts)**  
- Use lecture data sources + features (yfinance + technicals)  
- 20+ features with descriptions  
- (Stretch) New data source beyond yfinance/FRED  

**3. Data Transformations + EDA (up to 3 pts)**  
- One unified dataframe + explicit feature sets (`TO_PREDICT`, `NUMERIC`, `DUMMIES`)  
- ≥5 new engineered features  
- Proper EDA (target description + correlations)  

**4. Modeling (up to 5 pts)**  
- At least one lecture model (DecisionTree / RandomForest)  
- Multiple models + custom probability rules + hyperparameter tuning  
- (Stretch) Extra models (XGBoost etc.)  

**5. Trading Simulation (up to 8 pts)**  
- Vectorized simulation of ≥1 strategy  
- Two or more strategies  
- Capital-aware simulation + full metrics (CAGR, Sharpe, Max DD) vs Nifty 50 benchmark  
- (Stretch) Risk rules + new strategy ideas + deep analysis by ticker/regime  

**6. Automation (up to 5 pts)**  
- Notebooks exported to scripts + one orchestration notebook/script  
- `requirements.txt` + clear install instructions  
- Cron-ready / scheduled execution path  
- Two run modes (file-based vs live download)  
- (Stretch) Incremental loading  

**7. Bonus**  
- Well-structured & commented code  
- **Docker is deliberately skipped** (not needed for core score)

---

## 5. Constraints & Assumptions

- Solo project only.
- Free data sources only for the core submission.
- Daily frequency (or lower).
- No live money trading.
- Project must be understandable and runnable by peer reviewers.

---

*This Requirements document translates the PRD into concrete, checkable items that directly support high course evaluation scores.*
