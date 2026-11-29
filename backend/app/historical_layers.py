"""Read published historical GIS attributes from repository GeoPackages."""

import sqlite3
from contextlib import closing
from math import isfinite
from pathlib import Path

from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/api/gis", tags=["Historical GIS"])
ROOT = Path(__file__).resolve().parents[2]
EXPOSURE_PATH = "data/heatwaves/processed/heatwave_exposure_communes.gpkg"
COMMUNES_PATH = "database/postgis/data/communes_26191.gpkg"
COLDWAVE_PATH = "data/coldwaves/processed/coldwave_elevation_communes.gpkg"
FWI_PATH = "data/wildfires/processed/wildfire_fwi_communes_nasa_chirps.gpkg"


def read_rows(relative_path, query):
    uri = (ROOT / relative_path).as_uri() + "?mode=ro&immutable=1"
    with closing(sqlite3.connect(uri, uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        return [dict(row) for row in conn.execute(query)]


def published_rows(path, fields):
    # File paths and selected field names come from the product definitions below.
    records = read_rows(path, f"""
        SELECT ISO AS commune_code, {', '.join(fields)}
        FROM communes_11_fixed
        ORDER BY ISO
    """)
    official = read_rows(COMMUNES_PATH, "SELECT ISO AS commune_code FROM communes_26191")
    codes = {row["commune_code"] for row in records}
    if (
        len(records) != 11 or len(official) != 11 or len(codes) != 11
        or codes != {row["commune_code"] for row in official}
    ):
        raise ValueError("Unexpected published GIS coverage")
    return records


@router.get("/heatwave-exposure")
def heatwave_exposure():
    try:
        fields = ("population_2024", "heatwave_events", "heatwave_days", "potential_person_days_2024")
        records = published_rows(EXPOSURE_PATH, (*fields, "reference_year"))
        for row in records:
            if any(not isinstance(row[field], int) or row[field] < 0 for field in fields):
                raise ValueError("Invalid heatwave exposure attributes")
            if (
                row["reference_year"] != 2024
                or row["population_2024"] <= 0
                or row["potential_person_days_2024"] != row["population_2024"] * row["heatwave_days"]
            ):
                raise ValueError("Inconsistent heatwave exposure attributes")
    except (sqlite3.Error, ValueError) as exc:
        raise HTTPException(503, detail="Published heatwave exposure layer is unavailable") from exc

    return {
        "metadata": {
            "source": EXPOSURE_PATH,
            "status": "historical_research",
            "weather_period": {"start_year": 2001, "end_year": 2025},
            "weather_source": "NASA POWER",
            "population_source": "HCP RGPH 2024",
            "population_reference_year": 2024,
            "units": {
                "population_2024": "people",
                "heatwave_events": "events",
                "heatwave_days": "days",
                "potential_person_days_2024": "person-days",
            },
            "validation": "Internal consistency QA passed; independent station validation pending.",
            "interpretation": "Potential area-wide exposure based on the reference population.",
        },
        "data": records,
    }


def historical_indicators(path, units, *, title, status, weather_source, validation):
    try:
        records = published_rows(path, units)
        for row in records:
            for field, unit in units.items():
                value = row[field]
                if (not isinstance(value, (float, int)) or not isfinite(value)
                    or (unit != "m" and value < 0) or (unit == "%" and value > 100)
                    or (unit in {"days", "events", "pixels"} and not isinstance(value, int))):
                    raise ValueError(f"Invalid published value for {field}")
    except (sqlite3.Error, ValueError) as exc:
        raise HTTPException(503, detail=f"Published {title} layer is unavailable") from exc
    return {
        "metadata": {
            "source": path,
            "status": status,
            "weather_period": {"start_year": 2001, "end_year": 2025},
            "weather_source": weather_source,
            "units": units,
            "validation": validation,
        },
        "data": records,
    }


@router.get("/coldwave-indicators")
def coldwave_indicators():
    return historical_indicators(
        COLDWAVE_PATH,
        {"coldwave_events": "events", "coldwave_days": "days", "coldwave_pct": "%",
         "elevation_min_m": "m", "elevation_mean_m": "m", "elevation_max_m": "m",
         "dem_coverage_pct": "%", "dem_valid_pixels": "pixels"},
        title="cold-wave indicators", status="historical_research", weather_source="NASA POWER",
        validation="Internal consistency QA passed. Independent station validation is pending.",
    )


@router.get("/wildfire-fwi-history")
def wildfire_fwi_history():
    return historical_indicators(
        FWI_PATH,
        {"fwi_mean": "index", "fwi_max": "index", "fwi_days": "days",
         "high_days": "days", "extreme_days": "days", "high_pct": "%"},
        title="wildfire FWI history", status="historical_provisional",
        weather_source="NASA POWER and CHIRPS v3",
        validation="Retrospective baseline with a previous-day rainfall approximation. "
                   "Independent station calibration is pending.",
    )
