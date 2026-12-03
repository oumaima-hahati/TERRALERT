"""Read-only analytics over published files and existing observations."""
import csv
import json
import math
import os
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Query

from .environment_routes import (DATA_ERRORS, climatology, commune, communes as all_communes, csv_rows,
                                 iso_time, pipeline_health, science_runs, utc_now)
from .hazard_routes import weather_history
from .historical_layers import ROOT, coldwave_indicators, heatwave_exposure, wildfire_fwi_history
from .scientific_publication import ANOMALY_REPORT, resolve_artifact
from .scientific_archive import (ANOMALY_START, ANOMALY_END, SOURCE, SOURCE_VERSION, WEATHER_START, WEATHER_END, WEATHER_FIELDS,
                                 anomaly_archive, records_between, weather_archive)
from .weather_products import MOROCCO

router = APIRouter(prefix="/api/environment", tags=["Analytics"])
OBSERVATION_FIELDS = tuple(WEATHER_FIELDS)
PROFILE_FIELDS = {
    "population": ("pop_total", "Population", "people"),
    "density": ("pop_km2", "Population density", "people/km²"),
    "area": ("area_km2", "Area", "km²"),
    "elevation": ("elev_mean", "Mean elevation", "m"),
    "slope": ("slope_mean", "Mean slope", "°"),
    "vegetation": ("veget_pct", "Vegetation cover", "%"),
    "drainage": ("merit_drain_km_km2", "Drainage density", "km/km²"),
    "river_length": ("merit_stream_km", "Total mapped river length", "km"),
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
    archive = []
    if (not source or source == SOURCE) and start <= WEATHER_END and end >= WEATHER_START:
        try:
            archive = records_between(weather_archive()[code], start, end)
        except DATA_ERRORS:
            if source == SOURCE and not os.getenv("DATABASE_URL"):
                raise HTTPException(503, detail="Verified historical archive unavailable") from None
    if archive and (source == SOURCE or WEATHER_START <= start <= end <= WEATHER_END and not os.getenv("DATABASE_URL")):
        return archive

    # Keep each provider distinct and deduplicate previously ingested archive rows.
    rows = []
    try:
        while len(rows) < 15_000:
            page = weather_history(commune_code=code, start_date=start, end_date=end,
                                   source=source, limit=2500, offset=len(rows))["data"]
            rows.extend(page)
            if len(page) < 2500:
                return [*archive, *(row for row in rows if not archive or (row["source"], row["source_version"]) != (SOURCE, SOURCE_VERSION))]
    except HTTPException as error:
        if error.status_code == 503 and archive:
            return archive
        raise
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
    locations = all_communes().values() if communes == "all" else selection(communes)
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


def published_anomalies():
    configured = os.getenv("TERRALERT_ANOMALY_RESULTS")
    try:
        if configured:
            version = os.getenv("TERRALERT_ANOMALY_MODEL_VERSION")
            digest = os.getenv("TERRALERT_ANOMALY_RESULTS_SHA256")
            if not version or not digest:
                raise ValueError("An externally published release needs an approved version and checksum")
            return anomaly_archive(Path(configured).resolve(), digest, version)
        if ANOMALY_REPORT.is_file():
            publication = json.loads(ANOMALY_REPORT.read_text(encoding="utf-8"))
            path = resolve_artifact(ROOT, publication["results"])
            return anomaly_archive(path, publication["results"]["sha256"], publication["model_version"])
        return anomaly_archive()
    except DATA_ERRORS:
        raise HTTPException(503, detail="Verified anomaly data unavailable") from None


@router.get("/analytics/anomalies")
def anomaly_series(communes: str, start: date, end: date):
    locations = selection(communes)
    if start > end:
        raise HTTPException(422, detail="Start date must precede end date")
    manifest, products = published_anomalies()
    return {"status": "verified", "model_version": manifest["model_version"], "threshold": manifest["anomaly_threshold"],
            "data": [{"code": item["code"], "name": item["name"], "data": [
                {"date": row["observation_date"], **{key: value for key, value in row.items() if key != "observation_date"}}
                for row in records_between(products[item["code"]], start, end)
            ]} for item in locations]}


@router.get("/analytics/anomaly-frequency")
def anomaly_frequency(start: date, end: date):
    if start > end:
        raise HTTPException(422, detail="Start date must precede end date")
    _, products = published_anomalies()
    months, years, per_commune = defaultdict(Counter), defaultdict(Counter), []
    for code, location in all_communes().items():
        rows = records_between(products[code], start, end)
        per_commune.append({"name": location["name"], "scored": len(rows), "flagged": sum(row["flagged"] for row in rows)})
        for row in rows:
            day = row["observation_date"]
            for bucket in (months[day.isoformat()[:7]], years[str(day.year)]):
                bucket["scored"] += 1
                bucket["flagged"] += int(row["flagged"])
    return {"communes": per_commune, "months": months, "years": years}


def next_science_execution(now):
    # A systemd timer's next firing is outside the API. Only display a time
    # when its local clock has been explicitly configured for this deployment.
    configured = os.getenv("TERRALERT_SCIENCE_SCHEDULE_AT")
    if not configured:
        return None
    try:
        clock = time.fromisoformat(configured)
        if clock.tzinfo is not None:
            return None
        day = now.astimezone(MOROCCO).date()
        due = datetime.combine(day, clock, MOROCCO)
        return due if due > now else due + timedelta(days=1)
    except ValueError:
        return None


def mlflow_operator_url():
    url = os.getenv("TERRALERT_MLFLOW_OPERATOR_URL", "").strip()
    try:
        target = urlsplit(url)
        localhost = target.hostname in {"localhost", "127.0.0.1", "::1"}
        if (target.hostname and not target.username and not target.password and not target.query and not target.fragment
            and (target.scheme == "https" or localhost and target.scheme == "http")):
            return url
    except ValueError:
        pass
    return None


def latest_model_monitoring_run():
    """Select the newest daily monitoring attempt, independently of frequent forecasts."""
    for path in sorted((ROOT / "logs/science").glob("run_*.json"), reverse=True):
        try:
            report = json.loads(path.read_text(encoding="utf-8"))
            if report.get("public_alerts_enabled") is not False:
                continue
            if "continuous_model_monitor" not in report.get("stages", {}) and not report.get("model_monitor"):
                continue
            return {key: report.get(key) for key in (
                "run_id", "status", "finished_at_utc", "stages", "model_monitor", "observation_collection",
            )}
        except DATA_ERRORS:
            continue
    return None


@router.get("/science/operations")
def science_operations():
    runs = science_runs(12)["data"]
    try:
        update = pipeline_health()
        forecast = {"status": update["status"], "finished_at": update.get("finished_at")}
    except HTTPException:
        forecast = {"status": "unavailable", "finished_at": None}
    manifest, coverage = None, None
    try:
        verified, groups = published_anomalies()
        manifest = {key: verified[key] for key in ("model_version", "anomaly_threshold", "score_method", "mlflow_run_id")}
        dates = [row["observation_date"] for rows in groups.values() for row in rows]
        coverage = {"communes": len(groups), "predictions": len(dates),
                    "flagged": sum(row["flagged"] for rows in groups.values() for row in rows),
                    "start": min(dates), "end": max(dates)}
    except (HTTPException, *DATA_ERRORS):
        pass
    training = []
    try:
        export = json.loads((ROOT / "docs/MLFLOW_EXPERIMENT_EXPORT.json").read_text(encoding="utf-8"))
        run = next(row for row in export["runs"]
                   if row["status"] == "FINISHED" and row["parameters"].get("model_version") == "1.0.0")
        if manifest and run["run_id"] != manifest["mlflow_run_id"]:
            raise ValueError("Unmatched model experiment")
        for split in ("train", "validation", "test"):
            start, end = (int(run["parameters"][f"{split}_{key}"]) for key in ("start", "end"))
            training.append({"split": split, "start": start, "end": end, **{
                key: run["metrics"][f"{split}_{key}"] for key in ("records", "mean_score", "anomaly_count", "anomaly_pct")
            }})
    except (StopIteration, *DATA_ERRORS):
        training = []
    return {"runs": runs, "latest_model_monitoring": latest_model_monitoring_run(), "forecast": forecast, "model": manifest, "model_integrity": "verified" if manifest else "unavailable",
            "predictions": coverage, "training": training, "weather_period": [WEATHER_START, WEATHER_END],
            "next_scheduled_at": next_science_execution(utc_now()), "operator_url": mlflow_operator_url(),
            "public_alerts_enabled": False}


@router.get("/analytics/map-summary")
def map_summary(product: str = Query(pattern="^(weather|anomalies)$"), start: date | None = None, end: date | None = None):
    if product == "weather":
        start, end = start or WEATHER_END.replace(month=1, day=1), end or WEATHER_END
        try:
            groups = weather_archive()
        except DATA_ERRORS:
            raise HTTPException(503, detail="Verified historical archive unavailable") from None
    else:
        start, end = start or ANOMALY_START, end or ANOMALY_END
        _, groups = published_anomalies()
    if start > end or (end - start).days > 30 * 366:
        raise HTTPException(422, detail="Choose a valid period of up to 30 years")
    output = []
    for code, rows in groups.items():
        selected = records_between(rows, start, end)
        if not selected:
            continue
        if product == "weather":
            valid_days = (end - start).days + 1
            values = {
                field: sum(row[field] for row in selected) / len(selected) for field in
                ("temperature_mean_c", "humidity_pct", "wind_speed_kmh")
            }
            values["rainfall_mm"] = sum(row["rainfall_mm"] for row in selected) if len(selected) == valid_days else None
        else:
            count = sum(row["flagged"] for row in selected)
            values = {"anomaly_days": count, "anomaly_share": count * 100 / len(selected),
                      "anomaly_min_score": min(row["score"] for row in selected)}
        output.append({"commune_code": code, "covered_days": len(selected), "period_start": start, "period_end": end, **values})
    revision = ANOMALY_REPORT.stat().st_mtime_ns if product == "anomalies" and ANOMALY_REPORT.is_file() else None
    return {"data": output, "revision": revision}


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
