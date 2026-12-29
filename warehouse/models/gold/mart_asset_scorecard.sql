WITH ranked AS (
    SELECT
        *,
        ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY trade_date DESC) AS rn_desc
    FROM {{ ref('int_asset_analytics') }}
),
trailing_1y AS (
    SELECT
        symbol,
        AVG(daily_return) AS mean_ret_1y,
        STDDEV_SAMP(daily_return) AS std_ret_1y,
        QUANTILE_CONT(daily_return, 0.05) AS var_95_daily,
        QUANTILE_CONT(daily_return, 0.01) AS var_99_daily
    FROM ranked
    WHERE rn_desc <= annualization_days AND daily_return IS NOT NULL
    GROUP BY symbol
),
cvar_1y AS (
    SELECT
        r.symbol,
        AVG(CASE WHEN r.daily_return <= t.var_95_daily THEN r.daily_return END) AS cvar_95_daily,
        AVG(CASE WHEN r.daily_return <= t.var_99_daily THEN r.daily_return END) AS cvar_99_daily
    FROM ranked r
    INNER JOIN trailing_1y t ON r.symbol = t.symbol
    WHERE r.rn_desc <= r.annualization_days AND r.daily_return IS NOT NULL
    GROUP BY r.symbol
),
latest AS (
    SELECT * FROM ranked WHERE rn_desc = 1
)
SELECT
    l.symbol,
    l.asset_name,
    l.asset_class,
    l.exchange,
    l.currency,
    l.annualization_days,
    l.trade_date AS as_of_date,
    ROUND(l.close, 4) AS latest_close,
    ROUND(l.mom_1m * 100.0, 2) AS mom_1m_pct,
    ROUND(l.mom_3m * 100.0, 2) AS mom_3m_pct,
    ROUND(l.mom_1y * 100.0, 2) AS mom_1y_pct,
    ROUND(l.realized_vol_21d * 100.0, 2) AS vol_21d_pct,
    ROUND(l.realized_vol_63d * 100.0, 2) AS vol_63d_pct,
    ROUND(l.drawdown_from_52w_high * 100.0, 2) AS drawdown_52w_pct,
    ROUND(
        CASE
            WHEN t.std_ret_1y > 1e-9
            THEN (t.mean_ret_1y / t.std_ret_1y) * SQRT(l.annualization_days)
            ELSE 0.0
        END,
        2
    ) AS sharpe_1y,
    ROUND(t.var_95_daily * 100.0, 2) AS hist_var_95_pct,
    ROUND(c.cvar_95_daily * 100.0, 2) AS hist_cvar_95_pct,
    ROUND(t.var_99_daily * 100.0, 2) AS hist_var_99_pct,
    ROUND(c.cvar_99_daily * 100.0, 2) AS hist_cvar_99_pct,
    CASE
        WHEN l.close >= l.sma_200 THEN 'Above 200D SMA'
        ELSE 'Below 200D SMA'
    END AS trend_regime
FROM latest l
LEFT JOIN trailing_1y t ON l.symbol = t.symbol
LEFT JOIN cvar_1y c ON l.symbol = c.symbol
ORDER BY l.asset_class, l.symbol
