# Operate TERRALERT

TERRALERT serves the 11 monitored communes of Tangier. The scientific worker
keeps the measured archive, meteorological forecasts, historical model scores
and research-stage hazard forecasts in distinct products. The worker never
sends public alerts.

## Interpret the product states

| Product | Meaning |
|---|---|
| NASA POWER + CHIRPS, 2001–2025 | Verified historical archive with complete commune-day coverage. |
| Official communes, MERIT reaches, elevation and slope | Published GIS geometry or derived renderings, checked against the team's source files. GIS verification does not certify hazard predictability. |
| Isolation Forest v1.0.0 | Integrity-checked model artifact. Historical model scores use the documented cutoff and describe statistically unusual weather. |
| Open-Meteo hourly weather and 24/72-hour rainfall | Meteorological forecasts. They carry validity and retrieval times. |
| Heatwave, cold-wave and FWI outlooks and historical FWI | Research products. Existing thresholds and independent-validation limitations apply. |
| MFD contributing area and watershed delineation | The existing provisional labels reflect upstream coverage or delineation uncertainty. |
| FIRMS and the historical MODIS archive | Satellite thermal detections. Confirmed fires and official alerts require their own evidence. |
| Flood ranking and predictive products | Awaiting a validated release. |

The unchanged [sanitized MLflow export](MLFLOW_EXPERIMENT_EXPORT.json) contains
the original run identifiers, parameters and metrics from PR #33. It is a
historical summary. New executions go to the `TERRALERT_Scientific_Worker`
experiment with new MLflow run IDs. The worker logs stage outcomes, the
selected archive and model hashes, captured reports and the historical summary
as a reference artifact. It does not import the summary as MLflow runs.

## Install the local worker

In the feature-branch checkout:

```bash
git lfs install --local
git lfs pull
git lfs fsck
python3.12 -m venv .venv-science
.venv-science/bin/python -m pip install -r requirements-science.txt
.venv-science/bin/python -m weather_anomaly.versioning
.venv-science/bin/python -m scripts.ingest_weather_archive
```

The last command only validates the archive. Run the worker once before
enabling a timer. The default worker operates on files and providers.

```bash
.venv-science/bin/python -m scripts.run_scientific_pipeline
```

For optional local MLflow tracking, run the tracking server in a separate
environment. Supply the following backend worker variable in the private
environment file described below.

```bash
python3.12 -m venv .venv-mlflow
.venv-mlflow/bin/python -m pip install 'mlflow==3.18.0'
mkdir -p logs/mlflow/artifacts
.venv-mlflow/bin/mlflow server --host 127.0.0.1 --port 5500 \
  --backend-store-uri "sqlite:///${PWD}/logs/mlflow/tracking.db" \
  --artifacts-destination "${PWD}/logs/mlflow/artifacts"
```

Set `TERRALERT_MLFLOW_TRACKING_URI=http://127.0.0.1:5500`. View new worker
runs at http://127.0.0.1:5500. A tracking outage is recorded separately from
the status of the validated forecast publication.

### Activate the local schedule

From `$HOME/TERRALERT_GITHUB_REVIEW`:

```bash
install -d -m 700 "$HOME/.config/terralert" "$HOME/.config/systemd/user"
touch "$HOME/.config/terralert/worker.env"
chmod 600 "$HOME/.config/terralert/worker.env"
sed 's|%h/Desktop/TERRALERT|%h/TERRALERT_GITHUB_REVIEW|g' \
  deploy/systemd/terralert-forecast.service > "$HOME/.config/systemd/user/terralert-forecast.service"
install -m 644 deploy/systemd/terralert-forecast.timer "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now terralert-forecast.timer
systemctl --user list-timers terralert-forecast.timer
journalctl --user -u terralert-forecast.service -n 80
```

The timer runs at 07:00 Africa/Casablanca and catches up on a missed run.
It calls the same worker that the container scheduler uses. Configure
`FIRMS_MAP_KEY` in the worker environment when it is available. Use
`python -m scripts.schedule_science --satellite-interval 15` in a dedicated
process for 15-minute validated satellite refreshes.

The worker retries approved weather requests on transient connection and
HTTP failures, then retries an unsuccessful forecast stage once. A failed
run leaves the previous complete publication available during its freshness
window. Use the Alerts page or the read-only `/api/environment/science/runs`
for execution history. Full provider details remain in the worker logs.

### Ingest into an approved PostGIS instance

With a separately approved database that already has migration 001, put its
connection string in the shell as `TERRALERT_ARCHIVE_DATABASE_URL`, then run:

```bash
.venv-science/bin/python -m scripts.ingest_weather_archive --apply
```

