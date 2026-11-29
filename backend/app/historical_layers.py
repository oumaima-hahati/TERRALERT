"""Read published historical GIS attributes from repository GeoPackages."""

import sqlite3
from contextlib import closing
from pathlib import Path

from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/api/gis", tags=["Historical GIS"])
ROOT = Path(__file__).resolve().parents[2]
EXPOSURE_PATH = "data/heatwaves/processed/heatwave_exposure_communes.gpkg"
COMMUNES_PATH = "database/postgis/data/communes_26191.gpkg"


def read_rows(relative_path, query):
    uri = (ROOT / relative_path).as_uri() + "?mode=ro&immutable=1"
    with closing(sqlite3.connect(uri, uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        return [dict(row) for row in conn.execute(query)]


@router.get("/heatwave-exposure")
def heatwave_exposure():
    try:
        records = read_rows(EXPOSURE_PATH, """
            SELECT ISO AS commune_code, population_2024, heatwave_events,
                   heatwave_days, potential_person_days_2024, reference_year
            FROM communes_11_fixed
            ORDER BY ISO
        """)
        official = read_rows(COMMUNES_PATH, "SELECT ISO AS commune_code FROM communes_26191")
        codes = {row["commune_code"] for row in records}
        if (
            len(records) != 11 or len(official) != 11 or len(codes) != 11
            or codes != {row["commune_code"] for row in official}
        ):
            raise ValueError("Unexpected heatwave exposure coverage")
        for row in records:
            fields = ("population_2024", "heatwave_events", "heatwave_days", "potential_person_days_2024")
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
