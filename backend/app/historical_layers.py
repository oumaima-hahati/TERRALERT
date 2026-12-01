"""Read-only API for published historical GIS attributes."""
import sqlite3

from fastapi import APIRouter, HTTPException

from . import historical_products as products
from .historical_products import COMMUNES_PATH, ROOT, read_rows

router = APIRouter(prefix="/api/gis", tags=["Historical GIS"])


def published_response(reader, title):
    try:
        return reader()
    except (sqlite3.Error, ValueError) as exc:
        raise HTTPException(503, detail=f"Published {title} layer is unavailable") from exc


@router.get("/heatwave-exposure")
def heatwave_exposure():
    return published_response(products.heatwave_exposure, "heatwave exposure")


@router.get("/coldwave-indicators")
def coldwave_indicators():
    return published_response(products.coldwave_indicators, "cold-wave indicators")


@router.get("/wildfire-fwi-history")
def wildfire_fwi_history():
    return published_response(products.wildfire_fwi_history, "wildfire FWI history")
