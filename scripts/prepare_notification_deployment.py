#!/usr/bin/env python3
"""Copy local configured sender into an ignored Docker credentials directory; no sends."""
import json
import os
import secrets
from pathlib import Path

os.umask(0o077)
source = Path.home() / '.config/terralert-notification-experiment/sender.json'
dest = Path(__file__).resolve().parents[1] / 'deploy/credentials/notifications'
dest.mkdir(parents=True, exist_ok=True, mode=0o700)
target = dest / 'sender.json'
if target.exists():
    raise SystemExit('Destination already exists; refusing to overwrite credentials.')
if source.stat().st_mode & 0o077:
    raise SystemExit('Source credentials are not private.')
cfg = json.loads(source.read_text())
cfg['adminKey'] = secrets.token_urlsafe(32)
cfg['TERRALERT_TELEGRAM_BOT_USERNAME'] = input('Telegram bot username (without @) [TERRALERT_Alerts_bot]: ').strip().lstrip('@') or 'TERRALERT_Alerts_bot'
cfg['TERRALERT_NOTIFICATION_DASHBOARD_URL'] = input('HTTPS dashboard URL (optional): ').strip()
with target.open('x') as f:
    json.dump(cfg, f, indent=2)
gateway = dest.parent / 'notification-gateway'
gateway.mkdir(parents=True, exist_ok=True, mode=0o700)
with (gateway / 'auth.conf').open('x') as f:
    f.write('proxy_set_header X-Terralert-Admin "' + cfg['adminKey'] + '";\n')
print('Private sender and gateway configuration prepared. Never commit or share these files.')
