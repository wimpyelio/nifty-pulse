"""Data ingestion for NSE equities, Nifty 50 benchmark, cross-asset macro, and World Bank India series.

Supports:
- Live full historical download (yfinance + World Bank Open Data API)
- Live incremental update (merges newly arrived bars with local parquet cache)
- Offline reproducible mode (loads cached local parquet files with zero network calls)
"""

from __future__ import annotations

import logging
from datetime import timedelta
from pathlib import Path
from typing import Literal

import numpy as np
import pandas as pd
import requests
import yfinance as yf

from src.config import (
    BENCHMARK_TICKER,
    DATA_START_DATE,
    INCREMENTAL_OVERLAP_DAYS,
    MACRO_TICKERS,
    MIN_HISTORY_DAYS,
    NSE_TICKERS,
    RAW_BENCHMARK_PATH,
    RAW_EQUITIES_PATH,
    RAW_MACRO_PATH,
    RAW_WORLDBANK_PATH,
    UNIVERSE_SECTOR_MAP,
    WORLDBANK_INDICATORS,
    ensure_directories,
)

logger = logging.getLogger(__name__)


def _clean_single_ohlcv(df: pd.DataFrame, ticker: str) -> pd.DataFrame:
    """Normalize a single ticker OHLCV frame and apply split/dividend price adjustment."""
    if df is None or df.empty:
        return pd.DataFrame()

    frame = df.copy()
    if isinstance(frame.columns, pd.MultiIndex):
        frame.columns = frame.columns.get_level_values(0)

    required = ["Open", "High", "Low", "Close", "Volume"]
    if not all(col in frame.columns for col in required):
        return pd.DataFrame()

    frame = frame.reset_index()
    date_col = "Date" if "Date" in frame.columns else frame.columns[0]
    frame = frame.rename(columns={date_col: "Date"})
    frame["Date"] = pd.to_datetime(frame["Date"]).dt.tz_localize(None).dt.normalize()

    for col in ["Open", "High", "Low", "Close", "Volume"]:
        frame[col] = pd.to_numeric(frame[col], errors="coerce")

    if "Adj Close" in frame.columns:
        frame["Adj Close"] = pd.to_numeric(frame["Adj Close"], errors="coerce")
        valid_ratio = (
            frame["Adj Close"].notna()
            & frame["Close"].notna()
            & (frame["Close"] > 0)
        )
        adj_factor = pd.Series(1.0, index=frame.index, dtype=float)
        adj_factor.loc[valid_ratio] = (
            frame.loc[valid_ratio, "Adj Close"] / frame.loc[valid_ratio, "Close"]
        )
        # Apply total-return adjustment factor uniformly across OHLC to remove split/dividend jumps
        for col in ["Open", "High", "Low", "Close"]:
            frame[col] = frame[col] * adj_factor
    else:
        frame["Adj Close"] = frame["Close"]

    frame["Dividends"] = (
        pd.to_numeric(frame["Dividends"], errors="coerce").fillna(0.0)
        if "Dividends" in frame.columns
        else 0.0
    )
    frame["Stock Splits"] = (
        pd.to_numeric(frame["Stock Splits"], errors="coerce").fillna(0.0)
        if "Stock Splits" in frame.columns
        else 0.0
    )

    frame["Ticker"] = ticker
    frame["Sector"] = UNIVERSE_SECTOR_MAP.get(ticker, "Unknown")

    # Drop invalid price rows and sort chronologically
    frame = frame.dropna(subset=["Date", "Open", "High", "Low", "Close"])
    frame = frame[(frame["Close"] > 0) & (frame["Open"] > 0) & (frame["High"] >= frame["Low"])]
    frame["Volume"] = frame["Volume"].fillna(0.0).clip(lower=0.0)
    frame = frame.drop_duplicates(subset=["Date", "Ticker"], keep="last").sort_values("Date")

    keep_cols = [
        "Date",
        "Ticker",
        "Sector",
        "Open",
        "High",
        "Low",
        "Close",
        "Volume",
        "Dividends",
        "Stock Splits",
    ]
    return frame[keep_cols].reset_index(drop=True)


