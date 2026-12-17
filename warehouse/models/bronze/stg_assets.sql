SELECT
    symbol,
    name AS asset_name,
    asset_class,
    exchange,
    currency,
    annualization_days,
    benchmark_symbol
FROM {{ source('finpulse_raw', 'assets') }}
