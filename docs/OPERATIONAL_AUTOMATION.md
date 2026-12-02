# TERRALERT Operational Automation

## Execution environments

- .venv-science: scientific worker, weather, FWI,
  thermal extremes, anomaly monitoring and ingestion.
- .venv-flood: Amrou's hybrid flood pipeline.
- backend/.venv: FastAPI backend.

## Execution commands

Forecast refresh:
python -m scripts.run_scientific_pipeline --forecasts-only

Satellite refresh:
python -m scripts.run_scientific_pipeline --satellite-only

Daily observations and model monitoring:
python -m scripts.run_scientific_pipeline --skip-forecasts

Run these commands using the scientific environment.

## Recommended schedule

- Multihazard forecasts: every 3 hours.
- NASA FIRMS: every hour.
- Historical observations and MLOps: daily.
- PostGIS ingestion: after successful validation.
- MLflow tracking: each scientific execution.

## Configuration

Configure a private .env using .env.example.
Earth Engine authentication and a NASA FIRMS MAP_KEY
are required for their respective collection workflows.

The flood interpreter can be configured through
TERRALERT_FLOOD_PYTHON.

Ubuntu systemd timers are configured locally and
must be installed separately on each deployment.

## Scientific safeguards

- Public alerts remain disabled.
- Flood assessments are experimental.
- Automatic model promotion remains disabled.
- Observation collection retains its configured lag.
- Model drift monitoring does not establish accuracy.
