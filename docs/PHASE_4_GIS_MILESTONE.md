# Tangier historical GIS milestone

The map covers the 11 monitored communes. Official commune ISO codes identify
every thematic record. Only one commune fill is active at a time. The existing
boundary, MERIT river, opacity, and commune inspector interactions apply.

## Published products

- `/api/flood/indicators` serves the authoritative combined population,
  terrain, land-cover, MERIT, and MFD snapshot through the existing PostGIS
  connection. The population reference year and independent land-cover class
  review are open. The maximum Strahler order legend shows the discrete orders
  present. Souani's blank order and its zero mapped reach length are distinct.
- `/api/gis/heatwave-exposure`, `/api/gis/coldwave-indicators`, and
  `/api/gis/wildfire-fwi-history` serve published GeoPackage attributes
  read-only. They require the same 11 ISO codes as the repository's official
  boundary product. The frontend joins the records to the existing commune
  boundary API. These products cover 2001–2025.
- Cold-wave days, events, and day share draw on NASA POWER. The inspector also
  shows the published DEM mean elevation and coverage. Internal consistency QA
  passed. Independent station validation is pending.
- Historical FWI comes from the provisional NASA POWER and CHIRPS v3 baseline.
  FWI mean and maximum are unitless. High-or-higher days include High, Very
  High, and Extreme, following the source's definition. The baseline uses a
  previous-day rainfall approximation. Independent station calibration is
  pending.
- MFD mean, median, maximum, 95th percentile, and 99th percentile describe
  upstream contributing area in km². Valid pixel coverage is a separate QA
  layer in percent. MFD remains a provisional research input.

[Combined indicator and MERIT notes](../database/postgis/MERIT_MFD_UPDATE.md) ·
[Weather-extremes QA](WEATHER_EXTREMES_QA.md) ·
[FWI validation](WILDFIRE_FWI_FINAL_VALIDATION.md)

## Drive products and publication preparation

GDAL inspection used the official EPSG:26191 commune polygons with a
pixel-centre mask for each raster. All five rasters below declare EPSG:26191,
Float32, and NoData of `-9999`. The inspection covered files and geometry only.
It left the sources and operational PostGIS untouched.

| Product | Verified findings | Preparation before publication |
|---|---|---|
| Elevation and slope | The clipped elevation and cleaned DEM are byte-identical. Both terrain products have a 30 m grid, 790,724 in-scope valid pixels, and no in-scope NoData by the pixel-centre test. The elevation and slope bands have no embedded unit. | Confirm DEM product, licence, vertical datum, and units with the owner. The clipped filenames and existing summaries document metres and degrees. Native-CRS Cloud Optimized GeoTIFF conversions preserved all source pixels and NoData. Serve browser tiles using continuous resampling and transparent NoData. |
| Land cover | 10 m grid, 7,115,642 valid and 962 NoData pixels within the scope. Valid values are 0, 10, 20, 30, 40, 50, 60, 80, and 90. There is no embedded palette or codebook. | Confirm the authoritative class labels, especially code 0, and the source version and licence. Use nearest-neighbour resampling and a discrete published palette. Keep code 0 distinct from NoData in diagnostics. |
| MERIT river distance | 30 m grid, 790,415 valid and 309 NoData pixels within the scope. The band unit is m and source metadata names MERIT Hydro–Vector F6. Raster bounds extend beyond the study area; those pixels are NoData. | A native-CRS COG preserved all source values. Use transparent NoData and a distance ramp in metres. Compare sample web tiles against the original raster. |
| MFD flow accumulation | 30 m grid, 789,862 valid and 862 NoData pixels within the scope. Band unit is km². The metadata identifies GRASS MFD convergence 5, localized routing artifacts, and possible upstream coverage gaps. | Preserve the source values and provisional designation in the tile metadata. Select and document a display scale for the skewed values. Keep the existing commune coverage QA separate from the raster display. |
| Watershed | The GeoPackage contains five valid EPSG:4326 MultiPolygons with distinct `HYBAS_ID` fields. All intersect the study area. A scratch WGS84 GeoJSON conversion retained all five features. | Treat the file as a candidate. Confirm the basin dataset and release, outlet, and whether the polygons were already clipped. Publish a labelled outline after review, retaining original basin IDs. |
| Historical satellite detections | `historical_fires.gpkg` contains 220 valid MODIS Aqua/Terra points inside the 11 communes, from 2001-06-06 to 2026-08-18. No duplicate acquisition keys were found. | Publish an archive separately from the near-real-time VIIRS feed. Preserve acquisition time, instrument, confidence and fire radiative power metadata. |
| Historical wildfire event inventory | The non-FIRMS CSV contains 18 records and source URLs. Four records lack exact dates. All 18 lack point coordinates, and 11 have reported area in hectares. | Offer a provenance-first table or verified commune aggregate after the owner resolves scope and verification status. Do not assign artificial point locations. |
| Critical facilities | The GeoPackage contains 396 valid EPSG:4326 points inside the study area and carries OpenStreetMap IDs and contact/source fields. | Confirm attribution, category mapping and published field allowlist. Export only display fields such as name, type, and an approved source reference. |
| Historical flood observations | `PAST_FLOODS.csv` contains 103 observation rows with coordinates, time and location precision, and evidence fields. Only 35 rows have a populated commune field. | Preserve the reserved validation inventory. Before publication, confirm scope flags, spatial assignment, permission and uncertainty handling with Amrou. |

