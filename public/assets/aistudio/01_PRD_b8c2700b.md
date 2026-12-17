# Product Requirements Document (PRD)
## Project: Nifty Pulse – End-to-End Predictive Trading System for NSE Indian Equities

**Course:** DataTalksClub Stock Markets Analytics Zoomcamp  
**Version:** 1.0  
**Date:** December 2026  
**Owner:** Student Project Submission  

---

## 1. Overview / Vision

Build a complete, reproducible, end-to-end algorithmic trading research and simulation system focused on the Indian National Stock Exchange (NSE). The system will:

- Ingest historical and latest market data
- Engineer a rich feature set
- Train machine-learning models to predict short-term future returns
- Define and back-test multiple trading strategies on top of the predictions
- Automate the full pipeline so that it can be re-run on a schedule and produce fresh signals

The goal is **research-grade analysis and engineering excellence**, not guaranteed profitability. All results are for educational purposes only and do **not** constitute investment advice.

---

## 2. Problem Statement

Most public quantitative examples focus on large US stocks. Indian equities have different microstructure, corporate-action patterns, volatility regimes, and liquidity characteristics. There is value in building a clean, modular pipeline that:

1. Works reliably with free Indian market data
2. Produces honest out-of-sample performance metrics
3. Can be fully automated and re-run without manual intervention

This project demonstrates mastery of the entire Zoomcamp curriculum (data sources → feature engineering → modeling → strategy simulation → deployment/automation) while targeting a market that is under-represented in open examples.

---

## 3. Goals & Success Metrics

### Primary Goals
- End-to-end runnable pipeline (data → prediction → strategy simulation → latest signals)
- Clear, reproducible results with proper train/validation/test separation
- At least two distinct trading strategies simulated with realistic capital accounting
- Full automation path (scripts + dependency management + scheduled execution capability)

### Success Criteria (aligned with course scoring)
| Area                    | Minimum Bar                                      | Stretch Goal                                      |
|-------------------------|--------------------------------------------------|---------------------------------------------------|
| Problem Description     | Clear README with context & reproducibility      | Novel market (NSE) + strong narrative             |
| Data Sources            | yfinance + technical indicators                  | ≥20 new features + one alternative data source    |
| Transformations + EDA   | Unified dataframe + feature sets defined         | Strong EDA + ≥5 engineered features               |
| Modeling                | Decision Tree / Random Forest                    | Multiple models + hyperparameter tuning + custom rules |
| Trading Simulation      | Vectorized simulation of ≥1 strategy             | Multiple strategies + exact capital simulation + risk metrics |
| Automation              | Notebooks → scripts + requirements.txt           | Cron-ready + two run modes (file vs live download)|

---

## 4. Target Users

- The student (primary) – for learning and certification
- Peer reviewers – for evaluation
- Future self / portfolio – as a clean example of quant research engineering

---

## 5. Scope of the Product

### In Scope
- Historical + incremental data download for selected NSE tickers
- Feature engineering (technical indicators, returns, lags, calendar features, dummies)
- Supervised ML models predicting future return direction / magnitude
- Strategy definition and back-testing / simulation
- Performance analytics (CAGR, Sharpe, max drawdown, etc. vs benchmark)
- Modular Python scripts + one orchestration notebook
- Dependency management and basic automation instructions

### Out of Scope (explicitly)
- Docker / containerization (not required; only a bonus point in the course)
- Live order placement / broker integration (can be listed as future work)
- High-frequency / tick-level data
- Real-money trading or portfolio management UI
- Sentiment analysis as the core signal (allowed only as secondary feature if free data is available)
- Production-grade risk management system or live monitoring dashboard (bonus only)

---

## 6. High-Level Functional Requirements

1. **Data Layer**  
   Download OHLCV + corporate actions for a defined universe of NSE stocks. Support both full historical load and incremental update.

2. **Feature Layer**  
   Create a single clean dataframe containing price-derived features, technical indicators, calendar effects, and any alternative signals. Clearly separate `NUMERIC`, `DUMMIES`, `TO_PREDICT`.

3. **Modeling Layer**  
   Train at least one tree-based model (and preferably more). Produce probability / score outputs that can be turned into trading decisions.

4. **Strategy & Simulation Layer**  
   Convert model outputs into positions using explicit rules. Simulate P&L with realistic assumptions (transaction costs, capital constraints). Compare against buy-and-hold / Nifty 50 benchmark.

5. **Automation Layer**  
   Export research notebooks to production-style scripts. Provide a single entry-point that can run the full pipeline. Document how to schedule it (cron / GitHub Actions / etc.).

---

## 7. Non-Functional Requirements

- **Reproducibility:** Fixed random seeds, clear data versioning notes, environment file.
- **Modularity:** Clear separation of concerns (download / transform / train / simulate).
- **Documentation:** README that allows a peer to understand and re-run the project in < 30–60 minutes.
- **Honesty:** Explicit discussion of limitations, overfitting risks, and look-ahead bias controls.
- **No data in repo:** Large data files stored outside GitHub (Drive link or download-on-demand).

---

## 8. Assumptions & Constraints

- Free data only (primarily yfinance; optional free alternative sources).
- Daily (or lower) frequency – no intraday microstructure.
- Python 3.10+ environment.
- Project must remain solo work.
- Results are for research / educational use only.

---

## 9. Future Extensions (not required for submission)

- Live broker API integration (Zerodha, Angel One, etc.)
- Simple Streamlit / Gradio dashboard for latest signals
- Containerization (Docker) or cloud scheduling (explicitly **not** part of the current plan)
- Sentiment or alternative data enrichment
- Multi-asset (equity + ETF + commodity) extension

---

## 10. Acceptance / Definition of Done

The project is considered complete when:

1. A public GitHub repository exists with clear README.
2. The full pipeline can be executed from scripts (or one master notebook calling scripts).
3. At least one model and one (preferably more) strategy are fully simulated with performance metrics.
4. Peer reviewers can understand the logic and reproduce the key results.
5. Minimum course scoring criteria (bold items) are satisfied.

---

*This PRD serves as the single source of truth for scope and intent of the Nifty Pulse project.*
