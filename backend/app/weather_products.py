"""Open-Meteo hourly normalisation and the team's rainfall aggregation."""
from datetime import datetime, timedelta, timezone
from math import isfinite
from zoneinfo import ZoneInfo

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


# The UI and GeoAI use complete Morocco-local days from the same hourly forecast.
MOROCCO = ZoneInfo("Africa/Casablanca")
CONDITIONS = {
    0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast",
    45: "Fog", 48: "Freezing fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle",
    56: "Freezing drizzle", 57: "Heavy freezing drizzle", 61: "Light rain", 63: "Rain",
    65: "Heavy rain", 66: "Freezing rain", 67: "Heavy freezing rain", 71: "Light snow",
    73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Light showers", 81: "Showers",
    82: "Heavy showers", 85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorm",
    96: "Thunderstorm with hail", 99: "Heavy thunderstorm with hail",
}


def morocco_days(by_time):
    first, last = by_time[0][0].astimezone(MOROCCO).date(), by_time[-1][0].astimezone(MOROCCO).date()
    hourly = dict(by_time)
    days = []
    for step in range((last - first).days + 1):
        day = first + timedelta(days=step)
        local_midnight = datetime.combine(day, datetime.min.time(), MOROCCO)
        start = local_midnight.astimezone(timezone.utc)
        end = (local_midnight + timedelta(days=1)).astimezone(timezone.utc)
        dates = [start + i * STEP for i in range((end - start) // STEP)]
        if not all(t in hourly for t in dates):
            continue
        rows = [hourly[t] for t in dates]
        midday = min(rows, key=lambda row: abs(datetime.fromisoformat(row["forecast_time_utc"]).astimezone(MOROCCO).hour - 12))
        # Provider precipitation at each time covers the preceding hour.
        rain_dates = [t + STEP for t in dates]
        rain = round(sum(hourly[t]["precipitation_mm"] for t in rain_dates), 2) if all(t in hourly for t in rain_dates) else None
        temps = [row["temperature_c"] for row in rows]
        days.append({
            "date": day.isoformat(), "start": start.isoformat(), "end": end.isoformat(),
            "temperature_min_c": min(temps), "temperature_max_c": max(temps),
            "precipitation_mm": rain, "humidity_pct": round(sum(r["relative_humidity_pct"] for r in rows) / len(rows), 1),
            "wind_speed_kmh": max(r["wind_speed_kmh"] for r in rows),
            "weather_code": midday.get("weather_code"),
        })
    return days
