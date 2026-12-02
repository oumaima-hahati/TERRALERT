"""Import published TERRALERT research forecasts into PostGIS."""

import argparse
import csv
import hashlib
import json
import math
import os

from datetime import datetime, timedelta, timezone

import psycopg
from psycopg.types.json import Jsonb

from backend.app.local_config import load_local_config
from backend.app.scientific_archive import official_codes
from backend.app.scientific_publication import (
    ROOT,
    FORECAST_REPORT,
    resolve_artifact,
)
from backend.app.flood_forecast_routes import (
    load_run,
    load_features,
    metadata,
)
from flood_ml.hybrid import VERSION as HYBRID_VERSION

load_local_config()


def timestamp(value):
    dt = datetime.fromisoformat(
        str(value).replace("Z", "+00:00")
    )
    if dt.tzinfo is None:
        raise ValueError("Timestamp must include timezone")
    return dt.astimezone(timezone.utc)


def daily_timestamp(value):
    return datetime.fromisoformat(
        str(value)
    ).replace(tzinfo=timezone.utc)


def number(value, minimum=None, maximum=None):
    result = float(value)

    if not math.isfinite(result):
        raise ValueError("Invalid numerical value")

    if minimum is not None and result < minimum:
        raise ValueError("Value below permitted minimum")

    if maximum is not None and result > maximum:
        raise ValueError("Value above permitted maximum")

    return result


def json_file(path):
    return json.loads(
        path.read_text(encoding="utf-8-sig")
    )


def csv_file(path):
    with path.open(
        encoding="utf-8-sig", newline=""
    ) as stream:
        return list(csv.DictReader(stream))


def verify_coverage(rows, codes, time_field):
    expected = set(codes)

    groups = {}

    for row in rows:
        groups.setdefault(
            row[time_field], []
        ).append(row["commune"])

    if not groups:
        raise ValueError("Empty forecast publication")

    for names in groups.values():
        if len(names) != len(expected) or set(names) != expected:
            raise ValueError(
                "Missing or duplicate commune forecast"
            )


