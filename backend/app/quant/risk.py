"""Institutional portfolio & single-asset VaR/CVaR risk analytics engine.

Implements Historical Simulation, Parametric (Gaussian & Cornish-Fisher),
and Monte Carlo Value-at-Risk (VaR) & Conditional VaR (Expected Shortfall),
plus multi-asset portfolio correlation, diversification benefit, and component risk.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats

from app.quant.metrics import compute_drawdown_series


def compute_tail_risk_metrics(
    returns: pd.Series,
    *,
    annualization_days: int = 252,
    mc_simulations: int = 10_000,
    seed: int = 42,
) -> dict[str, Any]:
    """Compute Historical, Parametric, Cornish-Fisher, and Monte Carlo VaR/CVaR."""
    r = returns.dropna().astype(float).to_numpy()
    if len(r) < 20:
        raise ValueError("At least 20 daily return observations are required for tail risk analytics.")

    mu = float(np.mean(r))
    sigma = float(np.std(r, ddof=1))
    skew = float(stats.skew(r, bias=False))
    kurt = float(stats.kurtosis(r, fisher=True, bias=False))  # excess kurtosis

    # 1. Historical VaR & CVaR (negative numbers represent losses, e.g., -2.15%)
    hist_var_95 = float(np.quantile(r, 0.05))
    hist_var_99 = float(np.quantile(r, 0.01))
    tail_95 = r[r <= hist_var_95]
    tail_99 = r[r <= hist_var_99]
    hist_cvar_95 = float(np.mean(tail_95)) if len(tail_95) > 0 else hist_var_95
    hist_cvar_99 = float(np.mean(tail_99)) if len(tail_99) > 0 else hist_var_99

    # 2. Parametric Gaussian VaR & CVaR
    z95 = float(stats.norm.ppf(0.05))  # -1.64485
    z99 = float(stats.norm.ppf(0.01))  # -2.32635
    param_var_95 = mu + z95 * sigma
    param_var_99 = mu + z99 * sigma
    param_cvar_95 = mu - sigma * (float(stats.norm.pdf(z95)) / 0.05)
    param_cvar_99 = mu - sigma * (float(stats.norm.pdf(z99)) / 0.01)

    # 3. Cornish-Fisher Expansion VaR (adjusts Gaussian quantile for skewness & fat tails)
    def _cf_z(z: float) -> float:
        return (
            z
            + (z**2 - 1.0) * skew / 6.0
            + (z**3 - 3.0 * z) * kurt / 24.0
            - (2.0 * z**3 - 5.0 * z) * (skew**2) / 36.0
        )

    cf_var_95 = mu + _cf_z(z95) * sigma
    cf_var_99 = mu + _cf_z(z99) * sigma

    # 4. Monte Carlo VaR & CVaR (fitted Student-t when fat-tailed, else Gaussian)
    rng = np.random.default_rng(seed)
    try:
        df_t, loc_t, scale_t = stats.t.fit(r)
        df_t = float(np.clip(df_t, 2.5, 60.0))
        sim = stats.t.rvs(df_t, loc=loc_t, scale=scale_t, size=mc_simulations, random_state=rng)
    except Exception:
        sim = rng.normal(mu, sigma, size=mc_simulations)

    mc_var_95 = float(np.quantile(sim, 0.05))
    mc_var_99 = float(np.quantile(sim, 0.01))
    mc_cvar_95 = float(np.mean(sim[sim <= mc_var_95]))
    mc_cvar_99 = float(np.mean(sim[sim <= mc_var_99]))

    p95 = float(np.quantile(r, 0.95))
    tail_ratio = (p95 / abs(hist_var_95)) if abs(hist_var_95) > 1e-9 else 0.0

    # Return distribution histogram (28 bins) for chart rendering
    counts, edges = np.histogram(r * 100.0, bins=28)
    histogram = [
        {
            "bin_start": round(float(edges[i]), 2),
            "bin_end": round(float(edges[i + 1]), 2),
            "bin_mid": round(float((edges[i] + edges[i + 1]) / 2.0), 2),
            "count": int(counts[i]),
            "is_tail_95": bool(edges[i + 1] <= hist_var_95 * 100.0),
        }
        for i in range(len(counts))
    ]

    return {
        "observations": int(len(r)),
        "annualized_return_pct": round(mu * annualization_days * 100.0, 2),
        "annualized_volatility_pct": round(sigma * math.sqrt(annualization_days) * 100.0, 2),
        "skewness": round(skew, 3),
        "excess_kurtosis": round(kurt, 3),
        "tail_ratio": round(tail_ratio, 2),
        "worst_day_pct": round(float(np.min(r)) * 100.0, 2),
        "best_day_pct": round(float(np.max(r)) * 100.0, 2),
        "historical": {
            "var_95_pct": round(hist_var_95 * 100.0, 2),
            "cvar_95_pct": round(hist_cvar_95 * 100.0, 2),
            "var_99_pct": round(hist_var_99 * 100.0, 2),
            "cvar_99_pct": round(hist_cvar_99 * 100.0, 2),
        },
        "parametric": {
            "var_95_pct": round(param_var_95 * 100.0, 2),
            "cvar_95_pct": round(param_cvar_95 * 100.0, 2),
            "var_99_pct": round(param_var_99 * 100.0, 2),
            "cvar_99_pct": round(param_cvar_99 * 100.0, 2),
        },
        "cornish_fisher": {
            "var_95_pct": round(cf_var_95 * 100.0, 2),
            "var_99_pct": round(cf_var_99 * 100.0, 2),
        },
        "monte_carlo": {
            "simulations": mc_simulations,
            "var_95_pct": round(mc_var_95 * 100.0, 2),
            "cvar_95_pct": round(mc_cvar_95 * 100.0, 2),
            "var_99_pct": round(mc_var_99 * 100.0, 2),
            "cvar_99_pct": round(mc_cvar_99 * 100.0, 2),
        },
        "histogram": histogram,
    }


def analyze_portfolio_risk(
    returns_df: pd.DataFrame,
    *,
    weighting: str = "inverse_vol",
    custom_weights: dict[str, float] | None = None,
    initial_capital: float = 100_000.0,
    annualization_days: int = 252,
) -> dict[str, Any]:
    """Compute multi-asset portfolio VaR/CVaR, correlation matrix, and diversification benefit.

    `returns_df` has DatetimeIndex/date index and columns = asset symbols (daily decimal returns).
    """
    clean = returns_df.dropna(how="any").sort_index()
    symbols = list(clean.columns)
    if len(symbols) < 2:
        raise ValueError("Select at least 2 symbols for multi-asset portfolio risk analysis.")
    if len(clean) < 30:
        raise ValueError("At least 30 overlapping trading days are required across the selected symbols.")

    if weighting == "equal":
        w = np.full(len(symbols), 1.0 / len(symbols), dtype=float)
    elif weighting == "inverse_vol":
        vols = clean.std(ddof=1).to_numpy(dtype=float)
        inv = np.where(vols > 1e-9, 1.0 / vols, 0.0)
        w = inv / np.sum(inv) if np.sum(inv) > 0 else np.full(len(symbols), 1.0 / len(symbols))
    elif weighting == "custom":
        if not custom_weights:
            raise ValueError("custom_weights must be provided when weighting='custom'.")
        raw_w = np.array([max(0.0, float(custom_weights.get(s, 0.0))) for s in symbols], dtype=float)
        if np.sum(raw_w) <= 0:
            raise ValueError("Custom portfolio weights must sum to a positive number.")
        w = raw_w / np.sum(raw_w)
    else:
        raise ValueError("weighting must be one of: equal, inverse_vol, custom.")

    mat = clean.to_numpy(dtype=float)
    port_ret = pd.Series(mat @ w, index=clean.index, name="portfolio")

    tail = compute_tail_risk_metrics(port_ret, annualization_days=annualization_days)

    # Portfolio equity curve & drawdown
    port_equity = initial_capital * (1.0 + port_ret).cumprod()
    port_dd = compute_drawdown_series(port_equity)
    max_dd_pct = round(float(port_dd.min()) * 100.0, 2)

    elapsed_days = max(1, (pd.to_datetime(clean.index[-1]) - pd.to_datetime(clean.index[0])).days)
    years = elapsed_days / 365.25
    cagr = ((float(port_equity.iloc[-1]) / initial_capital) ** (1.0 / years) - 1.0) if years > 0 else 0.0
    std_p = float(port_ret.std(ddof=1))
    sharpe = (float(port_ret.mean()) / std_p * math.sqrt(annualization_days)) if std_p > 1e-12 else 0.0

    # Covariance & Euler risk contribution per asset
    cov_daily = np.cov(mat, rowvar=False, ddof=1)
    port_var_daily = float(w @ cov_daily @ w)
    port_vol_daily = math.sqrt(max(port_var_daily, 1e-18))
    marginal_vol = (cov_daily @ w) / port_vol_daily
    component_vol = w * marginal_vol
    risk_contrib_pct = (component_vol / port_vol_daily) * 100.0

    # Diversification benefit vs weighted-average standalone VaR(95%)
    standalone_vars = [float(np.quantile(clean[s].to_numpy(dtype=float), 0.05)) for s in symbols]
    undiversified_var_95 = float(np.dot(w, standalone_vars))
    diversified_var_95 = tail["historical"]["var_95_pct"] / 100.0
    # Positive number = risk reduction saved through diversification
    div_benefit_pct = (
        (1.0 - abs(diversified_var_95) / abs(undiversified_var_95)) * 100.0
        if abs(undiversified_var_95) > 1e-9
        else 0.0
    )

    corr_df = clean.corr()
    correlation_matrix = [
        {
            "symbol": s,
            "values": {other: round(float(corr_df.loc[s, other]), 2) for other in symbols},
        }
        for s in symbols
    ]

    allocations = []
    for idx, s in enumerate(symbols):
        s_vol = float(clean[s].std(ddof=1)) * math.sqrt(annualization_days) * 100.0
        allocations.append(
            {
                "symbol": s,
                "weight_pct": round(float(w[idx]) * 100.0, 2),
                "risk_contribution_pct": round(float(risk_contrib_pct[idx]), 2),
                "standalone_vol_pct": round(s_vol, 2),
                "standalone_var_95_pct": round(standalone_vars[idx] * 100.0, 2),
            }
        )

    dates_str = [pd.Timestamp(d).strftime("%Y-%m-%d") for d in clean.index]
    step = len(dates_str) // 600 + 1 if len(dates_str) > 600 else 1
    equity_curve = [
        {
            "date": dates_str[i],
            "portfolio_equity": round(float(port_equity.iloc[i]), 2),
            "drawdown_pct": round(float(port_dd.iloc[i]) * 100.0, 2),
        }
        for i in range(len(dates_str))
        if i % step == 0 or i == len(dates_str) - 1
    ]

    return {
        "symbols": symbols,
        "weighting": weighting,
        "start_date": dates_str[0],
        "end_date": dates_str[-1],
        "overlapping_days": len(clean),
        "initial_capital": initial_capital,
        "ending_equity": round(float(port_equity.iloc[-1]), 2),
        "cagr_pct": round(cagr * 100.0, 2),
        "sharpe_ratio": round(sharpe, 2),
        "max_drawdown_pct": max_dd_pct,
        "diversification_benefit_pct": round(max(0.0, div_benefit_pct), 2),
        "undiversified_var_95_pct": round(undiversified_var_95 * 100.0, 2),
        "tail_risk": tail,
        "allocations": allocations,
        "correlation_matrix": correlation_matrix,
        "equity_curve": equity_curve,
    }
