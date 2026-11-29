"""Read-only analytics over published files and existing observations."""
import csv
import hashlib
import io
import json
import math
import os
from collections import Counter, defaultdict
from datetime import date
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query

from .environment_routes import DATA_ERRORS, climatology, commune, communes as all_communes, csv_rows, iso_time
from .hazard_routes import weather_history
from .historical_layers import ROOT, coldwave_indicators, heatwave_exposure, wildfire_fwi_history

router = APIRouter(prefix="/api/environment", tags=["Analytics"])
OBSERVATION_FIELDS = ("temperature_min_c", "temperature_max_c", "temperature_mean_c", "rainfall_mm", "humidity_pct", "wind_speed_kmh")
PROFILE_FIELDS = {
    "population": ("pop_total", "Population", "people"),
    "density": ("pop_km2", "Population density", "people/km²"),
    "area": ("area_km2", "Area", "km²"),
    "elevation": ("elev_mean", "Mean elevation", "m"),
    "slope": ("slope_mean", "Mean slope", "°"),
    "vegetation": ("veget_pct", "Vegetation cover", "%"),
    "drainage": ("merit_drain_km_km2", "Drainage density", "km/km²"),
    "urban": ("urban_pct", "Urban land cover", "%"),
    "tree": ("forest_pct", "Tree cover", "%"),
    "distance": ("merit_dist_mean_m", "Mean river distance", "m"),
    "stream": ("merit_order_max", "Maximum Strahler order", ""),
    "mfd_mean": ("mfd_mean_km2", "Mean MFD contributing area", "km²"),
    "mfd_median": ("mfd_median_km2", "Median MFD contributing area", "km²"),
    "mfd_p95": ("mfd_p95_km2", "95th-percentile MFD contributing area", "km²"),
    "mfd_p99": ("mfd_p99_km2", "99th-percentile MFD contributing area", "km²"),
    "mfd_max": ("mfd_max_km2", "Maximum MFD contributing area", "km²"),
    "mfd_coverage": ("mfd_valid_pct", "MFD valid pixel coverage", "%"),
}
HAZARD_METRICS = {
    "heatwave_days": ("heat", "Heatwave days", "days"),
    "heatwave_events": ("heat", "Heatwave events", "events"),
    "potential_person_days_2024": ("heat", "Potential heatwave exposure", "person-days"),
    "coldwave_days": ("cold", "Cold-wave days", "days"),
    "coldwave_events": ("cold", "Cold-wave events", "events"),
    "coldwave_pct": ("cold", "Cold-wave day share", "%"),
    "fwi_mean": ("fire", "Historical mean FWI", "index"),
    "high_days": ("fire", "High-or-higher FWI days", "days"),
    "fwi_max": ("fire", "Historical maximum FWI", "index"),
    "high_pct": ("fire", "High-or-higher FWI day share", "%"),
    "extreme_days": ("fire", "Extreme FWI days", "days"),
}


def selection(codes):
    requested = list(dict.fromkeys(codes.split(",")))
    if len(requested) > 5 or any(not item for item in requested):
        raise HTTPException(422, detail="Choose 1–5 monitored communes")
    return [commune(code) for code in requested]


@lru_cache(maxsize=1)
def profile_rows():
    rows = csv_rows(ROOT / "database/postgis/data/commune_indicators_flood_final.csv")
    indexed = {row["ISO"]: row for row in rows}
    if len(rows) != 11 or set(indexed) != set(all_communes()):
        raise ValueError("Unexpected commune profile coverage")
    return indexed


def number(value):
    if value is None or value == "":
        return None
    result = float(value)
    if not math.isfinite(result):
        raise ValueError("Invalid measurement")
    return result


def profile_values(code):
    try:
        row = profile_rows()[code]
        return {metric: number(row[field]) for metric, (field, _, _) in PROFILE_FIELDS.items()}
    except DATA_ERRORS:
        raise HTTPException(503, detail="Commune profile unavailable") from None


