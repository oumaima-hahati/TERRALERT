"""Run TERRALERT's validated daily research workflows without issuing alerts."""
import argparse
import json
import time
import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

from backend.app.local_config import load_local_config

load_local_config()

from backend.app.scientific_archive import ANOMALY_START, MODEL_HASH, ROOT, WEATHER_HASH, anomaly_archive, weather_archive
from backend.app.scientific_publication import ANOMALY_REPORT, artifact, file_digest, publish, resolve_artifact
from weather_anomaly.versioning import verify_manifest
from scripts.science_tracking import track
from scripts.daily_anomaly_feed import load_extension

RUNS = ROOT / "logs/science"
LATEST = RUNS / "latest.json"
MODEL_DIR = ROOT / "weather_anomaly/.local"


def now():
    return datetime.now(timezone.utc)


def infer(run_id):
    validated = weather_archive()
    extension, extension_hash, end = load_extension()
    manifest = verify_manifest(MODEL_DIR / "model_manifest.json")
    if manifest["model_sha256"] != MODEL_HASH or manifest["model_version"] != "1.0.0":
        raise ValueError("Unapproved Isolation Forest release")
    if ANOMALY_REPORT.exists():
        try:
            current = json.loads(ANOMALY_REPORT.read_text(encoding="utf-8"))
            if (current["input_sha256"] == WEATHER_HASH and current["model_sha256"] == MODEL_HASH
                and current.get("extension_sha256") == extension_hash):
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
    results = predict(ANOMALY_START.year, end.year, output_dir=release, observed_extension=extension)
    output = release / f"weather_anomalies_{ANOMALY_START.year}_{end.year}.csv"
    digest = file_digest(output)
    _, groups = anomaly_archive(output, digest, manifest["model_version"])
    expected_days = (end - ANOMALY_START).days + 1
    if len(results) != 11 * expected_days or any(len(rows) != expected_days for rows in groups.values()):
        raise ValueError("Incomplete daily anomaly inference")
    publish(ANOMALY_REPORT, {
        "model_version": manifest["model_version"], "model_sha256": MODEL_HASH,
        "input_sha256": WEATHER_HASH, "extension_sha256": extension_hash, "data_through": end.isoformat(),
        "results": artifact(ROOT, output),
        "published_at_utc": now().isoformat(), "run_id": run_id, "stage": "historical_research",
    })
    return "published", sum(map(len, validated.values()))


def satellite(run_id):
    if not os.getenv("FIRMS_MAP_KEY"):
        return "credentials_required"
    from backend.app.environment_routes import near_real_time_fires
    product = near_real_time_fires()
    if product["freshness"] != "fresh" or product.get("delivery") == "scheduled_snapshot":
        raise ValueError("FIRMS has no fresh validated data")
    output = RUNS / f"firms_{run_id}.json"
    publish(output, product)
    publish(RUNS / "firms_latest.json", {"status": "published", "run_id": run_id,
                                       "updated_at": product["retrieved_at"], "product": artifact(ROOT, output)})
    return "published"


