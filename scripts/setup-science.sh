#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
command -v python3.12 >/dev/null 2>&1 || { echo "Python 3.12 is required."; exit 1; }
python3.12 -m venv .venv-science
.venv-science/bin/python -m pip install --upgrade pip
.venv-science/bin/python -m pip install -r requirements-science.txt
echo "Scientific dependencies installed."
echo "Source credentials, model/archive files and MLflow configuration separately."
echo "Do not enable systemd timers until a manual worker run is validated."
