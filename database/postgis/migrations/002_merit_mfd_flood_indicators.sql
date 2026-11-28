-- TERRALERT: update existing PostGIS flood indicators from a verified 11-commune MERIT+MFD staging dataset.
-- Requires public.flood_indicators_staging created by importing data/commune_indicators_flood_final.gpkg.
-- The migration is transactional and does not modify geometries, IDs, non-hydrology features, or unrelated hazard tables.
-- For a NEW database use init_database.sh instead of this migration.
BEGIN;
LOCK TABLE public.flood_commune_indicators,
           public.flood_commune_indicators_raw,
           public.flood_indicators_staging IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
    IF (SELECT COUNT(*) FROM public.flood_indicators_staging) <> 11
       OR (SELECT COUNT(*) FROM public.flood_commune_indicators) <> 11
       OR (SELECT COUNT(*) FROM public.flood_commune_indicators_raw) <> 11
       OR (SELECT COUNT(DISTINCT iso) FROM public.flood_indicators_staging) <> 11
       OR (SELECT COUNT(DISTINCT commune_code) FROM public.flood_commune_indicators) <> 11
       OR (SELECT COUNT(DISTINCT iso) FROM public.flood_commune_indicators_raw) <> 11
    THEN
        RAISE EXCEPTION 'Expected exactly 11 unique communes in staging and both target tables';
    END IF;

    IF EXISTS (
        SELECT iso FROM public.flood_indicators_staging
        EXCEPT
        SELECT commune_code FROM public.flood_commune_indicators
    ) OR EXISTS (
        SELECT iso FROM public.flood_indicators_staging
        EXCEPT
        SELECT iso FROM public.flood_commune_indicators_raw
    ) THEN
        RAISE EXCEPTION 'Staging and existing commune IDs differ';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.flood_indicators_staging
        WHERE merit_stream_km IS NULL OR merit_stream_km < 0
           OR merit_drain_km_km2 IS NULL OR merit_drain_km_km2 < 0
           OR merit_dist_mean_m IS NULL OR merit_dist_mean_m < 0
           OR mfd_mean_km2 IS NULL OR mfd_max_km2 IS NULL
           OR mfd_valid_pct IS NULL OR mfd_valid_pct NOT BETWEEN 95 AND 100
           OR (merit_stream_km = 0 AND merit_order_max IS NOT NULL)
    ) THEN
        RAISE EXCEPTION 'Missing or inconsistent hydrology features';
    END IF;
END $$;

ALTER TABLE public.flood_commune_indicators_raw
    ADD COLUMN IF NOT EXISTS merit_area_km2 double precision,
    ADD COLUMN IF NOT EXISTS merit_stream_km double precision,
    ADD COLUMN IF NOT EXISTS merit_drain_km_km2 double precision,
    ADD COLUMN IF NOT EXISTS merit_dist_min_m double precision,
    ADD COLUMN IF NOT EXISTS merit_dist_mean_m double precision,
    ADD COLUMN IF NOT EXISTS merit_dist_median_m double precision,
    ADD COLUMN IF NOT EXISTS merit_dist_p95_m double precision,
    ADD COLUMN IF NOT EXISTS merit_dist_max_m double precision,
    ADD COLUMN IF NOT EXISTS merit_order_max double precision,
    ADD COLUMN IF NOT EXISTS merit_order_mean double precision,
    ADD COLUMN IF NOT EXISTS merit_land_coverage_pct double precision,
    ADD COLUMN IF NOT EXISTS hydrology_source text,
    ADD COLUMN IF NOT EXISTS hydrology_version text,
    ADD COLUMN IF NOT EXISTS mfd_mean_km2 double precision,
    ADD COLUMN IF NOT EXISTS mfd_median_km2 double precision,
    ADD COLUMN IF NOT EXISTS mfd_max_km2 double precision,
    ADD COLUMN IF NOT EXISTS mfd_p95_km2 double precision,
    ADD COLUMN IF NOT EXISTS mfd_p99_km2 double precision,
    ADD COLUMN IF NOT EXISTS mfd_valid_pct double precision;

UPDATE public.flood_commune_indicators_raw AS r
SET river_m = s.merit_stream_km * 1000,
    river_km = s.merit_stream_km,
    drain_km_km2 = s.merit_drain_km_km2,
    merit_area_km2 = s.merit_area_km2,
    merit_stream_km = s.merit_stream_km,
    merit_drain_km_km2 = s.merit_drain_km_km2,
    merit_dist_min_m = s.merit_dist_min_m,
    merit_dist_mean_m = s.merit_dist_mean_m,
    merit_dist_median_m = s.merit_dist_median_m,
    merit_dist_p95_m = s.merit_dist_p95_m,
    merit_dist_max_m = s.merit_dist_max_m,
    merit_order_max = s.merit_order_max,
    merit_order_mean = s.merit_order_mean,
    merit_land_coverage_pct = s.merit_land_coverage_pct,
    hydrology_source = s.hydrology_source,
    hydrology_version = s.hydrology_version,
    mfd_mean_km2 = s.mfd_mean_km2,
    mfd_median_km2 = s.mfd_median_km2,
    mfd_max_km2 = s.mfd_max_km2,
    mfd_p95_km2 = s.mfd_p95_km2,
    mfd_p99_km2 = s.mfd_p99_km2,
    mfd_valid_pct = s.mfd_valid_pct
