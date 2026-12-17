"""Performance metrics, Nifty 50 benchmark comparison, and regime/sector/ticker attribution."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy import stats

from src.config import INDIA_RISK_FREE_RATE, TRADING_DAYS_PER_YEAR


def compute_benchmark_relative_metrics(
    equity_curve: pd.Series,
    benchmark_equity: pd.Series,
    risk_free_rate_annual: float = INDIA_RISK_FREE_RATE,
) -> dict[str, Any]:
    """Compute Information Ratio vs benchmark and CAPM excess-return Alpha OLS t-stat / p-value.

    - Information Ratio: (ann_strategy_return - ann_benchmark_return) / ann_tracking_error
      computed on daily excess returns (strat_ret - bm_ret). Explicitly returns None
      when tracking error is zero or series have fewer than 2 aligned return bars.
    - Alpha regression: regress daily strategy excess return (r_s - r_f) on
      benchmark daily excess return (r_m - r_f); returns annualized alpha (%),
      OLS t-stat, two-sided p-value, and 5% significance flag.
    """
    eq = equity_curve.dropna().sort_index()
    bm = benchmark_equity.dropna().sort_index()
    strat_ret = eq.pct_change().dropna()
    bm_ret = bm.pct_change().dropna()
    aligned = pd.DataFrame({"strat": strat_ret, "bm": bm_ret}).dropna()

    if len(aligned) < 2:
        return {
            "information_ratio": None,
            "alpha_ann_pct": None,
            "alpha_t_stat": None,
            "alpha_p_value": None,
            "alpha_significant_5pct": None,
        }

    active_ret = aligned["strat"] - aligned["bm"]
    ann_strat_ret = float(aligned["strat"].mean()) * float(TRADING_DAYS_PER_YEAR)
    ann_bm_ret = float(aligned["bm"].mean()) * float(TRADING_DAYS_PER_YEAR)
    tracking_err = float(active_ret.std(ddof=1)) * float(np.sqrt(TRADING_DAYS_PER_YEAR))

    if not np.isfinite(tracking_err) or tracking_err <= 1e-12:
        info_ratio: float | None = None
    else:
        info_ratio = round((ann_strat_ret - ann_bm_ret) / tracking_err, 3)

    rf_daily = risk_free_rate_annual / float(TRADING_DAYS_PER_YEAR)
    y = (aligned["strat"] - rf_daily).to_numpy(dtype=float)
    x = (aligned["bm"] - rf_daily).to_numpy(dtype=float)
    n = len(x)

    if n < 3:
        return {
            "information_ratio": info_ratio,
            "alpha_ann_pct": None,
            "alpha_t_stat": None,
            "alpha_p_value": None,
            "alpha_significant_5pct": None,
        }

    x_mean = float(np.mean(x))
    y_mean = float(np.mean(y))
    dx = x - x_mean
    sxx = float(np.dot(dx, dx))

    if not np.isfinite(sxx) or sxx <= 1e-18:
        return {
            "information_ratio": info_ratio,
            "alpha_ann_pct": None,
            "alpha_t_stat": None,
            "alpha_p_value": None,
            "alpha_significant_5pct": None,
        }

    beta = float(np.dot(dx, y - y_mean) / sxx)
    alpha_daily = y_mean - beta * x_mean
    alpha_ann_pct = round(alpha_daily * float(TRADING_DAYS_PER_YEAR) * 100.0, 2)

    resid = y - (alpha_daily + beta * x)
    dof = n - 2
    s2 = float(np.dot(resid, resid)) / float(dof)
    se_alpha = float(np.sqrt(max(0.0, s2 * (1.0 / float(n) + (x_mean ** 2) / sxx))))

    if not np.isfinite(se_alpha) or se_alpha <= 1e-15:
        alpha_t_stat: float | None = None
        alpha_p_value: float | None = None
        alpha_sig: bool | None = None
    else:
        t_stat = alpha_daily / se_alpha
        p_val = float(2.0 * stats.t.sf(abs(t_stat), df=dof))
        alpha_t_stat = round(float(t_stat), 3)
        alpha_p_value = round(p_val, 4)
        alpha_sig = bool(p_val < 0.05)

    return {
        "information_ratio": info_ratio,
        "alpha_ann_pct": alpha_ann_pct,
        "alpha_t_stat": alpha_t_stat,
        "alpha_p_value": alpha_p_value,
        "alpha_significant_5pct": alpha_sig,
    }


def compute_equity_metrics(
    equity_curve: pd.Series,
    trades_df: pd.DataFrame | None = None,
    benchmark_equity: pd.Series | None = None,
    gross_cagr_pct: float | None = None,
    total_cost_paid_inr: float | None = None,
    risk_free_rate_annual: float = INDIA_RISK_FREE_RATE,
) -> dict[str, Any]:
    """Calculate return, risk, benchmark-relative IR/Alpha, cost decomposition, and trade stats."""
    eq = equity_curve.dropna().sort_index()
    if len(eq) < 2:
        return {
            "total_return_pct": 0.0,
            "cagr_pct": 0.0,
            "gross_cagr_pct": round(float(gross_cagr_pct), 2) if gross_cagr_pct is not None else None,
            "total_cost_paid_inr": round(float(total_cost_paid_inr), 2)
            if total_cost_paid_inr is not None
            else (0.0 if trades_df is not None and trades_df.empty else None),
            "ann_volatility_pct": 0.0,
            "sharpe_ratio": 0.0,
            "sharpe_excess_inr": 0.0,
            "sortino_ratio": 0.0,
            "max_drawdown_pct": 0.0,
            "calmar_ratio": 0.0,
            "information_ratio": None,
            "alpha_ann_pct": None,
            "alpha_t_stat": None,
            "alpha_p_value": None,
            "alpha_significant_5pct": None,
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

    rf_daily = risk_free_rate_annual / TRADING_DAYS_PER_YEAR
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

    if trades_df is not None:
        if trades_df.empty or "net_return" not in trades_df.columns:
            tr = pd.Series(dtype=float)
        else:
            tr = trades_df["net_return"].dropna()

        if tr.empty:
            win_rate = 0.0
            avg_win = 0.0
            avg_loss = 0.0
            profit_factor = 0.0
            total_trades = 0
        else:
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
        total_trades = 0

    if benchmark_equity is not None:
        rel_metrics = compute_benchmark_relative_metrics(
            eq,
            benchmark_equity,
            risk_free_rate_annual=risk_free_rate_annual,
        )
    else:
        rel_metrics = {
            "information_ratio": None,
            "alpha_ann_pct": None,
            "alpha_t_stat": None,
            "alpha_p_value": None,
            "alpha_significant_5pct": None,
        }

    net_cagr_pct = round(cagr * 100.0, 2)
    resolved_cost = (
        round(float(total_cost_paid_inr), 2)
        if total_cost_paid_inr is not None
        else (0.0 if (trades_df is not None and trades_df.empty) else None)
    )
    resolved_gross_cagr = (
        round(float(gross_cagr_pct), 2)
        if gross_cagr_pct is not None
        else (net_cagr_pct if resolved_cost == 0.0 else None)
    )

    return {
        "total_return_pct": round(total_return * 100.0, 2),
        "cagr_pct": net_cagr_pct,
        "gross_cagr_pct": resolved_gross_cagr,
        "total_cost_paid_inr": resolved_cost,
        "ann_volatility_pct": round(ann_vol * 100.0, 2),
        "sharpe_ratio": round(sharpe, 3),
        "sharpe_excess_inr": round(sharpe_excess, 3),
        "sortino_ratio": round(sortino, 3),
        "max_drawdown_pct": round(max_dd * 100.0, 2),
        "calmar_ratio": round(calmar, 3),
        **rel_metrics,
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


def analyze_by_sector(
    trades_df: pd.DataFrame,
    test_pred_df: pd.DataFrame | None = None,
    prob_floor: float = 0.50,
) -> list[dict[str, Any]]:
    """Attribute strategy P&L and (when provided) signal excess-return precision by NSE sector."""
    # Compute model signal precision on beats_nifty_5d per sector
    prec_by_sec: dict[str, dict[str, float]] = {}
    if test_pred_df is not None and not test_pred_df.empty and "beats_nifty_5d" in test_pred_df.columns:
        score_col = "rank_score" if "rank_score" in test_pred_df.columns else "pred_prob"
        top10 = (
            test_pred_df.sort_values(["Date", score_col], ascending=[True, False])
            .groupby("Date")
            .head(10)
        )
        sig = test_pred_df[test_pred_df["pred_prob"] >= prob_floor] if "pred_prob" in test_pred_df.columns else top10
        for sec, grp in top10.groupby("Sector"):
            sig_sec = sig[sig["Sector"] == sec] if not sig.empty else pd.DataFrame()
            prec_by_sec[str(sec)] = {
                "top10_signals": int(len(grp)),
                "top10_excess_precision_pct": round(float(grp["beats_nifty_5d"].mean()) * 100.0, 2),
                "mean_5d_excess_pct": round(float(grp["target_excess_ret_5d"].mean()) * 100.0, 3)
                if "target_excess_ret_5d" in grp.columns
                else 0.0,
                "signal_excess_precision_pct": round(float(sig_sec["beats_nifty_5d"].mean()) * 100.0, 2)
                if not sig_sec.empty
                else 0.0,
            }

    if trades_df is None or trades_df.empty:
        return [
            {
                "sector": sec,
                "tickers": 0,
                "trades": 0,
                "win_rate_pct": 0.0,
                "avg_net_ret_pct": 0.0,
                "total_pnl_inr": 0.0,
                **vals,
            }
            for sec, vals in sorted(prec_by_sec.items())
        ]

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
    rows: list[dict[str, Any]] = []
    for _, r in grouped.iterrows():
        sec = str(r["Sector"])
        extra = prec_by_sec.get(
            sec,
            {
                "top10_signals": 0,
                "top10_excess_precision_pct": 0.0,
                "mean_5d_excess_pct": 0.0,
                "signal_excess_precision_pct": 0.0,
            },
        )
        rows.append(
            {
                "sector": sec,
                "tickers": int(r["tickers"]),
                "trades": int(r["trades"]),
                "win_rate_pct": round(float(r["win_rate"]), 2),
                "avg_net_ret_pct": round(float(r["avg_net_ret_pct"]), 3),
                "total_pnl_inr": round(float(r["total_pnl_inr"]), 2),
                **extra,
            }
        )
    return rows


def analyze_by_regime(
    strategy_equity: pd.Series,
    benchmark_equity: pd.Series,
    regime_context: pd.DataFrame,
    prob_floor: float = 0.50,
) -> list[dict[str, Any]]:
    """Break down return, Sharpe, benchmark alpha, and excess-target precision across NSE regimes."""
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

    # Map Date -> regime onto signal rows for excess-return precision attribution
    sig_df = None
    if (
        "beats_nifty_5d" in regime_context.columns
        and "pred_prob" in regime_context.columns
    ):
        sig_df = regime_context.copy()
        date_regime = df["regime"].to_dict()
        sig_df["regime"] = pd.to_datetime(sig_df["Date"]).map(date_regime)
        sig_df = sig_df.dropna(subset=["regime", "beats_nifty_5d"])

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

        extra_regime: dict[str, Any] = {
            "top10_excess_precision_pct": 0.0,
            "signal_excess_precision_pct": 0.0,
            "top10_mean_5d_excess_pct": 0.0,
        }
        if sig_df is not None:
            r_sub = sig_df[sig_df["regime"] == regime_name]
            if not r_sub.empty:
                score_col = "rank_score" if "rank_score" in r_sub.columns else "pred_prob"
                top10 = r_sub.sort_values(["Date", score_col], ascending=[True, False]).groupby("Date").head(10)
                qual = r_sub[r_sub["pred_prob"] >= prob_floor]
                extra_regime = {
                    "top10_excess_precision_pct": round(float(top10["beats_nifty_5d"].mean()) * 100.0, 2),
                    "signal_excess_precision_pct": round(float(qual["beats_nifty_5d"].mean()) * 100.0, 2)
                    if not qual.empty
                    else 0.0,
                    "top10_mean_5d_excess_pct": round(float(top10["target_excess_ret_5d"].mean()) * 100.0, 3)
                    if "target_excess_ret_5d" in top10.columns
                    else 0.0,
                }

        rows.append(
            {
                "regime": regime_name,
                "trading_days": int(len(sub)),
                "strategy_cum_return_pct": round(s_cum, 2),
                "benchmark_cum_return_pct": round(b_cum, 2),
                "excess_return_pct": round(s_cum - b_cum, 2),
                "strategy_sharpe": round(s_sharpe, 3),
                "win_days_pct": round(float((s_ret > 0).mean()) * 100.0, 2),
                **extra_regime,
            }
        )
    return rows


def analyze_by_month(
    strategy_equity: pd.Series,
    benchmark_equity: pd.Series,
    trades_df: pd.DataFrame | None = None,
    test_pred_df: pd.DataFrame | None = None,
    prob_floor: float = 0.50,
) -> list[dict[str, Any]]:
    """Monthly return comparison plus realized trade P&L and excess-target signal precision."""
    df = pd.DataFrame(
        {
            "strat_ret": strategy_equity.pct_change(),
            "bm_ret": benchmark_equity.pct_change(),
        }
    ).dropna()
    df["month"] = df.index.to_period("M").astype(str)

    # Pre-aggregate trade realized P&L by exit_date month
    pnl_by_month: dict[str, dict[str, Any]] = {}
    if trades_df is not None and not trades_df.empty and "exit_date" in trades_df.columns:
        t = trades_df.copy()
        t["month"] = pd.to_datetime(t["exit_date"]).dt.to_period("M").astype(str)
        for m, grp in t.groupby("month"):
            pnl_by_month[str(m)] = {
                "trades": int(len(grp)),
                "realized_pnl_inr": round(float(grp["pnl_inr"].sum()), 2),
                "trade_win_rate_pct": round(float((grp["net_return"] > 0).mean()) * 100.0, 2),
            }

    # Pre-aggregate signal precision by month on beats_nifty_5d
    prec_by_month: dict[str, dict[str, Any]] = {}
    if test_pred_df is not None and not test_pred_df.empty and "beats_nifty_5d" in test_pred_df.columns:
        p = test_pred_df.copy()
        p["month"] = pd.to_datetime(p["Date"]).dt.to_period("M").astype(str)
        score_col = "rank_score" if "rank_score" in p.columns else "pred_prob"
        top10 = p.sort_values(["Date", score_col], ascending=[True, False]).groupby("Date").head(10)
        for m, grp in top10.groupby("month"):
            sig_m = p[(p["month"] == m) & (p["pred_prob"] >= prob_floor)] if "pred_prob" in p.columns else grp
            prec_by_month[str(m)] = {
                "top10_excess_precision_pct": round(float(grp["beats_nifty_5d"].mean()) * 100.0, 2),
                "signal_excess_precision_pct": round(float(sig_m["beats_nifty_5d"].mean()) * 100.0, 2)
                if not sig_m.empty
                else 0.0,
                "mean_5d_excess_pct": round(float(grp["target_excess_ret_5d"].mean()) * 100.0, 3)
                if "target_excess_ret_5d" in grp.columns
                else 0.0,
            }

    out: list[dict[str, Any]] = []
    for month, grp in df.groupby("month"):
        m_str = str(month)
        s_ret = float((1.0 + grp["strat_ret"]).prod() - 1.0) * 100.0
        b_ret = float((1.0 + grp["bm_ret"]).prod() - 1.0) * 100.0
        pnl_info = pnl_by_month.get(
            m_str,
            {"trades": 0, "realized_pnl_inr": 0.0, "trade_win_rate_pct": 0.0},
        )
        prec_info = prec_by_month.get(
            m_str,
            {"top10_excess_precision_pct": 0.0, "signal_excess_precision_pct": 0.0, "mean_5d_excess_pct": 0.0},
        )
        out.append(
            {
                "month": m_str,
                "strategy_return_pct": round(s_ret, 2),
                "benchmark_return_pct": round(b_ret, 2),
                "excess_return_pct": round(s_ret - b_ret, 2),
                **pnl_info,
                **prec_info,
            }
        )
    return out
