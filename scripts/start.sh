#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

RUNTIME="$ROOT/.terralert-runtime"
API_PORT="${TERRALERT_API_PORT:-8000}"
WEB_PORT="${TERRALERT_WEB_PORT:-5173}"

umask 077
mkdir -p "$RUNTIME"

[[ -x backend/.venv/bin/python ]] || {
    echo "Backend not installed. Run bash scripts/setup.sh"
    exit 1
}

[[ -x frontend/node_modules/.bin/vite ]] || {
    echo "Frontend not installed. Run bash scripts/setup.sh"
    exit 1
}

[[ -f frontend/public/simulation/index.html ]] || {
    echo "3D module not built."
    exit 1
}

check_port() {
    if ss -ltnH | awk '{print $4}' | grep -q ":$1$"; then
        echo "Port $1 is occupied. Stop the existing service first."
        exit 1
    fi
}

check_port "$API_PORT"
check_port "$WEB_PORT"

docker compose up -d db

ready=0
for i in $(seq 1 30); do
    if docker compose exec -T db \
        pg_isready -U terralert -d terralert >/dev/null 2>&1; then
        ready=1
        break
    fi
    sleep 2
done

[[ "$ready" = "1" ]] || {
    echo "PostGIS startup failed."
    exit 1
}

start_service() {
    local name="$1"
    shift

    nohup "$@" >"$RUNTIME/$name.log" 2>&1 </dev/null &
    local pid=$!

    echo "$pid" > "$RUNTIME/$name.pid"

    awk '{print $22}' "/proc/$pid/stat" \
        > "$RUNTIME/$name.start"

    echo "Started $name (PID $pid)"
}

export TERRALERT_BACKEND_URL="http://127.0.0.1:$API_PORT"

start_service backend \
    "$ROOT/backend/.venv/bin/python" \
    -m uvicorn backend.app.main:app \
    --host 127.0.0.1 \
    --port "$API_PORT"

start_service frontend \
    bash -c 'cd "$1/frontend"; exec ./node_modules/.bin/vite --host 127.0.0.1 --port "$2" --strictPort' \
    _ "$ROOT" "$WEB_PORT"

echo "Frontend: http://127.0.0.1:$WEB_PORT"
echo "Backend:  http://127.0.0.1:$API_PORT"
