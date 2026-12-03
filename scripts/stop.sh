#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME="$ROOT/.terralert-runtime"
for name in frontend backend; do
  pidfile="$RUNTIME/$name.pid"
  if [[ -f "$pidfile" ]]; then
    pid="$(cat "$pidfile")"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" || true
      echo "Stopped $name (PID $pid)."
    else
      echo "$name was not running."
    fi
    rm -f "$pidfile"
  else
    echo "No PID file for $name."
  fi
done
echo "PostGIS container left running to preserve availability and data."
echo "To stop it separately: docker compose stop db"
