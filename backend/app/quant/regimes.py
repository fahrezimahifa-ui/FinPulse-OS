"""Gaussian Hidden Markov Model (HMM) Market Regime Detection engine.

High-speed pure NumPy scaled Baum-Welch EM + Viterbi decoding over 2D market
observations [daily_return, 10d_realized_volatility]. Classifies hidden
states into canonical institutional regimes sorted by volatility:
  0 -> Bull / Low-Vol
  1 -> Transitional
  2 -> Stress / High-Vol

Also provides `compute_causal_regime_probabilities()` using strictly forward-only
filtering (alpha_t) with rolling periodic refits so trading strategies can gate
exposure on high-volatility regimes with zero lookahead bias.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

REGIME_LABELS_3 = ("Bull / Low-Vol", "Transitional", "Stress / High-Vol")
REGIME_LABELS_2 = ("Low-Vol Regime", "High-Vol Stress")


def _gaussian_log_likelihood(X: np.ndarray, means: np.ndarray, variances: np.ndarray) -> np.ndarray:
    """Vectorized diagonal multivariate Gaussian log p(x_t | state k) for T x K."""
    D = X.shape[1]
    vars_safe = np.maximum(variances, 1e-5)  # (K, D)
    const = D * math.log(2.0 * math.pi)
    log_det = np.sum(np.log(vars_safe), axis=1)  # (K,)
    # Broadcast: X[:, None, :] -> (T, 1, D), means[None, :, :] -> (1, K, D)
    diff = X[:, None, :] - means[None, :, :]
    quad = np.sum((diff * diff) / vars_safe[None, :, :], axis=2)  # (T, K)
    return -0.5 * (const + log_det[None, :] + quad)


def _scaled_forward_backward(
    B_scaled: np.ndarray,
    pi: np.ndarray,
    A: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Ultra-fast Rabiner scaled forward-backward pass returning `(alpha, beta, c)`.

    Uses specialized scalar loops for K=2 and K=3 to eliminate per-bar NumPy
    dispatch overhead (~10x faster than small-vector NumPy matmuls in Python loops).
    """
    T, K = B_scaled.shape
    if K == 3:
        b_list = B_scaled.tolist()
        a00, a01, a02 = float(A[0, 0]), float(A[0, 1]), float(A[0, 2])
        a10, a11, a12 = float(A[1, 0]), float(A[1, 1]), float(A[1, 2])
        a20, a21, a22 = float(A[2, 0]), float(A[2, 1]), float(A[2, 2])

        b0 = b_list[0]
        al0 = float(pi[0]) * b0[0]
        al1 = float(pi[1]) * b0[1]
        al2 = float(pi[2]) * b0[2]
        s = al0 + al1 + al2
        if s <= 1e-300:
            s = 1e-300
            al0 = al1 = al2 = s / 3.0
        inv = 1.0 / s
        al0 *= inv
        al1 *= inv
        al2 *= inv

        alpha_list = [[al0, al1, al2]]
        c_list = [s]

        for t in range(1, T):
            bt = b_list[t]
            n0 = (al0 * a00 + al1 * a10 + al2 * a20) * bt[0]
            n1 = (al0 * a01 + al1 * a11 + al2 * a21) * bt[1]
            n2 = (al0 * a02 + al1 * a12 + al2 * a22) * bt[2]
            s = n0 + n1 + n2
            if s <= 1e-300:
                s = 1e-300
                n0 = n1 = n2 = s / 3.0
            inv = 1.0 / s
            al0 = n0 * inv
            al1 = n1 * inv
            al2 = n2 * inv
            alpha_list.append([al0, al1, al2])
            c_list.append(s)

        beta_list: list[list[float]] = [[1.0, 1.0, 1.0]] * T
        be0 = be1 = be2 = 1.0
        for t in range(T - 2, -1, -1):
            bn = b_list[t + 1]
            inv_c = 1.0 / c_list[t + 1]
            w0 = bn[0] * be0
            w1 = bn[1] * be1
            w2 = bn[2] * be2
            be0 = (a00 * w0 + a01 * w1 + a02 * w2) * inv_c
            be1 = (a10 * w0 + a11 * w1 + a12 * w2) * inv_c
            be2 = (a20 * w0 + a21 * w1 + a22 * w2) * inv_c
            beta_list[t] = [be0, be1, be2]

        return (
            np.asarray(alpha_list, dtype=np.float64),
            np.asarray(beta_list, dtype=np.float64),
            np.asarray(c_list, dtype=np.float64),
        )

    if K == 2:
        b_list = B_scaled.tolist()
        a00, a01 = float(A[0, 0]), float(A[0, 1])
        a10, a11 = float(A[1, 0]), float(A[1, 1])

        b0 = b_list[0]
        al0 = float(pi[0]) * b0[0]
        al1 = float(pi[1]) * b0[1]
        s = al0 + al1
        if s <= 1e-300:
            s = 1e-300
            al0 = al1 = s * 0.5
        inv = 1.0 / s
        al0 *= inv
        al1 *= inv

        alpha_list = [[al0, al1]]
        c_list = [s]

        for t in range(1, T):
            bt = b_list[t]
            n0 = (al0 * a00 + al1 * a10) * bt[0]
            n1 = (al0 * a01 + al1 * a11) * bt[1]
            s = n0 + n1
            if s <= 1e-300:
                s = 1e-300
                n0 = n1 = s * 0.5
            inv = 1.0 / s
            al0 = n0 * inv
            al1 = n1 * inv
            alpha_list.append([al0, al1])
            c_list.append(s)

        beta_list = [[1.0, 1.0]] * T
        be0 = be1 = 1.0
        for t in range(T - 2, -1, -1):
            bn = b_list[t + 1]
            inv_c = 1.0 / c_list[t + 1]
            w0 = bn[0] * be0
            w1 = bn[1] * be1
            be0 = (a00 * w0 + a01 * w1) * inv_c
            be1 = (a10 * w0 + a11 * w1) * inv_c
            beta_list[t] = [be0, be1]

        return (
            np.asarray(alpha_list, dtype=np.float64),
            np.asarray(beta_list, dtype=np.float64),
            np.asarray(c_list, dtype=np.float64),
        )

    # Generic fallback for arbitrary K
    alpha = np.empty((T, K), dtype=np.float64)
    beta = np.ones((T, K), dtype=np.float64)
    c = np.empty(T, dtype=np.float64)
    a0 = pi * B_scaled[0]
    s0 = float(a0.sum()) or 1e-300
    c[0] = s0
    alpha[0] = a0 / s0
    for t in range(1, T):
        at = (alpha[t - 1] @ A) * B_scaled[t]
        st = float(at.sum()) or 1e-300
        c[t] = st
        alpha[t] = at / st
    for t in range(T - 2, -1, -1):
        beta[t] = (A @ (B_scaled[t + 1] * beta[t + 1])) / c[t + 1]
    return alpha, beta, c


