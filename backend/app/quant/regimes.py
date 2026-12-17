"""Gaussian Hidden Markov Model (HMM) Market Regime Detection engine.

Pure NumPy/SciPy log-space Baum-Welch EM + Viterbi decoding over 2D market
observations [daily_return, 10d_realized_volatility]. Classifies hidden
states into canonical institutional regimes sorted by volatility:
  0 -> Bull / Low-Vol
  1 -> Transitional
  2 -> Stress / High-Vol
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy.special import logsumexp


REGIME_LABELS_3 = ("Bull / Low-Vol", "Transitional", "Stress / High-Vol")
REGIME_LABELS_2 = ("Low-Vol Regime", "High-Vol Stress")


def _gaussian_log_likelihood(X: np.ndarray, means: np.ndarray, variances: np.ndarray) -> np.ndarray:
    """Compute diagonal multivariate Gaussian log p(x_t | state k) for T x K."""
    T, D = X.shape
    K = means.shape[0]
    log_b = np.empty((T, K), dtype=float)
    const = D * math.log(2.0 * math.pi)
    for k in range(K):
        var_k = np.maximum(variances[k], 1e-5)
        diff = X - means[k]
        log_b[:, k] = -0.5 * (const + np.sum(np.log(var_k)) + np.sum((diff**2) / var_k, axis=1))
    return log_b


def _fit_gaussian_hmm(
    X: np.ndarray,
    n_states: int = 3,
    max_iter: int = 60,
    tol: float = 1e-4,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Fit diagonal-covariance Gaussian HMM via log-space Baum-Welch EM + Viterbi."""
    T, D = X.shape
    K = n_states

    # Deterministic quantile-based initialization along volatility feature (col 1)
    quantiles = np.linspace(0.0, 1.0, K + 1)
    edges = np.quantile(X[:, 1], quantiles)
    means = np.zeros((K, D), dtype=float)
    variances = np.ones((K, D), dtype=float)
    for k in range(K):
        lo, hi = edges[k], edges[k + 1]
        mask = (X[:, 1] >= lo) & (X[:, 1] <= hi if k == K - 1 else X[:, 1] < hi)
        if np.sum(mask) >= 3:
            means[k] = np.mean(X[mask], axis=0)
            variances[k] = np.maximum(np.var(X[mask], axis=0), 0.05)
        else:
            means[k] = np.mean(X, axis=0) + (k - (K - 1) / 2.0) * 0.5
            variances[k] = np.maximum(np.var(X, axis=0), 0.1)

    pi = np.full(K, 1.0 / K, dtype=float)
    A = np.full((K, K), 0.05 / max(K - 1, 1), dtype=float)
    np.fill_diagonal(A, 0.95)

    prev_ll = -np.inf
    gamma = np.full((T, K), 1.0 / K, dtype=float)

    for _ in range(max_iter):
        log_pi = np.log(np.maximum(pi, 1e-12))
        log_A = np.log(np.maximum(A, 1e-12))
        log_B = _gaussian_log_likelihood(X, means, variances)

        # Forward pass (log-space)
        log_alpha = np.empty((T, K), dtype=float)
        log_alpha[0] = log_pi + log_B[0]
        for t in range(1, T):
            log_alpha[t] = logsumexp(log_alpha[t - 1][:, None] + log_A, axis=0) + log_B[t]

        ll = float(logsumexp(log_alpha[-1]))

        # Backward pass (log-space)
        log_beta = np.zeros((T, K), dtype=float)
        for t in range(T - 2, -1, -1):
            log_beta[t] = logsumexp(log_A + log_B[t + 1][None, :] + log_beta[t + 1][None, :], axis=1)

        # State posteriors gamma_t(k)
        log_gamma = log_alpha + log_beta
        log_gamma -= logsumexp(log_gamma, axis=1, keepdims=True)
        gamma = np.exp(log_gamma)

        # Expected transition counts xi
        log_xi_sum = np.full((K, K), -np.inf, dtype=float)
        for t in range(T - 1):
            m = log_alpha[t][:, None] + log_A + log_B[t + 1][None, :] + log_beta[t + 1][None, :] - ll
            log_xi_sum = np.logaddexp(log_xi_sum, m)
        xi_sum = np.exp(log_xi_sum)

        # M-step
        pi = np.maximum(gamma[0], 1e-6)
        pi /= np.sum(pi)

        row_sums = np.maximum(np.sum(xi_sum, axis=1, keepdims=True), 1e-9)
        A = np.maximum(xi_sum / row_sums, 1e-6)
        A /= np.sum(A, axis=1, keepdims=True)

        Nk = np.maximum(np.sum(gamma, axis=0), 1e-6)
        for k in range(K):
            w = gamma[:, k : k + 1]
            means[k] = np.sum(w * X, axis=0) / Nk[k]
            diff = X - means[k]
            variances[k] = np.maximum(np.sum(w * (diff**2), axis=0) / Nk[k], 0.02)

        if abs(ll - prev_ll) < tol:
            break
        prev_ll = ll

    # Viterbi decoding (most likely state sequence)
    log_pi = np.log(np.maximum(pi, 1e-12))
    log_A = np.log(np.maximum(A, 1e-12))
    log_B = _gaussian_log_likelihood(X, means, variances)

    delta = np.empty((T, K), dtype=float)
    psi = np.zeros((T, K), dtype=int)
    delta[0] = log_pi + log_B[0]
    for t in range(1, T):
        scores = delta[t - 1][:, None] + log_A
        psi[t] = np.argmax(scores, axis=0)
        delta[t] = scores[psi[t], np.arange(K)] + log_B[t]

    states = np.zeros(T, dtype=int)
    states[-1] = int(np.argmax(delta[-1]))
    for t in range(T - 2, -1, -1):
        states[t] = psi[t + 1, states[t + 1]]

    return states, gamma, A, means, variances, pi


