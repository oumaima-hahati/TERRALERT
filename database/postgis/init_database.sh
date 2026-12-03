#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."

DB_NAME="${1:-terralert}"

if [[ ! "$DB_NAME" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]]; then
    echo "Invalid database name."
    exit 1
fi

command -v ogr2ogr >/dev/null || {
    echo "Install GDAL: sudo apt install gdal-bin"
    exit 1
}

sql() {
    docker compose exec -T db psql \
        -v ON_ERROR_STOP=1 \
        -U terralert -d "$DB_NAME" "$@"
}

# The image's temporary initialization server listens on a Unix socket only.
# Wait for the final TCP server to prevent racing its PostGIS extension setup.
ready=0
for _ in $(seq 1 60); do
    if docker compose exec -T db pg_isready -h 127.0.0.1 -U terralert -d "$DB_NAME" >/dev/null 2>&1; then
        ready=1
        break
    fi
    sleep 2
done
if [[ "$ready" != 1 ]]; then
    echo "PostGIS TCP server did not become ready; inspect database logs." >&2
    exit 1
fi

sql -c "CREATE EXTENSION IF NOT EXISTS postgis;"

existing=$(sql -Atc "
SELECT COUNT(*)
FROM information_schema.tables
WHERE table_schema = 'public'
AND table_name IN (
    'communes',
    'rivers',
    'flood_commune_indicators_raw',
    'flood_commune_indicators'
);")

if [ "$existing" != "0" ]; then
    echo "Target tables already exist. Import cancelled."
    exit 1
fi

if [[ -z "${PGPASSWORD:-}" ]]; then
    read -rsp "PostGIS password: " PGPASSWORD
fi
export PGPASSWORD
echo
trap 'unset PGPASSWORD' EXIT

CONN="PG:host=127.0.0.1 port=${TERRALERT_DB_PORT:-5433} dbname=$DB_NAME user=terralert"

DATA="database/postgis/data"

echo "Importing official communes..."
ogr2ogr -f PostgreSQL "$CONN" \
    "$DATA/communes_26191.gpkg" \
    -nln public.communes \
    -lco GEOMETRY_NAME=geom \
    -lco SPATIAL_INDEX=GIST

echo "Importing MERIT Hydro-Vector F6 rivers (321 clipped reaches)..."
ogr2ogr -f PostgreSQL "$CONN" \
    "$DATA/rivers_11_communes.gpkg" \
    -nln public.rivers \
    -lco GEOMETRY_NAME=geom \
    -lco SPATIAL_INDEX=GIST

echo "Importing flood indicators..."
ogr2ogr -f PostgreSQL "$CONN" \
    "$DATA/commune_indicators_flood_final.gpkg" \
    -nln public.flood_commune_indicators_raw \
    -lco GEOMETRY_NAME=geom \
    -lco FID=gid \
    -lco SPATIAL_INDEX=GIST \
    -nlt PROMOTE_TO_MULTI

sql <<'SQL'
BEGIN;

ALTER TABLE public.communes
ALTER COLUMN iso SET NOT NULL;

ALTER TABLE public.communes
ADD CONSTRAINT communes_iso_unique UNIQUE (iso);

CREATE TABLE public.flood_commune_indicators AS
SELECT
    f.gid AS id,
    c.iso AS commune_code,
    c.nom_fr AS commune_name,
    c.nom_ar AS commune_name_ar,
    f.area_km2 AS area,
    f.elev_mean AS avg_elevation,
    f.elev_min AS min_elevation,
    f.elev_max AS max_elevation,
    f.slope_mean AS avg_slope,
    f.slope_min AS min_slope,
    f.slope_max AS max_slope,
    f.merit_stream_km AS river_length,
    f.merit_drain_km_km2 AS drainage_density,
    f.pop_total AS population,
    f.pop_km2 AS population_density,
    f.urban_pct AS urban_coverage,
    f.forest_pct AS tree_coverage,
    f.veget_pct AS vegetation_coverage,
    f.merit_dist_min_m AS distance_to_river_min,
    f.merit_dist_mean_m AS distance_to_river_mean,
    f.merit_dist_median_m AS distance_to_river_median,
    f.merit_dist_p95_m AS distance_to_river_p95,
    f.merit_dist_max_m AS distance_to_river_max,
    f.merit_order_max AS stream_order_max,
    f.merit_order_mean AS stream_order_mean,
    f.mfd_mean_km2,
    f.mfd_median_km2,
    f.mfd_max_km2,
    f.mfd_p95_km2,
    f.mfd_p99_km2,
    f.mfd_valid_pct,
    f.hydrology_source,
    f.hydrology_version,
    c.geom
FROM public.flood_commune_indicators_raw f
JOIN public.communes c ON c.iso = f.iso;

ALTER TABLE public.flood_commune_indicators
ADD PRIMARY KEY (id);

ALTER TABLE public.flood_commune_indicators
ALTER COLUMN commune_code SET NOT NULL;

ALTER TABLE public.flood_commune_indicators
ADD CONSTRAINT flood_commune_code_unique
UNIQUE (commune_code);

ALTER TABLE public.flood_commune_indicators
ADD CONSTRAINT fk_flood_commune
FOREIGN KEY (commune_code)
REFERENCES public.communes(iso);

CREATE INDEX idx_flood_communes_geom
ON public.flood_commune_indicators USING GIST (geom);

CREATE INDEX idx_flood_communes_name
ON public.flood_commune_indicators (commune_name);

DO $$
BEGIN
    IF (SELECT COUNT(*) FROM communes) <> 11
    OR (SELECT COUNT(*) FROM rivers) <> 321
    OR (SELECT COUNT(*) FROM flood_commune_indicators_raw) <> 11
    OR (SELECT COUNT(*) FROM flood_commune_indicators) <> 11
    THEN
        RAISE EXCEPTION 'Unexpected feature counts';
    END IF;

    IF EXISTS (
        SELECT geom FROM communes
        UNION ALL
        SELECT geom FROM rivers
        UNION ALL
        SELECT geom FROM flood_commune_indicators_raw
        UNION ALL
        SELECT geom FROM flood_commune_indicators
    ) THEN
        IF EXISTS (
            SELECT 1 FROM (
                SELECT geom FROM communes
                UNION ALL
                SELECT geom FROM rivers
                UNION ALL
                SELECT geom FROM flood_commune_indicators_raw
                UNION ALL
                SELECT geom FROM flood_commune_indicators
            ) g
            WHERE geom IS NULL
               OR ST_IsEmpty(geom)
               OR NOT ST_IsValid(geom)
               OR ST_SRID(geom) <> 26191
        ) THEN
            RAISE EXCEPTION 'Geometry validation failed';
        END IF;
    END IF;
END $$;

ANALYZE public.communes;
ANALYZE public.rivers;
ANALYZE public.flood_commune_indicators;

COMMIT;

SELECT 'communes' AS dataset, COUNT(*) FROM communes
UNION ALL
SELECT 'rivers', COUNT(*) FROM rivers
UNION ALL
SELECT 'flood_indicators', COUNT(*) FROM flood_commune_indicators;
SQL

echo "Applying weather and hazard database migration..."

sql < database/postgis/migrations/001_weather_hazards.sql

echo "TERRALERT database initialized successfully."
