
# TERRALERT Flood - Validation Summary

Status: EXPERIMENTAL

- XGBoost model with 34 predictors.
- 3444 historical training observations.
- Three historical flood events.
- Mean event-based accuracy: 92.27%.
- Mean event-based F1: 74.46%.
- Mean average precision: 90.71%.
- Spatial independence evaluation incomplete.
- December 2022 qualitative visual review performed.
- Elevated historical scores correspond visually
  to documented flood locations, but spatial
  discrimination remains limited.
- 19 prediction cells and 72-hour forecasts.
- Synthetic dry, light and moderate scenarios:
  zero alert candidates.
- Synthetic heavy and extreme scenarios:
  18 of 19 alert candidates.
- Five synthetic GIS layers loaded in QGIS.
- Rainfall screening thresholds are provisional.
- Raw model scores are uncalibrated.
- Historical land-cover fallback remains provisional.
- Public alerts remain disabled.

Synthetic tests verify software behaviour,
not real-world flood forecasting accuracy.

Backend, frontend and scheduled deployment
remain pending team integration.