def forecast_rows(include_flood=True):
    codes = official_codes()
    report = json_file(FORECAST_REPORT)

    if (
        report["status"] != "SUCCESS"
        or report["public_alerts_enabled"] is not False
    ):
        raise ValueError("Forecast publication not approved")

    generated = timestamp(report["started_at_utc"])

    if not (
        timedelta(0)
        <= datetime.now(timezone.utc) - generated
        <= timedelta(hours=12)
    ):
        raise ValueError("Forecast publication is stale")

    artifacts = report["artifacts"]

    def artifact_path(name):
        return resolve_artifact(ROOT, artifacts[name])

    weather = csv_file(artifact_path("weather"))
    fwi = csv_file(artifact_path("fwi"))
    thermal = json_file(artifact_path("thermal"))

    verify_coverage(weather, codes, "forecast_time_utc")
    verify_coverage(fwi, codes, "date")
    verify_coverage(thermal["daily"], codes, "forecast_date_utc")

    weather_records = []
    assessments = []

    for row in weather:
        weather_records.append((
            codes[row["commune"]],
            row["source"],
            "provider-default",
            timestamp(row["retrieved_at_utc"]),
            timestamp(row["forecast_time_utc"]),
            number(row["temperature_c"]),
            number(row["precipitation_mm"], 0),
            number(row["relative_humidity_pct"], 0, 100),
            number(row["wind_speed_kmh"], 0),
            {
                "run_id": report["execution_id"],
                "sha256": artifacts["weather"]["sha256"],
                "time_standard": "UTC",
                "status": "PROVISIONAL_RESEARCH",
            },
        ))

    def assessment(
        code, hazard, model, version,
        issued, start, end, score,
        level, indicators, provenance
    ):
        return (
            code,
            hazard,
            "forecast",
            model,
            version,
            issued,
            start,
            end,
            score,
            level,
            "provisional",
            indicators,
            provenance,
        )

    for row in fwi:
        start = daily_timestamp(row["date"])

        level = row["danger_level"].lower().replace(" ", "_")

        if level not in {
            "very_low", "low", "moderate",
            "high", "very_high"
        }:
            level = None

        indicators = {
            field: number(row[field], 0)
            for field in (
                "ffmc", "dmc", "dc",
                "isi", "bui", "fwi"
            )
        }

        indicators["danger_level"] = row["danger_level"]

        assessments.append(assessment(
            codes[row["commune"]],
            "wildfire",
            "Canadian FWI",
            "provisional",
            generated,
            start,
            start + timedelta(days=1),
            None,
            level,
            indicators,
            {
                "run_id": report["execution_id"],
                "sha256": artifacts["fwi"]["sha256"],
                "public_alerts_enabled": False,
                "interpretation": "Fire weather index, not fire probability",
            },
        ))

    for row in thermal["daily"]:
        start = daily_timestamp(row["forecast_date_utc"])

        for hazard, flag in (
            ("heatwave", "above_heat_threshold"),
            ("coldwave", "below_cold_threshold"),
        ):
            relevant_events = [
                event for event in thermal["events"]
                if event["commune"] == row["commune"]
                and event["hazard"] == hazard
                and event["start_date_utc"]
                    <= row["forecast_date_utc"]
                    <= event["end_date_utc"]
            ]

            indicators = dict(row)
            indicators["threshold_exceeded"] = row[flag]
            indicators["forecast_events"] = relevant_events

            assessments.append(assessment(
                codes[row["commune"]],
                hazard,
                "Historical percentile threshold",
                "provisional",
                generated,
                start,
                start + timedelta(days=1),
                None,
                None,
                indicators,
                {
                    "run_id": report["execution_id"],
                    "sha256": artifacts["thermal"]["sha256"],
                    "public_alerts_enabled": False,
                    "interpretation": "Threshold assessment, not observed event",
                },
            ))

    if include_flood:
        folder = load_run()
        meta = metadata(folder)

        if (
            meta["freshness"] != "fresh"
            or meta["public_alerts_enabled"] is not False
        ):
            raise ValueError("Invalid flood publication")

        features = load_features(folder, "commune")

        if len(features) != 792:
            raise ValueError("Incomplete flood coverage")

        flood_hash = hashlib.sha256(
            (folder / "commune_forecast.geojson").read_bytes()
        ).hexdigest()

        issued = datetime.strptime(
            folder.name, "%Y%m%dT%H%M%S%fZ"
        ).replace(tzinfo=timezone.utc)

        coverage = {}

        for feature in features:
            row = feature["properties"]
            code = row["commune_code"]
            valid = timestamp(row["valid_at_utc"])

            coverage.setdefault(valid, []).append(code)

            score = row.get("experimental_hazard_index")

            if score is not None:
                score = 100 * number(score, 0, 1)

            assessments.append(assessment(
                code,
                "flood",
                "Experimental hybrid flood index",
                HYBRID_VERSION,
                issued,
                valid,
                valid + timedelta(hours=1),
                score,
                None,
                row,
                {
                    "run_id": meta["run_id"],
                    "sha256": flood_hash,
                    "public_alerts_enabled": False,
                    "interpretation": "Experimental index, not calibrated flood probability",
                },
            ))

        for values in coverage.values():
            if (
                len(values) != 11
                or set(values) != set(codes.values())
            ):
                raise ValueError("Invalid flood commune coverage")

    return weather_records, assessments


def satellite_rows():
    report = json_file(
        ROOT / "logs/science/firms_latest.json"
    )

    if report["status"] != "published":
        raise ValueError("Satellite publication unavailable")

    product = json_file(
        resolve_artifact(ROOT, report["product"])
    )

    if product["freshness"] != "fresh":
        raise ValueError("Satellite data is not fresh")

    updated = timestamp(report["updated_at"])

    if not (
        timedelta(0)
        <= datetime.now(timezone.utc) - updated
        <= timedelta(hours=2)
    ):
        raise ValueError("Satellite publication is stale")

    rows = []

    for feature in product["features"]:
        props = feature["properties"]
        geometry = feature["geometry"]

        if geometry["type"] != "Point":
            raise ValueError("Invalid satellite geometry")

        lon, lat = geometry["coordinates"]

        lon = number(lon, -180, 180)
        lat = number(lat, -90, 90)

        detected = timestamp(props["detected_at"])

        uid = hashlib.sha256(
            json.dumps([
                props["source"],
                props.get("satellite"),
                detected.isoformat(),
                lon,
                lat,
            ]).encode("utf-8")
        ).hexdigest()

        frp = props.get("frp_mw")

        if frp is not None:
            frp = number(frp, 0)

        rows.append((
            uid,
            props.get("commune_code"),
            detected,
            props["source"],
            props.get("satellite"),
            props.get("confidence_label"),
            frp,
            lon,
            lat,
            {
                "publication": report["run_id"],
                "sha256": report["product"]["sha256"],
                "observation": props,
            },
        ))

    return rows


