"""Read-only monitoring views over team products and public upstream feeds."""
import csv
import json
import os
import sqlite3
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from math import isfinite
from pathlib import Path
from threading import Lock
from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import APIRouter, HTTPException, Query

from .firms_provider import FIRMS_SOURCE, fetch_firms_csv
from .historical_layers import COMMUNES_PATH, ROOT, read_rows
from .scientific_publication import FORECAST_REPORT, forecast_file, resolve_artifact
from .weather_products import HOURLY_FIELDS, OPEN_METEO_PARAMS, OPEN_METEO_URL, hourly_records, morocco_days, rainfall_windows

router = APIRouter(prefix="/api/environment", tags=["Monitoring"])
DATA_ERRORS = (OSError, ValueError, KeyError, TypeError, sqlite3.Error)


def utc_now():
    return datetime.now(timezone.utc)


def iso_time(value):
    stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("Expected a timestamp with timezone")
    return stamp.astimezone(timezone.utc)


def csv_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


@lru_cache(maxsize=1)
def communes():
    rows = read_rows(COMMUNES_PATH, """
        SELECT ISO AS code, nom_fr AS name FROM communes_26191 ORDER BY nom_fr
    """)
    locations = {row["commune"]: row for row in csv_rows(ROOT / "data/weather/locations/commune_coordinates.csv")}
    if len(rows) != 11 or len({row["code"] for row in rows}) != 11 or set(locations) != {row["name"] for row in rows}:
        raise ValueError("Unexpected commune coverage")
    return {row["code"]: {**row, **locations[row["name"]]} for row in rows}


def commune(code):
    try:
        match = communes().get(code)
    except DATA_ERRORS:
        raise HTTPException(503, detail="Commune list unavailable") from None
    if not match:
        raise HTTPException(404, detail="Commune unavailable")
    return match


@router.get("/communes")
def monitoring_communes():
    try:
        return {"data": [{"code": row["code"], "name": row["name"]} for row in communes().values()]}
    except DATA_ERRORS:
        raise HTTPException(503, detail="Commune list unavailable") from None


class FeedCache:
    """Retry unavailable providers with backoff and retain bounded stale data."""
    def __init__(self, refresh_for, keep_for):
        self.refresh_for = timedelta(minutes=refresh_for)
        self.keep_for = timedelta(minutes=keep_for)
        self.lock = Lock()
        self.key_locks = {}
        self.success = {}
        self.failed = {}

    def read(self, key, fetch, label):
        with self.lock:
            key_lock = self.key_locks.setdefault(key, Lock())
        with key_lock:
            now = utc_now()
            last = self.success.get(key)
            failed_at = self.failed.get(key)
            if last and now - last[0] < self.refresh_for:
                return {**last[1], "freshness": "fresh"}
            if not failed_at or now - failed_at >= timedelta(minutes=1):
                try:
                    data = fetch(now)
                except DATA_ERRORS:
                    self.failed[key] = utc_now()
                else:
                    self.success[key] = (now, data)
                    self.failed.pop(key, None)
                    return {**data, "freshness": "fresh"}
            if last and now - last[0] < self.keep_for:
                return {**last[1], "freshness": "stale"}
            raise HTTPException(503, detail=f"{label} unavailable")


weather_cache = FeedCache(refresh_for=20, keep_for=180)
fires_cache = FeedCache(refresh_for=15, keep_for=90)


def open_meteo(location, now):
    query = urlencode({
        **OPEN_METEO_PARAMS, "hourly": OPEN_METEO_PARAMS["hourly"] + ",wind_direction_10m,weather_code",
        "latitude": location["latitude"], "longitude": location["longitude"],
    })
    with urlopen(f"{OPEN_METEO_URL}?{query}", timeout=8) as response:
        values = json.load(response)
    rows = hourly_records(values, location["name"], now)
    for field, output, maximum in (("wind_direction_10m", "wind_direction_deg", 360), ("weather_code", "weather_code", 99)):
        readings = values["hourly"].get(field)
        if readings is None:
            continue
        if len(readings) != len(rows):
            raise ValueError("Unexpected weather coverage")
        for row, measurement in zip(rows, readings):
            if measurement is not None and (not isinstance(measurement, int) or not 0 <= measurement <= maximum):
                raise ValueError("Invalid weather measurement")
            row[output] = measurement
    return weather_response(location, rows, now, now)


