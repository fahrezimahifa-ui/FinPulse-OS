-- Singular dbt test: All gold scorecard prices and volatilities must be positive
SELECT
    symbol,
    latest_close,
    vol_63d_pct
FROM {{ ref('mart_asset_scorecard') }}
WHERE latest_close <= 0 OR vol_63d_pct < 0
