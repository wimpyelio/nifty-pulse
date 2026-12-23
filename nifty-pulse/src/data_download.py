"""Data ingestion for NSE equities, Nifty 50 benchmark, cross-asset macro, and World Bank India series.

Supports:
- Live full historical download (yfinance + World Bank Open Data API)
- Live incremental update (merges newly arrived bars with local parquet cache)
- Offline reproducible mode (loads cached local parquet files with zero network calls)
"""

from __future__ import annotations

import io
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
    NSE_INDEX_CSV_URLS,
    NSE_TICKERS,
    RAW_BENCHMARK_PATH,
    RAW_DATA_DIR,
    RAW_DELIVERY_MANUAL_DIR,
    RAW_DELIVERY_PATH,
    RAW_EQUITIES_PATH,
    RAW_MACRO_PATH,
    RAW_WORLDBANK_PATH,
    UNIVERSE_SECTOR_MAP,
    UNIVERSE_TIER_DEFAULT,
    WORLDBANK_INDICATORS,
    ensure_directories,
)

logger = logging.getLogger(__name__)

DELIVERY_COLUMNS: list[str] = [
    "Date",
    "Ticker",
    "traded_qty",
    "deliverable_qty",
    "delivery_pct",
]


NSE_INDUSTRY_TO_BUCKET: dict[str, str] = {
    "FINANCIAL SERVICES": "Financials",
    "INFORMATION TECHNOLOGY": "IT",
    "OIL GAS & CONSUMABLE FUELS": "Energy",
    "POWER": "Energy",
    "FAST MOVING CONSUMER GOODS": "Consumer",
    "CONSUMER DURABLES": "Consumer",
    "CONSUMER SERVICES": "Consumer",
    "CHEMICALS": "Consumer",
    "TEXTILES": "Consumer",
    "AUTOMOBILE AND AUTO COMPONENTS": "Auto",
    "HEALTHCARE": "Pharma",
    "METALS & MINING": "Metals",
    "CONSTRUCTION": "Infra",
    "CONSTRUCTION MATERIALS": "Infra",
    "CAPITAL GOODS": "Infra",
    "REALTY": "Infra",
    "SERVICES": "Infra",
    "FOREST MATERIALS": "Infra",
    "TELECOMMUNICATION": "Telecom",
    "MEDIA ENTERTAINMENT & PUBLICATION": "Telecom",
    "DIVERSIFIED": "Infra",
}


def parse_nse_index_constituents_csv(csv_text: str) -> tuple[list[str], dict[str, str]]:
    """Parse official NIFTY Indices constituent CSV (`Symbol`, `Industry`) into `.NS` tickers and sector map."""
    if not csv_text or "Symbol" not in csv_text:
        return [], {}
    df = pd.read_csv(io.StringIO(csv_text))
    col_map = {str(c).strip().upper(): c for c in df.columns}
    if "SYMBOL" not in col_map:
        return [], {}
    sym_col = col_map["SYMBOL"]
    ind_col = col_map.get("INDUSTRY")
    series_col = col_map.get("SERIES")

    tickers: list[str] = []
    sector_map: dict[str, str] = {}
    for _, row in df.iterrows():
        if series_col is not None and str(row[series_col]).strip().upper() not in {"EQ", "BE", ""}:
            continue
        sym = str(row[sym_col]).strip().upper()
        if not sym or sym.startswith("DUMMY") or sym == "NAN":
            continue
        ticker = f"{sym}.NS"
        if ticker in UNIVERSE_SECTOR_MAP:
            bucket = UNIVERSE_SECTOR_MAP[ticker]
        elif ind_col is not None:
            raw_ind = str(row[ind_col]).strip().upper()
            bucket = NSE_INDUSTRY_TO_BUCKET.get(raw_ind, "Infra")
        else:
            bucket = "Infra"
        tickers.append(ticker)
        sector_map[ticker] = bucket

    unique_tickers = sorted(set(tickers))
    return unique_tickers, {t: sector_map[t] for t in unique_tickers}


