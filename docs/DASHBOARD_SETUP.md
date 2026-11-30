# TERRALERT — Dashboard setup for Windows and Linux

Team quick-start · 30 November 2026 · `feature/dashboard-architecture`

Use this guide instead of the older startup examples in the root README. The platform covers 11 monitored communes of Tangier. It is a research prototype, not an official public warning service.

## 1. Requirements

- Git and [Git LFS](https://git-lfs.com/), plus access to the team's GitHub repository and its LFS files.
- [Python 3.12](https://www.python.org/downloads/), including venv and pip.
- [Node.js](https://nodejs.org/) 22 (22.12 or newer) and npm.
- Docker with Compose v2: Docker Engine and Compose plugin on Linux; Docker Desktop with WSL 2 integration on Windows.
- GDAL with PostgreSQL support (`ogr2ogr`), for initializing a new local spatial database.
- Optional: [Ollama](https://ollama.com/download), with `qwen2.5:1.5b`. The tested laptop setup uses 16 GB RAM and CPU inference; a dedicated GPU is not required.
- Internet access for dependency and model downloads and live weather providers.

QGIS is not required for ordinary dashboard use. On Windows we recommend Ubuntu under WSL 2 for full-stack setup because the integrated database initializer uses Bash. Native PowerShell startup is also described below, assuming an initialized database.

## 2. Clone the correct branch (both systems)

```sh
git lfs install
git clone --branch feature/dashboard-architecture https://github.com/oumaima-hahati/TERRALERT.git
cd TERRALERT
git lfs pull
git lfs fsck
git log -1 --oneline
```

If already cloned, preserve local work, switch to the feature branch and run `git pull --ff-only origin feature/dashboard-architecture`, followed by `git lfs pull` and `git lfs fsck`. Do not reset other people's work. The dashboard fixes through `4aee835` are published on this branch.

## 3. Linux or Windows WSL 2 — recommended full-stack setup

On Windows, open administrator PowerShell and run `wsl --install -d Ubuntu` if WSL is not installed; reboot if prompted. Install Docker Desktop, enable its WSL 2 engine and Ubuntu integration, then open Ubuntu. Clone the repository inside your Ubuntu home directory and use the Linux commands below. Do not start a second competing Docker engine.

For Ubuntu 24.04, install the OS packages:

```bash
sudo apt update
sudo apt install git git-lfs python3.12 python3.12-venv gdal-bin
```

Install Node.js 22 and Docker Engine + Compose using the supported installation instructions for your operating system (on WSL use Docker Desktop integration). Verify:

```bash
python3.12 --version
node --version
npm --version
docker compose version
ogr2ogr --version
```

### Database: first time only

Either use an authorized, already initialized PostGIS database or create your own empty local development instance. From the repository root, create the root configuration only if it is missing:

```bash
test -f .env || cp .env.example .env
```

Open `.env` in a text editor and replace the `POSTGRES_PASSWORD` placeholder with your own strong local password. Never commit this file. Then:

```bash
docker compose up -d db
docker compose ps
```

Wait until `db` is healthy. For a NEW EMPTY database only:

```bash
bash database/postgis/init_database.sh
```

Enter the local PostGIS password when prompted. Expected dataset counts are 11 communes, 321 MERIT river reaches and 11 normalized territorial flood indicator rows. Migration 001 creates the weather and hazard tables. The initializer refuses existing target tables. Never rerun it against an existing operational database; follow [the database instructions](../database/postgis/README.md) and the [MERIT update guide](../database/postgis/MERIT_MFD_UPDATE.md) for approved migrations.

Create `backend/.env` using your actual local credentials (URL-encode special characters in the password):

```dotenv
DATABASE_URL=postgresql://terralert:YOUR_LOCAL_PASSWORD@127.0.0.1:5433/terralert
```

The root Docker Compose publishes port **5433**, not 5432. If using an existing authorized instance, supply its actual connection string instead. Never share a teammate's credentials or overwrite an existing database.

### Terminal 1 — backend

Run from the repository root:

```bash
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
backend/.venv/bin/python -m uvicorn app.main:app --app-dir backend --env-file backend/.env --host 127.0.0.1 --port 8010
```

Keep the terminal open.

### Terminal 2 — frontend

From the same repository root:

```bash
npm --prefix frontend ci
TERRALERT_BACKEND_URL=http://127.0.0.1:8010 npm --prefix frontend run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

Open http://127.0.0.1:5174 in the browser. With WSL localhost forwarding enabled, use the same address in the Windows browser.

## 4. Native Windows alternative (PowerShell)

Install Git/LFS, Python 3.12, Node.js 22 and Docker Desktop. Initialize the new database using section 3 under WSL, or obtain an authorized initialized database connection. The legacy PowerShell GIS importer is not a substitute for the current integrated initializer.

Clone the feature branch in your native Windows checkout as in section 2. Create `backend/.env` with the authorized `DATABASE_URL` from section 3. A local Docker database uses port 5433.

Terminal 1 (PowerShell, repository root):

```powershell
py -3.12 -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt tzdata
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --env-file backend/.env --host 127.0.0.1 --port 8010
```

Terminal 2 (PowerShell, repository root):

```powershell
npm.cmd --prefix frontend ci
$env:TERRALERT_BACKEND_URL = "http://127.0.0.1:8010"
npm.cmd --prefix frontend run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

Open http://127.0.0.1:5174. Direct executable calls avoid activation-policy issues; `tzdata` supplies IANA timezones on native Windows. These are portability instructions, not a claim that native Windows has passed end-to-end validation. Prefer WSL for the scientific worker until native Windows dependencies and scheduling are independently tested.

## 5. Enable generative GeoAI — optional, both systems

The dashboard and structured scientific retrieval can operate without an LLM. For generative intent interpretation, install Ollama for the operating system where FastAPI runs and execute:

```sh
ollama pull qwen2.5:1.5b
ollama list
```

If the Ollama desktop app or service is already running, do not start a duplicate. Otherwise run `ollama serve` in a separate terminal. FastAPI must be able to reach Ollama at its own `127.0.0.1:11434`; if the API runs inside WSL, use Ollama inside WSL rather than assuming a Windows-native server is reachable.

Add the following to `backend/.env`, preserving `DATABASE_URL` and other settings:

```dotenv
TERRALERT_WEB_LLM_PROVIDER=ollama
TERRALERT_LLM_MODEL=qwen2.5:1.5b
```

Restart FastAPI. GeoAI should report **Model active**. No paid API key is needed for this route. Keep the model server and credentials private.

Start a new GeoAI conversation and ask in order:

1. Comment calcule-t-on le FWI ?
2. How are heatwaves detected?
3. What was the rainfall in Hjar Ennhal in 2025?
4. Compare it with Gueznaia.
5. Show this comparison in Analytics.
6. Zoom into Hjar Ennhal and activate drainage.

Expected rainfall totals: 885.47 mm and 844.28 mm respectively. Verify the chart and map actually update and the source references expand and link to the documents.

In a future centralized deployment, only the host needs Ollama; teammates would open one shared browser URL. Centralized deployment has not yet been verified.

## 6. Use the dashboard

| Page | Purpose |
|---|---|
| Overview | Regional briefing, weather outlook, hazard summaries and freshness |
| Explore Map | Commune selection and interactive GIS layers |
| Analytics | Climate trends, historical weather, comparisons, anomaly intelligence, historical hazards and scientific operations |
| Forecasts | Hourly and daily meteorology, FWI and thermal research signals |
| Alerts | Research candidates, missing assessments and issued-alert status |
| GeoAI | Scientific explanations, verified queries and contextual interface actions |

Historical analytics read the verified CSV archive and GIS products. Historical PostGIS ingestion is a separate approved operation, not a prerequisite for simply viewing the dashboard. FWI estimates fire-weather danger, not confirmed fires; statistical anomalies do not equal hazards. Flood prediction awaits a validated product. Public emergency alerts remain disabled.

## 7. Optional scientific worker and MLflow (Linux/WSL)

From the root:

```bash
python3.12 -m venv .venv-science
.venv-science/bin/python -m pip install -r requirements-science.txt
.venv-science/bin/python -m weather_anomaly.versioning
.venv-science/bin/python -m scripts.ingest_weather_archive
```

The last command only validates the archive (100,441 records). Do not use `--apply` without database approval and a backup.

In a separate terminal, install and start the optional tracking server:

```bash
python3.12 -m venv .venv-mlflow
.venv-mlflow/bin/python -m pip install 'mlflow==3.18.0'
mkdir -p logs/mlflow/artifacts
.venv-mlflow/bin/mlflow server --host 127.0.0.1 --port 5500 --backend-store-uri "sqlite:///${PWD}/logs/mlflow/tracking.db" --artifacts-destination "${PWD}/logs/mlflow/artifacts"
```

In a worker terminal:

```bash
export TERRALERT_MLFLOW_TRACKING_URI=http://127.0.0.1:5500
.venv-science/bin/python -m scripts.run_scientific_pipeline
```

Open http://127.0.0.1:5500 and select **Model training → TERRALERT_Scientific_Worker**. In the dashboard, open **Analytics → Scientific operations**. New worker runs are recorded locally; the historical training evaluation uses the sanitized export and does not recreate original MLflow training runs.

For a foreground daily scheduler (only if no other scheduler is running):

```bash
.venv-science/bin/python -m scripts.schedule_science --at 07:00 --catch-up
```

See [OPERATIONS.md](OPERATIONS.md) for persistent Linux systemd services and private worker configuration. The host must be available; WSL and laptop sleep can interrupt execution. Do not run two competing schedulers.

Once the actual schedule and MLflow instance are configured, optionally add to `backend/.env`:

```dotenv
TERRALERT_SCIENCE_SCHEDULE_AT=07:00
TERRALERT_MLFLOW_OPERATOR_URL=http://127.0.0.1:5500
```

Restart the API. These settings display the schedule and operator URL, not create the services. NASA FIRMS needs a valid `FIRMS_MAP_KEY` in the private worker environment. Continuous inference on new observed days, drift monitoring and automatic retraining are not implemented in this release.

## 8. Verification and daily startup

- Backend health: http://127.0.0.1:8010/api/health
- Database health: http://127.0.0.1:8010/api/db-health
- API docs: http://127.0.0.1:8010/docs
- Dashboard: http://127.0.0.1:5174
- Optional MLflow: http://127.0.0.1:5500

Linux/WSL tests with the backend and frontend running:

```bash
backend/.venv/bin/python -m pip install -r backend/requirements-test.txt
TERRALERT_API_URL=http://127.0.0.1:5174 backend/.venv/bin/python backend/tests/api_smoke.py
backend/.venv/bin/python backend/tests/verify_geoai_live.py
```

For native Windows, replace the executable with `.\backend\.venv\Scripts\python.exe` and set `$env:TERRALERT_API_URL = "http://127.0.0.1:5174"` before the smoke test. Live GeoAI verification requires the actual model and API. Check visual navigation and citations separately.

For daily use, start Docker db if stopped, ensure Ollama is running if desired, then repeat only the backend and frontend launch commands. Reinstall dependencies only when requirements or lockfiles change. Restart the API after pulling updates or editing its environment; hard-refresh the browser.

Ctrl+C stops development servers. `docker compose stop db` preserves the database. Never use `docker compose down -v` unless intentionally deleting a disposable database volume.

## 9. Troubleshooting

- GIS endpoints return 503: check `DATABASE_URL`, database health, initialization and port 5433.
- New Analytics endpoints return 404: restart FastAPI from the updated checkout; check the Vite proxy target.
- Model unavailable: check `ollama list`, the running Ollama service and backend environment; restart FastAPI.
- Empty scientific operations: run the worker and inspect local logs; MLflow history belongs to the local tracking server.
- Schedule unavailable: configure the display setting only when the scheduler is actually enabled.
- LFS data missing: run `git lfs pull` and `git lfs fsck`; request repository/LFS access if necessary.
- Missing flood forecasts or official alerts: expected research limitations, not a software error.

Do not commit `.env`, credentials, local logs, venvs, node_modules or private database dumps. Ubuntu local operation and live GeoAI have been verified by the team; native Windows and full shared container deployment still require end-to-end validation. For future private shared deployment, see [OPERATIONS.md](OPERATIONS.md).
