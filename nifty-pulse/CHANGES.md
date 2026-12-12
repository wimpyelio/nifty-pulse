# Changelog — Nifty Pulse Quantitative Research Workbench

## Latest Additions (Risk Analytics & Interactive Tearsheet)

### 1. Risk Matrix & Pairwise Strategy Correlation Matrix (`src/components/RiskMatrixView.tsx`, `src/utils/riskAnalytics.ts`)
- Added a dedicated **Risk Matrix** view computing institutional tail-risk metrics purely client-side (zero external APIs) over the real 597-day out-of-sample equity curves:
  - Historical 95% Daily VaR & 95% Daily CVaR (Expected Shortfall)
  - Sortino Ratio, Calmar Ratio, Max Drawdown, Max Drawdown Duration (longest consecutive underwater trading days)
  - Market Beta vs Nifty 50 (`^NSEI`) and quantitative Risk Tier (`Low`, `Moderate`, `Elevated`)
  - Window scope toggle between **Full OOS (597d)** and the active **Google-style Date-Range Filter**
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
