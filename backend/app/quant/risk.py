"""Cross-border FX-adjusted portfolio risk, convex optimizers (ERC/HRP/Frontier) & stress testing.

Implements:
- Business-day forward-filled calendar alignment (eliminating destructive inner-join drops)
- FX conversion via USDIDR=X (LOCAL / USD / IDR base currency)
- Portfolio optimizers: Equal Weight, Inverse-Vol, True Risk Parity (ERC),
  Hierarchical Risk Parity (HRP - Lopez de Prado 2016), Min-Var, Max-Sharpe, Custom
- Efficient Frontier curve + Rolling 63D Sharpe/Vol
- Historical Crisis Stress Replay + Hypothetical Factor Shock Simulator
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats
from scipy.cluster.hierarchy import leaves_list, linkage
from scipy.optimize import minimize
from scipy.spatial.distance import squareform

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
    kurt = float(stats.kurtosis(r, fisher=True, bias=False))

    hist_var_95 = float(np.quantile(r, 0.05))
    hist_var_99 = float(np.quantile(r, 0.01))
    tail_95 = r[r <= hist_var_95]
    tail_99 = r[r <= hist_var_99]
    hist_cvar_95 = float(np.mean(tail_95)) if len(tail_95) > 0 else hist_var_95
    hist_cvar_99 = float(np.mean(tail_99)) if len(tail_99) > 0 else hist_var_99

    z95 = float(stats.norm.ppf(0.05))
    z99 = float(stats.norm.ppf(0.01))
    param_var_95 = mu + z95 * sigma
    param_var_99 = mu + z99 * sigma
    param_cvar_95 = mu - sigma * (float(stats.norm.pdf(z95)) / 0.05)
    param_cvar_99 = mu - sigma * (float(stats.norm.pdf(z99)) / 0.01)

    def _cf_z(z: float) -> float:
        return (
            z
            + (z**2 - 1.0) * skew / 6.0
            + (z**3 - 3.0 * z) * kurt / 24.0
            - (2.0 * z**3 - 5.0 * z) * (skew**2) / 36.0
        )

    cf_var_95 = mu + _cf_z(z95) * sigma
    cf_var_99 = mu + _cf_z(z99) * sigma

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


def _solve_erc_weights(cov: np.ndarray) -> np.ndarray:
    """True Equal Risk Contribution (Risk Parity) via SLSQP with analytical gradient."""
    m = cov.shape[0]
    w0 = np.full(m, 1.0 / m, dtype=float)
    cov_reg = cov + np.eye(m) * 1e-10

    def obj_and_grad(w: np.ndarray) -> tuple[float, np.ndarray]:
        cw = cov_reg @ w
        pv = float(w @ cw)
        if pv <= 1e-18:
            return 1e9, np.zeros(m, dtype=float)
        rc = w * cw
        diff = rc - (pv / m)
        f = float(np.sum(diff * diff) / (pv * pv))
        # d(diff_i)/dw_j = (delta_ij * cw_i + w_i * cov_ij) - 2*cw_j/m
        term1 = diff * cw
        term2 = cov_reg @ (diff * w)
        term3 = (2.0 / m) * float(np.sum(diff)) * cw
        d_ss = 2.0 * (term1 + term2 - term3)
        grad = d_ss / (pv * pv) - (4.0 * f / pv) * cw
        return f, grad

    res = minimize(
        obj_and_grad,
        w0,
        jac=True,
        method="SLSQP",
        bounds=[(0.01, 1.0)] * m,
        constraints=[{"type": "eq", "fun": lambda w: float(np.sum(w) - 1.0), "jac": lambda _: np.ones(m)}],
        options={"ftol": 1e-9, "maxiter": 200},
    )
    w = np.clip(res.x, 0.0, 1.0) if res.success else w0
    return w / np.sum(w)


def _solve_min_vol_weights(
    cov: np.ndarray,
    mu: np.ndarray | None = None,
    target_ret: float | None = None,
    x0: np.ndarray | None = None,
) -> np.ndarray:
    """Long-only Global Minimum Variance (or target-return frontier point) with analytical gradient."""
    m = cov.shape[0]
    w0 = x0 if x0 is not None else np.full(m, 1.0 / m, dtype=float)
    cov_reg = cov + np.eye(m) * 1e-10
    ones = np.ones(m, dtype=float)
    constraints: list[dict[str, Any]] = [
        {"type": "eq", "fun": lambda w: float(np.sum(w) - 1.0), "jac": lambda _: ones}
    ]
    if mu is not None and target_ret is not None:
        constraints.append(
            {"type": "eq", "fun": lambda w: float(w @ mu - target_ret), "jac": lambda _: mu}
        )

    res = minimize(
        lambda w: float(w @ cov_reg @ w),
        w0,
        jac=lambda w: 2.0 * (cov_reg @ w),
        method="SLSQP",
        bounds=[(0.0, 1.0)] * m,
        constraints=constraints,
        options={"ftol": 1e-9, "maxiter": 180},
    )
    if not res.success:
        return w0
    w = np.clip(res.x, 0.0, 1.0)
    return w / np.sum(w)


def _solve_max_sharpe_weights(mu: np.ndarray, cov: np.ndarray, rf_daily: float = 0.0) -> np.ndarray:
    """Long-only Maximum Sharpe (Tangency) portfolio via SLSQP with analytical gradient."""
    m = cov.shape[0]
    w0 = np.full(m, 1.0 / m, dtype=float)
    cov_reg = cov + np.eye(m) * 1e-10
    ones = np.ones(m, dtype=float)

    def neg_sharpe_and_grad(w: np.ndarray) -> tuple[float, np.ndarray]:
        excess = float(w @ mu) - rf_daily
        cw = cov_reg @ w
        var = max(float(w @ cw), 1e-16)
        vol = math.sqrt(var)
        val = -excess / vol
        grad = -(mu * vol - excess * (cw / vol)) / var
        return val, grad

    res = minimize(
        neg_sharpe_and_grad,
        w0,
        jac=True,
        method="SLSQP",
        bounds=[(0.0, 1.0)] * m,
        constraints=[{"type": "eq", "fun": lambda w: float(np.sum(w) - 1.0), "jac": lambda _: ones}],
        options={"ftol": 1e-9, "maxiter": 200},
    )
    if not res.success:
        return w0
    w = np.clip(res.x, 0.0, 1.0)
    return w / np.sum(w)


def _solve_hrp_weights(returns_df: pd.DataFrame) -> np.ndarray:
    """Lopez de Prado (2016) Hierarchical Risk Parity using correlation distance & recursive bisection."""
    cols = list(returns_df.columns)
    m = len(cols)
    if m == 2:
        vols = returns_df.std(ddof=1).to_numpy(dtype=float)
        inv = np.where(vols > 1e-9, 1.0 / (vols**2), 1.0)
        return inv / np.sum(inv)

    corr = returns_df.corr().fillna(0.0).to_numpy(dtype=float)
    corr = np.clip(corr, -1.0, 1.0)
    np.fill_diagonal(corr, 1.0)
    dist = np.sqrt(np.clip(0.5 * (1.0 - corr), 0.0, 1.0))
    np.fill_diagonal(dist, 0.0)
    condensed = squareform(dist, checks=False)
    link = linkage(condensed, method="single")
    order = leaves_list(link).tolist()

    cov = returns_df.cov(ddof=1).to_numpy(dtype=float)
    weights = np.ones(m, dtype=float)
    clusters: list[list[int]] = [order]

    while clusters:
        next_clusters: list[list[int]] = []
        for cluster in clusters:
            if len(cluster) <= 1:
                continue
            split = len(cluster) // 2
            left = cluster[:split]
            right = cluster[split:]

            def _cluster_var(idxs: list[int]) -> float:
                sub = cov[np.ix_(idxs, idxs)]
                diag = np.maximum(np.diag(sub), 1e-12)
                ivp = (1.0 / diag) / np.sum(1.0 / diag)
                return float(ivp @ sub @ ivp)

            lv = _cluster_var(left)
            rv = _cluster_var(right)
            alpha = 1.0 - lv / max(lv + rv, 1e-18)
            weights[left] *= alpha
            weights[right] *= (1.0 - alpha)
            if len(left) > 1:
                next_clusters.append(left)
            if len(right) > 1:
                next_clusters.append(right)
        clusters = next_clusters

    return weights / np.sum(weights)


def _compute_weights(
    clean: pd.DataFrame,
    weighting: str,
    custom_weights: dict[str, float] | None,
    rf_daily: float = 0.0,
) -> np.ndarray:
    symbols = list(clean.columns)
    m = len(symbols)
    cov = clean.cov(ddof=1).to_numpy(dtype=float)
    mu = clean.mean().to_numpy(dtype=float)

    if weighting == "equal":
        return np.full(m, 1.0 / m, dtype=float)
    if weighting == "inverse_vol":
        vols = clean.std(ddof=1).to_numpy(dtype=float)
        inv = np.where(vols > 1e-9, 1.0 / vols, 0.0)
        return inv / np.sum(inv) if np.sum(inv) > 0 else np.full(m, 1.0 / m)
    if weighting == "erc":
        return _solve_erc_weights(cov)
    if weighting == "hrp":
        return _solve_hrp_weights(clean)
    if weighting == "min_vol":
        return _solve_min_vol_weights(cov)
    if weighting == "max_sharpe":
        return _solve_max_sharpe_weights(mu, cov, rf_daily=rf_daily)
    if weighting == "custom":
        if not custom_weights:
            raise ValueError("custom_weights must be provided when weighting='custom'.")
        raw_w = np.array([max(0.0, float(custom_weights.get(s, 0.0))) for s in symbols], dtype=float)
        if np.sum(raw_w) <= 0:
            raise ValueError("Custom portfolio weights must sum to a positive number.")
        return raw_w / np.sum(raw_w)
    raise ValueError("weighting must be one of: equal, inverse_vol, erc, hrp, min_vol, max_sharpe, custom.")


def _compute_efficient_frontier(
    clean: pd.DataFrame,
    annualization_days: int,
    active_w: np.ndarray,
    rf_annual: float = 0.0,
) -> dict[str, Any]:
    mu = clean.mean().to_numpy(dtype=float)
    cov = clean.cov(ddof=1).to_numpy(dtype=float)
    rf_daily = rf_annual / annualization_days

    def _stats(w: np.ndarray, label: str) -> dict[str, Any]:
        ret_ann = float(w @ mu) * annualization_days * 100.0
        vol_ann = math.sqrt(max(float(w @ cov @ w), 1e-18)) * math.sqrt(annualization_days) * 100.0
        sr = ((ret_ann - rf_annual * 100.0) / vol_ann) if vol_ann > 1e-6 else 0.0
        return {
            "label": label,
            "annualized_return_pct": round(ret_ann, 2),
            "annualized_vol_pct": round(vol_ann, 2),
            "sharpe_ratio": round(sr, 2),
        }

    w_min = _solve_min_vol_weights(cov)
    w_ms = _solve_max_sharpe_weights(mu, cov, rf_daily=rf_daily)
    w_erc = _solve_erc_weights(cov)
    w_hrp = _solve_hrp_weights(clean)

    min_r = float(w_min @ mu)
    max_r = float(np.max(mu))
    curve: list[dict[str, Any]] = []
    if max_r > min_r + 1e-7:
        grid = np.linspace(min_r, max_r * 0.995, 16)
        prev_w = w_min
        for tr in grid:
            w_t = _solve_min_vol_weights(cov, mu=mu, target_ret=float(tr), x0=prev_w)
            prev_w = w_t
            vol_ann = math.sqrt(max(float(w_t @ cov @ w_t), 1e-18)) * math.sqrt(annualization_days) * 100.0
            ret_ann = float(w_t @ mu) * annualization_days * 100.0
            sr = ((ret_ann - rf_annual * 100.0) / vol_ann) if vol_ann > 1e-6 else 0.0
            curve.append(
                {
                    "annualized_vol_pct": round(vol_ann, 2),
                    "annualized_return_pct": round(ret_ann, 2),
                    "sharpe_ratio": round(sr, 2),
                }
            )
    else:
        p = _stats(w_min, "Min-Vol")
        curve.append(
            {
                "annualized_vol_pct": p["annualized_vol_pct"],
                "annualized_return_pct": p["annualized_return_pct"],
                "sharpe_ratio": p["sharpe_ratio"],
            }
        )

    return {
        "curve": curve,
        "anchors": [
            _stats(w_min, "Min-Vol"),
            _stats(w_ms, "Max-Sharpe"),
            _stats(w_erc, "ERC Parity"),
            _stats(w_hrp, "HRP"),
            _stats(active_w, "Active"),
        ],
    }


def align_and_convert_prices(
    price_pivot: pd.DataFrame,
    currency_map: dict[str, str],
    fx_usdidr: pd.Series | None,
    *,
    base_currency: str = "LOCAL",
    calendar_mode: str = "bday_ffill",
) -> tuple[pd.DataFrame, int, int]:
    """Align multi-market closes and optionally convert into USD or IDR.

    Returns `(returns_df, inner_overlap_days, recovered_days)`.
    """
    raw = price_pivot.sort_index().copy()
    raw.index = pd.to_datetime(raw.index)
    inner_overlap_days = int(raw.dropna(how="any").pct_change().dropna(how="any").shape[0])

    if calendar_mode == "inner_overlap":
        aligned = raw.dropna(how="any")
    else:
        # Union business-day index covering first->last shared availability so weekends/holidays never drop rows
        first_valid = max(raw[c].first_valid_index() for c in raw.columns if raw[c].first_valid_index() is not None)
        last_valid = min(raw[c].last_valid_index() for c in raw.columns if raw[c].last_valid_index() is not None)
        b_idx = pd.bdate_range(first_valid, last_valid)
        union_idx = raw.index[(raw.index >= first_valid) & (raw.index <= last_valid)].union(b_idx).sort_values()
        # Keep strictly weekdays to avoid artificial zero-return weekends for equities
        weekday_idx = union_idx[union_idx.day_of_week < 5]
        aligned = raw.reindex(raw.index.union(weekday_idx).sort_values()).ffill().reindex(weekday_idx).dropna(how="any")

    if base_currency in ("USD", "IDR") and fx_usdidr is not None and not fx_usdidr.empty:
        fx = fx_usdidr.sort_index().copy()
        fx.index = pd.to_datetime(fx.index)
        fx_aligned = fx.reindex(fx.index.union(aligned.index).sort_values()).ffill().bfill().reindex(aligned.index)
        for col in list(aligned.columns):
            if col == "USDIDR=X":
                continue
            cur = currency_map.get(col, "USD")
            if base_currency == "USD" and cur == "IDR":
                aligned[col] = aligned[col] / fx_aligned
            elif base_currency == "IDR" and cur == "USD":
                aligned[col] = aligned[col] * fx_aligned

    rets = aligned.pct_change().dropna(how="any")
    recovered = max(0, int(len(rets)) - inner_overlap_days)
    return rets, inner_overlap_days, recovered


def analyze_portfolio_risk(
    returns_df: pd.DataFrame,
    *,
    weighting: str = "inverse_vol",
    custom_weights: dict[str, float] | None = None,
    initial_capital: float = 100_000.0,
    annualization_days: int = 252,
    risk_free_rate: float = 0.0,
    base_currency: str = "LOCAL",
    calendar_mode: str = "bday_ffill",
    inner_overlap_days: int | None = None,
    recovered_days: int = 0,
    fx_drag_pct: float | None = None,
) -> dict[str, Any]:
    """Compute multi-asset portfolio VaR/CVaR, optimizer frontier, rolling metrics & Euler risk."""
    clean = returns_df.dropna(how="any").sort_index()
    symbols = list(clean.columns)
    if len(symbols) < 2:
        raise ValueError("Select at least 2 symbols for multi-asset portfolio risk analysis.")
    if len(clean) < 30:
        raise ValueError("At least 30 overlapping trading days are required across the selected symbols.")

    rf_daily = risk_free_rate / annualization_days
    w = _compute_weights(clean, weighting, custom_weights, rf_daily=rf_daily)

    mat = clean.to_numpy(dtype=float)
    port_ret = pd.Series(mat @ w, index=clean.index, name="portfolio")

    tail = compute_tail_risk_metrics(port_ret, annualization_days=annualization_days)

    port_equity = initial_capital * (1.0 + port_ret).cumprod()
    port_dd = compute_drawdown_series(port_equity)
    max_dd_pct = round(float(port_dd.min()) * 100.0, 2)

    elapsed_days = max(1, (pd.to_datetime(clean.index[-1]) - pd.to_datetime(clean.index[0])).days)
    years = elapsed_days / 365.25
    cagr = ((float(port_equity.iloc[-1]) / initial_capital) ** (1.0 / years) - 1.0) if years > 0 else 0.0
    std_p = float(port_ret.std(ddof=1))
    sharpe = (float((port_ret - rf_daily).mean()) / std_p * math.sqrt(annualization_days)) if std_p > 1e-12 else 0.0

    cov_daily = np.cov(mat, rowvar=False, ddof=1)
    port_var_daily = float(w @ cov_daily @ w)
    port_vol_daily = math.sqrt(max(port_var_daily, 1e-18))
    marginal_vol = (cov_daily @ w) / port_vol_daily
    component_vol = w * marginal_vol
    risk_contrib_pct = (component_vol / port_vol_daily) * 100.0

    standalone_vars = [float(np.quantile(clean[s].to_numpy(dtype=float), 0.05)) for s in symbols]
    undiversified_var_95 = float(np.dot(w, standalone_vars))
    diversified_var_95 = tail["historical"]["var_95_pct"] / 100.0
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

    # Rolling 63D Sharpe & Annualized Vol
    roll_mean = port_ret.rolling(63, min_periods=42).mean() - rf_daily
    roll_std = port_ret.rolling(63, min_periods=42).std(ddof=1)
    roll_vol_pct = roll_std * math.sqrt(annualization_days) * 100.0
    roll_sharpe = (roll_mean / roll_std.replace(0.0, np.nan)) * math.sqrt(annualization_days)
    valid_roll_idx = np.flatnonzero(roll_vol_pct.notna().to_numpy())
    r_step = max(1, len(valid_roll_idx) // 180)
    rolling_metrics = [
        {
            "date": dates_str[int(i)],
            "rolling_vol_pct": round(float(roll_vol_pct.iloc[int(i)]), 2),
            "rolling_sharpe": round(float(np.clip(roll_sharpe.iloc[int(i)], -6.0, 6.0)), 2)
            if math.isfinite(float(roll_sharpe.iloc[int(i)]))
            else 0.0,
        }
        for i in valid_roll_idx[::r_step]
    ]

    frontier = _compute_efficient_frontier(clean, annualization_days, w, rf_annual=risk_free_rate)

    return {
        "symbols": symbols,
        "weighting": weighting,
        "base_currency": base_currency,
        "calendar_mode": calendar_mode,
        "start_date": dates_str[0],
        "end_date": dates_str[-1],
        "overlapping_days": len(clean),
        "inner_overlap_days": inner_overlap_days if inner_overlap_days is not None else len(clean),
        "days_recovered": recovered_days,
        "fx_drag_pct": round(fx_drag_pct, 2) if fx_drag_pct is not None else None,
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
        "rolling_metrics": rolling_metrics,
        "efficient_frontier": frontier,
    }


HISTORICAL_CRISIS_WINDOWS: tuple[dict[str, str], ...] = (
    {
        "id": "covid_2020",
        "name": "COVID-19 Liquidity Crash",
        "start_date": "2020-02-19",
        "end_date": "2020-03-23",
        "description": "Rapid global pandemic selloff across risk assets and dash-for-cash.",
    },
    {
        "id": "fed_2022",
        "name": "2022 Fed Rate Shock",
        "start_date": "2022-01-03",
        "end_date": "2022-10-14",
        "description": "Inflation surge triggering simultaneous equity and long-duration bond drawdown.",
    },
    {
        "id": "q4_2018",
        "name": "2018 Q4 Tightening Selloff",
        "start_date": "2018-09-20",
        "end_date": "2018-12-24",
        "description": "Hawkish Fed tightening cycle drawdown across US & emerging markets.",
    },
)


def _classify_shock_bucket(symbol: str, asset_class: str, currency: str) -> str:
    if symbol in ("GLD", "TLT", "SHY", "IEF", "BND"):
        return "defensive"
    if symbol.endswith("-USD") or symbol.endswith("-USDT"):
        return "crypto"
    if asset_class == "IDX Blue-Chips" or symbol.endswith(".JK"):
        return "idx"
    if symbol == "USDIDR=X":
        return "fx"
    if currency == "IDR":
        return "idx"
    return "us"


def run_stress_analysis(
    full_returns_df: pd.DataFrame,
    meta_map: dict[str, dict[str, str]],
    *,
    weighting: str = "inverse_vol",
    custom_weights: dict[str, float] | None = None,
    initial_capital: float = 100_000.0,
    base_currency: str = "USD",
    us_shock_pct: float = -20.0,
    idx_shock_pct: float = -15.0,
    crypto_shock_pct: float = -40.0,
    defensive_shock_pct: float = 5.0,
    usdidr_shock_pct: float = 10.0,
) -> dict[str, Any]:
    """Replay real historical crisis episodes plus hypothetical multi-factor shocks."""
    clean = full_returns_df.dropna(how="any").sort_index()
    symbols = list(clean.columns)
    if len(symbols) < 2 or len(clean) < 30:
        raise ValueError("Need at least 2 assets and 30 overlapping days for stress testing.")

    w = _compute_weights(clean, weighting, custom_weights)
    port_ret = pd.Series(clean.to_numpy(dtype=float) @ w, index=clean.index)

    # 1. Historical crisis episodes
    episodes: list[dict[str, Any]] = []
    for sc in HISTORICAL_CRISIS_WINDOWS:
        s_dt = pd.Timestamp(sc["start_date"])
        e_dt = pd.Timestamp(sc["end_date"])
        sub = port_ret.loc[(port_ret.index >= s_dt) & (port_ret.index <= e_dt)]
        if len(sub) < 5:
            continue
        eq = (1.0 + sub).cumprod()
        tot_ret = (float(eq.iloc[-1]) - 1.0) * 100.0
        mdd = float(compute_drawdown_series(eq).min()) * 100.0
        sub_assets = clean.loc[sub.index]
        worst_sym = min(symbols, key=lambda sym: float((1.0 + sub_assets[sym]).prod() - 1.0))
        worst_sym_ret = (float((1.0 + sub_assets[worst_sym]).prod()) - 1.0) * 100.0
        episodes.append(
            {
                "id": sc["id"],
                "name": sc["name"],
                "description": sc["description"],
                "start_date": sub.index[0].strftime("%Y-%m-%d"),
                "end_date": sub.index[-1].strftime("%Y-%m-%d"),
                "trading_days": int(len(sub)),
                "portfolio_return_pct": round(tot_ret, 2),
                "portfolio_pnl": round(initial_capital * (tot_ret / 100.0), 2),
                "max_drawdown_pct": round(mdd, 2),
                "worst_asset": worst_sym,
                "worst_asset_return_pct": round(worst_sym_ret, 2),
            }
        )

    # Add empirical worst 63-day rolling window
    if len(port_ret) >= 63:
        roll_63 = (1.0 + port_ret).rolling(63).apply(np.prod, raw=True) - 1.0
        worst_end = roll_63.idxmin()
        end_pos = int(port_ret.index.get_loc(worst_end))
        start_pos = max(0, end_pos - 62)
        sub = port_ret.iloc[start_pos : end_pos + 1]
        eq = (1.0 + sub).cumprod()
        tot_ret = (float(eq.iloc[-1]) - 1.0) * 100.0
        mdd = float(compute_drawdown_series(eq).min()) * 100.0
        sub_assets = clean.loc[sub.index]
        worst_sym = min(symbols, key=lambda sym: float((1.0 + sub_assets[sym]).prod() - 1.0))
        worst_sym_ret = (float((1.0 + sub_assets[worst_sym]).prod()) - 1.0) * 100.0
        episodes.append(
            {
                "id": "worst_63d",
                "name": "Worst Empirical Quarter (63D)",
                "description": "Rolling worst 63-trading-day return observed in the actual DuckDB history.",
                "start_date": sub.index[0].strftime("%Y-%m-%d"),
                "end_date": sub.index[-1].strftime("%Y-%m-%d"),
                "trading_days": int(len(sub)),
                "portfolio_return_pct": round(tot_ret, 2),
                "portfolio_pnl": round(initial_capital * (tot_ret / 100.0), 2),
                "max_drawdown_pct": round(mdd, 2),
                "worst_asset": worst_sym,
                "worst_asset_return_pct": round(worst_sym_ret, 2),
            }
        )

    # 2. Hypothetical factor shock calculation
    bucket_shock = {
        "us": us_shock_pct / 100.0,
        "idx": idx_shock_pct / 100.0,
        "crypto": crypto_shock_pct / 100.0,
        "defensive": defensive_shock_pct / 100.0,
        "fx": usdidr_shock_pct / 100.0,
    }
    fx_shock = usdidr_shock_pct / 100.0  # +10% means USD strengthens 10% vs IDR

    asset_impacts: list[dict[str, Any]] = []
    total_shock_dec = 0.0
    for idx, sym in enumerate(symbols):
        m = meta_map.get(sym, {})
        bucket = _classify_shock_bucket(sym, m.get("asset_class", ""), m.get("currency", "USD"))
        raw_sh = bucket_shock[bucket]
        cur = m.get("currency", "USD")
        eff_sh = raw_sh
        if base_currency == "USD" and cur == "IDR" and sym != "USDIDR=X":
            eff_sh = (1.0 + raw_sh) / max(1.0 + fx_shock, 0.25) - 1.0
        elif base_currency == "IDR" and cur == "USD":
            eff_sh = (1.0 + raw_sh) * (1.0 + fx_shock) - 1.0
        contrib_dec = float(w[idx]) * eff_sh
        total_shock_dec += contrib_dec
        asset_impacts.append(
            {
                "symbol": sym,
                "bucket": bucket.upper(),
                "weight_pct": round(float(w[idx]) * 100.0, 2),
                "applied_shock_pct": round(eff_sh * 100.0, 2),
                "pnl_contribution_pct": round(contrib_dec * 100.0, 2),
                "pnl_amount": round(initial_capital * contrib_dec, 2),
            }
        )

    return {
        "symbols": symbols,
        "weighting": weighting,
        "base_currency": base_currency,
        "initial_capital": initial_capital,
        "historical_episodes": episodes,
        "hypothetical_shock": {
            "inputs": {
                "us_shock_pct": us_shock_pct,
                "idx_shock_pct": idx_shock_pct,
                "crypto_shock_pct": crypto_shock_pct,
                "defensive_shock_pct": defensive_shock_pct,
                "usdidr_shock_pct": usdidr_shock_pct,
            },
            "portfolio_impact_pct": round(total_shock_dec * 100.0, 2),
            "portfolio_pnl": round(initial_capital * total_shock_dec, 2),
            "post_shock_equity": round(initial_capital * (1.0 + total_shock_dec), 2),
            "asset_impacts": asset_impacts,
        },
    }
