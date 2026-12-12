"""Performance metrics, Nifty 50 benchmark comparison, and regime/sector/ticker attribution."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from src.config import INDIA_RISK_FREE_RATE, TRADING_DAYS_PER_YEAR


def compute_equity_metrics(
    equity_curve: pd.Series,
    trades_df: pd.DataFrame | None = None,
) -> dict[str, float]:
    """Calculate annualized return, volatility, Sharpe, Sortino, Max Drawdown, and trade stats."""
    eq = equity_curve.dropna().sort_index()
    if len(eq) < 2:
        return {
            "total_return_pct": 0.0,
            "cagr_pct": 0.0,
            "ann_volatility_pct": 0.0,
            "sharpe_ratio": 0.0,
            "sharpe_excess_inr": 0.0,
            "sortino_ratio": 0.0,
            "max_drawdown_pct": 0.0,
            "calmar_ratio": 0.0,
            "win_rate_pct": 0.0,
            "avg_win_pct": 0.0,
            "avg_loss_pct": 0.0,
            "profit_factor": 0.0,
            "total_trades": 0,
            "final_equity_inr": float(eq.iloc[-1]) if len(eq) else 0.0,
        }

    daily_ret = eq.pct_change().dropna()
    n_days = len(daily_ret)
    years = max(n_days / TRADING_DAYS_PER_YEAR, 1.0 / TRADING_DAYS_PER_YEAR)

    start_val = float(eq.iloc[0])
    end_val = float(eq.iloc[-1])
    total_return = (end_val / start_val) - 1.0
    cagr = (end_val / start_val) ** (1.0 / years) - 1.0 if end_val > 0 else -1.0

    daily_std = float(daily_ret.std(ddof=1))
    ann_vol = daily_std * np.sqrt(TRADING_DAYS_PER_YEAR)

    mean_daily = float(daily_ret.mean())
    sharpe = (mean_daily / daily_std * np.sqrt(TRADING_DAYS_PER_YEAR)) if daily_std > 1e-12 else 0.0

    rf_daily = INDIA_RISK_FREE_RATE / TRADING_DAYS_PER_YEAR
    sharpe_excess = (
        ((mean_daily - rf_daily) / daily_std * np.sqrt(TRADING_DAYS_PER_YEAR))
        if daily_std > 1e-12
        else 0.0
    )

    downside = daily_ret[daily_ret < 0.0]
    downside_std = float(downside.std(ddof=1)) if len(downside) > 1 else 0.0
    sortino = (
        (mean_daily / downside_std * np.sqrt(TRADING_DAYS_PER_YEAR))
        if downside_std > 1e-12
        else 0.0
    )

    running_max = eq.cummax()
    drawdowns = (eq / running_max) - 1.0
    max_dd = float(drawdowns.min())
    calmar = (cagr / abs(max_dd)) if abs(max_dd) > 1e-9 else 0.0

    if trades_df is not None and not trades_df.empty and "net_return" in trades_df.columns:
        tr = trades_df["net_return"].dropna()
        wins = tr[tr > 0.0]
        losses = tr[tr <= 0.0]
        win_rate = float((tr > 0.0).mean()) * 100.0
        avg_win = float(wins.mean()) * 100.0 if len(wins) else 0.0
        avg_loss = float(losses.mean()) * 100.0 if len(losses) else 0.0
        gross_profit = float(wins.sum())
        gross_loss = abs(float(losses.sum()))
        profit_factor = gross_profit / gross_loss if gross_loss > 1e-9 else (10.0 if gross_profit > 0 else 0.0)
        total_trades = int(len(tr))
    else:
        pos_days = daily_ret[daily_ret > 0.0]
        neg_days = daily_ret[daily_ret < 0.0]
        win_rate = float((daily_ret > 0.0).mean()) * 100.0
        avg_win = float(pos_days.mean()) * 100.0 if len(pos_days) else 0.0
        avg_loss = float(neg_days.mean()) * 100.0 if len(neg_days) else 0.0
        gross_profit = float(pos_days.sum())
        gross_loss = abs(float(neg_days.sum()))
        profit_factor = gross_profit / gross_loss if gross_loss > 1e-9 else 0.0
        total_trades = int(n_days)

    return {
        "total_return_pct": round(total_return * 100.0, 2),
        "cagr_pct": round(cagr * 100.0, 2),
        "ann_volatility_pct": round(ann_vol * 100.0, 2),
        "sharpe_ratio": round(sharpe, 3),
        "sharpe_excess_inr": round(sharpe_excess, 3),
        "sortino_ratio": round(sortino, 3),
        "max_drawdown_pct": round(max_dd * 100.0, 2),
        "calmar_ratio": round(calmar, 3),
        "win_rate_pct": round(win_rate, 2),
        "avg_win_pct": round(avg_win, 3),
        "avg_loss_pct": round(avg_loss, 3),
        "profit_factor": round(profit_factor, 3),
        "total_trades": total_trades,
        "final_equity_inr": round(end_val, 2),
    }


def analyze_by_ticker(trades_df: pd.DataFrame) -> list[dict[str, Any]]:
    """Attribute strategy P&L, hit rate, and trade counts across NSE tickers."""
    if trades_df is None or trades_df.empty:
        return []
    grouped = (
        trades_df.groupby(["Ticker", "Sector"])
        .agg(
            trades=("net_return", "count"),
            win_rate=("net_return", lambda s: float((s > 0).mean()) * 100.0),
            avg_net_ret_pct=("net_return", lambda s: float(s.mean()) * 100.0),
            total_pnl_inr=("pnl_inr", "sum"),
        )
        .reset_index()
        .sort_values("total_pnl_inr", ascending=False)
    )
    return [
        {
            "ticker": str(r["Ticker"]),
            "sector": str(r["Sector"]),
            "trades": int(r["trades"]),
            "win_rate_pct": round(float(r["win_rate"]), 2),
            "avg_net_ret_pct": round(float(r["avg_net_ret_pct"]), 3),
            "total_pnl_inr": round(float(r["total_pnl_inr"]), 2),
        }
        for _, r in grouped.iterrows()
    ]


def analyze_by_sector(trades_df: pd.DataFrame) -> list[dict[str, Any]]:
    """Attribute strategy performance by NSE sector."""
    if trades_df is None or trades_df.empty:
        return []
    grouped = (
        trades_df.groupby("Sector")
        .agg(
            tickers=("Ticker", "nunique"),
            trades=("net_return", "count"),
            win_rate=("net_return", lambda s: float((s > 0).mean()) * 100.0),
            avg_net_ret_pct=("net_return", lambda s: float(s.mean()) * 100.0),
            total_pnl_inr=("pnl_inr", "sum"),
        )
        .reset_index()
        .sort_values("total_pnl_inr", ascending=False)
    )
    return [
        {
            "sector": str(r["Sector"]),
            "tickers": int(r["tickers"]),
            "trades": int(r["trades"]),
            "win_rate_pct": round(float(r["win_rate"]), 2),
            "avg_net_ret_pct": round(float(r["avg_net_ret_pct"]), 3),
            "total_pnl_inr": round(float(r["total_pnl_inr"]), 2),
        }
        for _, r in grouped.iterrows()
    ]


def analyze_by_regime(
    strategy_equity: pd.Series,
    benchmark_equity: pd.Series,
    regime_context: pd.DataFrame,
) -> list[dict[str, Any]]:
    """Break down daily annualized return, Sharpe, and benchmark alpha across NSE market regimes."""
    df = pd.DataFrame(
        {
            "strat_ret": strategy_equity.pct_change(),
            "bm_ret": benchmark_equity.pct_change(),
        }
    ).dropna()

    ctx = (
        regime_context.groupby("Date")[["nifty_sma50_ratio", "india_vix_regime_z"]]
        .first()
        .reindex(df.index)
        .ffill()
        .fillna(0.0)
    )
    df = df.join(ctx)

    conditions = [
        df["india_vix_regime_z"] > 1.25,
        df["nifty_sma50_ratio"] >= 0.0,
    ]
    choices = ["High-VIX Stress", "Bull Trend (Nifty > SMA50)"]
    df["regime"] = np.select(conditions, choices, default="Pullback / Sideways (Nifty < SMA50)")

    rows: list[dict[str, Any]] = []
    for regime_name in [
        "Bull Trend (Nifty > SMA50)",
        "Pullback / Sideways (Nifty < SMA50)",
        "High-VIX Stress",
    ]:
        sub = df[df["regime"] == regime_name]
        if sub.empty:
            continue
        s_ret = sub["strat_ret"]
        b_ret = sub["bm_ret"]
        s_cum = float((1.0 + s_ret).prod() - 1.0) * 100.0
        b_cum = float((1.0 + b_ret).prod() - 1.0) * 100.0
        s_std = float(s_ret.std(ddof=1)) if len(s_ret) > 1 else 0.0
        s_sharpe = (float(s_ret.mean()) / s_std * np.sqrt(TRADING_DAYS_PER_YEAR)) if s_std > 1e-12 else 0.0
        rows.append(
            {
                "regime": regime_name,
                "trading_days": int(len(sub)),
                "strategy_cum_return_pct": round(s_cum, 2),
                "benchmark_cum_return_pct": round(b_cum, 2),
                "excess_return_pct": round(s_cum - b_cum, 2),
                "strategy_sharpe": round(s_sharpe, 3),
                "win_days_pct": round(float((s_ret > 0).mean()) * 100.0, 2),
            }
        )
    return rows


def analyze_by_month(
    strategy_equity: pd.Series,
    benchmark_equity: pd.Series,
) -> list[dict[str, Any]]:
    """Monthly return comparison between the strategy and Nifty 50 benchmark."""
    df = pd.DataFrame(
        {
            "strat_ret": strategy_equity.pct_change(),
            "bm_ret": benchmark_equity.pct_change(),
        }
    ).dropna()
    df["month"] = df.index.to_period("M").astype(str)

    out: list[dict[str, Any]] = []
    for month, grp in df.groupby("month"):
        s_ret = float((1.0 + grp["strat_ret"]).prod() - 1.0) * 100.0
        b_ret = float((1.0 + grp["bm_ret"]).prod() - 1.0) * 100.0
        out.append(
            {
                "month": str(month),
                "strategy_return_pct": round(s_ret, 2),
                "benchmark_return_pct": round(b_ret, 2),
                "excess_return_pct": round(s_ret - b_ret, 2),
            }
        )
    return out