def load_nse_index_constituents(
    tier: str = UNIVERSE_TIER_DEFAULT,
    local_csv_path: Path | None = None,
) -> tuple[list[str], dict[str, str]]:
    """Resolve NSE equity universe for `core55`, `nifty200`, or `nifty500` tiers.

    For `nifty200`/`nifty500`, reads a local CSV (`local_csv_path` or
    `data/raw/ind_<tier>list.csv`) first, then attempts the free official
    NIFTY Indices constituent CSV endpoint. Raises `RuntimeError` rather than
    silently shrinking the universe if neither local CSV nor network succeeds.
    """
    norm_tier = tier.strip().lower()
    if norm_tier == "core55":
        return list(NSE_TICKERS), dict(UNIVERSE_SECTOR_MAP)
    if norm_tier not in NSE_INDEX_CSV_URLS:
        raise ValueError(f"Unsupported universe tier '{tier}'. Choose from: core55, nifty200, nifty500.")

    ensure_directories()
    csv_cache = local_csv_path or (RAW_DATA_DIR / f"ind_{norm_tier}list.csv")
    if csv_cache.exists():
        text = csv_cache.read_text(encoding="utf-8", errors="ignore")
        tickers, sec_map = parse_nse_index_constituents_csv(text)
        if tickers:
            UNIVERSE_SECTOR_MAP.update(sec_map)
            logger.info("Loaded %d constituents for tier=%s from local CSV %s", len(tickers), norm_tier, csv_cache)
            return tickers, sec_map

    url = NSE_INDEX_CSV_URLS[norm_tier]
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        ),
        "Accept": "text/csv,*/*;q=0.8",
        "Referer": "https://www.niftyindices.com/",
    }
    try:
        resp = requests.get(url, headers=headers, timeout=15)
        resp.raise_for_status()
        tickers, sec_map = parse_nse_index_constituents_csv(resp.text)
        if tickers:
            csv_cache.write_text(resp.text, encoding="utf-8")
            UNIVERSE_SECTOR_MAP.update(sec_map)
            logger.info("Downloaded & cached %d constituents for tier=%s from %s", len(tickers), norm_tier, url)
            return tickers, sec_map
    except Exception as exc:
        logger.warning("Failed to fetch constituent CSV for %s from %s: %s", norm_tier, url, exc)

    raise RuntimeError(
        f"Could not load NSE constituent list for tier='{norm_tier}'. "
        f"Download the official CSV from {url} and save it to {csv_cache}, then re-run."
    )


def _empty_delivery_frame() -> pd.DataFrame:
    """Return an empty typed NSE delivery dataframe."""
    return pd.DataFrame(
        {
            "Date": pd.Series(dtype="datetime64[ns]"),
            "Ticker": pd.Series(dtype="object"),
            "traded_qty": pd.Series(dtype="float64"),
            "deliverable_qty": pd.Series(dtype="float64"),
            "delivery_pct": pd.Series(dtype="float64"),
        }
    )


def parse_nse_bhavdata_csv(
    csv_text: str,
    trade_date: pd.Timestamp,
    allowed_symbols: set[str] | None = None,
) -> pd.DataFrame:
    """Parse NSE `sec_bhavdata_full_DDMMYYYY.csv` text into canonical delivery rows."""
    if not csv_text or "SYMBOL" not in csv_text:
        return _empty_delivery_frame()
    try:
        df = pd.read_csv(io.StringIO(csv_text))
    except Exception:
        return _empty_delivery_frame()

    df.columns = [str(c).strip().upper() for c in df.columns]
    required = {"SYMBOL", "SERIES", "TTL_TRD_QNTY", "DELIV_QTY", "DELIV_PER"}
    if not required.issubset(df.columns):
        return _empty_delivery_frame()

    df["SYMBOL"] = df["SYMBOL"].astype(str).str.strip().str.upper()
    df["SERIES"] = df["SERIES"].astype(str).str.strip().str.upper()
    df = df[df["SERIES"].isin(["EQ", "BE", "BZ"])].copy()
    if allowed_symbols is not None:
        df = df[df["SYMBOL"].isin(allowed_symbols)]
    if df.empty:
        return _empty_delivery_frame()

    traded = pd.to_numeric(df["TTL_TRD_QNTY"], errors="coerce").fillna(0.0).clip(lower=0.0)
    deliv = pd.to_numeric(df["DELIV_QTY"], errors="coerce").fillna(0.0).clip(lower=0.0)
    deliv_pct_raw = pd.to_numeric(df["DELIV_PER"], errors="coerce") / 100.0
    computed_pct = np.where(traded > 0, deliv / traded, deliv_pct_raw)
    deliv_pct = pd.Series(computed_pct, index=df.index).fillna(deliv_pct_raw).clip(0.0, 1.0)

    out = pd.DataFrame(
        {
            "Date": pd.Timestamp(trade_date).normalize(),
            "Ticker": df["SYMBOL"] + ".NS",
            "traded_qty": traded.astype(float),
            "deliverable_qty": deliv.astype(float),
            "delivery_pct": deliv_pct.astype(float),
        }
    )
    out = out.dropna(subset=["delivery_pct"]).drop_duplicates(subset=["Date", "Ticker"], keep="last")
    return out[DELIVERY_COLUMNS].reset_index(drop=True)


