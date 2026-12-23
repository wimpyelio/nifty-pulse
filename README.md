# Nifty Pulse

<p align="center">
  <a href="https://nifty-pulse.netlify.app/">Open the live simulation</a>
</p>

<p align="center">
  <img src="public/figures/nifty_pulse_hero.jpg" alt="Nifty Pulse quantitative research workbench" width="100%" />
</p>

Nifty Pulse combines a Python research pipeline for NSE equities with a browser-based workbench for exploring its results.

## Web workbench

The React and TypeScript app presents the research reports through interactive views for strategy performance, risk, market regimes, and simulation.

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`. Before sharing changes, run:

```powershell
npm run lint
npm run build
```

## Python research project

The `nifty-pulse/` directory contains the data pipeline, notebooks, model and simulation code, and integrity tests. Use Python 3.10 or newer.

```powershell
cd nifty-pulse
python -m pip install -r requirements.txt
python -m unittest tests/test_pipeline_integrity.py -v
```

To rebuild reports from available local data, run `python scripts/run_pipeline.py` from that directory. A live data download can be requested with `python scripts/run_pipeline.py --live`.

Raw market data, saved models, and prediction caches are not stored as standalone Git files; they are included in the downloadable Python archive. Log files are excluded from both. The tracked reports and workbench data are the published research snapshot.

## Research context

The included reports compare the tested strategies with the Nifty 50 after transaction costs. Historical results are research outputs, not investment advice or a forecast of future performance.

Built by Aditya Patel · [GitHub](https://github.com/wimpyelio) · [LinkedIn](https://www.linkedin.com/in/aditya-patel-75b4553b8/) for the DataTalksClub Stock Markets Analytics Zoomcamp.
