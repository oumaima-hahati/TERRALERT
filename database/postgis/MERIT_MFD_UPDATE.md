# MERIT + MFD Flood GIS update (2026-11-28)

Scope: 11 Tangier–Assilah communes, EPSG:26191, official river network switched to MERIT Hydro–Vector F6. The clipped river GeoPackage contains **321 reaches** with **329.079 km** of geometry length. The source is MERIT Hydro–Vector F6, DOI: https://doi.org/10.6084/m9.figshare.13256744.v1.

## Included deliverables

- `data/rivers_11_communes.gpkg`: replacement for the former 123-feature network; native layer is `rivers` with `LINKNO`, `strmOrder`, `clip_len_km`, and geometry
- `data/commune_indicators_flood_final.gpkg`: latest combined spatial attributes; native layer is `flood_static_indicators`
- `data/commune_indicators_flood_final.csv`: full 62-column tabular snapshot, including source provenance and some **legacy columns**
- `data/mfd_quality_report.json`: MFD commune coverage and statistics
- `migrations/002_merit_mfd_flood_indicators.sql`: idempotent transactional update of the **existing** two flood indicator tables
- Updated fresh-database initializer, river API properties, and API smoke-test expected river count

## Fresh Docker database

From repository root, after setting up Docker and required GDAL dependencies:

```bash
docker compose up -d db
bash database/postgis/init_database.sh
```

The initializer **refuses to overwrite existing tables**. It now imports the final indicator GeoPackage and the MERIT network, expects 11 commune polygons, 321 river reaches, and 11 flood indicator rows, and continues to apply `001_weather_hazards.sql`.

## Existing PostGIS database

**Never rerun the full initializer** on an existing database. First import `data/commune_indicators_flood_final.gpkg` into a staging table called `public.flood_indicators_staging`, without modifying the two existing tables. Then apply `migrations/002_merit_mfd_flood_indicators.sql` with `ON_ERROR_STOP=1`. The SQL checks matching 11 commune IDs, valid values, preserved geometries, and a drainage-length total within 0.01 km of 329.079 km; it commits atomically, or rolls back on failure.

Example for a local Docker installation, after the database is running and PostgreSQL credentials have been configured (do not put passwords in commands committed to GitHub):

```bash
ogr2ogr -f PostgreSQL \
  'PG:host=127.0.0.1 port=5433 dbname=terralert user=terralert' \
  database/postgis/data/commune_indicators_flood_final.gpkg \
  -nln public.flood_indicators_staging \
  -lco FID=stage_id -nlt PROMOTE_TO_MULTI
docker compose exec -T db psql -U terralert -d terralert \
  -v ON_ERROR_STOP=1 \
  < database/postgis/migrations/002_merit_mfd_flood_indicators.sql
```

Do not import over an existing `flood_indicators_staging` without reviewing its contents. If the application database has already received the verified SQL update (for example the user's local PostgreSQL 18 instance), applying it again is not necessary.

**Important:** This migration updates territorial **indicators**, not the live `public.rivers` table in an already-running instance. The **separate** `public.rivers` replacement and its downstream API smoke tests must be performed by the database/platform owner under a controlled database migration. The GitHub source GeoPackage and fresh initializer are updated; existing instances may still have 123 old reaches until they are explicitly migrated.

## Data quality and training contract

- The 11 final commune indicators have minimum valid MFD raster coverage of 99.4316%; coverage is **not** accuracy.
- Souani has zero MERIT reaches inside its boundary; its stream order is null. This is **not** evidence of zero flood risk or absent urban drainage.
- MERIT Hydro–Vector does not fully represent urban drainage.
- Flow accumulation uses a 30 m DEM with GRASS `r.watershed` MFD (convergence=5), and remains **provisional** due to localized artifacts and uncertain upstream catchment extent.
- Earlier D8 accumulation rasters are excluded. Do not mix the older D8 rasters with the MFD model inputs.
- The original `river_n`, `river_m`, and `river_km` / `drain_km_km2` aliases are historical/duplicate columns. `river_n` is legacy and not a MERIT channel count. Use one canonical feature per concept, e.g. `merit_stream_km`, `merit_drain_km_km2`, `merit_dist_*`, `merit_order_*`, and optionally `mfd_*` after validation.
- Compare model performance **with and without MFD** using the same temporal and geographic validation splits.
- No synthetic training data or real flood probabilities are included; the local `PAST_FLOODS` event inventory remains reserved for independent validation.
- Large DEM, slope, distance raster, and MFD upstream-area raster are on the shared Drive, not in GitHub.

## Verification actually performed

The local source GeoPackages were inspected on Windows with GDAL: 321 MERIT river features and 11 polygons. The final CSV has 11 distinct commune IDs, a summed MERIT drainage length of 329.0790567 km, and minimum MFD coverage of 99.4316247%. The user's local PostgreSQL 18 database was previously updated and independently queried with 11 valid EPSG:26191 geometries. **Fresh Docker initialization and runtime API tests have not been rerun for this update**; coordinate with the backend owner before merging.
