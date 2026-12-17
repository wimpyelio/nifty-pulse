# Project Scope – In & Out
## Nifty Pulse: Predictive Trading System for NSE Indian Equities

**Course:** DataTalksClub Stock Markets Analytics Zoomcamp  
**Purpose of this document:** Crystal-clear boundary of what is included and what is deliberately excluded from the final project submission.

---

## 1. What Is IN Scope

### Core Pipeline (Must Have)
| Component              | Details                                                                 | Course Mapping                  |
|------------------------|-------------------------------------------------------------------------|---------------------------------|
| Market Universe        | Nifty 50 + selected liquid mid/small-cap NSE stocks                     | New market / problem definition |
| Data Ingestion         | Historical + incremental OHLCV via yfinance (primary)                   | Data Sources                    |
| Feature Engineering    | Returns, lags, technical indicators (TA-Lib / pandas-ta), calendar features, dummies | Transformations + EDA       |
| Unified Dataset        | Single clean dataframe with clearly defined feature groups              | Transformations                 |
| Modeling               | At least Decision Tree / Random Forest; preferably additional models + hyperparameter tuning + probability-based decision rules | Modeling                  |
| Trading Strategies     | ≥ 1 (preferably 2+) explicit strategies that turn predictions into positions | Trading Simulation            |
| Simulation & Metrics   | Vectorized + capital-aware simulation; CAGR, Sharpe, Max DD, vs Nifty 50 benchmark | Trading Simulation         |
| Automation             | Notebooks → modular `.py` scripts + one orchestration entry point + dependency file | Automation                    |
| Documentation          | High-quality README explaining problem, data, models, strategies, how to run | Problem Description           |

### Nice-to-Have / Stretch (still IN if time permits)
- One additional free data source beyond yfinance
- ≥ 20 total features with documentation
- Exact (row-by-row) simulation with reinvestment
- Simple risk rules (max positions, stop-loss approximation, volatility filter)
- Two run modes (offline file vs live download)
- Cron / GitHub Actions scheduling instructions
- Basic modular code structure and comments

---

## 2. What Is OUT of Scope

### Explicitly Excluded
| Item                                      | Reason for Exclusion                                      |
|-------------------------------------------|-----------------------------------------------------------|
| **Docker / Containerization**             | Only a bonus point; deliberately excluded from this plan  |
| Live order placement / broker API         | Out of core course scope; can be future work / bonus only |
| High-frequency or tick-level data         | Course focuses on daily (or lower) frequency              |
| Real-money trading or paper-trading account | Educational research only; not investment advice          |
| Production monitoring dashboard (live)    | Nice bonus, not required for core score                   |
| Sentiment analysis as primary signal      | Data cost / history length limitations; secondary only    |
| Options / futures / derivatives modeling  | Harder data access + extra complexity beyond course       |
| Portfolio optimization as main focus      | Course emphasizes prediction → strategy simulation        |
| Multi-user web application                | Overkill for solo research project                        |
| Paid data sources as dependency           | Must remain reproducible with free tools                  |
| Guaranteed profitable strategy            | Course grades engineering & analysis, not returns         |

### Boundary Clarifications
- **Research vs Production:** The system must be runnable and reproducible, but it does **not** need to be production-hardened (no full CI/CD, no SLA, no real-time serving).
- **Data volume:** Large datasets (>1M rows) are a stretch goal, not a hard requirement.
- **Model complexity:** Deep learning (LSTM etc.) is allowed as stretch but not mandatory; tree-based models from the lectures are sufficient and preferred for interpretability.
- **Indian market focus:** Using NSE is intentional for differentiation. Falling back to US large-caps is acceptable if Indian data quality becomes a blocker, but the preferred path is NSE.

---

## 3. Decision Log (Key Scope Choices)

1. **Why Indian market?**  
   Most public examples use US stocks. Focusing on NSE gives a genuine “new problem definition” point and personal relevance.

2. **Why not pure HFT or microstructure?**  
   Course curriculum and free data sources are built around daily bars and classical ML.

3. **Why not full live trading?**  
   Safety, legal, and evaluation reasons. Simulation + honest metrics are the correct depth for this course.

4. **Why modular scripts instead of only notebooks?**  
   Required for Automation points and for clean peer review.

---

## 4. Summary Table

| Category                | IN                                      | OUT                                   |
|-------------------------|-----------------------------------------|---------------------------------------|
| Data                    | Free OHLCV + technicals + engineered features | Paid alternative data, tick data     |
| Models                  | Tree-based + optional extra models      | Complex production MLOps stack        |
| Strategies              | Rule-based on ML predictions + simulation | Live execution, complex portfolio optimizers |
| Automation              | Scripts + orchestration + scheduling docs | Full cloud production deployment      |
| Output                  | Research repo + clear metrics + README  | Investment recommendations or live signals service |

---

## 5. How This Document Should Be Used

- Use this file as the single reference when deciding “Should I spend time on X?”
- If an idea is not listed under **IN**, it is either stretch or out-of-scope.
- Keep the project focused so that the core pipeline is solid, documented, and fully runnable before adding extras.

---

*This In/Out document keeps the project tightly aligned with the Zoomcamp evaluation criteria while preventing scope creep.*
