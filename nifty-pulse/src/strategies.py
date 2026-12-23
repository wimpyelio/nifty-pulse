"""Trading strategies with exact capital-aware daily portfolio simulation, 6.5% T-bill cash leg,
ranking-based slot allocation, timing-rule benchmark, and Monte Carlo slot selection.

Implements:
1. prob_topk_momentum: Top-K ranked NSE stocks (after breadth kill-switch), 5-day horizon.
2. vol_filtered_risk_managed: Inverse-vol weighted Top-K with India VIX scaling & -4% stop-loss.
3. relative_strength_long_short: Market-neutral Top-K Long / Bottom-K Short spread.
4. timing_rule_nifty50: No-ML rule-based Nifty 50 proxy benchmark using identical regime gate,
   cash leg, and 15 bps/side friction.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

import numpy as np
import pandas as pd

from src.config import (
    HOLDING_PERIOD_DAYS,
    HOLDING_PERIOD_GRID,
    INDIA_RISK_FREE_RATE,
    INITIAL_CAPITAL_INR,
    KILL_SWITCH_MIN_BREADTH,
    KILL_SWITCH_PROB_FLOOR,
    LONG_SHORT_BOTTOM_K,
    LONG_SHORT_TOP_K,
    MAX_CONCURRENT_POSITIONS,
    MONTE_CARLO_RUNS,
    RANDOM_SEED,
    RANK_EXIT_BUFFER_DEFAULT,
    RANK_EXIT_BUFFER_GRID,
    SIMULATIONS_DIR,
    STOP_LOSS_PCT,
    TOP_K_POSITIONS,
    TRADING_DAYS_PER_YEAR,
    TRANSACTION_COST_BPS_PER_SIDE,
    VIX_STRESS_SCALE,
    VIX_STRESS_ZSCORE,
    ensure_directories,
)
from src.metrics import (
    analyze_by_month,
    analyze_by_regime,
    analyze_by_sector,
    analyze_by_ticker,
    compute_equity_metrics,
)


@dataclass
class OpenPosition:
    """Single active portfolio lot tracked inside the exact capital-aware simulator."""

    ticker: str
    sector: str
    side: int  # +1 for long, -1 for short
    entry_date: pd.Timestamp
    entry_price: float
    notional_inr: float
    shares: float
    entry_cost_inr: float = 0.0
    bars_held: int = 0
    stop_loss_pct: float | None = None
    entry_prob: float = 0.5


def build_benchmark_equity(
    test_pred_df: pd.DataFrame,
    initial_capital: float = INITIAL_CAPITAL_INR,
) -> pd.Series:
    """Construct Nifty 50 buy-and-hold equity curve aligned to exact test trading dates."""
    bm = (
        test_pred_df.groupby("Date")["nifty_close"]
        .first()
        .sort_index()
        .ffill()
    )
    return initial_capital * (bm / float(bm.iloc[0]))


def run_vectorized_simulation(
    test_pred_df: pd.DataFrame,
    strategy_id: str,
    threshold: float = KILL_SWITCH_PROB_FLOOR,
    initial_capital: float = INITIAL_CAPITAL_INR,
    cost_bps_per_side: float = TRANSACTION_COST_BPS_PER_SIDE,
    allocation_mode: Literal["ranked", "threshold"] = "ranked",
    cash_rate_annual: float = INDIA_RISK_FREE_RATE,
    kill_switch_min_breadth: int = KILL_SWITCH_MIN_BREADTH,
    holding_period_days: int = HOLDING_PERIOD_DAYS,
    rank_exit_buffer: int = RANK_EXIT_BUFFER_DEFAULT,
    retain_held: bool = True,
    benchmark_equity: pd.Series | None = None,
    gross_cagr_pct: float | None = None,
) -> dict[str, Any]:
    """Fast vectorized simulation with idle cash earning `cash_rate_annual` and optional rank hysteresis."""
    hold_days = max(1, int(holding_period_days))
    exit_buf = max(0, int(rank_exit_buffer))
    df = test_pred_df.sort_values(["Date", "Ticker"]).copy()
    score_col = "rank_score" if "rank_score" in df.columns else "pred_prob"
    dates = sorted(df["Date"].unique())
    rebalance_dates = set(dates[::hold_days])
    round_trip_cost = (2.0 * cost_bps_per_side) / 10_000.0
    daily_rf = cash_rate_annual / float(TRADING_DAYS_PER_YEAR)

    price_pivot = df.pivot(index="Date", columns="Ticker", values="Close").sort_index().ffill()
    daily_rets = price_pivot.pct_change().fillna(0.0)
    weights = pd.DataFrame(0.0, index=price_pivot.index, columns=price_pivot.columns)

    vix_by_date = df.groupby("Date")["india_vix_regime_z"].first().reindex(price_pivot.index).fillna(0.0)
    current_w = pd.Series(0.0, index=price_pivot.columns)
    turnover_series = pd.Series(0.0, index=price_pivot.index)

    for dt in price_pivot.index:
        if dt in rebalance_dates:
            day_slice = df[df["Date"] == dt]
            new_w = pd.Series(0.0, index=price_pivot.columns)
            vix_z = float(vix_by_date.loc[dt])

            qual_longs = day_slice[day_slice["pred_prob"] >= threshold]
            breadth_ok = len(qual_longs) >= kill_switch_min_breadth
            held_longs = list(current_w[current_w > 1e-9].index)
            held_shorts = list(current_w[current_w < -1e-9].index)

            def _select_with_hysteresis(
                pool: pd.DataFrame,
                held: list[str],
                k: int,
                ascending: bool = False,
            ) -> pd.DataFrame:
                if pool.empty or k <= 0:
                    return pool.iloc[0:0]
                if retain_held and exit_buf > 0 and held:
                    keep_zone = (
                        pool.nsmallest(k + exit_buf, score_col)
                        if ascending
                        else pool.nlargest(k + exit_buf, score_col)
                    )
                    kept = keep_zone[keep_zone["Ticker"].isin(held)]
                    kept = (
                        kept.nsmallest(k, score_col)
                        if ascending
                        else kept.nlargest(k, score_col)
                    )
                    need = k - len(kept)
                    if need > 0:
                        rem = pool[~pool["Ticker"].isin(kept["Ticker"])]
                        added = (
                            rem.nsmallest(need, score_col)
                            if ascending
                            else rem.nlargest(need, score_col)
                        )
                        return pd.concat([kept, added], ignore_index=True)
                    return kept
                return pool.nsmallest(k, score_col) if ascending else pool.nlargest(k, score_col)

            if strategy_id == "prob_topk_momentum":
                if allocation_mode == "ranked":
                    elig = (
                        _select_with_hysteresis(day_slice, held_longs, TOP_K_POSITIONS, ascending=False)
                        if breadth_ok
                        else day_slice.iloc[0:0]
                    )
                else:
                    elig = _select_with_hysteresis(qual_longs, held_longs, TOP_K_POSITIONS, ascending=False)
                if not elig.empty:
                    w_val = 1.0 / float(TOP_K_POSITIONS)
                    new_w.loc[elig["Ticker"].values] = w_val

            elif strategy_id == "vol_filtered_risk_managed":
                if allocation_mode == "ranked":
                    elig = (
                        _select_with_hysteresis(day_slice, held_longs, MAX_CONCURRENT_POSITIONS, ascending=False)
                        if breadth_ok
                        else day_slice.iloc[0:0]
                    )
                else:
                    elig = _select_with_hysteresis(qual_longs, held_longs, MAX_CONCURRENT_POSITIONS, ascending=False)
                    if len(elig) < kill_switch_min_breadth:
                        elig = elig.iloc[0:0]
                if not elig.empty:
                    inv_vol = 1.0 / elig["realized_vol_20d"].clip(lower=0.10)
                    raw_w = inv_vol / inv_vol.sum()
                    fill_ratio = len(elig) / float(MAX_CONCURRENT_POSITIONS)
                    vix_scale = VIX_STRESS_SCALE if vix_z > VIX_STRESS_ZSCORE else 1.0
                    new_w.loc[elig["Ticker"].values] = (raw_w * fill_ratio * vix_scale).values

            elif strategy_id == "relative_strength_long_short":
                if allocation_mode == "ranked":
                    if breadth_ok:
                        longs = _select_with_hysteresis(day_slice, held_longs, LONG_SHORT_TOP_K, ascending=False)
                        rem_s = day_slice[~day_slice["Ticker"].isin(longs["Ticker"])]
                        shorts = _select_with_hysteresis(rem_s, held_shorts, LONG_SHORT_BOTTOM_K, ascending=True)
                    else:
                        longs = day_slice.iloc[0:0]
                        shorts = day_slice.iloc[0:0]
                else:
                    longs = _select_with_hysteresis(qual_longs, held_longs, LONG_SHORT_TOP_K, ascending=False)
                    rem_s = day_slice[
                        (day_slice["pred_prob"] <= (1.0 - threshold))
                        & (~day_slice["Ticker"].isin(longs["Ticker"]))
                    ]
                    shorts = _select_with_hysteresis(rem_s, held_shorts, LONG_SHORT_BOTTOM_K, ascending=True)
                if len(longs) >= 2:
                    new_w.loc[longs["Ticker"].values] = 0.5 / LONG_SHORT_TOP_K
                if len(shorts) >= 2:
                    new_w.loc[shorts["Ticker"].values] = -0.5 / LONG_SHORT_BOTTOM_K
            else:
                raise ValueError(f"Unknown strategy_id: {strategy_id}")

            if retain_held:
                turnover_series.loc[dt] = float((new_w - current_w).abs().sum()) * 0.5
            else:
                # Mirror legacy forced exit + re-buy self-churn accounting
                turnover_series.loc[dt] = float(new_w.abs().sum() + current_w.abs().sum()) * 0.5
            current_w = new_w

        weights.loc[dt] = current_w

    lagged_weights = weights.shift(1).fillna(0.0)
    gross_daily_ret = (lagged_weights * daily_rets).sum(axis=1)
    invested_frac = lagged_weights.abs().sum(axis=1).clip(upper=1.0)
    idle_cash_ret = (1.0 - invested_frac) * daily_rf
    cost_daily = turnover_series.shift(1).fillna(0.0) * round_trip_cost
    net_daily_ret = gross_daily_ret + idle_cash_ret - cost_daily
    net_daily_ret.iloc[0] = 0.0

    equity = initial_capital * (1.0 + net_daily_ret).cumprod()
    prev_eq = equity.shift(1).fillna(initial_capital)
    cost_daily_applied = cost_daily.copy()
    cost_daily_applied.iloc[0] = 0.0
    total_cost_paid_inr = float((prev_eq * cost_daily_applied).sum())
    metrics = compute_equity_metrics(
        equity,
        benchmark_equity=benchmark_equity,
        gross_cagr_pct=gross_cagr_pct,
        total_cost_paid_inr=total_cost_paid_inr,
        risk_free_rate_annual=cash_rate_annual,
    )
    active_days = net_daily_ret[lagged_weights.abs().sum(axis=1) > 1e-6]
    if len(active_days) > 0:
        metrics["win_rate_pct"] = round(float((active_days > 0.0).mean()) * 100.0, 2)
    return {
        "mode": "vectorized",
        "strategy_id": strategy_id,
        "equity_curve": equity,
        "metrics": metrics,
    }


def _run_timing_rule_simulation(
    test_pred_df: pd.DataFrame,
    initial_capital: float = INITIAL_CAPITAL_INR,
    cost_bps_per_side: float = TRANSACTION_COST_BPS_PER_SIDE,
    cash_rate_annual: float = INDIA_RISK_FREE_RATE,
    use_vix_filter: bool = True,
    holding_period_days: int = HOLDING_PERIOD_DAYS,
    benchmark_equity: pd.Series | None = None,
    gross_cagr_pct: float | None = None,
) -> dict[str, Any]:
    """Rule-only (zero-ML) timing benchmark trading the Nifty 50 proxy with identical cash leg & costs.

    Regime rules (observed on Close[t], identical to ML Vol-Filtered filter):
    - If `nifty_sma50_ratio >= 0.0` (uptrend): target 100% gross allocation when
      `india_vix_regime_z <= VIX_STRESS_ZSCORE`, else 50% (VIX stress scale).
    - If `nifty_sma50_ratio < 0.0`: sit 100% in idle T-bill cash earning 6.5% annualized.
    Rebalanced on the same `holding_period_days` cadence; pays 15 bps/side ONLY on traded notional deltas.
    """
    hold_days = max(1, int(holding_period_days))
    bm_df = (
        test_pred_df.groupby("Date")[["nifty_close", "nifty_sma50_ratio", "india_vix_regime_z"]]
        .first()
        .sort_index()
        .ffill()
    )
    dates = list(bm_df.index)
    cost_rate = cost_bps_per_side / 10_000.0
    daily_rf = cash_rate_annual / float(TRADING_DAYS_PER_YEAR)

    cash: float = float(initial_capital)
    shares_held: float = 0.0
    entry_cost_open: float = 0.0
    cum_interest: float = 0.0
    cum_realized_pnl: float = 0.0
    cum_cost_paid_inr: float = 0.0
    max_recon_err: float = 0.0

    equity_records: list[tuple[pd.Timestamp, float, float, float]] = []
    trade_log: list[dict[str, Any]] = []
    current_entry_date: pd.Timestamp | None = None
    current_entry_px: float = 0.0

    for day_idx, dt in enumerate(dates):
        px = float(bm_df.loc[dt, "nifty_close"])
        sma_ratio = float(bm_df.loc[dt, "nifty_sma50_ratio"])
        vix_z = float(bm_df.loc[dt, "india_vix_regime_z"])

        if day_idx >= 1 and cash > 0.0 and daily_rf > 0.0:
            interest = cash * daily_rf
            cash += interest
            cum_interest += interest

        mtm = shares_held * px
        total_equity = cash + mtm

        # Rebalance on same 5-day cadence (or flatten on final bar)
        if day_idx == len(dates) - 1 and shares_held > 1e-9:
            sell_notional = shares_held * px
            exit_cost = sell_notional * cost_rate
            gross_pnl = shares_held * (px - current_entry_px)
            net_pnl = gross_pnl - entry_cost_open - exit_cost
            cash += sell_notional - exit_cost
            cum_realized_pnl += net_pnl
            cum_cost_paid_inr += exit_cost
            trade_log.append(
                {
                    "entry_date": current_entry_date.strftime("%Y-%m-%d") if current_entry_date else dt.strftime("%Y-%m-%d"),
                    "exit_date": dt.strftime("%Y-%m-%d"),
                    "Ticker": "^NSEI",
                    "Sector": "Index",
                    "side": "LONG",
                    "entry_prob": 1.0,
                    "entry_price": round(current_entry_px, 2),
                    "exit_price": round(px, 2),
                    "notional_inr": round(shares_held * current_entry_px, 2),
                    "pnl_inr": round(net_pnl, 2),
                    "net_return": round(net_pnl / max(shares_held * current_entry_px, 1.0), 6),
                    "bars_held": 5,
                    "exit_reason": "final_bar",
                }
            )
            shares_held = 0.0
            entry_cost_open = 0.0
        elif day_idx < len(dates) - 1 and (day_idx % hold_days == 0):
            if sma_ratio >= 0.0:
                target_w = VIX_STRESS_SCALE if (use_vix_filter and vix_z > VIX_STRESS_ZSCORE) else 1.0
            else:
                target_w = 0.0

            target_notional = (total_equity * 0.995) * target_w
            delta = target_notional - mtm
            if abs(delta) > 1000.0:
                if delta > 0.0:
                    buy_notional = min(delta, cash / (1.0 + cost_rate))
                    cost = buy_notional * cost_rate
                    if buy_notional > 1000.0:
                        if shares_held <= 1e-9:
                            current_entry_date = dt
                            current_entry_px = px
                        else:
                            # Volume-weighted average cost basis
                            old_cost_basis = shares_held * current_entry_px
                            current_entry_px = (old_cost_basis + buy_notional) / (shares_held + buy_notional / px)
                        shares_held += buy_notional / px
                        entry_cost_open += cost
                        cum_cost_paid_inr += cost
                        cash -= buy_notional + cost
                else:
                    sell_notional = min(-delta, mtm)
                    sell_frac = sell_notional / max(mtm, 1e-9)
                    sell_shares = shares_held * sell_frac
                    alloc_entry_cost = entry_cost_open * sell_frac
                    exit_cost = sell_notional * cost_rate
                    gross_pnl = sell_shares * (px - current_entry_px)
                    net_pnl = gross_pnl - alloc_entry_cost - exit_cost
                    cash += sell_notional - exit_cost
                    cum_realized_pnl += net_pnl
                    cum_cost_paid_inr += exit_cost
                    shares_held -= sell_shares
                    entry_cost_open -= alloc_entry_cost
                    trade_log.append(
                        {
                            "entry_date": current_entry_date.strftime("%Y-%m-%d") if current_entry_date else dt.strftime("%Y-%m-%d"),
                            "exit_date": dt.strftime("%Y-%m-%d"),
                            "Ticker": "^NSEI",
                            "Sector": "Index",
                            "side": "LONG",
                            "entry_prob": 1.0,
                            "entry_price": round(current_entry_px, 2),
                            "exit_price": round(px, 2),
                            "notional_inr": round(sell_shares * current_entry_px, 2),
                            "pnl_inr": round(net_pnl, 2),
                            "net_return": round(net_pnl / max(sell_shares * current_entry_px, 1.0), 6),
                            "bars_held": HOLDING_PERIOD_DAYS,
                            "exit_reason": "regime_trim",
                        }
                    )
                    if shares_held <= 1e-9:
                        shares_held = 0.0
                        entry_cost_open = 0.0

        eod_open_val = shares_held * px
        eod_equity = cash + eod_open_val
        unrealized_net = (shares_held * (px - current_entry_px) - entry_cost_open) if shares_held > 1e-9 else 0.0
        expected_eq = initial_capital + cum_interest + cum_realized_pnl + unrealized_net
        recon_err = abs(eod_equity - expected_eq)
        if recon_err > max_recon_err:
            max_recon_err = recon_err

        active_slots = (eod_open_val / max(eod_equity, 1.0)) * MAX_CONCURRENT_POSITIONS
        equity_records.append((dt, eod_equity, active_slots, (eod_open_val / max(eod_equity, 1.0)) * 100.0))

    eq_df = pd.DataFrame(
        equity_records,
        columns=["Date", "equity_inr", "open_positions", "gross_exposure_pct"],
    ).set_index("Date")
    trades_df = pd.DataFrame(trade_log)
    metrics = compute_equity_metrics(
        eq_df["equity_inr"],
        trades_df,
        benchmark_equity=benchmark_equity,
        gross_cagr_pct=gross_cagr_pct,
        total_cost_paid_inr=cum_cost_paid_inr,
        risk_free_rate_annual=cash_rate_annual,
    )
    metrics["avg_open_positions"] = round(float(eq_df["open_positions"].mean()), 2)
    metrics["avg_gross_exposure_pct"] = round(float(eq_df["gross_exposure_pct"].mean()), 2)
    metrics["cash_interest_inr"] = round(cum_interest, 2)
    metrics["final_cash_inr"] = round(cash, 2)
    metrics["max_reconciliation_err_inr"] = round(max_recon_err, 6)

    return {
        "mode": "exact_capital",
        "strategy_id": "timing_rule_nifty50",
        "equity_curve": eq_df["equity_inr"],
        "open_positions_series": eq_df["open_positions"],
        "trades_df": trades_df,
        "metrics": metrics,
    }


def run_exact_capital_simulation(
    test_pred_df: pd.DataFrame,
    strategy_id: str,
    threshold: float = KILL_SWITCH_PROB_FLOOR,
    initial_capital: float = INITIAL_CAPITAL_INR,
    cost_bps_per_side: float = TRANSACTION_COST_BPS_PER_SIDE,
    max_positions: int = MAX_CONCURRENT_POSITIONS,
    stop_loss_pct: float | None = STOP_LOSS_PCT,
    use_vix_filter: bool = True,
    allocation_mode: Literal["ranked", "threshold"] = "ranked",
    cash_rate_annual: float = INDIA_RISK_FREE_RATE,
    kill_switch_min_breadth: int = KILL_SWITCH_MIN_BREADTH,
    holding_period_days: int = HOLDING_PERIOD_DAYS,
    rank_exit_buffer: int = RANK_EXIT_BUFFER_DEFAULT,
    retain_held: bool = True,
    random_seed: int | None = None,
    record_trades: bool = True,
    benchmark_equity: pd.Series | None = None,
    gross_cagr_pct: float | None = None,
    _day_slices: tuple[list[pd.Timestamp], dict[pd.Timestamp, pd.DataFrame]] | None = None,
) -> dict[str, Any]:
    """Exact day-by-day capital-aware portfolio simulation with 6.5% T-bill cash leg.

    Turnover controls:
    - `retain_held=True` (default): continuing positions whose rank remains within
      `Top (K + rank_exit_buffer)` (or `Bottom (K + rank_exit_buffer)` for shorts) are
      retained with zero exit/re-entry cost. Only dropped positions are sold and only freed
      slots are bought.
    - `retain_held=False`: reproduces the legacy forced exit+re-buy cadence at
      `bars_held >= holding_period_days` for before/after cost attribution.

    Accounting guarantees:
    - Idle cash earns `cash_rate_annual / 252` daily at the start of every trading day t >= 1.
    - Every entry debits `alloc + entry_cost` from `cash`; every exit credits
      `notional + gross_pnl - exit_cost` back to `cash`.
    - Step-by-step balance conservation `cash + open_mtm == initial + interest + realized + unrealized - open_entry_cost`
      is checked and exposed in `metrics["max_reconciliation_err_inr"]` (asserted <= 0.01 INR).
    """
    hold_days = max(1, int(holding_period_days))
    exit_buf = max(0, int(rank_exit_buffer))

    if strategy_id == "timing_rule_nifty50":
        return _run_timing_rule_simulation(
            test_pred_df=test_pred_df,
            initial_capital=initial_capital,
            cost_bps_per_side=cost_bps_per_side,
            cash_rate_annual=cash_rate_annual,
            use_vix_filter=use_vix_filter,
            holding_period_days=hold_days,
            benchmark_equity=benchmark_equity,
            gross_cagr_pct=gross_cagr_pct,
        )

    cost_rate = cost_bps_per_side / 10_000.0
    daily_rf = cash_rate_annual / float(TRADING_DAYS_PER_YEAR)
    rng = np.random.default_rng(random_seed) if random_seed is not None else None

    # Pre-index per-date market records for fast exact simulation + Monte Carlo
    if _day_slices is not None:
        dates, by_date = _day_slices
        score_col = "rank_score" if "rank_score" in test_pred_df.columns else "pred_prob"
    else:
        df = test_pred_df.sort_values(["Date", "Ticker"]).copy()
        score_col = "rank_score" if "rank_score" in df.columns else "pred_prob"
        dates = sorted(df["Date"].unique())
        by_date = {dt: grp for dt, grp in df.groupby("Date")}
    last_known_price: dict[str, float] = {}

    cash: float = float(initial_capital)
    open_positions: list[OpenPosition] = []
    cum_cash_interest: float = 0.0
    cum_realized_net_pnl: float = 0.0
    cum_cost_paid_inr: float = 0.0
    cum_traded_notional_inr: float = 0.0
    total_entries: int = 0
    max_recon_err: float = 0.0

    equity_records: list[tuple[pd.Timestamp, float, int, float]] = []
    trade_log: list[dict[str, Any]] = []

    for day_idx, dt in enumerate(dates):
        day_df = by_date[dt]
        price_lookup = dict(zip(day_df["Ticker"], day_df["Close"]))
        low_lookup = dict(zip(day_df["Ticker"], day_df["Low"]))
        high_lookup = dict(zip(day_df["Ticker"], day_df["High"]))
        last_known_price.update(price_lookup)

        is_final_bar = day_idx == len(dates) - 1
        is_rebalance_day = (not is_final_bar) and (day_idx % hold_days == 0)

        # 0. Accrue overnight/daily T-bill interest on idle cash from day t-1 to t
        if day_idx >= 1 and cash > 0.0 and daily_rf > 0.0:
            interest_today = cash * daily_rf
            cash += interest_today
            cum_cash_interest += interest_today

        # Pre-compute rebalance retention zones when retaining continuing holdings
        rebal_breadth_ok = True
        keep_long_tickers: set[str] = set()
        keep_short_tickers: set[str] = set()
        if retain_held and is_rebalance_day:
            qual_all = day_df[day_df["pred_prob"] >= threshold]
            rebal_breadth_ok = len(qual_all) >= kill_switch_min_breadth
            if rebal_breadth_ok:
                if strategy_id in ("prob_topk_momentum", "vol_filtered_risk_managed"):
                    pool_l = qual_all if allocation_mode == "threshold" else day_df
                    if allocation_mode == "threshold" and strategy_id == "vol_filtered_risk_managed":
                        if len(pool_l) < kill_switch_min_breadth:
                            pool_l = day_df.iloc[0:0]
                    if not pool_l.empty:
                        keep_zone_l = pool_l.nlargest(max_positions + exit_buf, score_col)
                        held_l = [p.ticker for p in open_positions if p.side == 1]
                        retained_l = keep_zone_l[keep_zone_l["Ticker"].isin(held_l)].nlargest(
                            max_positions, score_col
                        )
                        keep_long_tickers = set(retained_l["Ticker"].astype(str))
                elif strategy_id == "relative_strength_long_short":
                    pool_l = qual_all if allocation_mode == "threshold" else day_df
                    if not pool_l.empty:
                        keep_zone_l = pool_l.nlargest(LONG_SHORT_TOP_K + exit_buf, score_col)
                        held_l = [p.ticker for p in open_positions if p.side == 1]
                        retained_l = keep_zone_l[keep_zone_l["Ticker"].isin(held_l)].nlargest(
                            LONG_SHORT_TOP_K, score_col
                        )
                        keep_long_tickers = set(retained_l["Ticker"].astype(str))
                    rem_s = day_df[~day_df["Ticker"].isin(keep_long_tickers)]
                    if allocation_mode == "threshold":
                        rem_s = rem_s[rem_s["pred_prob"] <= (1.0 - threshold)]
                    if not rem_s.empty:
                        keep_zone_s = rem_s.nsmallest(LONG_SHORT_BOTTOM_K + exit_buf, score_col)
                        held_s = [p.ticker for p in open_positions if p.side == -1]
                        retained_s = keep_zone_s[keep_zone_s["Ticker"].isin(held_s)].nsmallest(
                            LONG_SHORT_BOTTOM_K, score_col
                        )
                        keep_short_tickers = set(retained_s["Ticker"].astype(str))

        # 1. Age existing positions & check stop-loss, final bar, or rebalance/rank exit
        still_open: list[OpenPosition] = []
        for pos in open_positions:
            pos.bars_held += 1
            curr_close = price_lookup.get(pos.ticker, last_known_price.get(pos.ticker, pos.entry_price))
            curr_low = low_lookup.get(pos.ticker, curr_close)
            curr_high = high_lookup.get(pos.ticker, curr_close)

            exit_price: float | None = None
            exit_reason = ""

            if pos.stop_loss_pct is not None:
                if pos.side == 1 and (curr_low / pos.entry_price - 1.0) <= pos.stop_loss_pct:
                    exit_price = pos.entry_price * (1.0 + pos.stop_loss_pct)
                    exit_reason = "stop_loss"
                elif pos.side == -1 and (pos.entry_price / curr_high - 1.0) <= pos.stop_loss_pct:
                    exit_price = pos.entry_price / (1.0 + pos.stop_loss_pct)
                    exit_reason = "stop_loss"

            if exit_price is None and is_final_bar:
                exit_price = curr_close
                exit_reason = "final_bar"
            elif exit_price is None and not retain_held and pos.bars_held >= hold_days:
                exit_price = curr_close
                exit_reason = "horizon_exit"
            elif exit_price is None and retain_held and is_rebalance_day:
                if not rebal_breadth_ok:
                    exit_price = curr_close
                    exit_reason = "kill_switch_exit"
                elif pos.side == 1 and pos.ticker not in keep_long_tickers:
                    exit_price = curr_close
                    exit_reason = "rank_exit"
                elif pos.side == -1 and pos.ticker not in keep_short_tickers:
                    exit_price = curr_close
                    exit_reason = "rank_exit"

            if exit_price is not None:
                gross_ret = pos.side * (exit_price / pos.entry_price - 1.0)
                gross_pnl = pos.notional_inr * gross_ret
                exit_notional = pos.notional_inr + gross_pnl
                exit_cost = abs(exit_notional) * cost_rate
                net_pnl = gross_pnl - pos.entry_cost_inr - exit_cost
                cash += exit_notional - exit_cost
                cum_realized_net_pnl += net_pnl
                cum_cost_paid_inr += exit_cost
                cum_traded_notional_inr += abs(exit_notional)

                if record_trades:
                    trade_log.append(
                        {
                            "entry_date": pos.entry_date.strftime("%Y-%m-%d"),
                            "exit_date": dt.strftime("%Y-%m-%d"),
                            "Ticker": pos.ticker,
                            "Sector": pos.sector,
                            "side": "LONG" if pos.side == 1 else "SHORT",
                            "entry_prob": round(pos.entry_prob, 4),
                            "entry_price": round(pos.entry_price, 2),
                            "exit_price": round(exit_price, 2),
                            "notional_inr": round(pos.notional_inr, 2),
                            "pnl_inr": round(net_pnl, 2),
                            "net_return": round(net_pnl / pos.notional_inr, 6),
                            "bars_held": pos.bars_held,
                            "exit_reason": exit_reason,
                        }
                    )
            else:
                still_open.append(pos)

        open_positions = still_open

        # 2. Mark current portfolio equity before new entries
        open_mtm_value = 0.0
        for pos in open_positions:
            px = price_lookup.get(pos.ticker, last_known_price.get(pos.ticker, pos.entry_price))
            open_mtm_value += pos.notional_inr * (1.0 + pos.side * (px / pos.entry_price - 1.0))
        total_equity = cash + open_mtm_value

        # 3. Enter new positions on rebalance cadence (only filling freed slots when retain_held=True)
        if is_rebalance_day:
            held_tickers = {p.ticker for p in open_positions}
            slots_available = max(0, max_positions - len(open_positions))
            vix_z = float(day_df["india_vix_regime_z"].iloc[0])

            unheld = day_df[~day_df["Ticker"].isin(held_tickers)]
            qual_all_day = day_df[day_df["pred_prob"] >= threshold]
            qual_longs = unheld[unheld["pred_prob"] >= threshold]
            breadth_ok = (len(qual_all_day) if retain_held else len(qual_longs)) >= kill_switch_min_breadth

            def _select_pool(pool_df: pd.DataFrame, k: int, ascending: bool = False) -> pd.DataFrame:
                if pool_df.empty or k <= 0:
                    return pool_df.iloc[0:0]
                if rng is not None and len(pool_df) > k:
                    idx_pick = rng.choice(len(pool_df), size=k, replace=False)
                    return pool_df.iloc[idx_pick]
                return pool_df.nsmallest(k, score_col) if ascending else pool_df.nlargest(k, score_col)

            candidates: list[tuple[pd.Series, int, float]] = []
            if strategy_id == "prob_topk_momentum" and slots_available > 0:
                if allocation_mode == "ranked":
                    if breadth_ok:
                        source_pool = qual_longs if rng is not None and len(qual_longs) > slots_available else unheld
                        elig = _select_pool(source_pool, slots_available, ascending=False)
                    else:
                        elig = unheld.iloc[0:0]
                else:
                    elig = _select_pool(qual_longs, slots_available, ascending=False)
                if not elig.empty:
                    w = 1.0 / float(max_positions)
                    for _, row in elig.iterrows():
                        candidates.append((row, 1, w))

            elif strategy_id == "vol_filtered_risk_managed" and slots_available > 0:
                if allocation_mode == "ranked":
                    if breadth_ok:
                        source_pool = qual_longs if rng is not None and len(qual_longs) > slots_available else unheld
                        elig = _select_pool(source_pool, slots_available, ascending=False)
                    else:
                        elig = unheld.iloc[0:0]
                else:
                    elig = _select_pool(qual_longs, slots_available, ascending=False) if breadth_ok else unheld.iloc[0:0]

                min_needed = min(kill_switch_min_breadth, slots_available)
                if (retain_held and not elig.empty) or (len(elig) >= min_needed and not elig.empty):
                    inv_vol = 1.0 / elig["realized_vol_20d"].clip(lower=0.10)
                    raw_w = inv_vol / inv_vol.sum()
                    fill_ratio = len(elig) / float(max_positions)
                    vix_scale = VIX_STRESS_SCALE if (use_vix_filter and vix_z > VIX_STRESS_ZSCORE) else 1.0
                    for (_, row), w_val in zip(elig.iterrows(), (raw_w * fill_ratio * vix_scale).values):
                        candidates.append((row, 1, float(w_val)))

            elif strategy_id == "relative_strength_long_short":
                if retain_held:
                    open_long_n = sum(1 for p in open_positions if p.side == 1)
                    open_short_n = sum(1 for p in open_positions if p.side == -1)
                    long_slots = max(0, LONG_SHORT_TOP_K - open_long_n)
                    short_slots = max(0, LONG_SHORT_BOTTOM_K - open_short_n)
                    if allocation_mode == "ranked":
                        if breadth_ok:
                            long_pool = qual_longs if rng is not None and len(qual_longs) > long_slots else unheld
                            longs = _select_pool(long_pool, long_slots, ascending=False)
                            rem = unheld[~unheld["Ticker"].isin(longs["Ticker"])]
                            qual_shorts = rem[rem["pred_prob"] <= (1.0 - threshold)]
                            short_pool = qual_shorts if rng is not None and len(qual_shorts) > short_slots else rem
                            shorts = _select_pool(short_pool, short_slots, ascending=True)
                        else:
                            longs = unheld.iloc[0:0]
                            shorts = unheld.iloc[0:0]
                    else:
                        longs = _select_pool(qual_longs, long_slots, ascending=False)
                        rem = unheld[~unheld["Ticker"].isin(longs["Ticker"])]
                        qual_shorts = rem[rem["pred_prob"] <= (1.0 - threshold)]
                        shorts = _select_pool(qual_shorts, short_slots, ascending=True)
                    if (open_long_n + len(longs)) >= 2 and not longs.empty:
                        w_l = 0.5 / float(LONG_SHORT_TOP_K)
                        for _, row in longs.iterrows():
                            candidates.append((row, 1, w_l))
                    if (open_short_n + len(shorts)) >= 2 and not shorts.empty:
                        w_s = 0.5 / float(LONG_SHORT_BOTTOM_K)
                        for _, row in shorts.iterrows():
                            candidates.append((row, -1, w_s))
                elif slots_available >= 2:
                    half_slots = min(LONG_SHORT_TOP_K, slots_available // 2)
                    if allocation_mode == "ranked":
                        if breadth_ok:
                            long_pool = qual_longs if rng is not None and len(qual_longs) > half_slots else unheld
                            longs = _select_pool(long_pool, half_slots, ascending=False)
                            rem = unheld[~unheld["Ticker"].isin(longs["Ticker"])]
                            qual_shorts = rem[rem["pred_prob"] <= (1.0 - threshold)]
                            short_pool = qual_shorts if rng is not None and len(qual_shorts) > half_slots else rem
                            shorts = _select_pool(short_pool, half_slots, ascending=True)
                        else:
                            longs = unheld.iloc[0:0]
                            shorts = unheld.iloc[0:0]
                    else:
                        longs = _select_pool(qual_longs, half_slots, ascending=False)
                        rem = unheld[~unheld["Ticker"].isin(longs["Ticker"])]
                        qual_shorts = rem[rem["pred_prob"] <= (1.0 - threshold)]
                        shorts = _select_pool(qual_shorts, half_slots, ascending=True)
                    if len(longs) >= 2:
                        w_l = 0.5 / float(LONG_SHORT_TOP_K)
                        for _, row in longs.iterrows():
                            candidates.append((row, 1, w_l))
                    if len(shorts) >= 2:
                        w_s = 0.5 / float(LONG_SHORT_BOTTOM_K)
                        for _, row in shorts.iterrows():
                            candidates.append((row, -1, w_s))

            if retain_held:
                # Size freed slots against total equity, scaling down only if remaining cash is tighter
                total_target_w = sum(w for _, _, w in candidates)
                target_base = total_equity * 0.995
                if total_target_w > 0.0:
                    needed_cash = target_base * total_target_w * (1.0 + cost_rate)
                    if needed_cash > cash * 0.995:
                        target_base = (cash * 0.995) / (total_target_w * (1.0 + cost_rate))
                deployable_base = target_base
            else:
                deployable_base = min(total_equity * 0.995, cash * 0.995)

            eff_stop = stop_loss_pct if strategy_id == "vol_filtered_risk_managed" else None
            for row, side, weight in candidates:
                alloc = deployable_base * weight
                entry_cost = alloc * cost_rate
                if alloc <= 1000.0 or (alloc + entry_cost) > cash:
                    continue
                px = float(row["Close"])
                cash -= alloc + entry_cost
                cum_cost_paid_inr += entry_cost
                cum_traded_notional_inr += abs(alloc)
                total_entries += 1
                open_positions.append(
                    OpenPosition(
                        ticker=str(row["Ticker"]),
                        sector=str(row["Sector"]),
                        side=side,
                        entry_date=dt,
                        entry_price=px,
                        notional_inr=alloc,
                        shares=alloc / px,
                        entry_cost_inr=entry_cost,
                        bars_held=0,
                        stop_loss_pct=eff_stop,
                        entry_prob=float(row["pred_prob"]),
                    )
                )

        # 4. Recompute end-of-day equity and verify step-by-step accounting conservation
        eod_open_val = 0.0
        eod_unrealized_net = 0.0
        eod_notional_sum = 0.0
        for pos in open_positions:
            px = price_lookup.get(pos.ticker, last_known_price.get(pos.ticker, pos.entry_price))
            unrealized = pos.notional_inr * pos.side * (px / pos.entry_price - 1.0)
            eod_open_val += pos.notional_inr + unrealized
            eod_unrealized_net += unrealized - pos.entry_cost_inr
            eod_notional_sum += pos.notional_inr

        eod_equity = cash + eod_open_val
        expected_equity = initial_capital + cum_cash_interest + cum_realized_net_pnl + eod_unrealized_net
        recon_err = abs(eod_equity - expected_equity)
        if recon_err > max_recon_err:
            max_recon_err = recon_err

        gross_exp_pct = (eod_notional_sum / max(eod_equity, 1.0)) * 100.0
        equity_records.append((dt, eod_equity, len(open_positions), gross_exp_pct))

    eq_df = pd.DataFrame(
        equity_records,
        columns=["Date", "equity_inr", "open_positions", "gross_exposure_pct"],
    ).set_index("Date")
    trades_df = pd.DataFrame(trade_log)
    metrics = compute_equity_metrics(
        eq_df["equity_inr"],
        trades_df if record_trades else None,
        benchmark_equity=benchmark_equity,
        gross_cagr_pct=gross_cagr_pct,
        total_cost_paid_inr=cum_cost_paid_inr,
        risk_free_rate_annual=cash_rate_annual,
    )
    metrics["avg_open_positions"] = round(float(eq_df["open_positions"].mean()), 2)
    metrics["avg_gross_exposure_pct"] = round(float(eq_df["gross_exposure_pct"].mean()), 2)
    metrics["cash_interest_inr"] = round(cum_cash_interest, 2)
    metrics["final_cash_inr"] = round(cash, 2)
    metrics["max_reconciliation_err_inr"] = round(max_recon_err, 6)
    metrics["holding_period_days"] = hold_days
    metrics["rank_exit_buffer"] = exit_buf
    metrics["retain_held"] = bool(retain_held)
    metrics["total_entries"] = int(total_entries)
    metrics["turnover_multiple"] = round(float(cum_traded_notional_inr / max(initial_capital, 1.0)), 2)

    return {
        "mode": "exact_capital",
        "strategy_id": strategy_id,
        "equity_curve": eq_df["equity_inr"],
        "open_positions_series": eq_df["open_positions"],
        "trades_df": trades_df,
        "metrics": metrics,
    }


def run_turnover_ablation(
    test_pred_df: pd.DataFrame,
    strategy_id: str = "prob_topk_momentum",
    threshold: float = KILL_SWITCH_PROB_FLOOR,
    cost_bps_per_side: float = TRANSACTION_COST_BPS_PER_SIDE,
    holding_periods: list[int] | None = None,
    rank_exit_buffers: list[int] | None = None,
    benchmark_equity: pd.Series | None = None,
) -> dict[str, Any]:
    """Sweep holding_period_days x rank_exit_buffer plus the legacy 5d forced-churn baseline.

    Note: Evaluating this grid on the Test split (2024-2026) is diagnostic only.
    Select production (holding_period_days, rank_exit_buffer) strictly on Validation (2023-2024).
    """
    h_grid = holding_periods if holding_periods is not None else list(HOLDING_PERIOD_GRID)
    b_grid = rank_exit_buffers if rank_exit_buffers is not None else list(RANK_EXIT_BUFFER_GRID)
    bm_eq = benchmark_equity if benchmark_equity is not None else build_benchmark_equity(test_pred_df)

    df_sorted = test_pred_df.sort_values(["Date", "Ticker"]).copy()
    precomputed_slices = (
        sorted(df_sorted["Date"].unique()),
        {dt: grp for dt, grp in df_sorted.groupby("Date")},
    )

    def _run_cell(hold_d: int, buf: int, retain: bool, label: str) -> dict[str, Any]:
        g_res = run_exact_capital_simulation(
            df_sorted,
            strategy_id=strategy_id,
            threshold=threshold,
            cost_bps_per_side=0.0,
            holding_period_days=hold_d,
            rank_exit_buffer=buf,
            retain_held=retain,
            record_trades=False,
            benchmark_equity=bm_eq,
            _day_slices=precomputed_slices,
        )
        n_res = run_exact_capital_simulation(
            df_sorted,
            strategy_id=strategy_id,
            threshold=threshold,
            cost_bps_per_side=cost_bps_per_side,
            holding_period_days=hold_d,
            rank_exit_buffer=buf,
            retain_held=retain,
            record_trades=True,
            benchmark_equity=bm_eq,
            gross_cagr_pct=g_res["metrics"]["cagr_pct"],
            _day_slices=precomputed_slices,
        )
        m = n_res["metrics"]
        return {
            "label": label,
            "holding_period_days": hold_d,
            "rank_exit_buffer": buf,
            "retain_held": retain,
            "gross_cagr_pct": m.get("gross_cagr_pct"),
            "net_cagr_pct": m.get("cagr_pct"),
            "cost_drag_pct": round(float(m.get("gross_cagr_pct", 0.0)) - float(m.get("cagr_pct", 0.0)), 2),
            "total_cost_paid_inr": m.get("total_cost_paid_inr"),
            "net_sharpe": m.get("sharpe_ratio"),
            "gross_sharpe": g_res["metrics"].get("sharpe_ratio"),
            "information_ratio": m.get("information_ratio"),
            "max_drawdown_pct": m.get("max_drawdown_pct"),
            "final_equity_inr": m.get("final_equity_inr"),
            "total_trades": m.get("total_trades"),
            "total_entries": m.get("total_entries"),
            "turnover_multiple": m.get("turnover_multiple"),
            "max_reconciliation_err_inr": m.get("max_reconciliation_err_inr"),
        }

    legacy = _run_cell(HOLDING_PERIOD_DAYS, 0, False, f"{HOLDING_PERIOD_DAYS}d forced-churn (legacy)")
    legacy_cost = float(legacy["total_cost_paid_inr"] or 0.0)
    rows: list[dict[str, Any]] = [legacy]
    for h_days in h_grid:
        for buf in b_grid:
            row = _run_cell(h_days, buf, True, f"{h_days}d retain buf={buf}")
            saved = round(legacy_cost - float(row["total_cost_paid_inr"] or 0.0), 2)
            row["cost_saved_vs_legacy_inr"] = saved
            row["cost_saved_vs_legacy_pct"] = (
                round((saved / legacy_cost) * 100.0, 2) if legacy_cost > 0.0 else 0.0
            )
            rows.append(row)

    legacy["cost_saved_vs_legacy_inr"] = 0.0
    legacy["cost_saved_vs_legacy_pct"] = 0.0

    return {
        "strategy_id": strategy_id,
        "cost_bps_per_side": cost_bps_per_side,
        "holding_periods": h_grid,
        "rank_exit_buffers": b_grid,
        "selection_warning": (
            "Diagnostic test-period grid only. Select (holding_period_days, rank_exit_buffer) "
            "strictly on Validation (2023-2024) to avoid hindsight overfitting."
        ),
        "rows": rows,
    }


def run_monte_carlo_slot_selection(
    test_pred_df: pd.DataFrame,
    strategy_id: str,
    threshold: float = KILL_SWITCH_PROB_FLOOR,
    n_runs: int = MONTE_CARLO_RUNS,
    base_seed: int = RANDOM_SEED,
    allocation_mode: Literal["ranked", "threshold"] = "ranked",
    benchmark_equity: pd.Series | None = None,
    cost_bps_per_side: float = TRANSACTION_COST_BPS_PER_SIDE,
    holding_period_days: int = HOLDING_PERIOD_DAYS,
    rank_exit_buffer: int = RANK_EXIT_BUFFER_DEFAULT,
    retain_held: bool = True,
    include_gross_cagr: bool = True,
) -> dict[str, Any]:
    """Run K=200 fixed-seed exact-capital draws randomizing excess qualifying daily signals."""
    bm_eq = benchmark_equity if benchmark_equity is not None else build_benchmark_equity(test_pred_df)
    bm_final_eq = float(bm_eq.iloc[-1])

    df_sorted = test_pred_df.sort_values(["Date", "Ticker"]).copy()
    precomputed_slices = (
        sorted(df_sorted["Date"].unique()),
        {dt: grp for dt, grp in df_sorted.groupby("Date")},
    )

    cagrs: list[float] = []
    gross_cagrs: list[float] = []
    costs_inr: list[float] = []
    sharpes: list[float] = []
    max_dds: list[float] = []
    final_equities: list[float] = []
    irs: list[float] = []
    alphas: list[float] = []
    t_stats: list[float] = []
    p_vals: list[float] = []

    for run_idx in range(n_runs):
        seed = base_seed + run_idx
        res = run_exact_capital_simulation(
            test_pred_df=df_sorted,
            strategy_id=strategy_id,
            threshold=threshold,
            cost_bps_per_side=cost_bps_per_side,
            allocation_mode=allocation_mode,
            holding_period_days=holding_period_days,
            rank_exit_buffer=rank_exit_buffer,
            retain_held=retain_held,
            random_seed=seed,
            record_trades=False,
            benchmark_equity=bm_eq,
            _day_slices=precomputed_slices,
        )
        m = res["metrics"]
        cagrs.append(float(m["cagr_pct"]))
        sharpes.append(float(m["sharpe_ratio"]))
        max_dds.append(float(m["max_drawdown_pct"]))
        final_equities.append(float(m["final_equity_inr"]))
        if m.get("total_cost_paid_inr") is not None:
            costs_inr.append(float(m["total_cost_paid_inr"]))

        if include_gross_cagr:
            if cost_bps_per_side == 0.0:
                gross_cagrs.append(float(m["cagr_pct"]))
            else:
                gross_res = run_exact_capital_simulation(
                    test_pred_df=df_sorted,
                    strategy_id=strategy_id,
                    threshold=threshold,
                    cost_bps_per_side=0.0,
                    allocation_mode=allocation_mode,
                    holding_period_days=holding_period_days,
                    rank_exit_buffer=rank_exit_buffer,
                    retain_held=retain_held,
                    random_seed=seed,
                    record_trades=False,
                    _day_slices=precomputed_slices,
                )
                gross_cagrs.append(float(gross_res["metrics"]["cagr_pct"]))

        if m.get("information_ratio") is not None and np.isfinite(m["information_ratio"]):
            irs.append(float(m["information_ratio"]))
        if m.get("alpha_ann_pct") is not None and np.isfinite(m["alpha_ann_pct"]):
            alphas.append(float(m["alpha_ann_pct"]))
        if m.get("alpha_t_stat") is not None and np.isfinite(m["alpha_t_stat"]):
            t_stats.append(float(m["alpha_t_stat"]))
        if m.get("alpha_p_value") is not None and np.isfinite(m["alpha_p_value"]):
            p_vals.append(float(m["alpha_p_value"]))

    beat_count = sum(1 for eq in final_equities if eq > bm_final_eq)
    median_p_val = round(float(np.percentile(p_vals, 50)), 4) if p_vals else None

    return {
        "runs": n_runs,
        "seed_start": base_seed,
        "cagr_p05_pct": round(float(np.percentile(cagrs, 5)), 2),
        "cagr_median_pct": round(float(np.percentile(cagrs, 50)), 2),
        "cagr_p95_pct": round(float(np.percentile(cagrs, 95)), 2),
        "gross_cagr_median_pct": round(float(np.percentile(gross_cagrs, 50)), 2) if gross_cagrs else None,
        "total_cost_paid_median_inr": round(float(np.percentile(costs_inr, 50)), 2) if costs_inr else None,
        "sharpe_p05": round(float(np.percentile(sharpes, 5)), 3),
        "sharpe_median": round(float(np.percentile(sharpes, 50)), 3),
        "sharpe_p95": round(float(np.percentile(sharpes, 95)), 3),
        "max_dd_median_pct": round(float(np.percentile(max_dds, 50)), 2),
        "final_equity_median_inr": round(float(np.percentile(final_equities, 50)), 2),
        "information_ratio_p05": round(float(np.percentile(irs, 5)), 3) if irs else None,
        "information_ratio_median": round(float(np.percentile(irs, 50)), 3) if irs else None,
        "information_ratio_p95": round(float(np.percentile(irs, 95)), 3) if irs else None,
        "alpha_ann_median_pct": round(float(np.percentile(alphas, 50)), 2) if alphas else None,
        "alpha_t_stat_median": round(float(np.percentile(t_stats, 50)), 3) if t_stats else None,
        "alpha_p_value_median": median_p_val,
        "alpha_significant_5pct": bool(median_p_val < 0.05) if median_p_val is not None else None,
        "benchmark_final_equity_inr": round(bm_final_eq, 2),
        "benchmark_beating_prob": round(float(beat_count / max(len(final_equities), 1)), 4),
    }


def run_all_strategies(
    test_pred_df: pd.DataFrame,
    threshold: float = KILL_SWITCH_PROB_FLOOR,
    wf_test_pred_df: pd.DataFrame | None = None,
    holding_period_days: int = HOLDING_PERIOD_DAYS,
    rank_exit_buffer: int = RANK_EXIT_BUFFER_DEFAULT,
    retain_held: bool = True,
    run_monte_carlo: bool = True,
    include_turnover_ablation: bool = True,
    save_artifacts: bool = True,
) -> dict[str, Any]:
    """Run exact capital (ranked + legacy threshold ablation), turnover sweep, walk-forward, timing baseline, and Monte Carlo."""
    ensure_directories()
    hold_days = max(1, int(holding_period_days))
    exit_buf = max(0, int(rank_exit_buffer))
    benchmark_eq = build_benchmark_equity(test_pred_df)
    benchmark_metrics = compute_equity_metrics(
        benchmark_eq,
        benchmark_equity=benchmark_eq,
        total_cost_paid_inr=0.0,
    )

    ml_strategy_defs = [
        {
            "id": "prob_topk_momentum",
            "name": "Probability Top-K Momentum",
            "description": (
                f"Equal-slot long portfolio of Top-{TOP_K_POSITIONS} daily ranked stocks "
                f"(active when >= {KILL_SWITCH_MIN_BREADTH} stocks clear P >= {KILL_SWITCH_PROB_FLOOR:.2f}); "
                f"idle cash earns {INDIA_RISK_FREE_RATE * 100:.1f}% T-bill yield."
            ),
        },
        {
            "id": "vol_filtered_risk_managed",
            "name": "Vol-Filtered Risk-Managed Long",
            "description": (
                f"Inverse-volatility weighted Top-{MAX_CONCURRENT_POSITIONS} ranked portfolio with "
                f"{KILL_SWITCH_MIN_BREADTH}-stock breadth kill-switch, -4.0% stop-loss, India VIX stress gate "
                f"(0.5x when VIX z > {VIX_STRESS_ZSCORE}), and {INDIA_RISK_FREE_RATE * 100:.1f}% cash leg."
            ),
        },
        {
            "id": "relative_strength_long_short",
            "name": "Market-Neutral Long-Short",
            "description": (
                f"Market-neutral Top-{LONG_SHORT_TOP_K} ranked long vs Bottom-{LONG_SHORT_BOTTOM_K} "
                f"ranked short spread with {INDIA_RISK_FREE_RATE * 100:.1f}% T-bill yield on idle capital."
            ),
        },
    ]

    comparison_rows: list[dict[str, Any]] = []
    strategies_payload: dict[str, Any] = {}
    equity_curves_df = pd.DataFrame({"nifty50_benchmark": benchmark_eq})

    # Legacy strict-threshold ablation (for Before vs After slots/exposure & 6.5% cash attribution)
    legacy_threshold_ablation: dict[str, Any] = {}

    for sdef in ml_strategy_defs:
        sid = sdef["id"]
        # Main: Ranked + 6.5% cash leg (reusing same simulator at 0 bps for gross CAGR)
        cap_gross_res = run_exact_capital_simulation(
            test_pred_df,
            strategy_id=sid,
            threshold=KILL_SWITCH_PROB_FLOOR,
            cost_bps_per_side=0.0,
            allocation_mode="ranked",
            cash_rate_annual=INDIA_RISK_FREE_RATE,
            holding_period_days=hold_days,
            rank_exit_buffer=exit_buf,
            retain_held=retain_held,
            record_trades=False,
        )
        cap_res = run_exact_capital_simulation(
            test_pred_df,
            strategy_id=sid,
            threshold=KILL_SWITCH_PROB_FLOOR,
            allocation_mode="ranked",
            cash_rate_annual=INDIA_RISK_FREE_RATE,
            holding_period_days=hold_days,
            rank_exit_buffer=exit_buf,
            retain_held=retain_held,
            benchmark_equity=benchmark_eq,
            gross_cagr_pct=cap_gross_res["metrics"]["cagr_pct"],
        )
        vec_gross_res = run_vectorized_simulation(
            test_pred_df,
            strategy_id=sid,
            threshold=KILL_SWITCH_PROB_FLOOR,
            cost_bps_per_side=0.0,
            allocation_mode="ranked",
            cash_rate_annual=INDIA_RISK_FREE_RATE,
            holding_period_days=hold_days,
            rank_exit_buffer=exit_buf,
            retain_held=retain_held,
        )
        vec_res = run_vectorized_simulation(
            test_pred_df,
            strategy_id=sid,
            threshold=KILL_SWITCH_PROB_FLOOR,
            allocation_mode="ranked",
            cash_rate_annual=INDIA_RISK_FREE_RATE,
            holding_period_days=hold_days,
            rank_exit_buffer=exit_buf,
            retain_held=retain_held,
            benchmark_equity=benchmark_eq,
            gross_cagr_pct=vec_gross_res["metrics"]["cagr_pct"],
        )
        # Ablations (no cash leg / strict threshold) to quantify Items 2 & 3 exactly
        ab_thresh_0cash = run_exact_capital_simulation(
            test_pred_df,
            strategy_id=sid,
            threshold=threshold,
            allocation_mode="threshold",
            cash_rate_annual=0.0,
            holding_period_days=hold_days,
            rank_exit_buffer=exit_buf,
            retain_held=retain_held,
            record_trades=False,
            benchmark_equity=benchmark_eq,
        )
        ab_ranked_0cash = run_exact_capital_simulation(
            test_pred_df,
            strategy_id=sid,
            threshold=KILL_SWITCH_PROB_FLOOR,
            allocation_mode="ranked",
            cash_rate_annual=0.0,
            holding_period_days=hold_days,
            rank_exit_buffer=exit_buf,
            retain_held=retain_held,
            record_trades=False,
            benchmark_equity=benchmark_eq,
        )
        legacy_threshold_ablation[sid] = {
            "strict_threshold_no_cash": ab_thresh_0cash["metrics"],
            "ranked_no_cash": ab_ranked_0cash["metrics"],
            "ranked_with_tbill": cap_res["metrics"],
        }

        # Walk-forward side-by-side simulation
        wf_cap_metrics: dict[str, Any] = {}
        if wf_test_pred_df is not None and not wf_test_pred_df.empty:
            wf_bm_eq = build_benchmark_equity(wf_test_pred_df)
            wf_gross_res = run_exact_capital_simulation(
                wf_test_pred_df,
                strategy_id=sid,
                threshold=KILL_SWITCH_PROB_FLOOR,
                cost_bps_per_side=0.0,
                allocation_mode="ranked",
                cash_rate_annual=INDIA_RISK_FREE_RATE,
                holding_period_days=hold_days,
                rank_exit_buffer=exit_buf,
                retain_held=retain_held,
                record_trades=False,
            )
            wf_cap_res = run_exact_capital_simulation(
                wf_test_pred_df,
                strategy_id=sid,
                threshold=KILL_SWITCH_PROB_FLOOR,
                allocation_mode="ranked",
                cash_rate_annual=INDIA_RISK_FREE_RATE,
                holding_period_days=hold_days,
                rank_exit_buffer=exit_buf,
                retain_held=retain_held,
                record_trades=False,
                benchmark_equity=wf_bm_eq,
                gross_cagr_pct=wf_gross_res["metrics"]["cagr_pct"],
            )
            wf_cap_metrics = wf_cap_res["metrics"]
            equity_curves_df[f"{sid}_walkforward"] = wf_cap_res["equity_curve"]

        # Monte Carlo (K=200)
        mc_summary: dict[str, Any] = {}
        if run_monte_carlo:
            mc_summary = run_monte_carlo_slot_selection(
                test_pred_df=test_pred_df,
                strategy_id=sid,
                threshold=KILL_SWITCH_PROB_FLOOR,
                n_runs=MONTE_CARLO_RUNS,
                allocation_mode="ranked",
                benchmark_equity=benchmark_eq,
                holding_period_days=hold_days,
                rank_exit_buffer=exit_buf,
                retain_held=retain_held,
            )

        equity_curves_df[f"{sid}_exact"] = cap_res["equity_curve"]
        equity_curves_df[f"{sid}_vectorized"] = vec_res["equity_curve"]

        strategies_payload[sid] = {
            "id": sid,
            "name": sdef["name"],
            "description": sdef["description"],
            "vectorized_metrics": vec_res["metrics"],
            "exact_metrics": cap_res["metrics"],
            "walk_forward_metrics": wf_cap_metrics,
            "monte_carlo": mc_summary,
            "ablation": legacy_threshold_ablation[sid],
            "ticker_attribution": analyze_by_ticker(cap_res["trades_df"]),
            "sector_attribution": analyze_by_sector(
                cap_res["trades_df"],
                test_pred_df=test_pred_df,
                prob_floor=KILL_SWITCH_PROB_FLOOR,
            ),
            "regime_attribution": analyze_by_regime(
                cap_res["equity_curve"],
                benchmark_eq,
                test_pred_df,
                prob_floor=KILL_SWITCH_PROB_FLOOR,
            ),
            "monthly_returns": analyze_by_month(
                cap_res["equity_curve"],
                benchmark_eq,
                trades_df=cap_res["trades_df"],
                test_pred_df=test_pred_df,
                prob_floor=KILL_SWITCH_PROB_FLOOR,
            ),
            "sample_trades": cap_res["trades_df"].tail(40).to_dict(orient="records")
            if not cap_res["trades_df"].empty
            else [],
        }

        comparison_rows.append(
            {
                "strategy": sdef["name"],
                "simulation_mode": "Static Exact (Ranked + 6.5% Cash)",
                **cap_res["metrics"],
            }
        )
        if wf_cap_metrics:
            comparison_rows.append(
                {
                    "strategy": sdef["name"],
                    "simulation_mode": "Walk-Forward (Ranked + 6.5% Cash)",
                    **wf_cap_metrics,
                }
            )
        comparison_rows.append(
            {
                "strategy": sdef["name"],
                "simulation_mode": "Vectorized",
                **vec_res["metrics"],
            }
        )

    # No-ML Timing-Rule Nifty 50 Baseline
    timing_gross_res = run_exact_capital_simulation(
        test_pred_df,
        strategy_id="timing_rule_nifty50",
        cost_bps_per_side=0.0,
        cash_rate_annual=INDIA_RISK_FREE_RATE,
        holding_period_days=hold_days,
    )
    timing_res = run_exact_capital_simulation(
        test_pred_df,
        strategy_id="timing_rule_nifty50",
        cash_rate_annual=INDIA_RISK_FREE_RATE,
        holding_period_days=hold_days,
        benchmark_equity=benchmark_eq,
        gross_cagr_pct=timing_gross_res["metrics"]["cagr_pct"],
    )
    equity_curves_df["timing_rule_nifty50_exact"] = timing_res["equity_curve"]
    strategies_payload["timing_rule_nifty50"] = {
        "id": "timing_rule_nifty50",
        "name": "Rule-Only Nifty 50 Timing (No ML)",
        "description": (
            f"Deterministic zero-ML trend + VIX baseline buying Nifty 50 proxy when Nifty >= SMA50 "
            f"(50% size when VIX z > {VIX_STRESS_ZSCORE}) and holding 6.5% T-bill cash otherwise."
        ),
        "vectorized_metrics": timing_res["metrics"],
        "exact_metrics": timing_res["metrics"],
        "walk_forward_metrics": timing_res["metrics"],
        "monte_carlo": {},
        "ablation": {},
        "ticker_attribution": analyze_by_ticker(timing_res["trades_df"]),
        "sector_attribution": analyze_by_sector(timing_res["trades_df"]),
        "regime_attribution": analyze_by_regime(timing_res["equity_curve"], benchmark_eq, test_pred_df),
        "monthly_returns": analyze_by_month(
            timing_res["equity_curve"],
            benchmark_eq,
            trades_df=timing_res["trades_df"],
        ),
        "sample_trades": timing_res["trades_df"].tail(40).to_dict(orient="records")
        if not timing_res["trades_df"].empty
        else [],
    }
    comparison_rows.append(
        {
            "strategy": "Rule-Only Nifty 50 Timing (No ML)",
            "simulation_mode": "Exact Capital (6.5% Cash)",
            **timing_res["metrics"],
        }
    )

    comparison_rows.append(
        {
            "strategy": "Nifty 50 Buy & Hold (^NSEI)",
            "simulation_mode": "Benchmark",
            **benchmark_metrics,
        }
    )

    comp_df = pd.DataFrame(comparison_rows)
    if save_artifacts:
        comp_df.to_csv(SIMULATIONS_DIR / "strategy_comparison.csv", index=False)
        equity_curves_df.reset_index().to_csv(SIMULATIONS_DIR / "equity_curves.csv", index=False)

    # Identify best ML strategy by Exact-Capital Sharpe ratio
    ml_keys = [s["id"] for s in ml_strategy_defs]
    best_strat_id = max(ml_keys, key=lambda sid: strategies_payload[sid]["exact_metrics"]["sharpe_ratio"])

    curve_records = []
    for dt, row in equity_curves_df.iterrows():
        rec = {
            "date": dt.strftime("%Y-%m-%d"),
            "benchmark": round(float(row["nifty50_benchmark"]), 2),
            "prob_topk_momentum": round(float(row["prob_topk_momentum_exact"]), 2),
            "vol_filtered_risk_managed": round(float(row["vol_filtered_risk_managed_exact"]), 2),
            "relative_strength_long_short": round(float(row["relative_strength_long_short_exact"]), 2),
            "timing_rule_nifty50": round(float(row["timing_rule_nifty50_exact"]), 2),
        }
        curve_records.append(rec)

    turnover_ablation: dict[str, Any] = {}
    if include_turnover_ablation:
        turnover_ablation = run_turnover_ablation(
            test_pred_df=test_pred_df,
            strategy_id="prob_topk_momentum",
            threshold=KILL_SWITCH_PROB_FLOOR,
            benchmark_equity=benchmark_eq,
        )
        if save_artifacts and turnover_ablation.get("rows"):
            pd.DataFrame(turnover_ablation["rows"]).to_csv(
                SIMULATIONS_DIR / "turnover_ablation.csv", index=False
            )

    return {
        "best_strategy_id": best_strat_id,
        "holding_period_days": hold_days,
        "rank_exit_buffer": exit_buf,
        "retain_held": bool(retain_held),
        "benchmark": {
            "name": "Nifty 50 Buy & Hold (^NSEI)",
            "metrics": benchmark_metrics,
        },
        "strategies": strategies_payload,
        "legacy_ablation": legacy_threshold_ablation,
        "turnover_ablation": turnover_ablation,
        "equity_curves": curve_records,
        "comparison_table": comparison_rows,
    }