The importer is idempotent and checks all matching rows before committing.
The scheduler does not pass this flag. Operational PostGIS changes require
explicit approval.

An extension to the anomaly series needs an approved observation file and
its SHA-256 as `TERRALERT_DAILY_FEED` and `TERRALERT_DAILY_FEED_SHA256`. Use
the archive's daily schema and NASA POWER / CHIRPS v3 provenance, with
complete UTC commune-days starting January 1, 2026. The worker rejects
hourly forecasts, incomplete days, and duplicate commune-date keys. It
keeps the existing 2001–2020 feature baseline, model and threshold.
There is no validated extension in this release.

## Run centralized GeoAI

For an Intel i7-1355U with 16 GB RAM, install [Ollama](https://ollama.com/download)
and start its local service. Use the 1.5B Qwen2.5 model for the regular
laptop setup. The 0.5B tag is available for a lower-memory test.

```bash
ollama serve
```

In a second terminal:

```bash
ollama pull qwen2.5:1.5b
```

Set these in the existing private `backend/.env`:

```dotenv
TERRALERT_WEB_LLM_PROVIDER=ollama
TERRALERT_LLM_MODEL=qwen2.5:1.5b
```

Restart FastAPI with `--env-file backend/.env`. The server can also use
`TERRALERT_WEB_LLM_PROVIDER=openai` with `TERRALERT_OPENAI_MODEL` and
`TERRALERT_OPENAI_API_KEY` in its private environment. Structured tools
calculate all scientific values, verify named communes, and allow only
specific map and chart actions. The model receives a question and narrow
context. It does not have database or shell access.

## Prepare a shared private deployment

The Compose deployment leaves the gateway bound to loopback. FastAPI, the
worker, MLflow, PostGIS and Ollama communicate on the internal Docker
network. Named volumes persist published outputs, execution logs,
experiments and model weights. The PostGIS service is opt-in for a new
isolated instance. Point the app at an existing authorized PostGIS with
`DATABASE_URL` when deploying against operational data.

```bash
install -m 600 deploy/shared.env.example deploy/shared.env
```

Edit the copy with your authorized database connection and provider
settings. After materializing and verifying LFS, start the existing
database configuration with one central model:

```bash
docker compose -f deploy/compose.yaml --profile ollama up -d --build
docker compose -f deploy/compose.yaml --profile ollama exec geoai ollama pull qwen2.5:1.5b
docker compose -f deploy/compose.yaml logs worker
```

Before starting the worker, copy `deploy/worker.env.example` to
`deploy/worker.env` with mode 0600 and configure its authorized server
database URL and matching TERRALERT_AUTHORIZED_DB_HOST and TERRALERT_AUTHORIZED_DB_PORT. Enable daily observation collection and PostGIS synchronization
only after verifying the database, Earth Engine project and ADC credentials.
The ADC file is mounted read-only from `deploy/credentials/` and must be
readable by UID 10001; never commit it. Keep the worker database role separate
from the API read-only role. Do not start this stack alongside the existing
host timers against the same operational database.

The daily scheduler runs at 07:10 Africa/Casablanca; forecasts run every
three hours at minute 05 UTC, and optional satellite collection runs hourly
at minute 35 UTC. These periodic UTC slots avoid ambiguous clock changes.
The shared science log volume serializes execution; the API mounts published
GIS and flood-run outputs read-only. The flood worker uses its own pinned
Python environment and existing versioned artifact, without retraining.
Experimental flood prediction remains disabled until explicitly enabled and
validated. Its raw scores remain uncalibrated; public alerts stay disabled.

For hosted GeoAI, set the hosted variables and leave off `--profile ollama`.
Put `FIRMS_MAP_KEY` in private `deploy/worker.env` and enable
`--profile satellite` when that credential is configured. The API reads the
worker's time-bounded verified snapshots. The operator can inspect MLflow on
the deployment host at http://127.0.0.1:5500.
The initial gateway check is http://127.0.0.1:8080. To give teammates one
website URL, place an approved HTTPS reverse proxy on the same host in
front of that loopback gateway, reachable only through the team's private
network or VPN. Requests to `/api` share the gateway's origin. Teammates
use the website in their browsers and the server hosts the AI model.

## Dashboard operations

The Scientific operations workspace reads the existing worker logs and the
approved model release. The historical evaluation table uses the sanitized
MLflow export. To show the next scheduled time, set
`TERRALERT_SCIENCE_SCHEDULE_AT` on the API to the same Tangier-local time as
your deployed scheduler (for example, `07:10`). To show an operator link,
optionally set `TERRALERT_MLFLOW_OPERATOR_URL` to the authenticated MLflow UI.
MLflow access remains controlled by that deployment. The API does not expose
tracking credentials.
