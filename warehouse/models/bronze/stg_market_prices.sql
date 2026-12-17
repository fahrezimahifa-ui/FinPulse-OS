SELECT
    p.symbol,
    p.trade_date,
    p.open,
    p.high,
    p.low,
    p.close,
    p.adj_close,
    p.volume,
    p.daily_return,
    CASE
        WHEN p.open > 0 THEN (p.close - p.open) / p.open
        ELSE NULL
    END AS intraday_return,
    CASE
        WHEN p.low > 0 THEN (p.high - p.low) / p.low
        ELSE NULL
    END AS daily_range_pct,
    CASE
        WHEN p.daily_return IS NOT NULL AND (1.0 + p.daily_return) > 0
        THEN LN(1.0 + p.daily_return)
        ELSE NULL
    END AS log_return
FROM {{ source('finpulse_raw', 'clean_daily_prices') }} p
WHERE p.close > 0
