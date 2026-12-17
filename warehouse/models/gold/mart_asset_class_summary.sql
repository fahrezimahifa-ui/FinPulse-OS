SELECT
    asset_class,
    COUNT(*) AS asset_count,
    ROUND(AVG(mom_1m_pct), 2) AS avg_mom_1m_pct,
    ROUND(AVG(mom_3m_pct), 2) AS avg_mom_3m_pct,
    ROUND(AVG(mom_1y_pct), 2) AS avg_mom_1y_pct,
    ROUND(AVG(vol_63d_pct), 2) AS avg_vol_63d_pct,
    ROUND(AVG(sharpe_1y), 2) AS avg_sharpe_1y,
    ROUND(AVG(hist_var_95_pct), 2) AS avg_var_95_pct,
    ROUND(AVG(hist_cvar_95_pct), 2) AS avg_cvar_95_pct,
    SUM(CASE WHEN trend_regime = 'Above 200D SMA' THEN 1 ELSE 0 END) AS assets_above_200d
FROM {{ ref('mart_asset_scorecard') }}
GROUP BY asset_class
ORDER BY asset_class