def detect_market_regimes(
    df: pd.DataFrame,
    *,
    symbol: str,
    n_states: int = 3,
    annualization_days: int = 252,
) -> dict[str, Any]:
    """Fit a Gaussian HMM on daily returns and 10d realized vol, returning labeled regimes."""
    if n_states not in (2, 3):
        raise ValueError("n_states must be 2 or 3.")

    bars = df.sort_values("trade_date").reset_index(drop=True).copy()
    bars["daily_return"] = bars["close"].astype(float).pct_change()
    bars["vol_10d"] = bars["daily_return"].rolling(10, min_periods=10).std(ddof=1)
    bars["vol_21d"] = bars["daily_return"].rolling(21, min_periods=10).std(ddof=1) * math.sqrt(annualization_days)

    valid = bars.dropna(subset=["daily_return", "vol_10d"]).reset_index(drop=True)
    if len(valid) < 80:
        raise ValueError(f"At least 80 valid return bars required for HMM regime detection, got {len(valid)}.")

    raw_X = valid[["daily_return", "vol_10d"]].to_numpy(dtype=float)
    x_mean = np.mean(raw_X, axis=0)
    x_std = np.maximum(np.std(raw_X, axis=0), 1e-8)
    X_norm = (raw_X - x_mean) / x_std

    raw_states, raw_gamma, raw_A, _, _, _ = _fit_gaussian_hmm(X_norm, n_states=n_states)

    # Order states canonically from lowest realized volatility to highest realized volatility
    state_vols = []
    for k in range(n_states):
        mask = raw_states == k
        v = float(np.mean(valid.loc[mask, "vol_10d"])) if np.any(mask) else float(k)
        state_vols.append((v, k))
    order = [old_k for _, old_k in sorted(state_vols, key=lambda x: x[0])]
    remap = {old_k: new_k for new_k, old_k in enumerate(order)}

    states = np.array([remap[s] for s in raw_states], dtype=int)
    gamma = raw_gamma[:, order]
    A = raw_A[np.ix_(order, order)]

    labels = REGIME_LABELS_3 if n_states == 3 else REGIME_LABELS_2

    # Compute per-regime institutional statistics
    regime_stats: list[dict[str, Any]] = []
    for k in range(n_states):
        mask = states == k
        r_k = valid.loc[mask, "daily_return"].to_numpy(dtype=float)
        days_k = int(np.sum(mask))
        pct_days = (days_k / len(states)) * 100.0
        ann_ret = float(np.mean(r_k)) * annualization_days * 100.0 if days_k > 0 else 0.0
        ann_vol = float(np.std(r_k, ddof=1)) * math.sqrt(annualization_days) * 100.0 if days_k > 1 else 0.0
        sharpe_k = (ann_ret / ann_vol) if ann_vol > 1e-6 else 0.0
        stay_prob = float(A[k, k])
        expected_duration = (1.0 / max(1.0 - stay_prob, 1e-4))
        regime_stats.append(
            {
                "state_id": k,
                "label": labels[k],
                "days_count": days_k,
                "share_pct": round(pct_days, 1),
                "annualized_return_pct": round(ann_ret, 2),
                "annualized_vol_pct": round(ann_vol, 2),
                "sharpe_ratio": round(sharpe_k, 2),
                "expected_duration_days": round(min(expected_duration, 999.0), 1),
            }
        )

    transition_matrix = [
        {
            "from_regime": labels[i],
            "probabilities": {labels[j]: round(float(A[i, j]) * 100.0, 1) for j in range(n_states)},
        }
        for i in range(n_states)
    ]

    dates_str = [pd.Timestamp(d).strftime("%Y-%m-%d") for d in valid["trade_date"]]
    closes = valid["close"].to_numpy(dtype=float)
    vols_21d = valid["vol_21d"].fillna(0.0).to_numpy(dtype=float)
    rets = valid["daily_return"].to_numpy(dtype=float)

    step = len(dates_str) // 700 + 1 if len(dates_str) > 700 else 1
    timeline = [
        {
            "date": dates_str[i],
            "close": round(float(closes[i]), 4),
            "daily_return_pct": round(float(rets[i]) * 100.0, 2),
            "realized_vol_21d_pct": round(float(vols_21d[i]) * 100.0, 2),
            "state_id": int(states[i]),
            "regime": labels[int(states[i])],
            "prob_low_vol": round(float(gamma[i, 0]) * 100.0, 1),
            "prob_high_vol": round(float(gamma[i, -1]) * 100.0, 1),
        }
        for i in range(len(dates_str))
        if i % step == 0 or i == len(dates_str) - 1
    ]

    latest_state = int(states[-1])
    return {
        "symbol": symbol,
        "n_states": n_states,
        "start_date": dates_str[0],
        "end_date": dates_str[-1],
        "bars_count": len(valid),
        "current_regime": {
            "state_id": latest_state,
            "label": labels[latest_state],
            "as_of_date": dates_str[-1],
            "probabilities": {labels[k]: round(float(gamma[-1, k]) * 100.0, 1) for k in range(n_states)},
        },
        "regime_stats": regime_stats,
        "transition_matrix": transition_matrix,
        "timeline": timeline,
    }