def weather_response(location, rows, retrieved, now):
    by_time = [(iso_time(row["forecast_time_utc"]), row) for row in rows]
    rainfall = rainfall_windows(location["name"], by_time, retrieved, retrieved.strftime("%Y%m%dT%H%M%SZ"))
    current_hour = now.replace(minute=0, second=0, microsecond=0)
    forecast = [{k: v for k, v in row.items() if k not in {"commune", "source", "retrieved_at_utc"}}
                for stamp, row in by_time if stamp >= current_hour]
    return {
        "commune_code": location["code"],
        "retrieved_at": retrieved.isoformat(),
        "source": "Open-Meteo",
        "hourly": forecast,
        "daily": morocco_days(by_time),
        "rainfall": rainfall,
    }


def scheduled_weather_rows():
    configured = os.getenv("TERRALERT_WEATHER_SNAPSHOT_DIR")
    folder = Path(configured) if configured else ROOT / "data/weather/forecasts/open_meteo"
    path = (forecast_file(FORECAST_REPORT, "weather") if not configured and FORECAST_REPORT.is_file()
            else max(folder.glob("forecast_*.csv"), default=None))
    return csv_rows(path) if path else []


def scheduled_weather(location, now, rows=None):
    # Reuse the team's scheduled Open-Meteo download during an upstream outage.
    if rows is None:
        rows = scheduled_weather_rows()
    selected = [row for row in rows if row["commune"] == location["name"]]
    if len(rows) != 11 * 96 or len(selected) != 96:
        return None
    stamps = {iso_time(row["retrieved_at_utc"]) for row in selected}
    if len(stamps) != 1 or {row["source"] for row in selected} != {"Open-Meteo Forecast API"}:
        return None
    retrieved = stamps.pop()
    if not now - weather_cache.keep_for <= retrieved <= now:
        return None
    fields = {key: [float(row[field]) for row in selected] for key, field in HOURLY_FIELDS.items()}
    fields["time"] = [row["forecast_time_utc"] for row in selected]
    normalized = hourly_records({"hourly": fields}, location["name"], retrieved)
    return {**weather_response(location, normalized, retrieved, now), "freshness": "stale", "delivery": "scheduled_snapshot"}


@router.get("/weather")
def live_weather(commune_code: str):
    location = commune(commune_code)
    try:
        return weather_cache.read(commune_code, lambda now: open_meteo(location, now), "Weather forecasts")
    except HTTPException as failure:
        if failure.status_code != 503:
            raise
        try:
            fallback = scheduled_weather(location, utc_now())
        except DATA_ERRORS:
            fallback = None
        if fallback:
            return fallback
        raise


@lru_cache(maxsize=1)
def monitoring_boundaries():
    source = json.loads((ROOT / "backend/data/monitored-communes.geojson").read_text())
    polys = []
    for feature in source["features"]:
        code = feature["properties"]["ISO"]
        polygons = polygon_parts(feature["geometry"])
        if not polygons:
            raise ValueError("Expected official commune polygons")
        polys.append((code, polygons))
    if len(polys) != 11 or {code for code, _ in polys} != set(communes()):
        raise ValueError("Unexpected boundary coverage")
    return sorted(polys)


def polygon_parts(geometry):
    if geometry["type"] == "Polygon":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiPolygon":
        return geometry["coordinates"]
    if geometry["type"] == "GeometryCollection":
        return [polygon for part in geometry["geometries"] for polygon in polygon_parts(part)]
    return []


def inside_ring(lon, lat, ring):
    inside = False
    for start, end in zip(ring, ring[1:]):
        x0, y0 = start[:2]
        x1, y1 = end[:2]
        if (y0 > lat) != (y1 > lat):
            if lon < x0 + (lat - y0) * (x1 - x0) / (y1 - y0):
                inside = not inside
    return inside


