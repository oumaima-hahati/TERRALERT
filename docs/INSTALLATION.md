# TERRALERT installation and team runbook

## Supported development baseline

This runbook targets Ubuntu/Linux. For other operating systems, use a Linux VM/WSL2 or adapt the commands; this bundle does not claim a native Windows/macOS setup.

Required before running the setup script:

- Git
- Python 3.12
- Node.js 22.12 or newer, with npm
- Docker Engine and the Docker Compose plugin
- GDAL command-line tools (`ogr2ogr`)

Official Docker installation instructions: https://docs.docker.com/engine/install/ubuntu/
Docker Compose plugin: https://docs.docker.com/compose/install/linux/

Check prerequisites:

```bash
python3.12 --version
node --version
npm --version
docker --version
docker compose version
ogr2ogr --version
```

## First-time setup

Clone the repository:

```bash
git clone https://github.com/oumaima-hahati/TERRALERT.git
cd TERRALERT
git switch main
git pull --ff-only
```

Run:

```bash
bash scripts/setup.sh
```

The script:

1. Checks the required tools and versions.
2. Creates a root `.env` if one does not exist, with a locally generated PostgreSQL password and the correct Docker host port (`5433`).
3. Creates `backend/.venv` with Python 3.12 and installs `backend/requirements.txt`.
4. Installs frontend dependencies with `npm ci`.
5. Builds the standalone 3D module into the ignored `frontend/public/simulation/` directory.
6. Builds the main frontend.
7. Starts the PostGIS container.
8. Checks whether the core GIS tables exist. If the database is empty, it offers to run the guarded GIS initializer.

The script does not overwrite an existing `.env` or existing PostGIS tables.

## Database initialization

The Compose service publishes PostgreSQL on `127.0.0.1:5433` (container port `5432`). The root `.env` must contain a matching `DATABASE_URL`.

For a new database, the setup script can run:

```bash
bash database/postgis/init_database.sh
```

The initializer imports the tracked commune, MERIT river and flood-indicator GeoPackages and applies the `001_weather_hazards.sql` migration. It refuses to run if its target tables already exist.

For an existing database, do not rerun the full initializer. Inspect its schema and follow the migration-specific instructions in `database/postgis/README.md` and `database/postgis/MERIT_MFD_UPDATE.md`.

## Start and stop

Start the local database, API and Vite frontend:

```bash
bash scripts/start.sh
```

Open:

- Frontend: http://127.0.0.1:5173
- API health: http://127.0.0.1:8000/api/health
- API docs: http://127.0.0.1:8000/docs
- Database health: http://127.0.0.1:8000/api/db-health

Stop the API and frontend:

```bash
bash scripts/stop.sh
```

The database container remains running so data is preserved. To stop it:

```bash
docker compose stop db
```

Do not use `docker compose down -v` unless you intentionally want to delete the database volume.

## Personal configuration

The application reads the root `.env` through `backend/app/local_config.py`. Keep personal values there; do not commit it.

Optional GeoAI cloud configuration:

```dotenv
TERRALERT_WEB_LLM_PROVIDER=gemini
TERRALERT_GEMINI_MODEL=gemini-3.5-flash-lite
TERRALERT_GEMINI_API_KEY=YOUR_PERSONAL_KEY
```

Use a personal key from https://aistudio.google.com/apikey. The key stays on the backend and must never be placed in frontend variables. Free quota and model availability can change.

Other integrations may need `FIRMS_MAP_KEY`, Google Earth Engine authentication/project access, and other source-specific credentials. Configure only the integrations you personally need.

## Scientific worker (optional, separate environment)

The normal web application does not require the scientific worker to be running. If you are assigned to maintain or execute it:

```bash
bash scripts/setup-science.sh
```

The worker uses a separate `.venv-science` and `requirements-science.txt`. Some workflows need authorized Earth Engine credentials, NASA FIRMS credentials, a valid historical archive, model artifacts, and a configured MLflow tracking URI. Follow `docs/OPERATIONAL_AUTOMATION.md` and `docs/CONTINUOUS_MLOPS.md`.

Do not install or enable personal systemd timers automatically on every teammate's machine. Scheduling is machine-specific and must be explicitly configured by the worker owner.

## Data and reproducibility limitations

A fresh PostGIS initialization supplies the GIS datasets included in the repository. It does **not** reconstruct every operational dataset or every local artifact used on the maintainer's machine.

In particular, confirm availability/transfer policy for:

- historical weather archive and daily observation extensions
- operational forecast products and model inputs
- FIRMS snapshots and credentials
- approved model files and manifests
- large DEM, slope, river-distance and MFD rasters stored outside Git
- local MLflow history and scientific execution reports

If a page has no source data in a fresh clone, that page may show empty states or data-unavailable responses; do not interpret missing records as zero hazard.

## Validation

After starting the services:

```bash
bash scripts/check_health.sh
```

This checks the Compose database health, API health, PostGIS connectivity and frontend response. It also reports whether the core spatial tables exist.

A successful health check confirms service connectivity, not scientific model validity, dataset completeness, forecast freshness, GeoAI quota availability, or production readiness.

## Configurable service ports

Default ports are PostgreSQL 5433, API 8000 and frontend 5173.

For an isolated installation:

    export COMPOSE_PROJECT_NAME=terralert_install_test
    export TERRALERT_DB_PORT=5434
    export TERRALERT_API_PORT=8020
    export TERRALERT_WEB_PORT=5180

Use matching DATABASE_URL and archive database settings.
Use a separate Compose project and database volume.

## Installation validation — 2026-12-03

Validated on Ubuntu using Python 3.12.3, Node.js 24.21.0,
Docker Compose 2.40.3 and GDAL 3.8.4.

- Fresh PostGIS database initialization passed.
- All 354 spatial records validated.
- Backend and frontend dependencies installed successfully.
- Main frontend and 3D production builds passed.
- All ten API integration tests passed.
- Configurable startup and shutdown scripts passed.
- Application health checks passed.
- Database preserved after application shutdown.
- Existing independent installation remained unaffected.

External hosting, production container deployment and complete
scientific dataset restoration require separate validation.