def _download_yf_batch(tickers: list[str], start_date: str) -> pd.DataFrame:
    """Download OHLCV + corporate actions for a batch of Yahoo Finance tickers."""
    raw = yf.download(
        tickers=tickers,
        start=start_date,
        auto_adjust=False,
        actions=True,
        group_by="ticker",
        progress=False,
        threads=True,
    )
    if raw is None or raw.empty:
        return pd.DataFrame()

    frames: list[pd.DataFrame] = []
    if len(tickers) == 1:
        cleaned = _clean_single_ohlcv(raw, tickers[0])
        if not cleaned.empty:
            frames.append(cleaned)
    else:
        top_level = set(raw.columns.get_level_values(0)) if isinstance(raw.columns, pd.MultiIndex) else set()
        for ticker in tickers:
            if ticker not in top_level:
                continue
            sub = raw[ticker]
            cleaned = _clean_single_ohlcv(sub, ticker)
            if not cleaned.empty:
                frames.append(cleaned)

    if not frames:
        return pd.DataFrame()
    return pd.concat(frames, ignore_index=True)


def download_equities(
    tickers: list[str] | None = None,
    start_date: str = DATA_START_DATE,
    incremental: bool = False,
    cache_path: Path = RAW_EQUITIES_PATH,
) -> pd.DataFrame:
    """Download historical or incremental NSE equities OHLCV data and cache to parquet."""
    ensure_directories()
    universe = tickers or NSE_TICKERS

    existing_df = pd.DataFrame()
    fetch_start = start_date
    if incremental and cache_path.exists():
        existing_df = pd.read_parquet(cache_path)
        existing_df["Date"] = pd.to_datetime(existing_df["Date"]).dt.normalize()
        if not existing_df.empty:
            last_date = existing_df["Date"].max()
            overlap_start = last_date - timedelta(days=INCREMENTAL_OVERLAP_DAYS)
            fetch_start = overlap_start.strftime("%Y-%m-%d")
            logger.info(
                "Incremental equity refresh from %s (existing max date: %s)",
                fetch_start,
                last_date.strftime("%Y-%m-%d"),
            )

    logger.info("Downloading %d NSE tickers from %s via yfinance...", len(universe), fetch_start)
    # Batch in chunks of 20 to avoid Yahoo Finance rate spikes
    chunks: list[pd.DataFrame] = []
    batch_size = 20
    for idx in range(0, len(universe), batch_size):
        batch = universe[idx : idx + batch_size]
        part = _download_yf_batch(batch, start_date=fetch_start)
        if not part.empty:
            chunks.append(part)

    new_df = pd.concat(chunks, ignore_index=True) if chunks else pd.DataFrame()

    if not existing_df.empty and not new_df.empty:
        combined = pd.concat([existing_df, new_df], ignore_index=True)
        combined = (
            combined.drop_duplicates(subset=["Date", "Ticker"], keep="last")
            .sort_values(["Ticker", "Date"])
            .reset_index(drop=True)
        )
    elif not new_df.empty:
        combined = new_df.sort_values(["Ticker", "Date"]).reset_index(drop=True)
    elif not existing_df.empty:
        combined = existing_df.sort_values(["Ticker", "Date"]).reset_index(drop=True)
    else:
        raise RuntimeError("Failed to download any NSE equity data from yfinance.")

    # Filter out tickers with insufficient history (e.g. delisted or recent IPOs)
    counts = combined.groupby("Ticker")["Date"].count()
    valid_tickers = counts[counts >= MIN_HISTORY_DAYS].index.tolist()
    dropped = sorted(set(counts.index) - set(valid_tickers))
    if dropped:
        logger.warning("Dropped %d tickers with <%d bars: %s", len(dropped), MIN_HISTORY_DAYS, dropped)
    combined = combined[combined["Ticker"].isin(valid_tickers)].reset_index(drop=True)

    combined.to_parquet(cache_path, index=False)
    logger.info(
        "Saved NSE equities dataset: %d rows, %d tickers (%s to %s)",
        len(combined),
        combined["Ticker"].nunique(),
        combined["Date"].min().strftime("%Y-%m-%d"),
        combined["Date"].max().strftime("%Y-%m-%d"),
    )
    return combined