def commune_at(lon, lat, boundaries):
    for code, polygons in boundaries:
        for shell, *holes in polygons:
            if inside_ring(lon, lat, shell) and not any(inside_ring(lon, lat, ring) for ring in holes):
                return code
    return None


def firms_detections(rows, now, boundaries, window_hours=24):
    features = {}
    for row in rows:
        lon, lat = float(row["longitude"]), float(row["latitude"])
        if not -180 <= lon <= 180 or not -90 <= lat <= 90:
            raise ValueError("Invalid detection coordinates")
        acquisition = (row["acq_time"] or "").zfill(4)
        if not row["acq_time"]:
            raise ValueError("Missing detection time")
        stamp = datetime.strptime(f'{row["acq_date"]} {acquisition}', "%Y-%m-%d %H%M").replace(tzinfo=timezone.utc)
        if not now - timedelta(hours=window_hours) <= stamp <= now:
            continue
        code = commune_at(lon, lat, boundaries)
        if code is None:
            continue
        satellite = (row.get("satellite") or "").strip()
        frp = float(row["frp"]) if row.get("frp") else None
        if frp is not None and (not isfinite(frp) or frp < 0):
            raise ValueError("Invalid fire radiative power")
        confidence = {"l": "Low", "n": "Nominal", "h": "High"}.get((row.get("confidence") or "").lower())
        key = (stamp.isoformat(), satellite, lon, lat)
        features[key] = {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [lon, lat]},
            "properties": {
                "detected_at": stamp.isoformat(), "commune_code": code, "source": FIRMS_SOURCE,
                "satellite": satellite, "confidence_label": confidence, "frp_mw": frp,
                "instrument": (row.get("instrument") or "").strip() or None,
            },
        }
    return [features[key] for key in sorted(features, reverse=True)]


@router.get("/fires")
def near_real_time_fires():
    key = os.getenv("FIRMS_MAP_KEY", "").strip()
    def fetch(now):
        _, rows = fetch_firms_csv(key)
        return {"type": "FeatureCollection", "retrieved_at": now.isoformat(),
                "features": firms_detections(rows, now, monitoring_boundaries())}

    if key:
        try:
            return fires_cache.read("noaa20", fetch, "Satellite detections")
        except HTTPException:
            pass
    try:
        index = json.loads((ROOT / "logs/science/firms_latest.json").read_text(encoding="utf-8"))
        product = json.loads(resolve_artifact(ROOT, index["product"]).read_text(encoding="utf-8"))
        now = utc_now()
        refreshed = iso_time(product["retrieved_at"])
        if now - timedelta(minutes=90) <= refreshed <= now and product["type"] == "FeatureCollection":
            return {**product, "freshness": "fresh" if now - refreshed <= timedelta(minutes=15) else "stale",
                    "delivery": "scheduled_snapshot", "features": [feature for feature in product["features"]
                                 if now - timedelta(hours=24) <= iso_time(feature["properties"]["detected_at"]) <= now]}
    except DATA_ERRORS:
        pass
    raise HTTPException(503, detail="Satellite detections unavailable")


@router.get("/climatology")
def climatology(commune_code: str):
    selected = commune(commune_code)
    try:
        rows = csv_rows(ROOT / "data/weather/processed/weather_monthly_climatology_2001_2025.csv")
        fields = ("temperature_mean_c", "humidity_mean_pct", "wind_mean_kmh", "precipitation_mean_monthly_mm")
        data = [{"month": int(row["month"]), **{field: float(row[field]) for field in fields}}
                for row in rows if row["commune"] == selected["name"]]
        if sorted(row["month"] for row in data) != list(range(1, 13)):
            raise ValueError("Incomplete climatology")
        if any(not isfinite(row[field]) for row in data for field in fields):
            raise ValueError("Invalid climatology")
    except DATA_ERRORS:
        raise HTTPException(503, detail="Historical averages unavailable") from None
    return {"start_year": 2001, "end_year": 2025, "commune_code": commune_code,
            "data": sorted(data, key=lambda row: row["month"])}


def newest_json(pattern):
    path = max(ROOT.glob(pattern), default=None)
    return json.loads(path.read_text(encoding="utf-8")) if path else None


