"""Run TERRALERT's validated daily research workflows without issuing alerts."""
import argparse
import fcntl
import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

from backend.app.scientific_archive import MODEL_HASH, ROOT, WEATHER_HASH, anomaly_archive, weather_archive
from backend.app.scientific_publication import ANOMALY_REPORT, artifact, file_digest, publish, resolve_artifact
from weather_anomaly.versioning import verify_manifest

RUNS = ROOT / "logs/science"
LATEST = RUNS / "latest.json"
MODEL_DIR = ROOT / "weather_anomaly/.local"
ARCHIVE_RESULT = "weather_anomalies_2024_2025.csv"


def now():
    return datetime.now(timezone.utc)


def infer(run_id):
    import json

    validated = weather_archive()
    manifest = verify_manifest(MODEL_DIR / "model_manifest.json")
    if manifest["model_sha256"] != MODEL_HASH or manifest["model_version"] != "1.0.0":
        raise ValueError("Unapproved Isolation Forest release")
    if ANOMALY_REPORT.exists():
        try:
            current = json.loads(ANOMALY_REPORT.read_text(encoding="utf-8"))
            if current["input_sha256"] == WEATHER_HASH and current["model_sha256"] == MODEL_HASH:
                result = resolve_artifact(ROOT, current["results"])
                anomaly_archive(result, current["results"]["sha256"], current["model_version"])
                return "verified", sum(map(len, validated.values()))
        except (OSError, ValueError, KeyError, TypeError):
            pass

    from weather_anomaly.predict import predict

    release = RUNS / run_id
    release.mkdir()
    for filename in ("model_manifest.json", manifest["model_file"], manifest["metadata_file"]):
        shutil.copyfile(MODEL_DIR / filename, release / filename)
    results = predict(2024, 2025, output_dir=release)
    output = release / ARCHIVE_RESULT
    digest = file_digest(output)
    _, groups = anomaly_archive(output, digest, manifest["model_version"])
    if len(results) != 8041 or any(len(rows) != 731 for rows in groups.values()):
        raise ValueError("Incomplete 2024–2025 anomaly inference")
    publish(ANOMALY_REPORT, {
        "model_version": manifest["model_version"], "model_sha256": MODEL_HASH,
        "input_sha256": WEATHER_HASH, "results": artifact(ROOT, output),
        "published_at_utc": now().isoformat(), "run_id": run_id, "stage": "historical_research",
    })
    return "published", sum(map(len, validated.values()))


def satellite(run_id):
    if not os.getenv("FIRMS_MAP_KEY"):
        return "credentials_required"
    from backend.app.environment_routes import near_real_time_fires
    product = near_real_time_fires()
    if product["freshness"] != "fresh":
        raise ValueError("FIRMS has no fresh validated data")
    publish(RUNS / f"firms_{run_id}.json", product)
    return "published"


def execute(args, run_id):
    report = {"run_id": run_id, "started_at_utc": now().isoformat(), "public_alerts_enabled": False, "stages": {}}

    def stage(name, operation):
        try:
            report["stages"][name] = {"status": operation()}
        except Exception as exc:
            # Provider errors may include a secret URL or connection string.
            report["stages"][name] = {"status": "failed", "error_type": type(exc).__name__}
            print(f"{name} failed: {type(exc).__name__}", file=sys.stderr, flush=True)

    def historical_inference():
        status, records = infer(run_id)
        report["archive_records"] = records
        return status

    stage("daily_archive_and_anomalies", historical_inference)
    if args.apply_archive:
        from scripts.ingest_weather_archive import ingest

        def import_archive():
            report["inserted_archive_records"] = ingest(os.environ["TERRALERT_ARCHIVE_DATABASE_URL"], weather_archive())
            return "verified"

        stage("postgis_archive", import_archive)
    if not args.skip_forecasts:
        def forecasts():
            subprocess.run([sys.executable, str(ROOT / "scripts/run_automated_forecast.py")],
                           cwd=ROOT, check=True, timeout=3600)
            return "published"

        stage("weather_rainfall_thermal_fwi", forecasts)
    stage("satellite_detections", lambda: satellite(run_id))
    report["status"] = "FAILED" if any(item["status"] == "failed" for item in report["stages"].values()) else "SUCCESS"
    report["finished_at_utc"] = now().isoformat()
    publish(RUNS / f"run_{run_id}.json", report)
    publish(LATEST, report)
    print(f"{run_id}: {report['status']}", flush=True)
    return 0 if report["status"] == "SUCCESS" else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-forecasts", action="store_true", help="Verify the daily archive and anomaly results without requesting a new forecast")
    parser.add_argument("--apply-archive", action="store_true", help="Explicitly enable PostGIS ingestion for this run")
    args = parser.parse_args()
    if args.apply_archive and not os.getenv("TERRALERT_ARCHIVE_DATABASE_URL"):
        parser.error("--apply-archive requires TERRALERT_ARCHIVE_DATABASE_URL")
    RUNS.mkdir(parents=True, exist_ok=True)
    with (RUNS / ".run.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            parser.error("A scientific worker run is already active")
        return execute(args, now().strftime("%Y%m%dT%H%M%S%fZ"))


if __name__ == "__main__":
    raise SystemExit(main())