def parse_nse_mto_dat(
    mto_text: str,
    trade_date: pd.Timestamp,
    allowed_symbols: set[str] | None = None,
) -> pd.DataFrame:
    """Parse NSE legacy `MTO_DDMMYYYY.DAT` (record type 20) into canonical delivery rows."""
    if not mto_text or "," not in mto_text:
        return _empty_delivery_frame()

    rows: list[dict[str, object]] = []
    norm_date = pd.Timestamp(trade_date).normalize()
    for raw_line in mto_text.splitlines():
        parts = [p.strip() for p in raw_line.split(",")]
        # Format: 20, <sr_no>, <symbol>, <series>, <qty_traded>, <deliverable_qty>, <deliv_pct>
        if len(parts) < 7 or parts[0] != "20":
            continue
        symbol = parts[2].upper()
        series = parts[3].upper()
        if series not in {"EQ", "BE", "BZ"}:
            continue
        if allowed_symbols is not None and symbol not in allowed_symbols:
            continue
        try:
            traded = float(parts[4])
            deliv = float(parts[5])
            pct = float(parts[6]) / 100.0
        except ValueError:
            continue
        if traded > 0 and deliv >= 0:
            pct = min(max(deliv / traded, 0.0), 1.0)
        else:
            pct = min(max(pct, 0.0), 1.0)
        rows.append(
            {
                "Date": norm_date,
                "Ticker": f"{symbol}.NS",
                "traded_qty": max(traded, 0.0),
                "deliverable_qty": max(deliv, 0.0),
                "delivery_pct": pct,
            }
        )

    if not rows:
        return _empty_delivery_frame()
    return pd.DataFrame(rows).drop_duplicates(subset=["Date", "Ticker"], keep="last").reset_index(drop=True)


def load_manual_delivery_csvs(
    manual_dir: Path = RAW_DELIVERY_MANUAL_DIR,
    allowed_symbols: set[str] | None = None,
) -> pd.DataFrame:
    """Ingest user-supplied NSE `sec_bhavdata_full_DDMMYYYY.csv` or `MTO_DDMMYYYY.DAT` files.

    Provides a zero-WAF alternative when Akamai blocks automated HTTP requests to `nseindia.com`.
    """
    import re

    if not manual_dir.exists():
        return _empty_delivery_frame()

    frames: list[pd.DataFrame] = []
    for path in sorted(manual_dir.iterdir()):
        if not path.is_file():
            continue
        match = re.search(r"(\d{2})(\d{2})(\d{4})", path.name)
        if not match:
            continue
        dd, mm, yyyy = match.groups()
        try:
            trade_dt = pd.Timestamp(f"{yyyy}-{mm}-{dd}")
        except ValueError:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        if path.suffix.lower() == ".csv":
            parsed = parse_nse_bhavdata_csv(text, trade_dt, allowed_symbols)
        elif path.suffix.lower() == ".dat":
            parsed = parse_nse_mto_dat(text, trade_dt, allowed_symbols)
        else:
            parsed = _empty_delivery_frame()
        if not parsed.empty:
            frames.append(parsed)

    if not frames:
        return _empty_delivery_frame()
    return (
        pd.concat(frames, ignore_index=True)
        .drop_duplicates(subset=["Date", "Ticker"], keep="last")
        .sort_values(["Date", "Ticker"])
        .reset_index(drop=True)
    )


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
    universe_tier: str = UNIVERSE_TIER_DEFAULT,
) -> pd.DataFrame:
    """Download historical or incremental NSE equities OHLCV data and cache to parquet."""
    ensure_directories()
    if tickers is not None:
        universe = tickers
    else:
        universe, _ = load_nse_index_constituents(tier=universe_tier)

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

    logger.info(
        "Downloading %d NSE tickers (tier=%s) from %s via yfinance...",
        len(universe),
        universe_tier,
        fetch_start,
    )
    # Use larger batches for Nifty 200 / Nifty 500 to keep request count bounded
    chunks: list[pd.DataFrame] = []
    batch_size = 50 if len(universe) > 100 else 20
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


