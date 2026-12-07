# TERRALERT production runbook

Validated on ray-laptop, 2026-12-07. Hybrid Docker/systemd architecture; do not migrate working scientific timers merely to containerize them.

## Live services

- Public gateway: https://ray-laptop.tail409c7d.ts.net (HTTPS, team Basic authentication).
- Docker containers: terralert-team-gateway (loopback 8088), terralert-release-api (8013), terralert-live-notifications (8091), terralert_github_review-db-1 (5433), terralert-mlflow-production (5500).
- All five containers use unless-stopped. Docker and tailscaled enabled. User linger enabled.
- Science timers: terralert-firms.timer hourly at :35; terralert-forecast.timer every three hours at :05; terralert-weather.timer daily 07:10 Morocco time. Preserve working local science pipeline concurrency lock.
- Backup timer: terralert-backup.timer, daily 04:45 Morocco time, persistent. Latest 30 completed daily backups retained; manual backups untouched.

## Health checks

```sh
docker ps --format 'table {{.Names}}\t{{.Status}}'
curl -fsS http://127.0.0.1:8013/api/health
curl -fsS http://127.0.0.1:8013/api/db-health
curl -fsS http://127.0.0.1:8091/notification-summary
curl -fsS http://127.0.0.1:5500/health
systemctl --user --failed --no-pager
systemctl --user list-timers --all --no-pager
df -h /
```

Check scientific publication reports under ~/TERRALERT_GITHUB_REVIEW/logs/science. Test public access in a browser with normal team credentials. Never log or share private credentials. Notification simulation delivery through both Telegram and email was confirmed by the operator.

## Backup and restore

Run `systemctl --user start terralert-backup.service` to make a fresh private backup. See ~/TERRALERT_BACKUPS/daily-* for PostGIS archive, archive list, MLflow SQLite database and artifacts. PostGIS restoration passed in an isolated disposable database created from template0; 14 public base tables and PostGIS 3.5 verified. Do not restore into the live database without an approved recovery plan. Keep off-device encrypted copies separately; no off-device destination has been configured. Backup does not include all source datasets, notification configuration/state or complete host filesystem.

## GeoAI recovery

Live API routes patched locally to supply offset=0 for internal alert queries and fall back to the validated data router when cloud planning fails. Tested commune alert query returned database-backed result. General Gemini availability is not guaranteed. Original and patched sources, patch and Dockerfile stored in ~/TERRALERT_BACKUPS/geoai-fallback. Patched image: terralert-api-release:geoai-fallback. Existing container includes patch in writable layer; future recreation must use patched image and preserve authorized configuration, network and mounts. Commit reviewed source change upstream before routine redeployment.

## Startup and recovery

After controlled reboot, confirm Docker and tailscaled active, all five containers running, user timers active, API and DB health, notification scan freshness and MLflow response. Do not restart during active scientific runs unless necessary. Full host reboot has not been tested. Keep rollback containers and backups. Do not use docker compose down -v or indiscriminate prune. Existing shared Compose template is not the live topology; do not launch it against production without configuration and migration validation.

## Known limitations

Disk usage remains high (about 93 percent). Remove only reviewed expendable data. Single-laptop hosting is a single point of failure; power, connectivity, external provider limits, and remote backup need operational planning. Flood forecasts remain experimental; operational performance and alert thresholds require scientific validation before use as a public safety warning system. No certification or high-availability guarantee is claimed.
