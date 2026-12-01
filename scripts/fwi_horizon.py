"""Shared three-day contract for operational wildfire forecasts."""

import csv
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

LOCATIONS = Path("data/weather/locations/commune_coordinates.csv")
CASABLANCA = ZoneInfo("Africa/Casablanca")
COMMUNE_COUNT = 11
FORECAST_DAYS = 3


def load_locations():
    with LOCATIONS.open(encoding="utf-8-sig", newline="") as source:
        locations = list(csv.DictReader(source))
    names = {row["commune"] for row in locations}
    if len(locations) != COMMUNE_COUNT or len(names) != COMMUNE_COUNT or not all(names):
        raise ValueError("Expected 11 distinct monitored communes")
    return locations


def local_noon(day):
    return datetime.combine(day, time(12), CASABLANCA).astimezone(timezone.utc)


def forecast_dates(reference):
    if reference.utcoffset() is None:
        raise ValueError("FWI reference time needs an explicit time zone")
    first = reference.astimezone(CASABLANCA).date()
    if local_noon(first) <= reference:
        first += timedelta(days=1)
    return tuple(first + timedelta(days=offset) for offset in range(FORECAST_DAYS))


def weather_reference_time(rows):
    times = {datetime.fromisoformat(row["retrieved_at_utc"]) for row in rows}
    if len(times) != 1:
        raise ValueError("Expected a single FWI weather reference time")
    return times.pop()


def validate_forecast(rows, communes, expected_dates=None):
    coverage = defaultdict(set)
    for row in rows:
        day = date.fromisoformat(row["date"])
        commune = row["commune"]
        if commune in coverage[day]:
            raise ValueError(f"Duplicate FWI commune-date record: {commune}, {day}")
        coverage[day].add(commune)

    dates = tuple(sorted(coverage))
    if expected_dates is None:
        if len(dates) != FORECAST_DAYS:
            raise ValueError(f"Expected 3 FWI forecast dates, found {len(dates)}")
        expected_dates = tuple(dates[0] + timedelta(days=offset) for offset in range(FORECAST_DAYS))
    if dates != expected_dates:
        raise ValueError(
            "Expected three consecutive local-noon FWI dates: "
            + ", ".join(day.isoformat() for day in expected_dates)
            + "; found " + (", ".join(day.isoformat() for day in dates) or "none")
        )

    for day in dates:
        if coverage[day] != communes:
            raise ValueError(f"Incomplete FWI commune coverage on {day}: "
                             f"missing {sorted(communes - coverage[day])}, "
                             f"unexpected {sorted(coverage[day] - communes)}")
    return dates


def select_weather_horizon(rows, communes, reference):
    dates = forecast_dates(reference)
    seen = set()
    recent, forecast = [], []
    for row in rows:
        day = date.fromisoformat(row["date"])
        key = row["commune"], day
        if key in seen:
            raise ValueError(f"Duplicate FWI weather commune-date record: {key[0]}, {day}")
        seen.add(key)
        if key[0] not in communes:
            raise ValueError(f"Unmonitored FWI commune: {key[0]}")
        period = "recent" if day < dates[0] else "forecast"
        if row["period"] != period:
            raise ValueError(f"Incorrect FWI weather period: {key[0]}, {day}")
        if period == "recent":
            recent.append(row)
        elif day in dates:
            forecast.append(row)
    validate_forecast(forecast, communes, dates)
    if not recent:
        raise ValueError("Missing recent FWI weather for fuel moisture initialization")
    return recent + forecast, dates