FROM public.flood_indicators_staging AS s
WHERE r.iso = s.iso;

COMMENT ON COLUMN public.flood_commune_indicators_raw.river_n IS
    'Legacy OSM-derived feature count, not an authoritative MERIT measure. Exclude from modeling.';
COMMENT ON COLUMN public.flood_commune_indicators_raw.river_m IS
    'MERIT clipped drainage length in metres; synchronized from merit_stream_km.';

ALTER TABLE public.flood_commune_indicators
    ADD COLUMN IF NOT EXISTS distance_to_river_min double precision,
    ADD COLUMN IF NOT EXISTS distance_to_river_mean double precision,
    ADD COLUMN IF NOT EXISTS distance_to_river_median double precision,
    ADD COLUMN IF NOT EXISTS distance_to_river_p95 double precision,
    ADD COLUMN IF NOT EXISTS distance_to_river_max double precision,
    ADD COLUMN IF NOT EXISTS stream_order_max double precision,
    ADD COLUMN IF NOT EXISTS stream_order_mean double precision,
    ADD COLUMN IF NOT EXISTS mfd_mean_km2 double precision,
    ADD COLUMN IF NOT EXISTS mfd_median_km2 double precision,
    ADD COLUMN IF NOT EXISTS mfd_max_km2 double precision,
    ADD COLUMN IF NOT EXISTS mfd_p95_km2 double precision,
    ADD COLUMN IF NOT EXISTS mfd_p99_km2 double precision,
    ADD COLUMN IF NOT EXISTS mfd_valid_pct double precision,
    ADD COLUMN IF NOT EXISTS hydrology_source text,
    ADD COLUMN IF NOT EXISTS hydrology_version text;

UPDATE public.flood_commune_indicators AS f
SET river_length = s.merit_stream_km,
    drainage_density = s.merit_drain_km_km2,
    distance_to_river_min = s.merit_dist_min_m,
    distance_to_river_mean = s.merit_dist_mean_m,
    distance_to_river_median = s.merit_dist_median_m,
    distance_to_river_p95 = s.merit_dist_p95_m,
    distance_to_river_max = s.merit_dist_max_m,
    stream_order_max = s.merit_order_max,
    stream_order_mean = s.merit_order_mean,
    mfd_mean_km2 = s.mfd_mean_km2,
    mfd_median_km2 = s.mfd_median_km2,
    mfd_max_km2 = s.mfd_max_km2,
    mfd_p95_km2 = s.mfd_p95_km2,
    mfd_p99_km2 = s.mfd_p99_km2,
    mfd_valid_pct = s.mfd_valid_pct,
    hydrology_source = s.hydrology_source,
    hydrology_version = s.hydrology_version
FROM public.flood_indicators_staging AS s
WHERE f.commune_code = s.iso;

COMMENT ON COLUMN public.flood_commune_indicators.river_length IS
    'MERIT Hydro-Vector F6 clipped river length in km';
COMMENT ON COLUMN public.flood_commune_indicators.drainage_density IS
    'MERIT Hydro-Vector F6 drainage density in km/km2';
COMMENT ON COLUMN public.flood_commune_indicators.distance_to_river_mean IS
    'Distance to MERIT network in metres, 30 m rasterized buffer-based calculation';
COMMENT ON COLUMN public.flood_commune_indicators.mfd_mean_km2 IS
    'Provisional GRASS MFD upstream contributing area in km2, not scientifically validated';
COMMENT ON COLUMN public.flood_commune_indicators.mfd_valid_pct IS
    'Valid MFD pixel coverage (%), QA feature, not independently validated flood risk';

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.flood_commune_indicators f
        JOIN public.flood_indicators_staging s ON s.iso = f.commune_code
        JOIN public.flood_commune_indicators_raw r ON r.iso = f.commune_code
        WHERE f.river_length IS DISTINCT FROM s.merit_stream_km
           OR r.merit_stream_km IS DISTINCT FROM s.merit_stream_km
           OR f.drainage_density IS DISTINCT FROM s.merit_drain_km_km2
           OR f.mfd_mean_km2 IS DISTINCT FROM s.mfd_mean_km2
           OR r.mfd_mean_km2 IS DISTINCT FROM s.mfd_mean_km2
           OR NOT ST_IsValid(f.geom)
           OR NOT ST_IsValid(r.geom)
           OR ST_SRID(f.geom) <> 26191
           OR ST_SRID(r.geom) <> 26191
    ) THEN
        RAISE EXCEPTION 'MERIT+MFD target validation failed';
    END IF;
    IF ABS((SELECT SUM(river_length) FROM public.flood_commune_indicators)
           - 329.07905668282643) > 0.01 THEN
        RAISE EXCEPTION 'Unexpected MERIT clipped network total';
    END IF;
END $$;
ANALYZE public.flood_commune_indicators_raw;
ANALYZE public.flood_commune_indicators;
COMMIT;
