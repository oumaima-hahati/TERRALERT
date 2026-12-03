#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
RUNTIME="$ROOT/.terralert-runtime"
mkdir -p "$RUNTIME"

[[ -x backend/.venv/bin/uvicorn ]] || { echo "Backend not installed. Run bash scripts/setup.sh"; exit 1; }
[[ -x frontend/node_modules/.bin/vite ]] || { echo "Frontend not installed. Run bash scripts/setup.sh"; exit 1; }
[[ -f frontend/public/simulation/index.html ]] || { echo "3D build missing. Run node scripts/build_3d_frontend.mjs"; exit 1; }

docker compose up -d db

start_service() {
  name="$1"; shift
  pidfile="$RUNTIME/$name.pid"
  logfile="$RUNTIME/$name.log"
  if [[ -f "$pidfile" ]] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    echo "$name already running (PID $(cat "$pidfile"))."
    return
  fi
  nohup "$@" >"$logfile" 2>&1 </dev/null &
  echo "$!" > "$pidfile"
  echo "Started $name (PID $!). Log: $logfile"
}

start_service backend "$ROOT/backend/.venv/bin/uvicorn" app.main:app --app-dir "$ROOT/backend" --host 127.0.0.1 --port 8000
start_service frontend bash -c "cd '$ROOT/frontend' && exec ./node_modules/.bin/vite --host 127.0.0.1"

echo "TERRALERT startup requested."
echo "Frontend: http://127.0.0.1:5173"
echo "API:      http://127.0.0.1:8000/docs"
echo "Run bash scripts/check_health.sh after a few seconds."
