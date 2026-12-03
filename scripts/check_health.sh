#!/usr/bin/env bash
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
failed=0

check() {
  label="$1"; shift
  if "$@"; then echo "[OK]   $label"; else echo "[FAIL] $label"; failed=1; fi
}

check "Docker Compose database container" bash -c 'docker compose ps --status running --services | grep -qx db'
check "PostGIS accepts connections" docker compose exec -T db pg_isready -U terralert -d terralert
check "FastAPI health endpoint" curl --fail --silent --show-error http://127.0.0.1:8000/api/health
echo
check "FastAPI PostGIS endpoint" curl --fail --silent --show-error http://127.0.0.1:8000/api/db-health
check "Frontend responds" curl --fail --silent --show-error http://127.0.0.1:5173/

echo
echo "Core table counts:"
docker compose exec -T db psql -U terralert -d terralert -c \
"SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('communes','rivers','flood_commune_indicators','weather_daily','weather_forecasts','fire_detections','hazard_assessments','hazard_alerts') ORDER BY table_name;" \
|| failed=1

if [[ "$failed" -ne 0 ]]; then
  echo "One or more service checks failed. Review .terralert-runtime/*.log and docker compose logs db."
  exit 1
fi
echo "Connectivity checks passed. This does not validate scientific accuracy or data freshness."
