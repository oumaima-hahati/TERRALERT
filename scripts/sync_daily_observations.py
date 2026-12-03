"""Append verified daily observations to PostGIS; never rewrite the historical archive."""
import argparse
import csv
import hashlib
import io
import json
import math
import os
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

START = date(2026, 1, 1)
SOURCE = "NASA POWER + CHIRPS"
VERSION = "CHIRPS v3 · daily extension from 2026"
MAPPING = {"temperature_mean_c": "temperature_mean_c", "temperature_min_c": "temperature_min_c",
           "temperature_max_c": "temperature_max_c", "humidity_pct": "humidity_mean_pct",
           "wind_speed_kmh": "wind_mean_kmh", "rainfall_mm": "precipitation_mm"}
FIELDS = ("commune_code", "observation_date", "source", "source_version", *MAPPING, "valid_coverage_pct")


def prepare(content, checksum, codes, today):
    if hashlib.sha256(content).hexdigest() != checksum:
        raise ValueError("Daily feed checksum mismatch")
    if len(codes) != 11 or len(set(codes.values())) != 11:
        raise ValueError("Unexpected commune registry")
    result = []
    seen = set()
    for raw in csv.DictReader(io.StringIO(content.decode("utf-8-sig"))):
        day = date.fromisoformat(raw["date"])
        code = codes[raw["commune"]]
        vals = {k: float(raw[v]) for k, v in MAPPING.items()}
        wind_ms = float(raw["wind_mean_ms"])
        if (not START <= day < today or not all(math.isfinite(v) for v in (*vals.values(), wind_ms))
            or raw["weather_source"] != "NASA_POWER" or raw["rainfall_source"] != "CHIRPS_v3_DAILY_SAT"
            or raw["time_standard"] != "UTC" or any(raw[k] != "24" for k in ("temp_hours", "humidity_hours", "wind_hours"))
            or not vals["temperature_min_c"] <= vals["temperature_mean_c"] <= vals["temperature_max_c"]
            or not 0 <= vals["humidity_pct"] <= 100 or min(vals["rainfall_mm"], vals["wind_speed_kmh"], wind_ms) < 0
            or abs(vals["wind_speed_kmh"] - wind_ms * 3.6) > 0.002):
            raise ValueError("Invalid daily observation or inconsistent wind units")
        key = (code, day)
        if key in seen:
            raise ValueError("Duplicate commune-day")
        seen.add(key)
        row = dict(commune_code=code, observation_date=day, source=SOURCE, source_version=VERSION,
                   **vals, valid_coverage_pct=100)
        canonical = json.dumps(row, sort_keys=True, default=str, allow_nan=False).encode()
        row["metadata"] = {"sha256": checksum, "row_sha256": hashlib.sha256(canonical).hexdigest(),
                           "weather_source": "NASA_POWER", "rainfall_source": "CHIRPS_v3_DAILY_SAT", "time_standard": "UTC"}
        result.append(row)
    if not result:
        raise ValueError("Empty daily extension")
    end = max(r["observation_date"] for r in result)
    expected = {(c, START + timedelta(days=i)) for c in codes.values() for i in range((end - START).days + 1)}
    if seen != expected:
        raise ValueError("Incomplete commune-day coverage")
    return result, end


def release(root):
    from backend.app.scientific_archive import official_codes
    from backend.app.scientific_publication import resolve_artifact
    location, checksum = os.getenv("TERRALERT_DAILY_FEED"), os.getenv("TERRALERT_DAILY_FEED_SHA256")
    declared_end = None
    if location or checksum:
        if not (location and checksum):
            raise ValueError("Explicit feed requires both path and checksum")
        path = Path(location)
    else:
        pointer = json.loads((root / "logs/science/daily_observations/latest.json").read_text())
        path = resolve_artifact(root, pointer["feed"])
        checksum = pointer["feed"]["sha256"]
        declared_end = pointer["data_through"]
    rows, end = prepare(path.read_bytes(), checksum, official_codes(), datetime.now(timezone.utc).date())
    if declared_end is not None and end.isoformat() != declared_end:
        raise ValueError("Published end date mismatch")
    return rows, end, checksum


def validate_target(dsn):
    """Default to the legacy local target; remote writes require explicit authorization."""
    from psycopg.conninfo import conninfo_to_dict
    target = conninfo_to_dict(dsn)
    allowed = os.getenv("TERRALERT_AUTHORIZED_DB_HOST", "127.0.0.1")
    port = os.getenv("TERRALERT_AUTHORIZED_DB_PORT", "5433")
    hosts = {"localhost", "127.0.0.1"} if allowed == "127.0.0.1" else {allowed}
    if (target.get("host") not in hosts or target.get("port", "5432") != port
            or target.get("dbname") != "terralert" or target.get("hostaddr")
            or target.get("service") or target.get("options")):
        raise ValueError("Unexpected database target")


def ingest(dsn, rows):
    import psycopg
    from psycopg.types.json import Jsonb
    validate_target(dsn)
    names = ", ".join((*FIELDS, "metadata"))
    with psycopg.connect(dsn, connect_timeout=5) as connection, connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", ("terralert-daily-weather-release",))
        cursor.execute(f"CREATE TEMP TABLE daily_extension ON COMMIT DROP AS SELECT {names} FROM public.weather_daily WITH NO DATA")
        with cursor.copy(f"COPY daily_extension ({names}) FROM STDIN") as copy:
            for row in rows:
                copy.write_row((*[row[k] for k in FIELDS], Jsonb(row["metadata"])))
        cursor.execute(f"""INSERT INTO public.weather_daily ({names}) SELECT {names} FROM daily_extension
                       ON CONFLICT (commune_code, observation_date, source, source_version) DO NOTHING""")
        inserted = cursor.rowcount
        checks = " AND ".join(f"w.{k} IS NOT DISTINCT FROM s.{k}" for k in (*MAPPING, "valid_coverage_pct"))
        cursor.execute(f"""SELECT COUNT(*) FROM daily_extension s JOIN public.weather_daily w
            USING (commune_code, observation_date, source, source_version)
            WHERE {checks} AND w.metadata->>'row_sha256' = s.metadata->>'row_sha256'
            AND w.metadata->>'weather_source' = s.metadata->>'weather_source'
            AND w.metadata->>'rainfall_source' = s.metadata->>'rainfall_source'
            AND w.metadata->>'time_standard' = s.metadata->>'time_standard'""")
        if cursor.fetchone()[0] != len(rows):
            raise ValueError("Existing daily observation conflicts; transaction rolled back")
    return inserted


def sync(root=None, apply=False):
    root = Path(root) if root is not None else Path(__file__).resolve().parents[1]
    rows, end, checksum = release(root)
    report = dict(records=len(rows), data_through=end.isoformat(), feed_sha256=checksum)
    if apply:
        dsn = os.environ.get("TERRALERT_ARCHIVE_DATABASE_URL")
        if not dsn:
            raise ValueError("Explicit TERRALERT_ARCHIVE_DATABASE_URL required")
        report["inserted"] = ingest(dsn, rows)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    print(json.dumps(sync(apply=args.apply), indent=2))