def download_benchmark(
    start_date: str = DATA_START_DATE,
    incremental: bool = False,
    cache_path: Path = RAW_BENCHMARK_PATH,
) -> pd.DataFrame:
    """Download Nifty 50 (^NSEI) benchmark daily history."""
    ensure_directories()
    existing_df = pd.DataFrame()
    fetch_start = start_date
    if incremental and cache_path.exists():
        existing_df = pd.read_parquet(cache_path)
        existing_df["Date"] = pd.to_datetime(existing_df["Date"]).dt.normalize()
        if not existing_df.empty:
            fetch_start = (
                existing_df["Date"].max() - timedelta(days=INCREMENTAL_OVERLAP_DAYS)
            ).strftime("%Y-%m-%d")

    raw = yf.download(
        BENCHMARK_TICKER,
        start=fetch_start,
        auto_adjust=False,
        actions=False,
        progress=False,
    )
    new_df = _clean_single_ohlcv(raw, BENCHMARK_TICKER)
    if not new_df.empty:
        new_df = new_df[["Date", "Open", "High", "Low", "Close", "Volume"]].rename(
            columns={
                "Open": "nifty_open",
                "High": "nifty_high",
                "Low": "nifty_low",
                "Close": "nifty_close",
                "Volume": "nifty_volume",
            }
        )

    if not existing_df.empty and not new_df.empty:
        combined = pd.concat([existing_df, new_df], ignore_index=True)
        combined = combined.drop_duplicates(subset=["Date"], keep="last").sort_values("Date").reset_index(drop=True)
    elif not new_df.empty:
        combined = new_df.sort_values("Date").reset_index(drop=True)
    elif not existing_df.empty:
        combined = existing_df.sort_values("Date").reset_index(drop=True)
    else:
        raise RuntimeError(f"Failed to download benchmark {BENCHMARK_TICKER}.")

    combined.to_parquet(cache_path, index=False)
    return combined


def download_macro_cross_assets(
    start_date: str = DATA_START_DATE,
    incremental: bool = False,
    cache_path: Path = RAW_MACRO_PATH,
) -> pd.DataFrame:
    """Download free cross-asset macro series (India VIX, USD/INR, Brent Crude, US 10Y)."""
    ensure_directories()
    existing_df = pd.DataFrame()
    fetch_start = start_date
    if incremental and cache_path.exists():
        existing_df = pd.read_parquet(cache_path)
        existing_df["Date"] = pd.to_datetime(existing_df["Date"]).dt.normalize()
        if not existing_df.empty:
            fetch_start = (
                existing_df["Date"].max() - timedelta(days=INCREMENTAL_OVERLAP_DAYS)
            ).strftime("%Y-%m-%d")

    series_map: dict[str, pd.Series] = {}
    for alias, symbol in MACRO_TICKERS.items():
        try:
            raw = yf.download(
                symbol,
                start=fetch_start,
                auto_adjust=False,
                actions=False,
                progress=False,
            )
            cleaned = _clean_single_ohlcv(raw, symbol)
            if not cleaned.empty:
                series_map[alias] = cleaned.set_index("Date")["Close"]
        except Exception as exc:  # pragma: no cover - defensive network guard
            logger.warning("Could not download macro ticker %s (%s): %s", alias, symbol, exc)

    if series_map:
        new_df = pd.DataFrame(series_map).reset_index().rename(columns={"index": "Date"})
        new_df["Date"] = pd.to_datetime(new_df["Date"]).dt.normalize()
    else:
        new_df = pd.DataFrame(columns=["Date", *MACRO_TICKERS.keys()])

    if not existing_df.empty and not new_df.empty:
        combined = pd.concat([existing_df, new_df], ignore_index=True)
        combined = combined.drop_duplicates(subset=["Date"], keep="last").sort_values("Date").reset_index(drop=True)
    elif not new_df.empty:
        combined = new_df.sort_values("Date").reset_index(drop=True)
    elif not existing_df.empty:
        combined = existing_df.sort_values("Date").reset_index(drop=True)
    else:
        combined = pd.DataFrame(columns=["Date", *MACRO_TICKERS.keys()])

    combined.to_parquet(cache_path, index=False)
    return combined


