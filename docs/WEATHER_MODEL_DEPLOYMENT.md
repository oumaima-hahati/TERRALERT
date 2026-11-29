# TERRALERT — Weather Model Deployment

## Isolation Forest
- Model: isolation_forest.joblib
- Manifest: model_manifest.json
- Predictions: weather_anomalies_2024_2025.csv
- Historical weather: NASA POWER + CHIRPS, 2001–2025
- Python version: 3.12.3 in the tested environment

## Fire Weather Index
- Package: cffdrs
- Version: 0.3.0
- Install the pinned cffdrs Git revision with `python -m pip install -r requirements-science.txt` in the scientific worker environment. See [Scientific integration](SCIENTIFIC_INTEGRATION.md).
- Latest included forecast: fwi_forecast_20261127T174202Z.csv

## Important
- Isolation Forest is for weather anomaly detection.
- FWI is calculated using a deterministic scientific method.
- Forecast outputs are research-only.
- Public notifications must remain disabled.
- Verify dependencies and model compatibility before deployment.