def execute(args, run_id):
    trigger = "schedule" if os.getenv("TERRALERT_EXECUTION_TRIGGER") == "schedule" else "manual"
    report = {"run_id": run_id, "started_at_utc": now().isoformat(), "trigger": trigger,
              "public_alerts_enabled": False, "stages": {}}

    def stage(name, operation, retries=0):
        attempts = []
        for attempt in range(retries + 1):
            started = now().isoformat()
            try:
                status = operation()
                attempts.append({"started_at": started, "finished_at": now().isoformat(), "status": status})
                break
            except Exception as exc:
                status = "failed"
                attempts.append({"started_at": started, "finished_at": now().isoformat(), "status": status,
                                 "error_type": type(exc).__name__})
                print(f"{name} attempt {attempt + 1} failed: {type(exc).__name__}", file=sys.stderr, flush=True)
                if attempt < retries:
                    time.sleep(4 * (attempt + 1))
        report["stages"][name] = {"status": status, "attempts": attempts}

    def historical_inference():
        status, records = infer(run_id)
        report["archive_records"] = records
        return status

    if not args.satellite_only and not args.forecasts_only:
        continuous = os.getenv("TERRALERT_CONTINUOUS_MLOPS") == "1"
        if continuous:
            from scripts.collect_daily_observations import collect

            def observations():
                report["observation_collection"] = collect(ROOT)
                return report["observation_collection"]["status"]

            stage("daily_observation_collection", observations)
        stage("daily_archive_and_anomalies", historical_inference)
        if continuous and report["stages"]["daily_archive_and_anomalies"]["status"] != "failed":
            from weather_anomaly.continuous_monitor import run_monitor

            def model_monitor():
                report["model_monitor"] = run_monitor(ROOT, run_id)
                return report["model_monitor"]["status"]

            stage("continuous_model_monitor", model_monitor)
    if not args.satellite_only and not args.forecasts_only and os.getenv("TERRALERT_SYNC_DAILY_POSTGIS") == "1":
        from scripts.sync_daily_observations import sync

        def sync_daily_postgis():
            report["daily_postgis"] = sync(ROOT, apply=True)
            return "published"

        stage("postgis_daily_extension", sync_daily_postgis)
    if args.apply_archive:
        from scripts.ingest_weather_archive import ingest

        def import_archive():
            report["inserted_archive_records"] = ingest(os.environ["TERRALERT_ARCHIVE_DATABASE_URL"], weather_archive())
            return "verified"

        stage("postgis_archive", import_archive)
    if not args.skip_forecasts and not args.satellite_only and not getattr(args, "daily_only", False):
        def forecasts():
            subprocess.run([sys.executable, str(ROOT / "scripts/run_automated_forecast.py")],
                           cwd=ROOT, check=True, timeout=1800)
            return "published"

        stage("weather_rainfall_thermal_fwi", forecasts, retries=1)
        def flood_forecasts():
            subprocess.run([os.getenv("TERRALERT_FLOOD_PYTHON") or sys.executable, str(ROOT / "complete_flood_pipeline.py"), "--forecast-only", "--reuse-static"],
                           cwd=ROOT, check=True, timeout=1800)
            from backend.app.flood_forecast_routes import load_run, metadata
            meta = metadata(load_run())
            if meta["freshness"] != "fresh" or meta["grid_predictions"] != 1368 or meta["commune_predictions"] != 792:
                raise ValueError("Incomplete flood publication")
            report["flood_forecast"] = {k: meta[k] for k in ("run_id", "model_version", "grid_predictions", "commune_predictions", "public_alerts_enabled")}
            return "published"

        if os.getenv("TERRALERT_ENABLE_EXPERIMENTAL_FLOOD") == "1":
            stage("experimental_flood_forecast", flood_forecasts, retries=1)
    if not getattr(args, "daily_only", False) and not args.forecasts_only:
        stage("satellite_detections", lambda: satellite(run_id), retries=1)

    if os.getenv("TERRALERT_ARCHIVE_DATABASE_URL"):
        from scripts.ingest_operational_forecasts import (
            ingest_forecasts, ingest_satellite,
        )

        def store_forecasts():
            report["operational_database"] = ingest_forecasts(
                os.environ["TERRALERT_ARCHIVE_DATABASE_URL"],
                include_flood=os.getenv(
                    "TERRALERT_ENABLE_EXPERIMENTAL_FLOOD"
                ) == "1",
            )
            return "verified"

        def store_satellite():
            report["satellite_database"] = ingest_satellite(
                os.environ["TERRALERT_ARCHIVE_DATABASE_URL"]
            )
            return "verified"

        stages = report["stages"]

        weather_ready = stages.get(
            "weather_rainfall_thermal_fwi", {}
        ).get("status") == "published"

        flood_ready = (
            os.getenv("TERRALERT_ENABLE_EXPERIMENTAL_FLOOD") != "1"
            or stages.get(
                "experimental_flood_forecast", {}
            ).get("status") == "published"
        )

        if (
            not args.satellite_only
            and not args.skip_forecasts
            and not getattr(args, "daily_only", False)
            and weather_ready
            and flood_ready
        ):
            stage("postgis_operational_forecasts", store_forecasts)

        if stages.get(
            "satellite_detections", {}
        ).get("status") == "published":
            stage("postgis_satellite_detections", store_satellite)

    report["status"] = "FAILED" if any(item["status"] == "failed" for item in report["stages"].values()) else "SUCCESS"
    report["finished_at_utc"] = now().isoformat()
    report["mlflow"] = track(report, ROOT)
    publish(RUNS / f"run_{run_id}.json", report)
    publish(
        RUNS / "satellite_status.json" if args.satellite_only
        else RUNS / "forecast_status.json" if args.forecasts_only
        else LATEST,
        report
    )
    print(f"{run_id}: {report['status']}", flush=True)
    return 0 if report["status"] == "SUCCESS" else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-forecasts", action="store_true", help="Verify the daily archive and anomaly results without requesting a new forecast")
    parser.add_argument("--apply-archive", action="store_true", help="Explicitly enable PostGIS ingestion for this run")
    parser.add_argument("--forecasts-only", action="store_true",
                        help="Refresh forecasts without daily observation processing")
    parser.add_argument("--satellite-only", action="store_true", help="Refresh only the validated FIRMS product")
    parser.add_argument("--daily-only", action="store_true", help="Run daily observation and anomaly stages without forecast or satellite collection")
    args = parser.parse_args()
    if args.daily_only and (args.forecasts_only or args.satellite_only):
        parser.error("--daily-only cannot be combined with periodic modes")
    if args.forecasts_only and (args.satellite_only or args.skip_forecasts or args.apply_archive):
        parser.error("--forecasts-only cannot be combined with other execution modes")
    if args.satellite_only and args.apply_archive:
        parser.error("--satellite-only cannot ingest the weather archive")
    if args.apply_archive and not os.getenv("TERRALERT_ARCHIVE_DATABASE_URL"):
        parser.error("--apply-archive requires TERRALERT_ARCHIVE_DATABASE_URL")
    RUNS.mkdir(parents=True, exist_ok=True)
    with (RUNS / ".run.lock").open("a") as lock:
        try:
            if os.name == "nt":
                import msvcrt
                lock.seek(0, os.SEEK_END)
                if lock.tell() == 0:
                    lock.write("0")
                    lock.flush()
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                deadline = time.monotonic() + 1800
                waiting = False
                while True:
                    try:
                        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                        break
                    except BlockingIOError:
                        if time.monotonic() >= deadline:
                            raise
                        if not waiting:
                            print(
                                "Waiting for the active scientific worker...",
                                flush=True
                            )
                            waiting = True
                        time.sleep(5)
                if waiting:
                    print("Scientific worker lock acquired.", flush=True)
        except (BlockingIOError, PermissionError, OSError):
            parser.error("A scientific worker run is already active")
        return execute(args, now().strftime("%Y%m%dT%H%M%S%fZ"))


if __name__ == "__main__":
    raise SystemExit(main())
