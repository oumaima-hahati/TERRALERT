#!/bin/bash
set -euo pipefail
umask 077
root="${TERRALERT_BACKUP_DIR:-$HOME/TERRALERT_BACKUPS}"
db_container="${TERRALERT_DB_CONTAINER:-terralert_github_review-db-1}"
db_user="${TERRALERT_DB_USER:-terralert}"
db_name="${TERRALERT_DB_NAME:-terralert}"
mkdir -p "$root"
work=$(mktemp -d "$root/.daily-XXXXXX")
trap 'rm -rf -- "$work"' EXIT
stamp=$(date -u +%Y%m%dT%H%M%SZ)
docker exec "$db_container" pg_dump -U "$db_user" -d "$db_name" -Fc > "$work/postgis.dump"
docker exec -i "$db_container" pg_restore --list < "$work/postgis.dump" > "$work/archive-list.txt"
python3 - "$work" <<'PY'
import os,sqlite3,sys,shutil
from pathlib import Path
w=Path(sys.argv[1]); p=Path(os.environ.get('TERRALERT_MLFLOW_DIR', str(Path.home()/'TERRALERT_GITHUB_REVIEW/logs/mlflow')))
with sqlite3.connect(p/'tracking.db') as src, sqlite3.connect(w/'mlflow.db') as dst:
 src.backup(dst)
 assert dst.execute('pragma integrity_check').fetchone()[0]=='ok'
shutil.copytree(p/'artifacts',w/'mlflow-artifacts')
PY
mv "$work" "$root/daily-$stamp"
trap - EXIT
printf 'Verified backup: %s\n' "$root/daily-$stamp"

# Retain 30 completed daily backups; never touch manual backups.
python3 - "$root" <<'RETENTION'
import re, shutil, sys
from pathlib import Path
root=Path(sys.argv[1])
items=sorted((p for p in root.iterdir() if p.is_dir() and not p.is_symlink() and re.fullmatch(r'daily-\d{8}T\d{6}Z',p.name) and (p/'postgis.dump').is_file() and (p/'mlflow.db').is_file()), reverse=True)
for p in items[30:]:
    shutil.rmtree(p)
print('Completed daily backups retained:',min(len(items),30))
RETENTION
