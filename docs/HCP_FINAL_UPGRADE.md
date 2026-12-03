# TERRALERT HCP impact integration

## Source and interpretation
The reviewed aggregate profiles and source metadata are in `data/hcp/`. Raw workbooks are not distributed; download them from the URLs in sources.json and verify their hashes. RGPH 2024 legal population and
household counts, estimated age counts (based on municipal census population and
published shares), and CEE 2023–2024 establishments are kept separate. Counts are
territorial totals, not actual affected residents, businesses or inundation extent.

The experimental CRITIC score normalizes and weights four dimensions: combined age sensitivity, disability prevalence, precarious housing, and households without running water. It is not an HCP official index or a calibrated probability.
Map classes are descriptive, not severity categories. Population density uses legal
population divided by mapped area; it is an approximate commune-level density.

## Services
`GET /api/impact/profiles`: validated HCP reference, database storage if an exact
matching snapshot has been imported, reviewed JSON otherwise.
`GET /api/impact/assessment?commune_code=...&valid_at=...&run_id=...&include_flood=true`:
current validated forecasts, distinct commune counts, separate hazard states and
area-wide exposure. Missing forecasts are not interpreted as absence of danger.
Flood screening applies to a particular forecast hour. Thermal events use the
published consecutive-day rule, and fire weather uses High or greater FWI.
`GET /api/impact/map`: official PostGIS geometry joined to HCP profiles.
GeoAI answers scoped current HCP questions deterministically, without a cloud API.
The map supports demographic layers and outlines of forecast-concerned communes.

## Database
Use `python -m backend.app.sync_hcp_postgis` with DATABASE_URL configured, after
reviewing the source snapshot. The separate table `public.terralert_hcp_profiles`
and view `public.terralert_hcp_commune_view` are created in a transaction. Existing
commune and forecast tables are not altered. The JSON source is retained for audit.

## Financial scenarios
No calibrated financial loss is inferred from census counts, FWI or an XGBoost score. Heatwave output sensitivity uses a regional GDP proxy as documented below.
`data/hcp/flood_scenarios.csv` accepts one nonoverlapping documented scenario per
commune with `hcp_code`, `asset_area_m2`, `max_damage_mad_m2`, `damage_fraction_low`,
`damage_fraction_high`, `scenario_label`, and `source_note`. Optional
`damage_fraction_central` must lie between the documented lower and upper values.
Only reviewed scenarios are eligible; the CSV should remain empty until credible
asset exposure and damage functions have been obtained. Results are conditional
MAD ranges, not forecasts. Multiple scenarios for a commune are not added blindly.

## Local configuration
`TERRALERT_FORECAST_ROOT` identifies the approved external forecast publication
root; the existing containment and SHA-256 validation is retained. `TERRALERT_FLOOD_RUNS`
can point to a complete, validated flood publication directory. Default deployment
paths remain inside the repository. Local junctions, secrets, forecast runtime files,
and logs must not be committed. Confirm HCP redistribution terms before publishing
raw workbooks. Existing official alert controls are not changed.

## Verification
Run `python -m unittest discover -s tests -p test_hcp_impact_upgrade.py` and
`npm run build` from frontend. Inspect the real application for visual behavior,
forecast playback and report printing. The standalone 3D theme is coordinated with the dashboard; no physical model changes or real loss calibration are provided. Deployment and end-to-end testing remain necessary.

## CRITIC and economic scenario (2026-12-03)

Experimental relative social vulnerability (CRITIC): min-max normalization across 11 communes, weights derived from indicator variation and correlation. Age sensitivity 22.97%, disability 25.24%, precarious housing 28.30%, lack of running water 23.48%. Not a hazard probability or official HCP index. The original raw average is retained as vulnerability_raw_baseline; normalized equal-weight comparison is also retained. Relative ranking is local to these 11 communes and is not validated against damage outcomes. Reference: https://doi.org/10.1016/0305-0548(94)00059-H. The financial UI uses the SIGMA ICC national construction benchmark (16 Nov 2026, https://sigma-icc.ma/en/conseil-prix-construction-m2-maroc.html), 4500–6000 DH/m², and explicitly user-selected floor area and damage share. No live losses inferred. Official regional dataset https://www.data.gov.ma/data/dataset/cout-de-construction-au-niveau-regional requires unit verification. No change to simulation physics.

## Automatic economic assessment
Heatwave events trigger a GDP exposure proxy: unique commune-days multiplied by legal population, 42,761 DH annual regional GDP per capita (HCP regional accounts 2024), divided by 366. Conditional output losses use assumed 1%, 3%, 5% reductions, not calibrated heat damage rates. The event can include the current day. Flood uses reviewed conditional asset scenarios only. Wildfire and cold wave return unavailable until suitable asset and damage inputs exist. Never add overlapping hazard losses. The overview, alerts, map inspector, report and GeoAI use this API; the manual flood calculator remains a separate planning scenario.

## Reproducible source and deployment
Run `python scripts/recompute_hcp_critic.py` from the repository to reproduce the index on the reviewed aggregate profile. The runtime needs only profiles.json and flood_scenarios.csv. Use `python -m backend.app.sync_hcp_postgis` with authorized DATABASE_URL, or `python -m app.sync_hcp_postgis` from the backend directory with the repository layout intact. JSON fallback is intentional until the PostGIS snapshot is synchronized. The original raw workbook extraction and setup utilities are local historical work, not deployment prerequisites.
The simulation theme is shipped in modules/3d-flood/public and linked by its source index.html, so Docker and scripts/build_3d_frontend.mjs rebuild it. Generated frontend/public/simulation remains ignored.
