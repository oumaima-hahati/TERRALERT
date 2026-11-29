#!/usr/bin/env python3
"""TERRALERT provisional wildfire forecast automation."""

import csv
import os
import math
import subprocess
import sys
import traceback
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from backend.app.scientific_publication import artifact, publish

LOG_DIR = ROOT / "logs" / "forecast"
LOG_DIR.mkdir(parents=True, exist_ok=True)

started = datetime.now(timezone.utc)
execution_id = started.strftime("%Y%m%dT%H%M%S%fZ")

log_path = LOG_DIR / f"forecast_run_{execution_id}.log"
status_path = LOG_DIR / f"forecast_run_{execution_id}.json"

steps = {
    "weather": (
        "Download hourly forecasts",
        "scripts/download_wildfire_forecasts.py",
        "data/weather/forecasts/open_meteo",
        "forecast_*.csv",
    ),
    "rainfall": (
        "Calculate 24h/72h rainfall forecasts",
        "scripts/calculate_rainfall_forecasts.py",
        "data/weather/forecasts/aggregated",
        "rainfall_weather_24h_72h_*.csv",
    ),
    "thermal": (
        "Evaluate provisional heatwaves and cold waves",
        "scripts/forecast_thermal_extremes.py",
        "data/weather/forecasts/thermal_extremes",
        "thermal_extremes_*.json",
    ),
    "fwi_weather": (
        "Prepare operational FWI inputs",
        "scripts/prepare_operational_fwi_weather.py",
        "data/weather/forecasts/fwi_inputs",
        "fwi_weather_*.csv",
    ),
    "fwi": (
        "Calculate provisional FWI",
        "scripts/calculate_operational_wildfire_fwi.py",
        "data/wildfires/forecasts",
        "fwi_forecast_*.csv",
    ),
    "candidates": (
        "Record provisional fire-weather signals",
        "scripts/generate_wildfire_alert_candidates.py",
        "data/wildfires/alerts",
        "wildfire_alert_candidates_*.json",
    ),
    "gis": (
        "Generate forecast GIS",
        "scripts/create_wildfire_forecast_gis.py",
        "data/wildfires/gis",
        "wildfire_forecast_*.gpkg",
    ),
}

completed = []
outputs = {}
status = "FAILED"
error = None


def log(message):
    print(message, flush=True)
    with log_path.open("a", encoding="utf-8") as f:
        f.write(message + "\n")


def run_step(number, name, script, folder, pattern, env_overrides=None, arguments=()):
    directory = ROOT / folder
    before = set(directory.glob(pattern)) if directory.exists() else set()

    log(f"\n[{number}/{len(steps)}] {name}")

    environment = os.environ.copy()
    environment.update(env_overrides or {})

    result = subprocess.run(
        [sys.executable, str(ROOT / script), *arguments],
        env=environment,
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=900,
    )

    with log_path.open("a", encoding="utf-8") as f:
        f.write(result.stdout)
        f.write(result.stderr)

    if result.returncode != 0:
        log(result.stdout[-2000:])
        log(result.stderr[-2000:])
        raise RuntimeError(
            f"{name} failed with exit code {result.returncode}"
        )

    after = set(directory.glob(pattern))
    created = sorted(after - before)

    if len(created) != 1:
        raise RuntimeError(
            f"{name}: expected exactly one new output, "
            f"found {len(created)}"
        )

    output = created[0]

    if output.stat().st_size == 0:
        raise RuntimeError(f"Empty output: {output}")

    log(f"SUCCESS: {output.relative_to(ROOT)}")
    completed.append(name)
    outputs[name] = str(output.relative_to(ROOT))
    return output


