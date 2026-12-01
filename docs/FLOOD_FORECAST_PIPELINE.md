# TERRALERT experimental flood pipeline

Model: 20261130T134859779149Z. Frozen binary threshold: 0.5. No public alerts.

Run: 20261130T151748516853Z

Stages: {
  "local_GIS": "SUCCESS",
  "activation_software_checks": "SUCCESS",
  "threshold_diagnostics": "SUCCESS",
  "live_forecast": "SUCCESS",
  "commune_map": "SUCCESS",
  "historical_validation_preparation": "SKIPPED_BY_REQUEST",
  "existing_automated_tests": "SUCCESS",
  "scientific_visual_review": "PENDING_HUMAN_REVIEW",
  "backend_frontend": "PENDING_TEAM_INTEGRATION",
  "github_push": "NOT_PERFORMED"
}

- Existing 34-predictor model, no retraining or MFD recomputation.
- Missing known-land elevation is replaced by zero and counted.
- Local land-cover class crosswalk is UNVERIFIED; uncovered areas use flagged 2009 fallback only for this prototype, not approved operational use. Existing MFD and slope/distance statistics may have different masks.
- Open-Meteo preceding-hour sums, rolling 1/3/6/12/24/48/72h ending at valid time. Antecedent API values are weather-model estimates, not verified observations. Forecast/IMERG domain transfer and exact flood timing not validated.
- Scores are uncalibrated; elevated means above frozen model threshold, not an official warning. Raw scores remain unchanged. Provisional rainfall screening: DGM ONEE bulletin 10/30 mm per 12h (https://extranet.marocmeteo.ma/ftp/catalogues/onep/generale/Special_ONEP_48H.pdf); Pepin and Hammouda 2012 Table 3 (https://www.agrimaroc.org/index.php/Actes_IAVH2/article/view/279), 2-year and 10-year IDF depths at 1h and 3h. These are meteorological screening references, not validated flood thresholds. Alert candidates require level >=3 and model score >= frozen threshold. No public alerts. Long-duration saturation and sub-hourly bursts are not fully represented. Use hazard_display_status, not raw flood_score, for the warning layer. This screening does not fix the model or rule out other flood mechanisms.
- Maps show full prediction grid cells, not inundation boundaries. Commune maximum score is an experimental aggregation.
- Historical maps use present/provisional local static predictors; PAST_FLOODS is visual-only, not used in threshold selection or quantitative scoring. No automatic scientific approval.
- Three training events; spatial independence incomplete; prior coastal GIS consistency unresolved.
- For repeat live runs: python complete_flood_pipeline.py --forecast-only --reuse-static. Schedule only after review.
- Team integration: consume flood_forecast.geojson or commune_forecast.geojson by valid_at_utc, expose raw scores, hazard_display_status, meteorological_activation, model version, coverage and unavailable status; never publish automatic warnings.