def wildfire_forecast(name, now):
    if os.getenv("TERRALERT_REQUIRE_PUBLICATION") == "1" and not FORECAST_REPORT.is_file():
        return None
    path = (forecast_file(FORECAST_REPORT, "fwi") if FORECAST_REPORT.is_file()
            else max((ROOT / "data/wildfires/forecasts").glob("fwi_forecast_*.csv"), default=None))
    if not path:
        return None
    rows = csv_rows(path)
    dates = sorted({date.fromisoformat(row["date"]) for row in rows})
    official_names = {item["name"] for item in communes().values()}
    if (len(rows) != 33 or len(dates) != 3
        or any({row["commune"] for row in rows if row["date"] == day.isoformat()} != official_names for day in dates)
        or any(row["model_status"] != "PROVISIONAL_RESEARCH" for row in rows)):
        return None
    runs = {row["forecast_run"] for row in rows}
    if len(runs) != 1:
        return None
    run_at = datetime.strptime(runs.pop(), "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    if not now - timedelta(days=2) <= run_at <= now or dates[-1] < now.date():
        return None
    levels = {"Very Low", "Low", "Moderate", "High", "Very High", "Extreme"}
    if any(not isfinite(float(row["fwi"])) or float(row["fwi"]) < 0 or row["danger_level"] not in levels
           for row in rows):
        return None
    selected = [{"date": row["date"], "index": float(row["fwi"]), "level": row["danger_level"]}
                for row in rows if row["commune"] == name and date.fromisoformat(row["date"]) >= now.date()]
    if not selected or any(not isfinite(row["index"]) or row["index"] < 0 for row in selected):
        return None
    return {"retrieved_at": run_at.isoformat(), "freshness": "stale" if now - run_at > timedelta(hours=30) else "fresh",
            "status": "PROVISIONAL_RESEARCH", "data": sorted(selected, key=lambda row: row["date"])}


def thermal_forecast(name, now):
    if os.getenv("TERRALERT_REQUIRE_PUBLICATION") == "1" and not FORECAST_REPORT.is_file():
        return None
    product = (json.loads(forecast_file(FORECAST_REPORT, "thermal").read_text(encoding="utf-8"))
               if FORECAST_REPORT.is_file() else newest_json("data/weather/forecasts/thermal_extremes/thermal_extremes_*.json"))
    if not product:
        return None
    metadata = product["metadata"]
    retrieved = iso_time(metadata["retrieved_at_utc"])
    if metadata.get("date_convention") != "UTC" or not now - timedelta(days=2) <= retrieved <= now:
        return None
    days = [row for row in product["daily"] if row["commune"] == name
            and date.fromisoformat(row["forecast_date_utc"]) >= now.date()
            and type(row["above_heat_threshold"]) is bool and type(row["below_cold_threshold"]) is bool]
    if not days:
        return None
    events = [{field: row[field] for field in ("hazard", "start_date_utc", "end_date_utc", "prospective_assessment", "duration_days")}
              for row in product["events"] if row["commune"] == name and row["hazard"] in {"heatwave", "coldwave"}
              and date.fromisoformat(row["end_date_utc"]) >= now.date() and {"prospective_assessment", "duration_days"} <= row.keys()]
    values = ("tmax_daily_forecast_c", "tmin_daily_forecast_c", "heat_threshold_p90_c", "cold_threshold_p10_c")
    return {"retrieved_at": retrieved.isoformat(), "events": events,
            "consecutive_days_required": metadata.get("consecutive_days_required"), "data": [
        {**{field: day[field] for field in ("forecast_date_utc", "above_heat_threshold", "below_cold_threshold")},
         **{field: day.get(field) if type(day.get(field)) in {int, float} and isfinite(day[field]) else None for field in values}}
        for day in sorted(days, key=lambda row: row["forecast_date_utc"])
    ]}


@router.get("/hazard-forecasts")
def research_forecasts(commune_code: str):
    selected = commune(commune_code)
    return local_research_forecasts(selected["name"], utc_now())


def local_research_forecasts(name, now):
    results = {}
    for key, read in (("wildfire", wildfire_forecast), ("thermal", thermal_forecast)):
        try:
            results[key] = read(name, now)
        except DATA_ERRORS:
            results[key] = None
    return results


@router.get("/regional-outlook")
def regional_outlook():
    """Summarize the same published forecasts used in the commune views."""
    now = utc_now()
    try:
        locations = communes()
    except DATA_ERRORS:
        raise HTTPException(503, detail="Monitored commune catalog unavailable") from None
    try:
        snapshot = scheduled_weather_rows()
    except DATA_ERRORS:
        snapshot = []
    try:
        candidates = alert_candidates()
    except HTTPException:
        candidates = {"status": "unavailable", "data": []}
    rows = []
    for location in locations.values():
        try:
            weather = scheduled_weather(location, now, snapshot)
            if weather and weather["hourly"]:
                weather = {**{key: weather[key] for key in ("daily", "rainfall", "retrieved_at")},
                           "current": weather["hourly"][0]}
            else:
                weather = None
        except DATA_ERRORS:
            weather = None
        rows.append({"code": location["code"], "name": location["name"], "weather": weather,
                     **local_research_forecasts(location["name"], now)})
    return {"as_of": now.isoformat(), "data": rows, "candidates": candidates,
            "flood": {"status": "pending_validation"}}


@router.get("/science/runs")
def science_runs(limit: int = Query(12, ge=1, le=50)):
    runs = []
    for path in sorted((ROOT / "logs/science").glob("run_*.json"), reverse=True)[:limit]:
        try:
            report = json.loads(path.read_text(encoding="utf-8"))
            if report["public_alerts_enabled"] is not False:
                continue
            runs.append({key: report.get(key) for key in (
                "run_id", "status", "trigger", "started_at_utc", "finished_at_utc", "stages", "mlflow",
                "observation_collection", "model_monitor",
            )})
        except DATA_ERRORS:
            continue
    return {"data": runs}


@router.get("/pipeline")
def pipeline_health():
    try:
        report = newest_json("logs/forecast/forecast_run_*.json")
        science = newest_json("logs/science/latest.json")
        if not report:
            return {"status": "unavailable", "science": science["stages"] if science else None}
        finish = iso_time(report["finished_at_utc"])
        status = {"SUCCESS": "completed", "FAILED": "failed", "FAILURE": "failed"}.get(report["status"], "unavailable")
        if status == "completed" and utc_now() - finish > timedelta(hours=36):
            status = "stale"
        return {"status": status, "finished_at": finish.isoformat(),
                "execution_id": report["execution_id"], "science": science["stages"] if science else None}
    except DATA_ERRORS:
        raise HTTPException(503, detail="Forecast update status unavailable") from None


@router.get("/alert-candidates")
def alert_candidates():
    """Surface team-generated research candidates separately from issued alerts."""
    if os.getenv("TERRALERT_REQUIRE_PUBLICATION") == "1" and not FORECAST_REPORT.is_file():
        return {"status": "missing", "data": []}
    try:
        product = (json.loads(forecast_file(FORECAST_REPORT, "candidates").read_text(encoding="utf-8"))
                   if FORECAST_REPORT.is_file() else newest_json("data/wildfires/alerts/wildfire_alert_candidates_*.json"))
        if not product:
            return {"status": "missing", "data": []}
        meta = product["metadata"]
        issued = iso_time(meta["generated_at_utc"])
        now = utc_now()
        if meta["status"] != "RESEARCH_ONLY_NOT_ISSUED":
            raise ValueError("Invalid alert candidate status")
        if not now - timedelta(days=2) <= issued <= now:
            return {"status": "expired", "data": []}
        locations = {item["name"] for item in communes().values()}
        rows = [row for row in product["candidates"] if row["commune"] in locations
                and row["forecast_run"] == meta["forecast_run"] and row["status"] == meta["status"]
                and date.fromisoformat(row["forecast_date"]) >= now.date()]
        return {"status": "current", "generated_at": issued.isoformat(), "data": [
            {key: row[key] for key in ("commune", "forecast_date", "danger_level", "fwi")} for row in rows
        ]}
    except DATA_ERRORS:
        raise HTTPException(503, detail="Forecast signals unavailable") from None
