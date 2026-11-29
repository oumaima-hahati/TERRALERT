"""Validate an approved, contiguous NASA POWER and CHIRPS daily extension."""
import os
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from backend.app.scientific_archive import WEATHER_END, complete_archive, number, official_codes, verified_csv


def load_extension():
    location = os.getenv("TERRALERT_DAILY_FEED")
    checksum = os.getenv("TERRALERT_DAILY_FEED_SHA256")
    if not (location or checksum):
        return None, None, WEATHER_END
    if not (location and checksum):
        raise ValueError("An extension needs a file and its approved SHA-256")

    import pandas as pd

    codes = official_codes()
    groups = defaultdict(list)
    observations = []
    for raw in verified_csv(Path(location), checksum):
        day = date.fromisoformat(raw["date"])
        code = codes[raw["commune"]]
        values = {field: number(raw[field]) for field in
                  ("temperature_max_c", "temperature_min_c", "humidity_mean_pct", "wind_mean_ms", "precipitation_mm")}
        if (not WEATHER_END < day < datetime.now(timezone.utc).date()
            or raw["time_standard"] != "UTC" or raw["weather_source"] != "NASA_POWER"
            or raw["rainfall_source"] != "CHIRPS_v3_DAILY_SAT"
            or any(raw[field] != "24" for field in ("temp_hours", "humidity_hours", "wind_hours"))
            or values["temperature_min_c"] > values["temperature_max_c"] or not 0 <= values["humidity_mean_pct"] <= 100
            or min(values["wind_mean_ms"], values["precipitation_mm"]) < 0):
            raise ValueError("Daily extension has incompatible fields or coverage")
        groups[code].append({"observation_date": day})
        observations.append({
            "commune": raw["commune"], "date": pd.Timestamp(day), "weather_source": raw["weather_source"],
            "rainfall_source": raw["rainfall_source"], **values,
        })
    if not observations:
        raise ValueError("The daily extension contains no observations")
    end = max(row["date"].date() for row in observations)
    complete_archive(groups, codes, WEATHER_END + timedelta(days=1), end)
    return pd.DataFrame(observations), checksum, end