[Clean terrain and land-cover inputs](https://drive.google.com/drive/folders/1UjyvV9UBWPiLF3P4vpmSAmGlVzq9rsM7) ·
[Processed rasters](https://drive.google.com/drive/folders/1PtSXb3YoWaBI8VKBbbmvEsHHAf233oBd) ·
[Watershed, facilities and flood assets](https://drive.google.com/drive/folders/1KaXVE6i5itVtWt9F_GI0c9PBjznaxSRi) ·
[Wildfire archive](https://drive.google.com/drive/folders/1-ytOYBuNCihoICma7KYRq3jqfCiXpeGz)

The proposed publication interface pairs static WGS84 GeoJSON or web tiles with
a small metadata response carrying source version and checksum, observation
period, CRS, unit or class labels, value range, NoData, and validation status.
Stage versioned files alongside the API and use the existing Leaflet manager.
For source preparation, GDAL is sufficient. The current app and historical
layer API need no new dependencies.

## Next integration

1. **Open-Meteo**. Reuse the existing commune coordinate manifest and provider
   client. Add a read-only forecast contract for the 11 codes with retrieval
   time, UTC valid time, model when supplied, units, and freshness. Bind the
   forecast UI to the verified API shape. Keep a single immutable retrieval
   snapshot for downstream consumers where possible. The existing
   `/api/weather/forecasts` reads PostGIS and groups latest results by commune,
   provider and model. Confirm how the operational host populates it before
   relying on cross-commune comparisons.
2. **NASA FIRMS**. Reuse the existing provider client and `/api/fires` shape.
   Keep the MAP key on the server, spatially filter returned points to the
   official commune polygons, and preserve satellite, instrument, confidence,
   UTC acquisition time and fire radiative power in MW. Report fresh successful
   empty responses separately from unavailable or stale feeds. The
   `FIRMS_MAP_KEY` is unavailable in the Codex Web environment.
3. **Source-owner inputs**. Ask Amrou for the approved land-cover codebook, DEM
   version and datum, population reference year, watershed source/outlet and
   publication status of the flood observations. Ask Oumaima to confirm the
   review status of the non-FIRMS event inventory and the canonical per-commune
   weather output contract for downstream forecast adapters. Independent
   station validation and FWI calibration remain scientific work by the owners.

Both live feeds can be developed and fixture-tested in Codex Web. Operational
freshness, scheduler behaviour, and database-backed route verification require
the local pipeline environment. Validate any needed schema change on isolated
PostGIS before asking to apply it operationally.