try:
    log("=== TERRALERT AUTOMATED FORECAST ===")
    log(f"Execution ID: {execution_id}")
    log("Public alerts: DISABLED")
    log("Status: PROVISIONAL_RESEARCH")

    hourly_csv = run_step(1, *steps["weather"])
    weather_run = hourly_csv.stem.removeprefix("forecast_")
    rainfall_csv = run_step(2, *steps["rainfall"], env_overrides={
        "TERRALERT_HOURLY_FORECAST_FILE": str(hourly_csv.resolve()),
    })
    if rainfall_csv.name != f"rainfall_weather_24h_72h_{weather_run}.csv":
        raise RuntimeError("Rainfall output does not match current forecast")

    daily = hourly_csv.with_name(f"daily_{hourly_csv.name}")
    if not daily.is_file():
        raise RuntimeError("Daily extrema missing from the current weather run")
    thermal_json = run_step(3, *steps["thermal"], arguments=("--daily", str(daily.resolve())))
    if thermal_json.name != f"thermal_extremes_{weather_run}.json":
        raise RuntimeError("Thermal output does not match the current weather run")

    with rainfall_csv.open(
        encoding="utf-8", newline=""
    ) as f:
        rainfall_records = list(csv.DictReader(f))

    rainfall_keys = {
        (r["commune"], int(r["horizon_hours"]))
        for r in rainfall_records
    }

    if not (
        len(rainfall_records) == 22
        and len(rainfall_keys) == 22
        and len({c for c, _ in rainfall_keys}) == 11
        and {h for _, h in rainfall_keys} == {24, 72}
        and all(
            int(r["hours_available"]) == int(r["horizon_hours"])
            and r["status"] == "PROVISIONAL_RESEARCH"
            and math.isfinite(float(r["rainfall_total_mm"]))
            and float(r["rainfall_total_mm"]) >= 0
            for r in rainfall_records
        )
    ):
        raise ValueError(
            "Rainfall forecast validation failed"
        )

    fwi_input = run_step(4, *steps["fwi_weather"])
    run_id = fwi_input.stem.removeprefix("fwi_weather_")
    forecast_csv = run_step(5, *steps["fwi"], env_overrides={
        "TERRALERT_FWI_WEATHER_FILE": str(fwi_input.resolve()),
    })
    if forecast_csv.name != f"fwi_forecast_{run_id}.csv":
        raise RuntimeError("FWI output does not match current input run")

    signals = run_step(6, *steps["candidates"], arguments=("--input", str(forecast_csv.resolve())))
    if signals.name != f"wildfire_alert_candidates_{run_id}.json":
        raise RuntimeError("Fire-weather signals do not match the current FWI run")

    gis_file = run_step(7, *steps["gis"], env_overrides={
        "TERRALERT_FWI_FORECAST_FILE": str(forecast_csv.resolve()),
    })
    if gis_file.name != f"wildfire_forecast_{run_id}.gpkg":
        raise RuntimeError("GIS output does not match current FWI run")

    with forecast_csv.open(
        encoding="utf-8", newline=""
    ) as f:
        records = list(csv.DictReader(f))

    communes = {r["commune"] for r in records}
    dates = {r["date"] for r in records}
    pairs = {(r["commune"], r["date"]) for r in records}

    if not (
        len(records) == 33
        and len(communes) == 11
        and len(dates) == 3
        and len(pairs) == 33
    ):
        raise ValueError("Incomplete 72-hour forecast coverage")

    if any(
        r["model_status"] != "PROVISIONAL_RESEARCH"
        for r in records
    ):
        raise ValueError("Unexpected model status")

    if any(
        not math.isfinite(float(r["fwi"]))
        or float(r["fwi"]) < 0
        for r in records
    ):
        raise ValueError("Invalid forecast FWI values")

    # Validate the GeoPackage's feature count.
    import sqlite3

    with sqlite3.connect(gis_file) as conn:
        table_row = conn.execute("""
            SELECT table_name
            FROM gpkg_contents
            WHERE data_type = 'features'
        """).fetchone()

        if table_row is None:
            raise ValueError("No GIS feature layer found")

        table_name = table_row[0].replace('"', '""')
        feature_count = conn.execute(
            f'SELECT COUNT(*) FROM "{table_name}"'
        ).fetchone()[0]

        integrity = conn.execute(
            "PRAGMA integrity_check"
        ).fetchone()[0]

    if feature_count != 33 or integrity != "ok":
        raise ValueError("GIS output validation failed")

    status = "SUCCESS"

    log("\n=== FINAL VALIDATION ===")
    log(f"Communes: {len(communes)}")
    log(f"Forecast dates: {len(dates)}")
    log(f"FWI records: {len(records)}")
    log(f"GIS features: {feature_count}")
    log(f"Database integrity: {integrity}")
    log("Public alerts generated: NO")
    log("\nSUCCESS: Automated forecast pipeline completed!")

except Exception as exc:
    error = str(exc)
    log("\n=== PIPELINE FAILED ===")
    log(error)
    log(traceback.format_exc())

finally:
    finished = datetime.now(timezone.utc)

    report = {
        "execution_id": execution_id,
        "started_at_utc": started.isoformat(),
        "finished_at_utc": finished.isoformat(),
        "status": status,
        "completed_steps": completed,
        "outputs": outputs,
        "error": error,
        "public_alerts_enabled": False,
        "model_status": "PROVISIONAL_RESEARCH",
    }

    if status == "SUCCESS":
        try:
            report["artifacts"] = {key: artifact(ROOT, path) for key, path in (
                ("weather", hourly_csv), ("rainfall", rainfall_csv), ("thermal", thermal_json),
                ("fwi", forecast_csv), ("candidates", signals), ("gis", gis_file),
            )}
            publish(LOG_DIR / "published.json", report)
        except (OSError, ValueError) as exc:
            status = report["status"] = "FAILED"
            report["error"] = f"Publication failed: {type(exc).__name__}"
    publish(status_path, report)

    log(f"\nRun status: {status}")
    log(f"Status file: {status_path.relative_to(ROOT)}")

if status != "SUCCESS":
    sys.exit(1)
