# TERRALERT scientific integration

The dashboard covers the 11 monitored communes of Tangier. Its scientific
views use the published NASA POWER and CHIRPS daily archive (2001–2025),
Isolation Forest v1.0.0, and current research forecasts. Official alerts,
satellite thermal detections, wildfire weather, and statistical anomalies
have separate contracts.

## Install and verify the release

Run these from the root of the feature-branch checkout:

```bash
git lfs install --local
git lfs pull
git lfs fsck
sha256sum data/weather/processed/daily_weather_nasa_chirps_2001_2025.csv \
  weather_anomaly/.local/isolation_forest.joblib
python3.12 -m venv .venv-science
.venv-science/bin/python -m pip install -r requirements-science.txt
.venv-science/bin/python -m weather_anomaly.versioning
npm --prefix frontend ci
```

The weather checksum is
`30e26772b3a0668f8fd87356575892399b232517a379a73dfad3b71fa4ab0a70`.
The model checksum is
`680c04989b0ea6b5c30a48a7812805736731c9f11d8bc0a0d68eee4d2ef8445b`.
A checkout with LFS pointers cannot validate either product. The scientific
requirements pin the team's cffdrs revision and the verified model stack.
The existing FastAPI environment has separate dependencies.

Start FastAPI with the existing backend environment and database settings:

```bash
.venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8010
```

Append `--env-file backend/.env` if your local backend uses that file.
In a second terminal, set the Vite proxy explicitly:

```bash
TERRALERT_BACKEND_URL=http://127.0.0.1:8010 \
  npm --prefix frontend run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

Open http://127.0.0.1:5174. The archive and verified anomaly outputs can be
read directly from the checkout. Existing separately sourced observations are
retained in their own series when the database provides them.

For hosted GeoAI, configure the provider on the server as described in
[Monitoring stability](MONITORING_STABILITY.md). A centralized API can call a
hosted model or a loopback Ollama process on the same server. Teammates open
the frontend without installing a language model. Keep provider credentials
in the existing private backend environment or in a deployment secret store.

## Validate and publish research forecasts

These commands perform file and provider operations. The worker opens a
database connection only when explicitly invoked with `--apply-archive`:

```bash
.venv-science/bin/python -m scripts.ingest_weather_archive
.venv-science/bin/python -m scripts.run_scientific_pipeline --skip-forecasts
.venv-science/bin/python -m scripts.run_scientific_pipeline
```

The worker verifies the historical weather and the exact v1.0.0 model before
using the team's daily feature preparation and prediction code. It publishes a
new result only when the approved inputs change or a published result needs
repair. Inference uses the 2001–2020 historical baseline and the 2024–2025
daily product. There is no compatible newer validated daily feature feed in
this release.

The same worker invokes the existing forecast runner for Open-Meteo, 24/72h
rainfall, thermal thresholds, cffdrs FWI, research signals, and forecast GIS.
It retains the previous complete publication if a run fails. The publication
records file hashes, run timestamps and status. Captured forecast steps and
worker summaries are under `logs/forecast/` and `logs/science/`.
The versioned output and charts preserve the existing thresholds and
research-only status. FIRMS runs when a server-side `FIRMS_MAP_KEY` is available.
See `deploy/systemd/terralert-forecast.service` for the optional schedule.
Install the unit only on the intended worker host and adjust its checkout path.

## Rainfall forecast totals

The 24-hour and 72-hour rainfall totals sum Open-Meteo hourly
precipitation amounts in millimetres. A window starts at the first
whole UTC hour after retrieval. Every required hour must be present.
Published results include the retrieval timestamp and window bounds.
Forecast rainfall describes precipitation. Flood probability requires
a separate validated flood product.

## FIRMS detection confidence

NASA FIRMS VIIRS satellite confidence is shown as Low, Nominal, or High.
These categories describe the upstream thermal detection; unknown
confidence remains unavailable. The live map keeps detections acquired
within the past 24 hours and located inside a monitored commune.
Fire radiative power is reported in megawatts when provided. A satellite
detection does not establish a confirmed wildfire or an issued warning.

## PostGIS ingestion

The importer stages all rows in one transaction and uses the existing unique
key from migration 001. It preserves other sources, inserts a verified
release once and rolls back if a matching key contains different data.

Only after approval for a specific database, set
`TERRALERT_ARCHIVE_DATABASE_URL` to its connection string and run:

```bash
.venv-science/bin/python -m scripts.ingest_weather_archive --apply
```

In an isolated PostGIS 3.5 database the first run inserted 100,441 rows and the
second run inserted zero. The retained coverage was 11 communes from
2001-01-01 through 2025-12-31. The operational database was untouched.

## Verification scope

Monthly, seasonal and annual rainfall totals require every day in the selected
bucket. Minimum and maximum temperatures aggregate as extrema. Other available
variables aggregate as means. Anomaly comparisons use the documented model
threshold and expose the number of scored days. Future flood products still
require an approved scientifically validated release. Existing MLflow
identifiers are preserved. Deployment of the centralized model and live FIRMS
credentials are environment setup steps.
