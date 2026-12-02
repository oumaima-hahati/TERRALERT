#!/usr/bin/env python3
"""Calculate provisional FWI using recent and forecast weather."""

import csv
import os
import subprocess
import sys
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.fwi_horizon import load_locations, select_weather_horizon, validate_forecast, weather_reference_time

WEATHER_DIR = Path("data/weather/forecasts/fwi_inputs")
OUTPUT_DIR = Path("data/wildfires/forecasts")
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

files = sorted(WEATHER_DIR.glob("fwi_weather_*.csv"))

if not files:
    raise SystemExit("No operational FWI weather file found.")

selected = os.environ.get("TERRALERT_FWI_WEATHER_FILE")
source_weather = Path(selected) if selected else files[-1]

if (
    not source_weather.is_file()
    or source_weather.resolve().parent != WEATHER_DIR.resolve()
    or not source_weather.name.startswith("fwi_weather_")
):
    raise ValueError("Invalid operational FWI input file")
run_id = source_weather.stem.replace("fwi_weather_", "")

base_script = Path("scripts/calculate_wildfire_fwi.py")
generated_script = OUTPUT_DIR / f"_fwi_calculator_{run_id}.py"

all_output = OUTPUT_DIR / f"fwi_all_{run_id}.csv"
forecast_output = OUTPUT_DIR / f"fwi_forecast_{run_id}.csv"

with source_weather.open(encoding="utf-8", newline="") as f:
    input_reader = csv.DictReader(f)
    input_weather = list(input_reader)
    fields = input_reader.fieldnames

communes = {row["commune"] for row in load_locations()}
weather, dates = select_weather_horizon(input_weather, communes, weather_reference_time(input_weather))

period_lookup = {
    (row["commune"], row["date"]): row["period"]
    for row in weather
}

# Existing weather files may still contain the fourth noon. Pass all recent
# rows and the contracted horizon to the unchanged scientific calculator.
with TemporaryDirectory(dir=OUTPUT_DIR) as scratch:
    calculator_input = source_weather
    if len(weather) != len(input_weather):
        calculator_input = Path(scratch) / source_weather.name
        with calculator_input.open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fields)
            writer.writeheader()
            writer.writerows(weather)

    code = base_script.read_text(encoding="utf-8")
    replacements = {
        "data/weather/processed/fwi_weather_historical.csv": calculator_input.as_posix(),
        "data/wildfires/processed/wildfire_fwi_historical.csv": all_output.as_posix(),
    }
    for old, new in replacements.items():
        if code.count(old) != 1:
            raise ValueError(f"Unexpected calculator source: {old}")
        code = code.replace(old, new)

    generated_script.write_text(code, encoding="utf-8")
    print("=== CALCULATING OPERATIONAL FWI ===", flush=True)
    subprocess.run([sys.executable, str(generated_script)], check=True)

with all_output.open(encoding="utf-8", newline="") as f:
    all_rows = list(csv.DictReader(f))

output_keys = {(row["commune"], row["date"]) for row in all_rows}
if len(all_rows) != len(output_keys) or output_keys != period_lookup.keys():
    raise ValueError("FWI output commune-date keys do not match the weather inputs")

forecast_rows = []

for row in all_rows:
    key = (row["commune"], row["date"])

    if period_lookup[key] != "forecast":
        continue

    if row["quality"] != "provisional":
        raise ValueError(f"Forecast still in warm-up: {key}")

    row["model_status"] = "PROVISIONAL_RESEARCH"
    row["weather_source"] = "Open-Meteo"
    row["forecast_run"] = run_id

    forecast_rows.append(row)

validate_forecast(forecast_rows, communes, dates)

fields = list(forecast_rows[0])

temporary = forecast_output.with_suffix(".tmp")
with temporary.open("w", encoding="utf-8", newline="") as f:
    writer = csv.DictWriter(f, fieldnames=fields)
    writer.writeheader()
    writer.writerows(
        sorted(forecast_rows, key=lambda r: (r["date"], r["commune"]))
    )

temporary.replace(forecast_output)

print("\n=== TERRALERT PROVISIONAL FWI FORECAST ===")
print("Forecast run:", run_id)
print("Communes:", len({r["commune"] for r in forecast_rows}))
print("Forecast dates:", [day.isoformat() for day in dates])
print("Forecast records:", len(forecast_rows))
print("FWI minimum:", min(float(r["fwi"]) for r in forecast_rows))
print("FWI maximum:", max(float(r["fwi"]) for r in forecast_rows))

print("\nDanger distribution:")
for level, count in sorted(
    Counter(r["danger_level"] for r in forecast_rows).items()
):
    print(f"{level}: {count}")

print("\nSaved:", forecast_output)
print("Public alerts generated: NO")
print("Status: PROVISIONAL RESEARCH")
print("\nSUCCESS: Provisional wildfire forecasts calculated!")