@lru_cache(maxsize=1)
def archive_rows():
    path = ROOT / "frontend/src/assets/gis/fire-archive.geojson"
    return [feature["properties"] for feature in json.loads(path.read_text())["features"]]


def archived_fires(code, start=None, end=None):
    try:
        return [row for row in archive_rows() if row["commune_code"] == code
                and (not start or iso_time(row["detected_at"]).date() >= start)
                and (not end or iso_time(row["detected_at"]).date() <= end)]
    except DATA_ERRORS:
        raise HTTPException(503, detail="Archived detections unavailable") from None


def observation_rows(code, start, end, source=None):
    if start > end or (end - start).days > 366 * 30:
        raise HTTPException(422, detail="Choose a valid period of up to 30 years")
    # Retain provider identity and paginate the existing query without blending sources.
    rows = []
    while True:
        page = weather_history(commune_code=code, start_date=start, end_date=end,
                               source=source, limit=2500, offset=len(rows))["data"]
        rows.extend(page)
        if len(page) < 2500:
            return rows
        if len(rows) >= 15_000:
            raise HTTPException(422, detail="Choose a narrower period or a single provider")


@router.get("/analytics/climate")
def climate_series(communes: str, period: str = Query("monthly", pattern="^(monthly|seasonal)$")):
    locations = selection(communes)
    output = []
    seasons = ("DJF", "MAM", "JJA", "SON")
    try:
        if period == "seasonal":
            raw = csv_rows(ROOT / "data/weather/processed/weather_seasonal_climatology_2001_2025.csv")
        for location in locations:
            code, name = location["code"], location["name"]
            if period == "monthly":
                data = climatology(code)["data"]
            else:
                fields = ("temperature_mean_c", "humidity_mean_pct", "wind_mean_kmh")
                data = [{"season": row["season"], "years": int(row["seasons"]),
                         "precipitation_mean_monthly_mm": number(row["precipitation_mean_seasonal_mm"]),
                         **{field: number(row[field]) for field in fields}}
                        for row in raw if row["commune"] == name]
                if {row["season"] for row in data} != set(seasons) or len(data) != 4:
                    raise ValueError("Incomplete seasonal climatology")
                data.sort(key=lambda row: seasons.index(row["season"]))
            output.append({"code": code, "name": name, "data": data})
    except DATA_ERRORS:
        raise HTTPException(503, detail="Climate averages unavailable") from None
    return {"start_year": 2001, "end_year": 2025, "data": output}


@router.get("/analytics/observations")
def historical_series(communes: str, start: date, end: date, source: str | None = Query(None, max_length=120)):
    output = []
    sources = set()
    for location in selection(communes):
        code, name = location["code"], location["name"]
        rows = observation_rows(code, start, end, source)
        groups = defaultdict(dict)
        for row in rows:
            provider = row.get("source") or "Unspecified"
            version = row.get("source_version") or "unspecified"
            sources.add(provider)
            key = str(row["observation_date"])
            records = groups[(provider, version)]
            if key not in records:
                records[key] = {"date": key, **{field: row.get(field) for field in OBSERVATION_FIELDS}}
        for (provider, version), records in sorted(groups.items()):
            output.append({"code": code, "name": name, "source": provider, "version": version,
                           "data": [records[key] for key in sorted(records)]})
    return {"sources": sorted(sources), "data": output}


@router.get("/analytics/indicators")
def indicator_series(communes: str):
    locations = selection(communes)
    products = {kind: {row["commune_code"]: row for row in endpoint()["data"]}
                for kind, endpoint in (("heat", heatwave_exposure), ("cold", coldwave_indicators),
                                       ("fire", wildfire_fwi_history))}
    return {"data": [{"code": item["code"], "name": item["name"],
                       **profile_values(item["code"]),
                       **{field: products[kind][item["code"]][field] for field, (kind, _, _) in HAZARD_METRICS.items()}}
                     for item in locations], "weather_period": [2001, 2025]}


