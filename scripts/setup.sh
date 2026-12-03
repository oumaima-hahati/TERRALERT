#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

fail() { echo "ERROR: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "Missing prerequisite: $1"; }

need python3.12
need node
need npm
need docker
need ogr2ogr

python3.12 - <<'PY' || exit 1
import sys
if sys.version_info < (3, 12) or sys.version_info >= (3, 13):
    raise SystemExit("Python 3.12.x is required for this setup.")
print("Python:", sys.version.split()[0])
PY

node -e 'const [a,b]=process.versions.node.split(".").map(Number); if(a<22 || (a===22 && b<12)) process.exit(1)' \
  || fail "Node.js 22.12+ is required. Detected: $(node --version)"

docker compose version >/dev/null 2>&1 || fail "Docker Compose plugin is required."
docker info >/dev/null 2>&1 || fail "Docker daemon is unavailable. Start Docker and ensure your user can access it."
ogr2ogr --version

if ! grep -qxF '.terralert-runtime/' .gitignore 2>/dev/null; then
  printf '\\n# Local TERRALERT service runtime\\n.terralert-runtime/\\n' >> .gitignore
fi

if [[ ! -f .env ]]; then
  command -v openssl >/dev/null 2>&1 || fail "openssl is required to generate a local database password."
  DB_PASSWORD="$(openssl rand -hex 24)"
  cat > .env <<EOF
POSTGRES_PASSWORD=${DB_PASSWORD}
DATABASE_URL=postgresql://terralert:${DB_PASSWORD}@127.0.0.1:${TERRALERT_DB_PORT:-5433}/terralert
TERRALERT_ARCHIVE_DATABASE_URL=postgresql://terralert:${DB_PASSWORD}@127.0.0.1:${TERRALERT_DB_PORT:-5433}/terralert
TERRALERT_MLFLOW_TRACKING_URI=sqlite:///logs/science/worker_mlflow.db
TERRALERT_ENABLE_EXPERIMENTAL_FLOOD=0
TERRALERT_SYNC_DAILY_POSTGIS=0
TERRALERT_CONTINUOUS_MLOPS=0
EOF
  chmod 600 .env
  echo "Created private root .env with a generated local database password."
else
  echo "Keeping existing .env unchanged."
fi

python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install --upgrade pip
backend/.venv/bin/python -m pip install -r backend/requirements.txt

echo "Installing frontend dependencies..."
npm --prefix frontend ci

echo "Building 3D simulation module..."
node scripts/build_3d_frontend.mjs

echo "Building main frontend..."
npm --prefix frontend run build

echo "Starting PostGIS container..."
docker compose up -d db

echo "Waiting for PostGIS..."
ready=0
for _ in $(seq 1 30); do
  if docker compose exec -T db pg_isready -h 127.0.0.1 -U terralert -d terralert >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done
[[ "$ready" -eq 1 ]] || fail "PostGIS did not become ready. Check: docker compose logs db"

echo "Checking backend import..."
PYTHONPATH="$ROOT${PYTHONPATH:+:$PYTHONPATH}" backend/.venv/bin/python -c 'from backend.app.main import app; print("FastAPI import OK:", app.title)' \
  || fail "Backend import failed. Review the missing dependency/error above before proceeding."

TABLE_COUNT="$(docker compose exec -T db psql -U terralert -d terralert -Atc "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('communes','rivers','flood_commune_indicators_raw','flood_commune_indicators');" | tr -d '[:space:]')"

if [[ "$TABLE_COUNT" == "0" ]]; then
  echo
  echo "The PostGIS database is empty."
  read -r -p "Initialize the GIS tables from the repository GeoPackages now? [y/N] " answer
  if [[ "$answer" =~ ^[Yy]$ ]]; then
    DB_PASSWORD="$(sed -n 's/^POSTGRES_PASSWORD=//p' .env | head -n1)"
    [[ -n "$DB_PASSWORD" ]] || fail "POSTGRES_PASSWORD is missing from root .env."
    PGPASSWORD="$DB_PASSWORD" bash database/postgis/init_database.sh
  else
    echo "Skipped GIS initialization. API spatial endpoints will remain unavailable until initialized."
  fi
else
  if [[ "$TABLE_COUNT" != "4" ]]; then
    fail "Partial GIS schema detected. Inspect the database before continuing."
  fi
  echo "All four core GIS tables exist; preserving existing data."
fi

echo
echo "Setup completed. Next:"
echo "  bash scripts/start.sh"
echo "  bash scripts/check_health.sh"
