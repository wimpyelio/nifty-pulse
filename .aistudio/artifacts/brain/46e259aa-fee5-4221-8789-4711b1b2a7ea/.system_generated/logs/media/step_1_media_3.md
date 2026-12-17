# Folder Structure – Nifty Pulse

```
nifty-pulse/
├── README.md
├── requirements.txt
├── .gitignore
│
├── data/                          # Never commit large files
│   ├── raw/                       # Optional local cache (gitignored)
│   └── processed/                 # Optional intermediate parquet/csv (gitignored)
│
├── notebooks/
│   ├── 01_data_exploration.ipynb
│   ├── 02_feature_engineering.ipynb
│   ├── 03_modeling.ipynb
│   ├── 04_strategy_simulation.ipynb
│   └── 05_end_to_end.ipynb        # Orchestration notebook that calls the scripts
│
├── src/
│   ├── __init__.py
│   ├── config.py                  # Paths, tickers, dates, random seeds, constants
│   ├── data_download.py           # yfinance download + incremental logic
│   ├── features.py                # All feature engineering + feature group definitions
│   ├── models.py                  # Train, tune, predict, save/load models
│   ├── strategies.py              # Strategy rules + vectorized + exact simulation
│   ├── metrics.py                 # CAGR, Sharpe, MaxDD, benchmark comparison
│   └── pipeline.py                # Single entry point: download → features → model → simulate
│
├── models/                        # Saved .pkl / .joblib models (gitignored or small only)
│
├── outputs/
│   ├── predictions/
│   ├── simulations/
│   └── reports/
│
└── scripts/
    └── run_pipeline.py            # CLI entry: python scripts/run_pipeline.py [--live]
```

### Rules
- All heavy logic lives in `src/`.
- Notebooks are for research and demonstration only.
- `pipeline.py` + `run_pipeline.py` must be able to execute the full flow without opening any notebook.
- Data and large model files stay out of Git.
- `config.py` is the single source of truth for tickers, date ranges, seeds, and paths.