def _scaled_forward_pass(
    B_scaled: np.ndarray,
    pi: np.ndarray,
    A: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """Rabiner scaled forward pass returning normalized alpha (T, K) and scale factors c (T,)."""
    alpha, _, c = _scaled_forward_backward(B_scaled, pi, A)
    return alpha, c


def _fit_gaussian_hmm(
    X: np.ndarray,
    n_states: int = 3,
    max_iter: int = 60,
    tol: float = 1e-4,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Fit diagonal-covariance Gaussian HMM via scaled Baum-Welch EM + Viterbi.

    Returns `(viterbi_states, smoothed_gamma, filtered_alpha, A, means, variances, pi)`.
    """
    T, D = X.shape
    K = n_states

    # Deterministic quantile-based initialization along volatility feature (col 1)
    quantiles = np.linspace(0.0, 1.0, K + 1)
    edges = np.quantile(X[:, 1], quantiles)
    means = np.zeros((K, D), dtype=np.float64)
    variances = np.ones((K, D), dtype=np.float64)
    for k in range(K):
        lo, hi = edges[k], edges[k + 1]
        mask = (X[:, 1] >= lo) & (X[:, 1] <= hi if k == K - 1 else X[:, 1] < hi)
        if np.sum(mask) >= 3:
            means[k] = np.mean(X[mask], axis=0)
            variances[k] = np.maximum(np.var(X[mask], axis=0), 0.05)
        else:
            means[k] = np.mean(X, axis=0) + (k - (K - 1) / 2.0) * 0.5
            variances[k] = np.maximum(np.var(X, axis=0), 0.1)

    pi = np.full(K, 1.0 / K, dtype=np.float64)
    A = np.full((K, K), 0.05 / max(K - 1, 1), dtype=np.float64)
    np.fill_diagonal(A, 0.95)

    prev_ll = -np.inf
    gamma = np.full((T, K), 1.0 / K, dtype=np.float64)
    alpha = np.full((T, K), 1.0 / K, dtype=np.float64)
    beta = np.ones((T, K), dtype=np.float64)

    for _ in range(max_iter):
        log_B = _gaussian_log_likelihood(X, means, variances)
        # Shift each row by row-max before exp to prevent float underflow cleanly
        row_max = np.max(log_B, axis=1)
        B_scaled = np.exp(log_B - row_max[:, None])

        # 1 & 2. Ultra-fast scaled forward-backward pass
        alpha, beta, c = _scaled_forward_backward(B_scaled, pi, A)
        ll = float(np.sum(np.log(c) + row_max))

        # 3. Smoothed posteriors gamma_t(k) = alpha_t(k) * beta_t(k)
        gamma = alpha * beta
        gamma_sums = np.maximum(gamma.sum(axis=1, keepdims=True), 1e-300)
        gamma /= gamma_sums

        # 4. Vectorized expected transition counts xi_sum = sum_t xi_t(i, j)
        # xi_t(i, j) = alpha_t(i) * A(i, j) * B_scaled[t+1, j] * beta[t+1, j] / c[t+1]
        weighted_next = (B_scaled[1:] * beta[1:]) / c[1:, None]  # (T-1, K)
        xi_sum = (alpha[:-1].T @ weighted_next) * A  # (K, K)

        # 5. M-step
        pi = np.maximum(gamma[0], 1e-6)
        pi /= pi.sum()

        row_sums = np.maximum(xi_sum.sum(axis=1, keepdims=True), 1e-9)
        A = np.maximum(xi_sum / row_sums, 1e-6)
        A /= A.sum(axis=1, keepdims=True)

        Nk = np.maximum(gamma.sum(axis=0), 1e-6)  # (K,)
        means = (gamma.T @ X) / Nk[:, None]  # (K, D)
        diff = X[:, None, :] - means[None, :, :]  # (T, K, D)
        variances = np.maximum(np.sum(gamma[:, :, None] * (diff * diff), axis=0) / Nk[:, None], 0.02)

        if abs(ll - prev_ll) < tol:
            break
        prev_ll = ll

    # Final forward pass with converged parameters so alpha matches converged model
    log_B = _gaussian_log_likelihood(X, means, variances)
    row_max = np.max(log_B, axis=1)
    B_scaled = np.exp(log_B - row_max[:, None])
    alpha, _ = _scaled_forward_pass(B_scaled, pi, A)

    # Viterbi decoding in log-space (fast KxK vectorized inner step)
    log_pi = np.log(np.maximum(pi, 1e-12))
    log_A = np.log(np.maximum(A, 1e-12))
    delta = np.empty((T, K), dtype=np.float64)
    psi = np.zeros((T, K), dtype=np.int64)
    delta[0] = log_pi + log_B[0]
    ar_k = np.arange(K)
    for t in range(1, T):
        scores = delta[t - 1][:, None] + log_A
        best_prev = np.argmax(scores, axis=0)
        psi[t] = best_prev
        delta[t] = scores[best_prev, ar_k] + log_B[t]

    states = np.zeros(T, dtype=np.int64)
    states[-1] = int(np.argmax(delta[-1]))
    for t in range(T - 2, -1, -1):
        states[t] = psi[t + 1, states[t + 1]]

    return states, gamma, alpha, A, means, variances, pi


def _canonical_state_order(
    raw_states: np.ndarray,
    raw_vol: np.ndarray,
    n_states: int,
    means: np.ndarray | None = None,
) -> list[int]:
    """Order hidden states from lowest realized volatility (0) to highest (K-1)."""
    state_vols: list[tuple[float, int]] = []
    for k in range(n_states):
        mask = raw_states == k
        if np.any(mask):
            v = float(np.mean(raw_vol[mask]))
        elif means is not None:
            v = float(means[k, 1])
        else:
            v = float(k)
        state_vols.append((v, k))
    return [old_k for _, old_k in sorted(state_vols, key=lambda x: x[0])]


def compute_causal_regime_probabilities(
    df: pd.DataFrame,
    *,
    n_states: int = 3,
    warmup_bars: int = 126,
    refit_every: int = 21,
) -> pd.DataFrame:
    """Strictly causal forward-only HMM stress probability aligned to `df.index`.

    Invariant: For every bar `t`, `causal_stress_prob[t]` depends ONLY on `df.iloc[:t+1]`.
    Parameters `(A, means, variances, pi)` are re-estimated only at causal checkpoints
    (`warmup_bars`, `warmup_bars + refit_every`, ...) using strictly past data `0..t`,
    and stepped forward bar-by-bar using only the forward recursion `alpha_t`.
    """
    n = len(df)
    out = pd.DataFrame(
        {
            "causal_stress_prob": np.zeros(n, dtype=np.float64),
            "causal_state_id": np.zeros(n, dtype=np.int64),
            "causal_ready": np.zeros(n, dtype=bool),
        },
        index=df.index,
    )
    if n <= warmup_bars + 12:
        return out

    close = df["close"].astype(float)
    daily_ret = close.pct_change()
    vol_10d = daily_ret.rolling(10, min_periods=10).std(ddof=1)

    ret_arr = daily_ret.to_numpy(dtype=np.float64)
    vol_arr = vol_10d.to_numpy(dtype=np.float64)

    valid_mask = np.isfinite(ret_arr) & np.isfinite(vol_arr)
    valid_indices = np.flatnonzero(valid_mask)
    if len(valid_indices) <= warmup_bars:
        return out

    raw_X_all = np.column_stack([ret_arr[valid_indices], vol_arr[valid_indices]])

    stress_probs = np.zeros(n, dtype=np.float64)
    state_ids = np.zeros(n, dtype=np.int64)
    ready = np.zeros(n, dtype=bool)

    # Current causal HMM state
    cur_mean: np.ndarray | None = None
    cur_std: np.ndarray | None = None
    cur_A: np.ndarray | None = None
    cur_means: np.ndarray | None = None
    cur_vars: np.ndarray | None = None
    cur_alpha: np.ndarray | None = None

    for pos in range(warmup_bars - 1, len(valid_indices)):
        orig_idx = int(valid_indices[pos])
        need_refit = (pos == warmup_bars - 1) or ((pos - (warmup_bars - 1)) % refit_every == 0)

        if need_refit:
            window_X = raw_X_all[: pos + 1]
            cur_mean = np.mean(window_X, axis=0)
            cur_std = np.maximum(np.std(window_X, axis=0), 1e-8)
            X_norm = (window_X - cur_mean) / cur_std

            raw_states, _, raw_alpha, raw_A, raw_means, raw_vars, _ = _fit_gaussian_hmm(
                X_norm, n_states=n_states, max_iter=35, tol=2e-4
            )
            order = _canonical_state_order(raw_states, window_X[:, 1], n_states, raw_means)
            cur_A = raw_A[np.ix_(order, order)]
            cur_means = raw_means[order]
            cur_vars = raw_vars[order]
            cur_alpha = raw_alpha[-1, order].copy()
        else:
            assert cur_mean is not None and cur_std is not None
            assert cur_A is not None and cur_means is not None and cur_vars is not None and cur_alpha is not None
            x_t = ((raw_X_all[pos : pos + 1] - cur_mean) / cur_std)
            log_b_t = _gaussian_log_likelihood(x_t, cur_means, cur_vars)[0]
            b_t = np.exp(log_b_t - np.max(log_b_t))
            pred = (cur_alpha @ cur_A) * b_t
            s = float(pred.sum())
            cur_alpha = (pred / s) if s > 1e-300 else np.full(n_states, 1.0 / n_states)

        stress_probs[orig_idx] = float(cur_alpha[-1])
        state_ids[orig_idx] = int(np.argmax(cur_alpha))
        ready[orig_idx] = True

    out["causal_stress_prob"] = stress_probs
    out["causal_state_id"] = state_ids
    out["causal_ready"] = ready
    return out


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

    raw_X = valid[["daily_return", "vol_10d"]].to_numpy(dtype=np.float64)
    x_mean = np.mean(raw_X, axis=0)
    x_std = np.maximum(np.std(raw_X, axis=0), 1e-8)
    X_norm = (raw_X - x_mean) / x_std

    raw_states, raw_gamma, raw_alpha, raw_A, raw_means, _, _ = _fit_gaussian_hmm(X_norm, n_states=n_states)

    # Order states canonically from lowest realized volatility to highest realized volatility
    order = _canonical_state_order(raw_states, raw_X[:, 1], n_states, raw_means)
    remap = {old_k: new_k for new_k, old_k in enumerate(order)}

    states = np.array([remap[int(s)] for s in raw_states], dtype=int)
    gamma = raw_gamma[:, order]
    alpha = raw_alpha[:, order]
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
        expected_duration = 1.0 / max(1.0 - stay_prob, 1e-4)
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
            "prob_mid_vol": round(float(gamma[i, 1]) * 100.0, 1) if n_states == 3 else 0.0,
            "prob_high_vol": round(float(gamma[i, -1]) * 100.0, 1),
            "filtered_prob_high_vol": round(float(alpha[i, -1]) * 100.0, 1),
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
            "filtered_probabilities": {labels[k]: round(float(alpha[-1, k]) * 100.0, 1) for k in range(n_states)},
        },
        "regime_stats": regime_stats,
        "transition_matrix": transition_matrix,
        "timeline": timeline,
    }
