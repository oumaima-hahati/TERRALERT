#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")/.."

API="http://127.0.0.1:${TERRALERT_API_PORT:-8000}"
WEB="http://127.0.0.1:${TERRALERT_WEB_PORT:-5173}"

docker compose exec -T db pg_isready -U terralert -d terralert

for url in "$API/api/health" "$API/api/db-health" "$WEB/" "$WEB/api/health" "$WEB/simulation/index.html"; do
    curl -fsS --max-time 20 "$url" >/dev/null
    echo "[PASS] $url"
done

for entry in communes:11 rivers:321 flood_commune_indicators_raw:11 flood_commune_indicators:11; do
    table="${entry%:*}"
    expected="${entry#*:}"
    actual="$(docker compose exec -T db psql -U terralert -d terralert -v ON_ERROR_STOP=1 -Atc "SELECT COUNT(*) FROM public.$table;" </dev/null)"
    test "$actual" = "$expected"
    echo "[PASS] $table: $actual/$expected"
done

TERRALERT_API_URL="$WEB" backend/.venv/bin/python backend/tests/api_smoke.py

echo "ALL APPLICATION HEALTH CHECKS PASSED"
echo "Scientific accuracy and freshness require separate validation."
