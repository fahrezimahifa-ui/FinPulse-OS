WITH base AS (
    SELECT
        p.symbol,
        a.asset_name,
        a.asset_class,
        a.exchange,
        a.currency,
        a.annualization_days,
        p.trade_date,
        p.open,
        p.high,
        p.low,
        p.close,
        p.volume,
        p.daily_return,
        p.log_return,
        AVG(p.close) OVER (
            PARTITION BY p.symbol ORDER BY p.trade_date
            ROWS BETWEEN 19 PRECEDING AND CURRENT ROW
        ) AS sma_20,
        AVG(p.close) OVER (
            PARTITION BY p.symbol ORDER BY p.trade_date
            ROWS BETWEEN 49 PRECEDING AND CURRENT ROW
        ) AS sma_50,
        AVG(p.close) OVER (
            PARTITION BY p.symbol ORDER BY p.trade_date
            ROWS BETWEEN 199 PRECEDING AND CURRENT ROW
        ) AS sma_200,
        STDDEV_SAMP(p.daily_return) OVER (
            PARTITION BY p.symbol ORDER BY p.trade_date
            ROWS BETWEEN 20 PRECEDING AND CURRENT ROW
        ) * SQRT(a.annualization_days) AS realized_vol_21d,
        STDDEV_SAMP(p.daily_return) OVER (
            PARTITION BY p.symbol ORDER BY p.trade_date
            ROWS BETWEEN 62 PRECEDING AND CURRENT ROW
        ) * SQRT(a.annualization_days) AS realized_vol_63d,
        LAG(p.close, 21) OVER (PARTITION BY p.symbol ORDER BY p.trade_date) AS close_21d_ago,
        LAG(p.close, 63) OVER (PARTITION BY p.symbol ORDER BY p.trade_date) AS close_63d_ago,
        CASE
            WHEN a.annualization_days = 365
            THEN LAG(p.close, 365) OVER (PARTITION BY p.symbol ORDER BY p.trade_date)
            ELSE LAG(p.close, 252) OVER (PARTITION BY p.symbol ORDER BY p.trade_date)
        END AS close_1y_ago,
        CASE
            WHEN a.annualization_days = 365
            THEN MAX(p.close) OVER (
                PARTITION BY p.symbol ORDER BY p.trade_date
                ROWS BETWEEN 364 PRECEDING AND CURRENT ROW
            )
            ELSE MAX(p.close) OVER (
                PARTITION BY p.symbol ORDER BY p.trade_date
                ROWS BETWEEN 251 PRECEDING AND CURRENT ROW
            )
        END AS high_52w
    FROM {{ ref('stg_market_prices') }} p
    INNER JOIN {{ ref('stg_assets') }} a ON p.symbol = a.symbol
)
SELECT
    symbol,
    asset_name,
    asset_class,
    exchange,
    currency,
    annualization_days,
    trade_date,
    open,
    high,
    low,
    close,
    volume,
    daily_return,
    log_return,
    sma_20,
    sma_50,
    sma_200,
    realized_vol_21d,
    realized_vol_63d,
    CASE WHEN close_21d_ago > 0 THEN (close / close_21d_ago) - 1.0 ELSE NULL END AS mom_1m,
    CASE WHEN close_63d_ago > 0 THEN (close / close_63d_ago) - 1.0 ELSE NULL END AS mom_3m,
    CASE WHEN close_1y_ago > 0 THEN (close / close_1y_ago) - 1.0 ELSE NULL END AS mom_1y,
    CASE WHEN high_52w > 0 THEN (close / high_52w) - 1.0 ELSE 0.0 END AS drawdown_from_52w_high
FROM base