def download_delivery_volume(
    tickers: list[str] | None = None,
    trading_dates: list[pd.Timestamp] | None = None,
    incremental: bool = True,
    lookback_days: int = 120,
    cache_path: Path = RAW_DELIVERY_PATH,
) -> pd.DataFrame:
    """Download NSE security-wise delivery volume % archives and cache to parquet.

    Attempts NSE `sec_bhavdata_full_DDMMYYYY.csv` and legacy `MTO_DDMMYYYY.DAT`
    archives across recent NSE trading days. If Akamai/NSE blocks automated requests
    (HTTP 403/timeout), aborts cleanly with a warning and falls back to existing cache
    or an empty typed frame so downstream features degrade without synthetic noise.
    """
    ensure_directories()
    universe = tickers or NSE_TICKERS
    allowed_symbols = {t.replace(".NS", "").upper() for t in universe}

    existing_df = _empty_delivery_frame()
    cached_dates: set[pd.Timestamp] = set()
    if incremental and cache_path.exists():
        existing_df = pd.read_parquet(cache_path)
        if not existing_df.empty:
            existing_df["Date"] = pd.to_datetime(existing_df["Date"]).dt.normalize()
            cached_dates = set(existing_df["Date"].unique())

    if trading_dates is None:
        if RAW_BENCHMARK_PATH.exists():
            bm = pd.read_parquet(RAW_BENCHMARK_PATH)
            target_dates = sorted(pd.to_datetime(bm["Date"]).dt.normalize().unique())[-lookback_days:]
        else:
            target_dates = list(pd.bdate_range(end=pd.Timestamp.today().normalize(), periods=lookback_days))
    else:
        target_dates = sorted(pd.to_datetime(trading_dates).normalize().unique())[-lookback_days:]

    dates_to_fetch = [dt for dt in target_dates if dt not in cached_dates]
    fetched_frames: list[pd.DataFrame] = []

    if dates_to_fetch:
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
            ),
            "Accept": "text/csv,text/plain,text/html,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": "https://www.nseindia.com/",
        }
        session = requests.Session()
        try:
            session.get("https://www.nseindia.com/", headers=headers, timeout=5)
        except Exception:
            pass

        consecutive_blocked = 0
        for dt in reversed(dates_to_fetch):
            ddmmyyyy = dt.strftime("%d%m%Y")
            urls = [
                ("csv", f"https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_{ddmmyyyy}.csv"),
                ("mto", f"https://nsearchives.nseindia.com/archives/equities/mto/MTO_{ddmmyyyy}.DAT"),
                ("csv", f"https://archives.nseindia.com/products/content/sec_bhavdata_full_{ddmmyyyy}.csv"),
                ("mto", f"https://archives.nseindia.com/archives/equities/mto/MTO_{ddmmyyyy}.DAT"),
            ]
            day_df = _empty_delivery_frame()
            blocked_today = True
            for fmt, url in urls:
                try:
                    resp = session.get(url, headers=headers, timeout=6)
                    if resp.status_code == 200 and resp.text:
                        blocked_today = False
                        parsed = (
                            parse_nse_bhavdata_csv(resp.text, dt, allowed_symbols)
                            if fmt == "csv"
                            else parse_nse_mto_dat(resp.text, dt, allowed_symbols)
                        )
                        if not parsed.empty:
                            day_df = parsed
                            break
                    elif resp.status_code == 404:
                        # Holiday or archive removed — not a WAF block
                        blocked_today = False
                except Exception:
                    continue

            if not day_df.empty:
                fetched_frames.append(day_df)
                consecutive_blocked = 0
            elif blocked_today:
                consecutive_blocked += 1
                if consecutive_blocked >= 3:
                    logger.warning(
                        "NSE delivery archive blocked requests (%d consecutive failures; WAF 403/timeout). "
                        "Using %d cached rows without fabricating delivery volume.",
                        consecutive_blocked,
                        len(existing_df),
                    )
                    break

    manual_df = load_manual_delivery_csvs(allowed_symbols=allowed_symbols)
    parts = [df for df in (existing_df, manual_df, *fetched_frames) if not df.empty]
    if parts:
        combined = (
            pd.concat(parts, ignore_index=True)
            .drop_duplicates(subset=["Date", "Ticker"], keep="last")
            .sort_values(["Date", "Ticker"])
            .reset_index(drop=True)
        )
    else:
        combined = _empty_delivery_frame()

    combined.to_parquet(cache_path, index=False)
    logger.info(
        "NSE delivery archive cache updated: %d rows across %d trading days.",
        len(combined),
        combined["Date"].nunique() if not combined.empty else 0,
    )
    return combined