@router.get("/analytics/detections")
def detection_series(communes: str, start: date, end: date):
    if start > end:
        raise HTTPException(422, detail="Start date must precede end date")
    output = []
    for item in selection(communes):
        counts = Counter(iso_time(row["detected_at"]).date().isoformat()
                         for row in archived_fires(item["code"], start, end))
        output.append({"code": item["code"], "name": item["name"], "data": [
            {"date": day, "detections": count} for day, count in sorted(counts.items())
        ]})
    return {"data": output}


@router.get("/analytics/anomalies")
def anomaly_series(communes: str, start: date, end: date):
    from weather_anomaly.versioning import verify_manifest

    locations = selection(communes)
    if start > end:
        raise HTTPException(422, detail="Start date must precede end date")
    configured = os.getenv("TERRALERT_ANOMALY_RESULTS")
    approved_version = os.getenv("TERRALERT_ANOMALY_MODEL_VERSION")
    approved_hash = os.getenv("TERRALERT_ANOMALY_RESULTS_SHA256")
    if not (configured and approved_version and approved_hash):
        return {"status": "missing", "data": []}
    try:
        path = Path(configured).resolve()
        manifest = verify_manifest(path.parent / "model_manifest.json")
        contents = path.read_bytes()
        if manifest["model_version"] != approved_version or hashlib.sha256(contents).hexdigest() != approved_hash:
            raise ValueError("Unapproved anomaly release")
        official = {row["name"] for row in all_communes().values()}
        selected = {item["name"] for item in locations}
        groups = defaultdict(list)
        seen = set()
        for row in csv.DictReader(io.StringIO(contents.decode("utf-8-sig"))):
            name, day = row["commune"], date.fromisoformat(row["date"])
            key = (name, day)
            score = number(row["anomaly_score"])
            flagged = row["is_anomaly"].lower()
            if (name not in official or key in seen or score is None or flagged not in {"true", "false"}
                or row["result_type"] != "STATISTICAL_ANOMALY_RESEARCH"
                or (score <= manifest["anomaly_threshold"]) != (flagged == "true")):
                raise ValueError("Invalid anomaly row")
            seen.add(key)
            if name in selected and start <= day <= end:
                groups[name].append({"date": day, "score": score, "flagged": flagged == "true"})
    except DATA_ERRORS:
        raise HTTPException(503, detail="Approved anomaly data unavailable") from None
    return {"status": "verified", "model_version": approved_version,
            "data": [{"code": item["code"], "name": item["name"], "data": sorted(groups[item["name"]], key=lambda row: row["date"])}
                     for item in locations if groups[item["name"]]]}


@router.get("/map-communes")
def map_communes():
    """Fallback geometry and profile snapshot from the committed, monitored scope."""
    try:
        locations = all_communes()
        profiles = profile_rows()
        source = json.loads((ROOT / "backend/data/monitored-communes.geojson").read_text())
        map_fields = {
            "population": "pop_total", "population_density": "pop_km2", "area": "area_km2",
            "avg_elevation": "elev_mean", "avg_slope": "slope_mean", "urban_coverage": "urban_pct",
            "tree_coverage": "forest_pct", "vegetation_coverage": "veget_pct",
            "river_length": "merit_stream_km", "drainage_density": "merit_drain_km_km2",
            "distance_to_river_mean": "merit_dist_mean_m", "stream_order_max": "merit_order_max",
        }
        features = []
        for feature in source["features"]:
            code = feature["properties"]["ISO"]
            row = profiles[code]
            name = locations[code]["name"]
            properties = {"commune_code": code, "nom_fr": name, "commune_name": name, "nom_ar": row["nom_ar"],
                          **{key: number(row[field]) for key, field in map_fields.items()},
                          **{key: number(value) for key, value in row.items() if key.startswith("mfd_")}}
            features.append({"type": "Feature", "properties": properties, "geometry": feature["geometry"]})
        if len(features) != 11 or {f["properties"]["commune_code"] for f in features} != set(locations):
            raise ValueError("Unexpected map snapshot coverage")
    except DATA_ERRORS:
        raise HTTPException(503, detail="Monitored commune map unavailable") from None
    return {"type": "FeatureCollection", "features": features, "snapshot": True}
