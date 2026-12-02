"""Validate the published archive, then optionally load it into migration 001's table."""
import argparse
import os

from backend.app.local_config import load_local_config

load_local_config()

from backend.app.scientific_archive import SOURCE, SOURCE_VERSION, WEATHER_FIELDS, WEATHER_HASH, WEATHER_PATH, weather_archive


def ingest(dsn, groups):
    import psycopg
    from psycopg.types.json import Jsonb

    fields = ("commune_code", "observation_date", "source", "source_version", *WEATHER_FIELDS)
    provenance = Jsonb({"sha256": WEATHER_HASH, "weather_source": "NASA_POWER",
                        "rainfall_source": "CHIRPS_v3_DAILY_SAT", "time_standard": "UTC"})
    with psycopg.connect(dsn, connect_timeout=5) as connection, connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", ("terralert-daily-weather-release",))
        names = ", ".join((*fields, "valid_coverage_pct", "metadata"))
        cursor.execute(f"CREATE TEMP TABLE weather_release ON COMMIT DROP AS SELECT {names} FROM public.weather_daily WITH NO DATA")
        with cursor.copy(f"COPY weather_release ({names}) FROM STDIN") as copy:
            for rows in groups.values():
                for row in rows:
                    copy.write_row((*[row[field] for field in fields], 100, provenance))
        cursor.execute(f"""
            INSERT INTO public.weather_daily ({names})
            SELECT {names} FROM weather_release
            ON CONFLICT (commune_code, observation_date, source, source_version) DO NOTHING
        """)
        inserted = cursor.rowcount
        # Refuse a conflicting release rather than silently replacing another import.
        comparisons = " AND ".join(f"w.{field} IS NOT DISTINCT FROM s.{field}" for field in WEATHER_FIELDS)
        cursor.execute(f"""
            SELECT COUNT(*) FROM weather_release s
            JOIN public.weather_daily w USING (commune_code, observation_date, source, source_version)
            WHERE {comparisons} AND w.metadata->>'sha256' = %s
        """, (WEATHER_HASH,))
        expected = sum(map(len, groups.values()))
        if cursor.fetchone()[0] != expected:
            raise ValueError("Existing archive rows differ from the verified release; transaction rolled back")
    return inserted


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Write to TERRALERT_ARCHIVE_DATABASE_URL")
    args = parser.parse_args()
    groups = weather_archive()
    print(f"Verified {sum(map(len, groups.values())):,} rows across {len(groups)} communes from {WEATHER_PATH.name}")
    if args.apply:
        dsn = os.environ.get("TERRALERT_ARCHIVE_DATABASE_URL")
        if not dsn:
            parser.error("--apply requires an explicit TERRALERT_ARCHIVE_DATABASE_URL")
        print(f"Inserted {ingest(dsn, groups):,} rows for {SOURCE} ({SOURCE_VERSION})")


if __name__ == "__main__":
    main()
