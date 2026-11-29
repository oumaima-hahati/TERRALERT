"""Open-Meteo hourly normalisation and the team's rainfall aggregation."""
from datetime import datetime, timedelta, timezone
from math import isfinite

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
HOURLY_FIELDS = {
    "temperature_2m": "temperature_c",
    "relative_humidity_2m": "relative_humidity_pct",
    "wind_speed_10m": "wind_speed_kmh",
    "precipitation": "precipitation_mm",
}
OPEN_METEO_PARAMS = {
    "hourly": ",".join(HOURLY_FIELDS),
    "daily": "temperature_2m_max,temperature_2m_min",
    "wind_speed_unit": "kmh",
    "precipitation_unit": "mm",
    "temperature_unit": "celsius",
    "timezone": "UTC",
    "forecast_days": 4,
}
STEP = timedelta(hours=1)


def hourly_records(data, commune, retrieved_at):
    hourly = data["hourly"]
    times = hourly["time"]
    if data.get("utc_offset_seconds", 0) != 0:
        raise ValueError(f"{commune}: expected UTC hours")
    if len(times) != 96 or any(len(hourly[field]) != len(times) for field in HOURLY_FIELDS):
        raise ValueError(f"{commune}: inconsistent hourly coverage")
    parsed = [datetime.fromisoformat(value) for value in times]
    if any(t.tzinfo is not None and t.utcoffset() != timedelta(0) for t in parsed):
        raise ValueError(f"{commune}: expected UTC hours")
    if any(b - a != STEP for a, b in zip(parsed, parsed[1:])):
        raise ValueError(f"{commune}: missing or duplicate forecast hours")
    records = []
    for index, stamp in enumerate(parsed):
        values = {}
        for provider_field, field in HOURLY_FIELDS.items():
            value = hourly[provider_field][index]
            if value is None or not isfinite(float(value)):
                raise ValueError(f"{commune}: invalid {provider_field}")
            values[field] = float(value)
        if (not 0 <= values["relative_humidity_pct"] <= 100
            or values["wind_speed_kmh"] < 0 or values["precipitation_mm"] < 0):
            raise ValueError(f"{commune}: hourly values out of range")
        records.append({
            "commune": commune,
            "forecast_time_utc": stamp.replace(tzinfo=timezone.utc).isoformat(),
            "retrieved_at_utc": retrieved_at.isoformat(),
            "source": "Open-Meteo Forecast API",
            **values,
        })
    return records


def rainfall_windows(commune, hourly, retrieved, run_id):
    """Return the existing 24h/72h summaries from the first whole UTC hour after retrieval."""
    start = retrieved.replace(minute=0, second=0, microsecond=0) + STEP
    by_time = dict(hourly)
    if len(hourly) != 96 or len(by_time) != 96:
        raise ValueError(f"Invalid hourly coverage: {commune}")
    results = []
    for horizon in (24, 72):
        expected = [start + i * STEP for i in range(horizon)]
        if any(t not in by_time for t in expected):
            raise ValueError(f"{commune}: incomplete future {horizon}h window")
        subset = [by_time[t] for t in expected]
        temperatures = [row["temperature_c"] for row in subset]
        results.append({
            "commune": commune,
            "forecast_run_id": run_id,
            "retrieved_at_utc": retrieved.isoformat(),
            "window_start_utc": start.isoformat(),
            "window_end_utc": (start + horizon * STEP).isoformat(),
            "horizon_hours": horizon,
            "hours_available": len(subset),
            "rainfall_total_mm": round(sum(row["precipitation_mm"] for row in subset), 2),
            "temperature_mean_c": round(sum(temperatures) / len(subset), 2),
            "temperature_min_c": round(min(temperatures), 2),
            "temperature_max_c": round(max(temperatures), 2),
            "humidity_mean_pct": round(sum(row["relative_humidity_pct"] for row in subset) / len(subset), 2),
            "wind_mean_kmh": round(sum(row["wind_speed_kmh"] for row in subset) / len(subset), 2),
            "source": "Open-Meteo",
            "status": "PROVISIONAL_RESEARCH",
        })
    return results
