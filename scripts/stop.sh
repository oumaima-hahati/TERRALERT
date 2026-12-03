#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME="$ROOT/.terralert-runtime"

for name in frontend backend; do
    pidfile="$RUNTIME/$name.pid"
    startfile="$RUNTIME/$name.start"

    [[ -f "$pidfile" ]] || continue
    pid="$(cat "$pidfile")"

    if [[ "$pid" =~ ^[0-9]+$ ]] &&
       [[ -r "/proc/$pid/stat" ]] &&
       [[ -f "$startfile" ]] &&
       [[ "$(awk '{print $22}' "/proc/$pid/stat")" = "$(cat "$startfile")" ]] &&
       [[ "$(readlink "/proc/$pid/cwd")" = "$ROOT"* ]]; then

        kill "$pid"
        echo "Stopped $name (PID $pid)"
    else
        echo "$name is not running or PID ownership cannot be verified."
    fi

    rm -f "$pidfile" "$startfile"
done

echo "PostGIS remains running. Database preserved."