def download_worldbank_india_macro(
    cache_path: Path = RAW_WORLDBANK_PATH,
) -> pd.DataFrame:
    """Fetch free non-yfinance alternative macro data (India CPI & GDP) from World Bank API.

    Values are strictly shifted forward by +1 calendar year (`effective_year = year + 1`)
    so annual macroeconomic releases never introduce look-ahead bias into daily equity rows.
    """
    ensure_directories()
    records: dict[int, dict[str, float]] = {}

    for col_name, indicator in WORLDBANK_INDICATORS.items():
        url = (
            f"https://api.worldbank.org/v2/country/IND/indicator/{indicator}"
            "?format=json&per_page=40"
        )
        try:
            resp = requests.get(url, timeout=10)
            resp.raise_for_status()
            payload = resp.json()
            if isinstance(payload, list) and len(payload) > 1 and isinstance(payload[1], list):
                for entry in payload[1]:
                    if entry.get("value") is None:
                        continue
                    data_year = int(entry["date"])
                    # Point-in-time lag: year Y macro release is only known in year Y+1
                    effective_year = data_year + 1
                    records.setdefault(effective_year, {})[col_name] = float(entry["value"])
        except Exception as exc:
            logger.warning("World Bank API fetch skipped for %s: %s", indicator, exc)

    if records:
        wb_df = (
            pd.DataFrame.from_dict(records, orient="index")
            .reset_index()
            .rename(columns={"index": "Year"})
            .sort_values("Year")
            .reset_index(drop=True)
        )
        wb_df.to_parquet(cache_path, index=False)
        return wb_df

    if cache_path.exists():
        return pd.read_parquet(cache_path)

    empty = pd.DataFrame(columns=["Year", *WORLDBANK_INDICATORS.keys()])
    empty.to_parquet(cache_path, index=False)
    return empty


def load_all_data(
    mode: Literal["live", "offline"] = "offline",
    incremental: bool = False,
) -> dict[str, pd.DataFrame]:
    """Load equities, Nifty 50 benchmark, cross-asset macro, and World Bank India data.

    In `offline` mode, reads directly from local cached parquet files with zero network calls.
    In `live` mode, downloads fresh (or incremental) data from Yahoo Finance & World Bank.
    """
    ensure_directories()
    if mode == "offline":
        missing = [
            p.name
            for p in (RAW_EQUITIES_PATH, RAW_BENCHMARK_PATH, RAW_MACRO_PATH)
            if not p.exists()
        ]
        if missing:
            raise FileNotFoundError(
                f"Offline mode requested but cached files are missing: {missing}. "
                "Run once with `--live` to populate data/raw/."
            )
        wb_df = (
            pd.read_parquet(RAW_WORLDBANK_PATH)
            if RAW_WORLDBANK_PATH.exists()
            else pd.DataFrame(columns=["Year", *WORLDBANK_INDICATORS.keys()])
        )
        return {
            "equities": pd.read_parquet(RAW_EQUITIES_PATH),
            "benchmark": pd.read_parquet(RAW_BENCHMARK_PATH),
            "macro": pd.read_parquet(RAW_MACRO_PATH),
            "worldbank": wb_df,
        }

    return {
        "equities": download_equities(incremental=incremental),
        "benchmark": download_benchmark(incremental=incremental),
        "macro": download_macro_cross_assets(incremental=incremental),
        "worldbank": download_worldbank_india_macro(),
    }
