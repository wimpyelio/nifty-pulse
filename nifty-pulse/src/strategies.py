"""Trading strategies with both vectorized and exact capital-aware daily portfolio simulation.

Implements 3 distinct strategies over model probability predictions:
1. prob_topk_momentum: Equal-weighted Long Top-K stocks exceeding probability threshold tau.
2. vol_filtered_risk_managed: Inverse-volatility weighted Long with India VIX regime exposure
   scaling, max concurrent positions cap, and -4% trade-level stop-loss protection.
3. relative_strength_long_short: Market-neutral Long Top-K / Short Bottom-K cross-sectional spread.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from src.config import (
    HOLDING_PERIOD_DAYS,
    INITIAL_CAPITAL_INR,
    LONG_SHORT_BOTTOM_K,
    LONG_SHORT_TOP_K,
    MAX_CONCURRENT_POSITIONS,
    SIMULATIONS_DIR,
    STOP_LOSS_PCT,
    TOP_K_POSITIONS,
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
    threshold: float,
    initial_capital: float = INITIAL_CAPITAL_INR,
    cost_bps_per_side: float = TRANSACTION_COST_BPS_PER_SIDE,
) -> dict[str, Any]:
    """Fast vectorized simulation using non-overlapping weekly (5-day) signal-weighted returns."""
    df = test_pred_df.sort_values(["Date", "Ticker"]).copy()
    dates = sorted(df["Date"].unique())
    rebalance_dates = set(dates[::HOLDING_PERIOD_DAYS])
    round_trip_cost = (2.0 * cost_bps_per_side) / 10_000.0

    # Pivot daily close returns so we can evaluate daily mark-to-market vectorized curve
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

            if strategy_id == "prob_topk_momentum":
                elig = day_slice[day_slice["pred_prob"] >= threshold].nlargest(TOP_K_POSITIONS, "pred_prob")
                if not elig.empty:
                    # Institutional single-stock weight cap: max 1/TOP_K per ticker (excess stays in cash)
                    w_val = 1.0 / TOP_K_POSITIONS
                    new_w.loc[elig["Ticker"].values] = w_val

            elif strategy_id == "vol_filtered_risk_managed":
                elig = day_slice[day_slice["pred_prob"] >= threshold].nlargest(MAX_CONCURRENT_POSITIONS, "pred_prob")
                # Breadth gate: require >= 3 confirming NSE signals before deploying capital
                if len(elig) >= 3:
                    inv_vol = 1.0 / elig["realized_vol_20d"].clip(lower=0.10)
                    raw_w = inv_vol / inv_vol.sum()
                    # Scale total exposure by fill ratio (len(elig)/MAX_CONCURRENT_POSITIONS) and VIX stress gate
                    fill_ratio = len(elig) / float(MAX_CONCURRENT_POSITIONS)
                    vix_scale = VIX_STRESS_SCALE if vix_z > VIX_STRESS_ZSCORE else 1.0
                    new_w.loc[elig["Ticker"].values] = (raw_w * fill_ratio * vix_scale).values

            elif strategy_id == "relative_strength_long_short":
                longs = day_slice[day_slice["pred_prob"] >= threshold].nlargest(LONG_SHORT_TOP_K, "pred_prob")
                shorts = day_slice[day_slice["pred_prob"] <= (1.0 - threshold)].nsmallest(LONG_SHORT_BOTTOM_K, "pred_prob")
                if len(longs) >= 2:
                    new_w.loc[longs["Ticker"].values] = 0.5 / LONG_SHORT_TOP_K
                if len(shorts) >= 2:
                    new_w.loc[shorts["Ticker"].values] = -0.5 / LONG_SHORT_BOTTOM_K
            else:
                raise ValueError(f"Unknown strategy_id: {strategy_id}")

            turnover_series.loc[dt] = float((new_w - current_w).abs().sum()) * 0.5
            current_w = new_w

        weights.loc[dt] = current_w

    # Shift weights by 1 day so signals observed at close[t] earn returns starting day t+1 (ZERO look-ahead!)
    lagged_weights = weights.shift(1).fillna(0.0)
    gross_daily_ret = (lagged_weights * daily_rets).sum(axis=1)
    cost_daily = turnover_series.shift(1).fillna(0.0) * round_trip_cost
    net_daily_ret = gross_daily_ret - cost_daily

    equity = initial_capital * (1.0 + net_daily_ret).cumprod()
    metrics = compute_equity_metrics(equity)
    active_days = net_daily_ret[lagged_weights.abs().sum(axis=1) > 1e-6]
    if len(active_days) > 0:
        metrics["win_rate_pct"] = round(float((active_days > 0.0).mean()) * 100.0, 2)
    return {
        "mode": "vectorized",
        "strategy_id": strategy_id,
        "equity_curve": equity,
        "metrics": metrics,
    }


def run_exact_capital_simulation(
    test_pred_df: pd.DataFrame,
    strategy_id: str,
    threshold: float,
    initial_capital: float = INITIAL_CAPITAL_INR,
    cost_bps_per_side: float = TRANSACTION_COST_BPS_PER_SIDE,
    max_positions: int = MAX_CONCURRENT_POSITIONS,
    stop_loss_pct: float | None = STOP_LOSS_PCT,
    use_vix_filter: bool = True,
) -> dict[str, Any]:
    """Exact day-by-day capital-aware portfolio simulation with cash reinvestment and transaction costs.

    Execution rules (zero look-ahead):
    - Signals observed on Close[t] enter at Close[t] (with 15 bps/side slippage + STT) and accrue
      P&L starting from t+1 through t + HOLDING_PERIOD_DAYS.
    - Fixed-slot risk sizing: each position is capped at 1 / max_positions of portfolio equity,
      leaving unallocated capital safely in cash when fewer than max_positions pass the threshold.
    - Stop-loss (when enabled) checks daily Low/High against entry price during holding window.
    - Proceeds + P&L minus exit cost are returned to cash and reinvested on subsequent rebalance days.
    """
    df = test_pred_df.sort_values(["Date", "Ticker"]).copy()
    dates = sorted(df["Date"].unique())
    cost_rate = cost_bps_per_side / 10_000.0

    # Pre-index daily market data for fast O(1) lookups
    by_date: dict[pd.Timestamp, pd.DataFrame] = {dt: grp for dt, grp in df.groupby("Date")}
    last_known_price: dict[str, float] = {}

    cash: float = float(initial_capital)
    open_positions: list[OpenPosition] = []
    equity_records: list[tuple[pd.Timestamp, float, int]] = []
    trade_log: list[dict[str, Any]] = []

    for day_idx, dt in enumerate(dates):
        day_df = by_date[dt]
        price_lookup = dict(zip(day_df["Ticker"], day_df["Close"]))
        low_lookup = dict(zip(day_df["Ticker"], day_df["Low"]))
        high_lookup = dict(zip(day_df["Ticker"], day_df["High"]))
        last_known_price.update(price_lookup)

        # 1. Age existing positions & check stop-loss or holding-period expiry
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

            if exit_price is None and (pos.bars_held >= HOLDING_PERIOD_DAYS or day_idx == len(dates) - 1):
                exit_price = curr_close
                exit_reason = "horizon_exit" if pos.bars_held >= HOLDING_PERIOD_DAYS else "final_bar"

            if exit_price is not None:
                gross_ret = pos.side * (exit_price / pos.entry_price - 1.0)
                exit_notional = pos.notional_inr * (1.0 + gross_ret)
                exit_cost = abs(exit_notional) * cost_rate
                entry_cost = pos.notional_inr * cost_rate
                net_pnl = (exit_notional - pos.notional_inr) - exit_cost - entry_cost
                cash += pos.notional_inr + (exit_notional - pos.notional_inr) - exit_cost
                net_ret = net_pnl / pos.notional_inr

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
                        "net_return": round(net_ret, 6),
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
            unrealized = pos.notional_inr * pos.side * (px / pos.entry_price - 1.0)
            open_mtm_value += pos.notional_inr + unrealized
        total_equity = cash + open_mtm_value

        # 3. Enter new positions on rebalance cadence
        if day_idx < len(dates) - 1 and (day_idx % HOLDING_PERIOD_DAYS == 0):
            held_tickers = {p.ticker for p in open_positions}
            slots_available = max(0, max_positions - len(open_positions))
            vix_z = float(day_df["india_vix_regime_z"].iloc[0])

            candidates: list[tuple[pd.Series, int, float]] = []
            if strategy_id == "prob_topk_momentum" and slots_available > 0:
                elig = day_df[
                    (day_df["pred_prob"] >= threshold) & (~day_df["Ticker"].isin(held_tickers))
                ].nlargest(slots_available, "pred_prob")
                if not elig.empty:
                    # Institutional fixed-slot cap: each position gets at most 1 / max_positions
                    w = 1.0 / float(max_positions)
                    for _, row in elig.iterrows():
                        candidates.append((row, 1, w))

            elif strategy_id == "vol_filtered_risk_managed" and slots_available > 0:
                elig = day_df[
                    (day_df["pred_prob"] >= threshold) & (~day_df["Ticker"].isin(held_tickers))
                ].nlargest(slots_available, "pred_prob")
                # Breadth confirmation: avoid concentrated single-stock falling-knife bets
                if len(elig) >= 3:
                    inv_vol = 1.0 / elig["realized_vol_20d"].clip(lower=0.10)
                    raw_w = inv_vol / inv_vol.sum()
                    fill_ratio = len(elig) / float(max_positions)
                    vix_scale = VIX_STRESS_SCALE if (use_vix_filter and vix_z > VIX_STRESS_ZSCORE) else 1.0
                    for (_, row), w_val in zip(elig.iterrows(), (raw_w * fill_ratio * vix_scale).values):
                        candidates.append((row, 1, float(w_val)))

            elif strategy_id == "relative_strength_long_short" and slots_available >= 2:
                half_slots = min(LONG_SHORT_TOP_K, slots_available // 2)
                longs = day_df[
                    (day_df["pred_prob"] >= threshold) & (~day_df["Ticker"].isin(held_tickers))
                ].nlargest(half_slots, "pred_prob")
                shorts = day_df[
                    (day_df["pred_prob"] <= (1.0 - threshold))
                    & (~day_df["Ticker"].isin(held_tickers))
                    & (~day_df["Ticker"].isin(longs["Ticker"]))
                ].nsmallest(half_slots, "pred_prob")
                if len(longs) >= 2:
                    w_l = 0.5 / float(LONG_SHORT_TOP_K)
                    for _, row in longs.iterrows():
                        candidates.append((row, 1, w_l))
                if len(shorts) >= 2:
                    w_s = 0.5 / float(LONG_SHORT_BOTTOM_K)
                    for _, row in shorts.iterrows():
                        candidates.append((row, -1, w_s))

            # Allocate strictly out of total equity capped by available cash
            deployable_base = min(total_equity * 0.995, cash * 0.995)
            eff_stop = (
                stop_loss_pct
                if strategy_id == "vol_filtered_risk_managed"
                else None
            )
            for row, side, weight in candidates:
                alloc = deployable_base * weight
                entry_cost = alloc * cost_rate
                if alloc <= 1000.0 or (alloc + entry_cost) > cash:
                    continue
                px = float(row["Close"])
                cash -= alloc + entry_cost
                open_positions.append(
                    OpenPosition(
                        ticker=str(row["Ticker"]),
                        sector=str(row["Sector"]),
                        side=side,
                        entry_date=dt,
                        entry_price=px,
                        notional_inr=alloc,
                        shares=alloc / px,
                        bars_held=0,
                        stop_loss_pct=eff_stop,
                        entry_prob=float(row["pred_prob"]),
                    )
                )

        # Recompute end-of-day mark-to-market equity
        eod_open_val = 0.0
        for pos in open_positions:
            px = price_lookup.get(pos.ticker, last_known_price.get(pos.ticker, pos.entry_price))
            eod_open_val += pos.notional_inr * (1.0 + pos.side * (px / pos.entry_price - 1.0))
        equity_records.append((dt, cash + eod_open_val, len(open_positions)))

    eq_df = pd.DataFrame(equity_records, columns=["Date", "equity_inr", "open_positions"]).set_index("Date")
    trades_df = pd.DataFrame(trade_log)
    metrics = compute_equity_metrics(eq_df["equity_inr"], trades_df)
    metrics["avg_open_positions"] = round(float(eq_df["open_positions"].mean()), 2)

    return {
        "mode": "exact_capital",
        "strategy_id": strategy_id,
        "equity_curve": eq_df["equity_inr"],
        "open_positions_series": eq_df["open_positions"],
        "trades_df": trades_df,
        "metrics": metrics,
    }


def run_all_strategies(
    test_pred_df: pd.DataFrame,
    threshold: float,
) -> dict[str, Any]:
    """Run vectorized and exact capital simulations for all 3 strategies plus Nifty 50 benchmark."""
    ensure_directories()
    benchmark_eq = build_benchmark_equity(test_pred_df)
    benchmark_metrics = compute_equity_metrics(benchmark_eq)

    strategy_defs = [
        {
            "id": "prob_topk_momentum",
            "name": "Probability Top-K Momentum",
            "description": (
                f"Equal-weighted long portfolio of up to {TOP_K_POSITIONS} NSE stocks with "
                f"predicted 5-day upside probability >= {threshold:.2f}, rebalanced every 5 trading days "
                f"with {TRANSACTION_COST_BPS_PER_SIDE:.0f} bps/side transaction cost."
            ),
        },
        {
            "id": "vol_filtered_risk_managed",
            "name": "Vol-Filtered Risk-Managed Long",
            "description": (
                f"Inverse-volatility weighted long portfolio (max {MAX_CONCURRENT_POSITIONS} positions) "
                f"combining probability >= {threshold:.2f}, -4.0% protective stop-loss, and India VIX "
                f"regime exposure scaling (50% gross exposure when VIX z-score > {VIX_STRESS_ZSCORE})."
            ),
        },
        {
            "id": "relative_strength_long_short",
            "name": "Market-Neutral Long-Short",
            "description": (
                f"Cross-sectional long top-{LONG_SHORT_TOP_K} (p >= {threshold:.2f}) vs short "
                f"bottom-{LONG_SHORT_BOTTOM_K} (p <= {1.0 - threshold:.2f}) equal-notional spread "
                f"targeting market-neutral NSE alpha."
            ),
        },
    ]

    comparison_rows: list[dict[str, Any]] = []
    strategies_payload: dict[str, Any] = {}
    equity_curves_df = pd.DataFrame({"nifty50_benchmark": benchmark_eq})

    for sdef in strategy_defs:
        sid = sdef["id"]
        vec_res = run_vectorized_simulation(test_pred_df, sid, threshold)
        cap_res = run_exact_capital_simulation(test_pred_df, sid, threshold)

        equity_curves_df[f"{sid}_exact"] = cap_res["equity_curve"]
        equity_curves_df[f"{sid}_vectorized"] = vec_res["equity_curve"]

        strategies_payload[sid] = {
            "id": sid,
            "name": sdef["name"],
            "description": sdef["description"],
            "vectorized_metrics": vec_res["metrics"],
            "exact_metrics": cap_res["metrics"],
            "ticker_attribution": analyze_by_ticker(cap_res["trades_df"]),
            "sector_attribution": analyze_by_sector(cap_res["trades_df"]),
            "regime_attribution": analyze_by_regime(cap_res["equity_curve"], benchmark_eq, test_pred_df),
            "monthly_returns": analyze_by_month(cap_res["equity_curve"], benchmark_eq),
            "sample_trades": cap_res["trades_df"].tail(40).to_dict(orient="records")
            if not cap_res["trades_df"].empty
            else [],
        }

        comparison_rows.append(
            {
                "strategy": sdef["name"],
                "simulation_mode": "Exact Capital (INR 10L)",
                **cap_res["metrics"],
            }
        )
        comparison_rows.append(
            {
                "strategy": sdef["name"],
                "simulation_mode": "Vectorized",
                **vec_res["metrics"],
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
    comp_df.to_csv(SIMULATIONS_DIR / "strategy_comparison.csv", index=False)
    equity_curves_df.reset_index().to_csv(SIMULATIONS_DIR / "equity_curves.csv", index=False)

    # Identify primary featured strategy (highest exact-capital Sharpe ratio)
    best_strat_id = max(
        strategies_payload.keys(),
        key=lambda sid: strategies_payload[sid]["exact_metrics"]["sharpe_ratio"],
    )

    # Serialize equity curves cleanly for UI & reports
    curve_records = []
    for dt, row in equity_curves_df.iterrows():
        curve_records.append(
            {
                "date": dt.strftime("%Y-%m-%d"),
                "benchmark": round(float(row["nifty50_benchmark"]), 2),
                "prob_topk_momentum": round(float(row["prob_topk_momentum_exact"]), 2),
                "vol_filtered_risk_managed": round(float(row["vol_filtered_risk_managed_exact"]), 2),
                "relative_strength_long_short": round(float(row["relative_strength_long_short_exact"]), 2),
            }
        )

    return {
        "best_strategy_id": best_strat_id,
        "benchmark": {
            "name": "Nifty 50 Buy & Hold (^NSEI)",
            "metrics": benchmark_metrics,
        },
        "strategies": strategies_payload,
        "equity_curves": curve_records,
        "comparison_table": comparison_rows,
    }
