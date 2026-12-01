#!/usr/bin/env python3
"""TERRALERT: 24h/72h Open-Meteo forecast aggregation."""

import csv
import os
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app.weather_products import rainfall_windows

SOURCE = Path("data/weather/forecasts/open_meteo")
OUTPUT = Path("data/weather/forecasts/aggregated")
OUTPUT.mkdir(parents=True, exist_ok=True)

override = os.environ.get("TERRALERT_HOURLY_FORECAST_FILE")
if override:
    input_file = Path(override)
else:
    input_file = max(SOURCE.glob("forecast_*.csv"), default=None)
    if input_file is None:
        raise SystemExit("ERROR: No hourly forecast files found.")

if not input_file.is_file():
    raise FileNotFoundError(input_file)
run_id = input_file.stem.removeprefix("forecast_")

with input_file.open(newline="", encoding="utf-8") as f:
    records = list(csv.DictReader(f))

required = {
    "commune", "forecast_time_utc", "retrieved_at_utc",
    "precipitation_mm", "temperature_c",
    "relative_humidity_pct", "wind_speed_kmh",
}

if not records or not required.issubset(records[0]):
    raise ValueError("Missing required forecast fields")

groups = {}
retrieval_times = set()

for r in records:
    name = r["commune"]
    stamp = datetime.fromisoformat(
        r["forecast_time_utc"].replace("Z", "+00:00")
    )

    retrieved = datetime.fromisoformat(
        r["retrieved_at_utc"].replace("Z", "+00:00")
    )

    if stamp.utcoffset() != timedelta(0):
        raise ValueError("Forecast timestamp must be UTC")

    if retrieved.utcoffset() != timedelta(0):
        raise ValueError("Retrieval timestamp must be UTC")

    retrieval_times.add(retrieved)

    values = {}
    for column in (
        "precipitation_mm", "temperature_c",
        "relative_humidity_pct", "wind_speed_kmh"
    ):
        value = float(r[column])
        if not math.isfinite(value):
            raise ValueError(f"Invalid {column}: {name}")
        values[column] = value

    if values["precipitation_mm"] < 0:
        raise ValueError(f"Negative rainfall: {name}")
    if values["wind_speed_kmh"] < 0:
        raise ValueError(f"Negative wind speed: {name}")
    if not 0 <= values["relative_humidity_pct"] <= 100:
        raise ValueError(f"Invalid humidity: {name}")

    groups.setdefault(name, []).append((stamp, values))

if len(groups) != 11 or len(records) != 1056:
    raise ValueError("Expected 11 communes x 96 hourly records")

if len(retrieval_times) != 1:
    raise ValueError("Inconsistent forecast retrieval timestamps")

retrieved = next(iter(retrieval_times))

results = [
    summary
    for commune, rows in sorted(groups.items())
    for summary in rainfall_windows(commune, rows, retrieved, run_id)
]
start = results[0]["window_start_utc"]

if len(results) != 22:
    raise ValueError("Expected 22 commune-horizon records")

output = OUTPUT / f"rainfall_weather_24h_72h_{run_id}.csv"

with output.open("x", newline="", encoding="utf-8") as f:
    writer = csv.DictWriter(
        f, fieldnames=list(results[0].keys())
    )
    writer.writeheader()
    writer.writerows(results)

print("=== TERRALERT RAINFALL FORECASTS ===")
print("Study areas:", len(groups))
print("Forecast run:", run_id)
print("Forecast start (UTC):", start)
print("Horizons: 24h, 72h")
print("Total records:", len(results))

for horizon in (24, 72):
    subset = [
        r for r in results
        if r["horizon_hours"] == horizon
    ]
    print(f"\n=== {horizon}h RAINFALL ===")
    for row in sorted(
        subset,
        key=lambda r: r["rainfall_total_mm"],
        reverse=True
    ):
        print(
            f'{row["commune"]:20} '
            f'{row["rainfall_total_mm"]:7.2f} mm'
        )

print("\nOutput:", output)
print("Public alerts generated: NO")
print("\nSUCCESS: 24h/72h forecasts calculated!")
