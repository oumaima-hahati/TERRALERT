"""Read-only experimental flood forecast API."""

import json
import re

from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/api/flood/forecast")

ROOT = Path(__file__).resolve().parents[2]
RUNS = ROOT / "outputs/flood_delivery/runs"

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


def load_features(folder, level):

    filename = (
        "flood_forecast.geojson"
        if level == "grid"
        else "commune_forecast.geojson"
    )

    data = read_json(folder / filename)

    features = data.get("features")

    if (
        data.get("type") != "FeatureCollection"
        or not isinstance(features, list)
        or not features
    ):
        raise HTTPException(503, "Invalid forecast geometry")

    return features


def metadata(folder):

    grid = load_features(folder, "grid")
    communes = load_features(folder, "commune")

    generated = datetime.strptime(
        folder.name, "%Y%m%dT%H%M%S%fZ"
    ).replace(tzinfo=timezone.utc)

    now = datetime.now(timezone.utc)

    times = sorted({
        iso(f["properties"]["valid_at_utc"])
        for f in grid
    })

    versions = {
        f["properties"].get("model_version")
        for f in grid
    }

    if len(versions) != 1 or None in versions:
        raise HTTPException(503, "Inconsistent model version")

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
        "model_version": next(iter(versions)),
        "freshness": freshness,
        "future_timestamps": future,
        "grid_predictions": len(grid),
        "commune_predictions": len(communes),
        "public_alerts_enabled": False,
        "status": "EXPERIMENTAL",
    }


@router.get("/latest")
def latest():
    return metadata(load_run())


@router.get("/map")
def forecast_map(
    valid_at: datetime,
    run_id: str,
    level: Literal["grid", "commune"] = "grid"
):

    folder = load_run(run_id)
    meta = metadata(folder)

    selected = iso(valid_at)

    if (
        meta["freshness"] == "expired"
        or selected not in meta["future_timestamps"]
    ):
        raise HTTPException(
            409, "Forecast hour unavailable"
        )

    features = [
        f for f in load_features(folder, level)
        if iso(f["properties"]["valid_at_utc"]) == selected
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