def insert_verified(cursor, table, fields, keys, rows):
    """Insert missing records and reject conflicting duplicates."""

    if not rows:
        return 0

    columns = ", ".join(fields)
    key_sql = ", ".join(keys)

    cursor.execute(
        f"CREATE TEMP TABLE incoming_{table} ON COMMIT DROP "
        f"AS SELECT {columns} FROM public.{table} WITH NO DATA"
    )

    with cursor.copy(
        f"COPY incoming_{table} ({columns}) FROM STDIN"
    ) as copy:
        for row in rows:
            copy.write_row(tuple(
                Jsonb(value) if isinstance(value, dict)
                else value
                for value in row
            ))

    cursor.execute(
        f"SELECT COUNT(*) FROM (SELECT {key_sql} "
        f"FROM incoming_{table} GROUP BY {key_sql}) q"
    )

    if cursor.fetchone()[0] != len(rows):
        raise ValueError("Duplicate input records: " + table)

    cursor.execute(
        f"INSERT INTO public.{table} ({columns}) "
        f"SELECT {columns} FROM incoming_{table} "
        f"ON CONFLICT ({key_sql}) DO NOTHING"
    )

    inserted = cursor.rowcount

    conditions = " AND ".join(
        f"existing.{field} IS NOT DISTINCT FROM incoming.{field}"
        for field in fields
        if field not in keys
    )

    cursor.execute(
        f"SELECT COUNT(*) FROM incoming_{table} incoming "
        f"JOIN public.{table} existing USING ({key_sql}) "
        f"WHERE {conditions}"
    )

    if cursor.fetchone()[0] != len(rows):
        raise ValueError("Conflicting publication: " + table)

    return inserted


def ingest_forecasts(dsn, include_flood=True):
    weather, hazards = forecast_rows(include_flood)

    with psycopg.connect(
        dsn, connect_timeout=10
    ) as conn, conn.cursor() as cur:

        cur.execute(
            "SELECT pg_advisory_xact_lock(hashtext(%s))",
            ("terralert-operational-forecasts",)
        )

        inserted_weather = insert_verified(
            cur,
            "weather_forecasts",
            [
                "commune_code", "source", "model",
                "retrieved_at", "valid_at", "temperature_c",
                "rainfall_mm", "humidity_pct",
                "wind_speed_kmh", "metadata",
            ],
            [
                "commune_code", "source", "model",
                "retrieved_at", "valid_at",
            ],
            weather,
        )

        inserted_hazards = insert_verified(
            cur,
            "hazard_assessments",
            [
                "commune_code", "hazard_type",
                "assessment_type", "model_name",
                "model_version", "generated_at",
                "valid_from", "valid_until", "risk_score",
                "risk_level", "validation_status",
                "indicators", "metadata",
            ],
            [
                "commune_code", "hazard_type",
                "assessment_type", "model_name",
                "model_version", "generated_at",
                "valid_from",
            ],
            hazards,
        )

    return {
        "weather_verified": len(weather),
        "assessments_verified": len(hazards),
        "weather_inserted": inserted_weather,
        "assessments_inserted": inserted_hazards,
    }


def ingest_satellite(dsn):
    rows = satellite_rows()
    inserted = 0

    with psycopg.connect(
        dsn, connect_timeout=10
    ) as conn, conn.cursor() as cur:

        cur.execute(
            "SELECT pg_advisory_xact_lock(hashtext(%s))",
            ("terralert-firms-ingestion",)
        )

        for row in rows:
            cur.execute("""
                INSERT INTO public.fire_detections (
                    detection_uid, commune_code,
                    detected_at, source, satellite,
                    confidence, frp_mw, geom, metadata
                )
                VALUES (
                    %s, %s, %s, %s, %s, %s, %s,
                    ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                    %s
                )
                ON CONFLICT (detection_uid) DO NOTHING
            """, (*row[:-1], Jsonb(row[-1])))

            inserted += cur.rowcount

    return {
        "detections_verified": len(rows),
        "detections_inserted": inserted,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)

    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--satellite-only", action="store_true")
    parser.add_argument("--without-flood", action="store_true")

    args = parser.parse_args()

    dsn = os.environ.get("TERRALERT_ARCHIVE_DATABASE_URL")

    if args.apply and not dsn:
        parser.error("Private database configuration is missing")

    results = {}

    if not args.satellite_only:
        if args.apply:
            results.update(
                ingest_forecasts(dsn, not args.without_flood)
            )
        else:
            weather, hazards = forecast_rows(
                not args.without_flood
            )
            results.update({
                "weather_verified": len(weather),
                "assessments_verified": len(hazards),
            })

    if args.apply:
        results.update(ingest_satellite(dsn))
    else:
        results["detections_verified"] = len(satellite_rows())

    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
