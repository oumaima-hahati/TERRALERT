# Refined Tangier monitoring review

The app continues to cover the 11 monitored communes. Start the existing
FastAPI environment and Vite proxy after importing the bundle. Run
`npm ci` in `frontend` for the pinned ECharts dependency. The release
changes neither operational PostGIS schema nor stored records.

## GeoAI

The prior application called the standalone assistant's broad methodology
classifier before checking the data intent. Its `how (does|do|are|is)`
pattern diverted ordinary weather questions into keyword document retrieval.
The web route now recognizes data and action intents before asking the
scientific retriever, using bounded spelling variants and named communes.
Structured conversation context carries an intent, metric, allowlisted
communes and period. The web app sends it between turns and confirms proposed
map actions. Map dates filter satellite detections and carry into Analytics.

Current-hour forecasts use the freshest bounded Open-Meteo response.
Requested calendar days use the IANA Africa/Casablanca zone. Daily
temperature extrema are from complete local-hour coverage and rainfall
uses the provider's preceding-hour convention. The 24/72-hour forecast
continues to use the team's published aggregation. Expired forecasts,
missing periods and temporarily unavailable feeds have distinct states.

Oumaima's standalone RAG uses keyword document retrieval and includes an
optional hosted OpenAI-compatible adapter and local Ollama adapter. The
approved web route runs deterministic data queries and retrieval only. No
generative provider was enabled or evaluated. Connecting one requires an
approved backend provider and separate evidence-grounding evaluation.

## Charts and datasets

- Published climatology supplies monthly and seasonal comparisons for
  2001–2025. Weather trends read daily observations from the existing API
  with a user-selected period. Monthly, seasonal and annual trends group
  those observations by provider and product version. Rainfall totals
  require a complete bucket; missing values remain gaps.
- Historical indicator comparisons use the final combined commune profiles
  and approved historical heat, cold and FWI products. Weather heatmaps
  use monthly values. The MODIS archive charts acquisition counts;
  these are satellite thermal detections.
- Forecasts use actual Open-Meteo hourly values and complete Morocco-local
  days, with provider weather code and wind direction. Comparison series
  align by forecast time; the daily and cumulative rainfall views identify
  their windows. The provider response does not give a reliable model issue
  time here; the app displays retrieval and validity times.
- Current FWI and thermal charts read versioned team forecast outputs.
  Provisional fire-weather signals are separated from issued alerts.
  The scheduler invokes the team's existing candidate generator using the
  exact FWI file from that run.
- The weather-anomaly view needs the approved output of the existing
  offline prediction command. Set `TERRALERT_ANOMALY_RESULTS` to that CSV
  beside the matching `model_manifest.json`, and configure
  `TERRALERT_ANOMALY_RESULTS_SHA256` and `TERRALERT_ANOMALY_MODEL_VERSION`.
  The API verifies model and metadata hashes through the existing manifest
  checker and validates the approved output hash and thresholds. It does
  not load the model in the web process.

## What still needs verification

- Run the operational backend smoke suite through Vite. The daily history
  adapter can display only observations already deployed in PostGIS.
  The full historical observation export and any future ingestion need
  source-owner approval and isolated database verification.
- Configure the server-only `FIRMS_MAP_KEY` for live detections. The
  integrated path's spatial and temporal filters and missing-key behavior
  are tested without credentials.
- Ask Oumaima for the exact tested Python `cffdrs.fwi` distribution or
  environment lock and the approved Isolation Forest artifacts and outputs.
- Ask Amrou for validated flood predictions, approved land-cover class
  labels, confirmed DEM datum and watershed information, and any
  documented finer-resolution population product.
