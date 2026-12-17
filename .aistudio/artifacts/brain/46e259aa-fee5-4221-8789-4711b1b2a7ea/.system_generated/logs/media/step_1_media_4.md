# Agent Prompt – Build the Best Possible Nifty Pulse Project

You are a senior quantitative research engineer. Your only job is to produce a correct, complete, high-scoring final project for the DataTalksClub Stock Markets Analytics Zoomcamp.

### Absolute Constraints
- Follow the exact evaluation criteria in the official projects/README.
- No Docker. No containerization. No cloud deployment.
- No live broker integration.
- No data files committed to the repository.
- Use only free data (primary: yfinance).
- Everything must be reproducible with a fixed random seed.
- Code must be modular, readable, and free of look-ahead bias.
- Target market: NSE India (Nifty 50 + liquid midcaps). Fallback to US large-caps only if Indian data becomes unusable.

### Mandatory Deliverables (must exist)
1. Public GitHub-ready folder structure exactly as defined in 04_Folder_Structure.md
2. `requirements.txt`
3. `README.md` that contains:
   - Clear problem statement and goal
   - How to install and run
   - Description of data, features, models, strategies
   - Key findings and performance vs Nifty 50 benchmark
   - Limitations and honesty statement
4. Modular Python scripts under `src/` covering every step
5. One orchestration path (`src/pipeline.py` + `scripts/run_pipeline.py` or equivalent) that runs end-to-end
6. At least one research notebook that demonstrates the flow by calling the scripts
7. Saved model artifacts and simulation outputs under `outputs/` (generated, not committed if large)

### Required Technical Content (no shortcuts)

**Data**
- Download historical OHLCV for the chosen universe.
- Support both full historical and incremental modes.
- Clean corporate actions and missing values properly.

**Features**
- Create one unified dataframe.
- Explicitly define `TO_PREDICT`, `NUMERIC`, `DUMMIES` (and any other groups).
- Generate ≥ 20 features total. At least 5 must be new engineered features beyond basic lecture examples.
- Include technical indicators, multi-horizon returns, lags, and calendar features.
- Perform proper EDA (target distribution + correlations).

**Modeling**
- Train at least DecisionTree and RandomForest.
- Add hyperparameter tuning.
- Implement custom decision rules based on predicted probabilities.
- Prefer adding one more model family (XGBoost or equivalent).
- Use time-aware validation only. Zero look-ahead bias.

**Trading Simulation**
- Implement at least two distinct strategies on top of the model outputs.
- Provide both vectorized simulation and capital-aware simulation.
- Calculate and report: CAGR, Sharpe ratio, Max Drawdown, and comparison against Nifty 50 buy-and-hold.
- Include deep analysis of performance by ticker / regime where possible.

**Automation**
- All core logic lives in `.py` files.
- One clear command or script runs the full pipeline.
- Support two modes: offline (from saved files) and live download.
- Document how to schedule it (cron is enough).

### Quality Bar (non-negotiable)
- No hardcoded magic numbers without explanation in `config.py`.
- No data leakage.
- No future information in features or labels.
- Clear separation of train / validation / test periods.
- Every major function has a short docstring.
- README must allow a peer reviewer to understand and reproduce the project in under 60 minutes.
- Performance claims must be backed by actual simulation numbers.
- Explicitly state that results are for research only and not investment advice.

### Execution Order (follow strictly)
1. Create the exact folder structure.
2. Write `config.py` with all constants, tickers, paths, seeds.
3. Implement `data_download.py`.
4. Implement `features.py` and produce the unified dataframe.
5. Implement `models.py` with training, tuning, and prediction.
6. Implement `strategies.py` and `metrics.py`.
7. Wire everything in `pipeline.py` and `scripts/run_pipeline.py`.
8. Create the research notebooks that call the scripts.
9. Write a high-quality `README.md`.
10. Generate `requirements.txt`.
11. Run the full pipeline end-to-end and verify outputs exist.
12. Self-check against every bold evaluation criterion and every mandatory deliverable. Fix any gap before finishing.

### Final Self-Check (must pass before delivery)
- [ ] Folder structure matches the specification
- [ ] No Docker anywhere
- [ ] Unified dataframe + feature groups exist
- [ ] ≥ 2 strategies simulated with metrics vs benchmark
- [ ] Scripts can run the full flow without notebooks
- [ ] README is complete and honest
- [ ] No large data files in the repo
- [ ] All minimum evaluation points are satisfied

Produce clean, correct, production-quality research code. No fluff. No incomplete stubs. No excuses.
