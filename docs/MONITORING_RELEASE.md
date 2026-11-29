# Tangier monitoring release

## Local review

Use the existing FastAPI and PostGIS configuration. Restart FastAPI after
importing the bundle and leave the operational database running as before.
From the repository root, if Vite uses port 5173:

```sh
TERRALERT_API_URL=http://127.0.0.1:5173 python3 backend/tests/api_smoke.py
```

No app dependencies were added. The offline backend test suite uses the
development-only FastAPI TestClient and its existing HTTPX requirement:

```sh
PYTHONPATH=backend python -m unittest discover -s backend/tests -p 'test_monitoring.py' -v
npm --prefix frontend run build
npm --prefix frontend run test:e2e
```

The forecast API makes a read-only Open-Meteo request. The local FastAPI
process needs provider egress for a live check. Set `FIRMS_MAP_KEY` in that
process's private environment to test the FIRMS toggle. The key travels only
from that process to NASA. The app distinguishes temporarily unavailable,
delayed and successfully empty feeds. Existing PostGIS-backed map, weather
history and alert endpoints retain their read-only API contracts.

## GIS products

The original inputs and checks are recorded in [the GIS milestone](PHASE_4_GIS_MILESTONE.md).
The display assets in `frontend/src/assets/gis` are generated from those sources.
The manifest records their input SHA-256 checksums and display units.

- Elevation, slope, MERIT river distance, and MFD contributing area display
  as transparent georeferenced images aligned to Leaflet's Web Mercator
  basemaps. Nearest-neighbour warping preserves source classes and masks.
  Bins are display ranges and have no hazard meaning. Elevation and slope
  remain provisional pending the DEM release and vertical datum.
- Watersheds render the five inspected polygons. The provisional designation
  remains pending confirmation of outlet, release and clipping.
- Mapped facilities include schools, clinics, hospitals and the fire station.
  The exported fields are name and category. Three unclassified source rows
  were excluded. Leaflet displays OpenStreetMap attribution when the layer
  is active.
- The 220 archived MODIS thermal detections retain time, satellite, confidence
  and power. The separate near-real-time NOAA-20 VIIRS layer uses the previous
  24 hours and filters against the 11 official commune polygons. The archive
  and recent layer both represent satellite detections.
- The FIRMS geometry file is derived from the approved commune GeoPackage
  using `ogr2ogr -f GeoJSON backend/data/monitored-communes.geojson
  database/postgis/data/communes_26191.gpkg -t_srs EPSG:4326 -select ISO -lco
  RFC7946=YES -lco COORDINATE_PRECISION=7`. Gueznaia contains a mixed geometry
  collection. The satellite filter uses its polygon parts.
- Land cover awaits the versioned codebook and the meaning of class 0.
  Existing commune land-cover statistics remain selectable. A sub-commune
  population distribution layer awaits a documented grid or spatial source,
  including a reference year and units. The reserved flood events and
  non-FIRMS wildfire event inventory await the owners' publication review.
  The latter has no point coordinates.

## Monitoring data flow

- The dashboard uses the committed monthly climatology for 2001–2025. Its
  daily weather view reads existing deployed observations through
  `/api/weather/history`. No observation history was backfilled.
- Live weather and the existing downloader share the same Open-Meteo field
  and cadence validation. Live rainfall and the existing aggregation CLI
  use the same 24- and 72-hour window calculation. Windows begin at the first
  whole UTC hour after retrieval. The API preserves the retrieval time and
  serves bounded, marked stale data during upstream interruptions.
- The forecast display serves current team FWI CSV outputs and provider-daily
  thermal JSON outputs as provisional. Historical files and expired forecasts
  do not populate the current forecast panels. The scheduled runner now
  invokes the existing thermal evaluator with the daily CSV from the same
  weather run as rainfall, and records the output in its report. The FWI
  weather preparation retains its existing input contract.
- Alerts show existing active alert records and the last forecast run status.
  Pipeline failure and stale data are kept distinct from hazard alerts.
  Existing research alert candidates remain separate from authorized alerts.
- GeoAI uses the selected commune, layer IDs and viewport. It reads the same
  historical and forecast products as the UI and reuses Oumaima's document
  retrieval. Responses are structured facts or retrieved text. Scientific
  references remain in the response metadata.

## Follow-on dependencies

- **Amrou**: confirm the DEM release, units and vertical datum, land-cover
  codebook and class 0, population vintage and any sub-commune population
  distribution source, watershed outlet and publication status, and the
  validated flood susceptibility or predictions before connecting them.
- **Oumaima**: confirm the non-FIRMS event inventory's review status, the
  canonical forecast output paths on the operational host, and the
  scientifically approved anomaly model and feature-input contract.
- **Model release**: reuse the existing Isolation Forest predictors and
  version manifests. Require the approved artifact, checksum, feature order,
  threshold, published training and validation periods, and MLflow run link.
  First serve exploratory read-only assessments from an isolated validation
  run. Review promote, rollback, failure and data-freshness behaviour before
  any scheduled scoring or public alert authorization.
- **Operational verification**: run the existing scheduler and smoke tests
  against the local environment with existing credentials. Any future
  ingestion or schema change needs isolated PostGIS verification and
  owner approval before applying to the operational database.
