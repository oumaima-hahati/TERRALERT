"""Read-only experimental flood forecast API."""

import json
import os
import re

from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import Literal
from functools import lru_cache
from threading import Lock

from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/api/flood/forecast")

ROOT = Path(__file__).resolve().parents[2]
RUNS = Path(os.getenv("TERRALERT_FLOOD_RUNS") or ROOT / "outputs/flood_delivery/runs").resolve()

RUN_PATTERN = re.compile(r"^\d{8}T\d{12}Z$")


def timestamp(value):
    try:
        dt = datetime.fromisoformat(
            str(value).replace("Z", "+00:00")
        )
        if dt.tzinfo is None:
            raise ValueError("Timezone missing")
        return dt.astimezone(timezone.utc)
    except (ValueError, TypeError):
        raise HTTPException(503, "Invalid forecast timestamp")


def iso(value):
    return timestamp(value).isoformat()


def read_json(path):
    try:
        return json.loads(
            path.read_text(encoding="utf-8")
        )
    except (OSError, ValueError):
        raise HTTPException(
            503, "Forecast publication unavailable"
        )


def load_run(run_id=None):

    if not RUNS.is_dir():
        raise HTTPException(503, "No forecast runs")

    candidates = sorted(
        [
            p for p in RUNS.iterdir()
            if p.is_dir()
            and RUN_PATTERN.fullmatch(p.name)
        ],
        reverse=True
    )

    if not candidates:
        raise HTTPException(503, "No forecast runs")

    folder = candidates[0]

    if run_id is not None and run_id != folder.name:
        raise HTTPException(409, "Forecast run changed")

    status = read_json(folder / "run_status.json")

    stages = status.get("stages", {})

    if (
        stages.get("live_forecast") != "SUCCESS"
        or stages.get("commune_map") != "SUCCESS"
        or stages.get("existing_automated_tests") != "SUCCESS"
        or status.get("public_alerts_enabled") is not False
        or status.get("errors")
    ):
        raise HTTPException(
            503, "Latest forecast run is incomplete"
        )

    return folder


def forecast_path(folder, level):

    filename = (
        "flood_forecast.geojson"
        if level == "grid"
        else "commune_forecast.geojson"
    )

    return folder / filename


def load_features(folder, level):
    data = read_json(forecast_path(folder, level))

    features = data.get("features")

    if (
        data.get("type") != "FeatureCollection"
        or not isinstance(features, list)
        or not features
    ):
        raise HTTPException(503, "Invalid forecast geometry")

    return features


def publication_signature(folder):
    try:
        files = [forecast_path(folder, level).stat() for level in ("grid", "commune")]
    except OSError:
        raise HTTPException(503, "Forecast publication unavailable")
    return tuple((file.st_mtime_ns, file.st_ctime_ns, file.st_size) for file in files)


publication_lock = Lock()


@lru_cache(maxsize=1)
def index_publication(folder, signature):
    frames = {}
    for level in ("grid", "commune"):
        by_time = {}
        for feature in load_features(folder, level):
            valid_at = iso(feature["properties"]["valid_at_utc"])
            by_time.setdefault(valid_at, []).append(feature)
        frames[level] = by_time

    grid = frames["grid"]
    versions = {
        feature["properties"].get("model_version")
        for frame in grid.values()
        for feature in frame
    }
    if len(versions) != 1 or None in versions:
        raise HTTPException(503, "Inconsistent model version")
    if publication_signature(folder) != signature:
        raise HTTPException(503, "Forecast publication changed")

    counts = {
        level: sum(len(frame) for frame in by_time.values())
        for level, by_time in frames.items()
    }
    return frames, sorted(grid), next(iter(versions)), counts


def publication(folder):
    # Only one request parses a newly published run.
    with publication_lock:
        return index_publication(folder, publication_signature(folder))


def metadata(folder, indexed=None):
    if indexed is None:
        indexed = publication(folder)
    _, times, version, counts = indexed

    generated = datetime.strptime(
        folder.name, "%Y%m%dT%H%M%S%fZ"
    ).replace(tzinfo=timezone.utc)

    now = datetime.now(timezone.utc)

    future = [
        t for t in times
        if timestamp(t) >= now
    ]

    age = now - generated

    if not future or age > timedelta(hours=24):
        freshness = "expired"
    elif age > timedelta(hours=6):
        freshness = "stale"
    else:
        freshness = "fresh"

    return {
        "run_id": folder.name,
        "generated_at_utc": generated.isoformat(),
        "model_version": version,
        "freshness": freshness,
        "future_timestamps": future,
        "grid_predictions": counts["grid"],
        "commune_predictions": counts["commune"],
        "public_alerts_enabled": False,
        "status": "EXPERIMENTAL",
    }


@router.get("/latest")
def latest():
    folder = load_run()
    return metadata(folder, publication(folder))


@router.get("/map")
def forecast_map(
    valid_at: datetime,
    run_id: str,
    level: Literal["grid", "commune"] = "grid"
):

    folder = load_run(run_id)
    indexed = publication(folder)
    meta = metadata(folder, indexed)

    selected = iso(valid_at)

    if (
        meta["freshness"] == "expired"
        or selected not in meta["future_timestamps"]
    ):
        raise HTTPException(
            409, "Forecast hour unavailable"
        )

    frames = indexed[0]
    features = [
        {**feature, "properties": dict(feature["properties"])}
        for feature in frames[level].get(selected, ())
    ]

    expected = 19 if level == "grid" else 11

    if len(features) != expected:
        raise HTTPException(503, "Incomplete forecast frame")

    id_field = (
        "grid_id" if level == "grid"
        else "commune_code"
    )

    if level == "commune":
        for feature in features:
            props = feature["properties"]

            if not props.get("commune_code"):
                for key, value in props.items():
                    if key.lower() == "iso" and value:
                        props["commune_code"] = str(value)
                        break

    ids = [
        f["properties"].get(id_field)
        for f in features
    ]

    if None in ids or len(set(ids)) != expected:
        raise HTTPException(503, "Duplicate forecast areas")

    for f in features:
        p = f["properties"]

        if (
            not f.get("geometry")
            or p.get("public_alert_enabled") is not False
            or p.get("model_version") != meta["model_version"]
        ):
            raise HTTPException(
                503, "Forecast consistency check failed"
            )

        p["valid_at_utc"] = selected

    return {
        "type": "FeatureCollection",
        "features": features,
        "run_id": folder.name,
        "valid_at_utc": selected,
        "freshness": meta["freshness"],
        "public_alerts_enabled": False,
    }
