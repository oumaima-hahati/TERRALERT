"""Shared NASA FIRMS collection contract for the app and the existing CLI."""
import csv
from io import StringIO
from urllib.parse import quote
from urllib.request import urlopen

FIRMS_SOURCE = "VIIRS_NOAA20_NRT"
FIRMS_BOUNDS = "-6.25,35.45,-5.55,36.05"


def fetch_firms_csv(key, timeout=8):
    safe_key = quote(key, safe="")
    url = f"https://firms.modaps.eosdis.nasa.gov/api/area/csv/{safe_key}/{FIRMS_SOURCE}/{FIRMS_BOUNDS}/1"
    with urlopen(url, timeout=timeout) as response:
        content = response.read().decode("utf-8-sig")
    return content, parse_firms_csv(content)


def parse_firms_csv(content):
    reader = csv.DictReader(StringIO(content))
    if not {"latitude", "longitude", "acq_date", "acq_time"}.issubset(reader.fieldnames or ()):
        raise ValueError("Unexpected FIRMS response")
    return list(reader)
