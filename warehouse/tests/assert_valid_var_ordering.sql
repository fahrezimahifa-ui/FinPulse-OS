-- Singular dbt test: CVaR (Expected Shortfall) must always be at least as extreme as VaR
SELECT
    symbol,
    hist_var_95_pct,
    hist_cvar_95_pct,
    hist_var_99_pct,
    hist_cvar_99_pct
FROM {{ ref('mart_asset_scorecard') }}
WHERE hist_cvar_95_pct > hist_var_95_pct + 0.01
   OR hist_cvar_99_pct > hist_var_99_pct + 0.01
   OR hist_var_99_pct > hist_var_95_pct + 0.01