def _apply_as_of_cutoff(data: dict[str, pd.DataFrame], as_of_date: str | None) -> dict[str, pd.DataFrame]:
    """Strictly truncate all raw dataframes to observations <= as_of_date for replay integrity."""
    if not as_of_date:
        return data
    cutoff = pd.Timestamp(as_of_date).normalize()
    sliced: dict[str, pd.DataFrame] = {}
    for key, frame in data.items():
        if frame is None or frame.empty:
            sliced[key] = frame
            continue
        out = frame.copy()
        if "Date" in out.columns:
            out["Date"] = pd.to_datetime(out["Date"]).dt.normalize()
            out = out[out["Date"] <= cutoff].reset_index(drop=True)
        elif "Year" in out.columns:
            out = out[out["Year"].astype("int64") <= cutoff.year].reset_index(drop=True)
        sliced[key] = out
    return sliced


def load_all_data(
    mode: Literal["live", "offline"] = "offline",
    incremental: bool = False,
    as_of_date: str | None = None,
    universe_tier: str = UNIVERSE_TIER_DEFAULT,
) -> dict[str, pd.DataFrame]:
    """Load equities, Nifty 50 benchmark, cross-asset macro, World Bank, and NSE delivery data.

    In `offline` mode, reads directly from local cached parquet files (plus any manual delivery
    drop-in CSVs under `data/raw/nse_delivery_manual/`) with zero network calls.
    In `live` mode, downloads fresh (or incremental) data from Yahoo Finance, World Bank, and NSE archives.
    When `as_of_date` is specified, strictly filters every dataset to Date <= as_of_date.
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
        delivery_df = (
            pd.read_parquet(RAW_DELIVERY_PATH)
            if RAW_DELIVERY_PATH.exists()
            else _empty_delivery_frame()
        )
        manual_dlv = load_manual_delivery_csvs()
        if not manual_dlv.empty:
            delivery_df = (
                pd.concat([delivery_df, manual_dlv], ignore_index=True)
                .drop_duplicates(subset=["Date", "Ticker"], keep="last")
                .sort_values(["Date", "Ticker"])
                .reset_index(drop=True)
            )
        data = {
            "equities": pd.read_parquet(RAW_EQUITIES_PATH),
            "benchmark": pd.read_parquet(RAW_BENCHMARK_PATH),
            "macro": pd.read_parquet(RAW_MACRO_PATH),
            "worldbank": wb_df,
            "delivery": delivery_df,
        }
        return _apply_as_of_cutoff(data, as_of_date)

    eq_df = download_equities(incremental=incremental, universe_tier=universe_tier)
    bm_df = download_benchmark(incremental=incremental)
    mc_df = download_macro_cross_assets(incremental=incremental)
    wb_df = download_worldbank_india_macro()
    deliv_df = download_delivery_volume(
        trading_dates=sorted(eq_df["Date"].unique()) if not eq_df.empty else None,
        incremental=incremental,
    )
    return _apply_as_of_cutoff(
        {
            "equities": eq_df,
            "benchmark": bm_df,
            "macro": mc_df,
            "worldbank": wb_df,
            "delivery": deliv_df,
        },
        as_of_date,
    )
