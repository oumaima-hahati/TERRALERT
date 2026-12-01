# Monitoring stability milestone

## The browser and API must point at the same checkout

The reported combination was reproduced behind a real Vite proxy. A
`6009554` frontend pointing at `ce4e2d3` FastAPI rendered a wildfire
methodology excerpt for “How is the weather tmrw?” and got HTTP 404 from
the climate analytics route. Pointing the same frontend at the matching
API returned the live forecast and twelve populated monthly records.
The local machine's running process was not available for inspection.

GeoAI now checks the backend response contract before displaying an answer.
Analytics identifies a missing endpoint separately from unavailable data or a
proxy failure. `TERRALERT_BACKEND_URL` is the Vite setting for the FastAPI
origin. Keep the smoke-test URL independent of it. Vite continues to accept
the old FastAPI-origin setting where it is valid.

## Start the verified pairing

After importing the bundle, install the locked frontend dependencies with
`npm --prefix frontend ci`. The lockfile includes Motion, React Markdown and
remark-gfm. The backend provider client uses the existing Python environment.
Start FastAPI from the same checkout using the existing database settings. Alternate ports make
the pairing explicit even if an older development session is still open.

```sh
# Terminal 1, from the repository root, with the existing Python environment
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8010
```

If your settings are stored in `backend/.env`, append
`--env-file backend/.env` to the Uvicorn line. No migrations are involved.

```sh
# Terminal 2, from the repository root
TERRALERT_BACKEND_URL=http://127.0.0.1:8010 npm --prefix frontend run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

Open `http://127.0.0.1:5174`. The following checks should pass through Vite:

```sh
curl -f http://127.0.0.1:5174/api/environment/status
curl -f 'http://127.0.0.1:5174/api/environment/analytics/climate?communes=MA-01-511-0109&period=monthly'
TERRALERT_API_URL=http://127.0.0.1:5174 python backend/tests/api_smoke.py
```

The first call should identify the current monitoring contract. The second
should return January through December for Gueznaia. Climate baselines and
published indicator charts are file-backed. Monthly, seasonal and annual
observation trends require daily records already present in PostGIS.
The app uses the committed commune map snapshot when the operational
boundary or profile endpoint is temporarily unavailable. During an
Open-Meteo interruption, a verified scheduled Open-Meteo CSV from the
last three hours can supply a clearly labelled delayed forecast. By default
it reads the existing scheduler output folder; a server operator can set an
absolute `TERRALERT_WEATHER_SNAPSHOT_DIR` for a separate scheduler host.

## GeoAI provider configuration

Use one of these server-side configurations. Settings belong in the
existing private backend environment or a deployed secret manager.
Never put keys in a Vite environment file.

- For local Ollama, set `TERRALERT_WEB_LLM_PROVIDER=ollama` and
  `TERRALERT_LLM_MODEL` to the installed model tag. Ollama's default
  loopback port is 11434. For example, with Ollama installed, run
  `ollama pull qwen2.5:0.5b`, then set `TERRALERT_LLM_MODEL=qwen2.5:0.5b`.
- For a local OpenAI-compatible runtime, set
  `TERRALERT_WEB_LLM_PROVIDER=local` and `TERRALERT_LLM_MODEL` to the served
  model alias. The default loopback port is 8089. Only a numeric loopback
  port can be overridden with `TERRALERT_LOCAL_LLM_PORT`.
- For an approved hosted OpenAI model, set
  `TERRALERT_WEB_LLM_PROVIDER=openai`, `TERRALERT_OPENAI_MODEL` and the
  server-side `TERRALERT_OPENAI_API_KEY`. Hosted calls send the question and
  its verified evidence for optional clarification. Structured forecast,
  population and map results still come from validated backend functions.

The model can assist ambiguous intent classification and generate a
qualitative clarification. Authoritative measurements are assembled by
the backend. Only backend routes can issue validated map actions.
A failed or unconfigured provider leaves validated results available.
The frontend applies only supported actions on the monitored communes,
published layers and bounded dates. Published rankings are calculated from
the real profile table, then the client flies to the matching boundary.

## Remaining data contracts

The release reads published climatology, profiles, historic heatwave,
cold-wave and FWI products, the thermal detection archive and live weather.
Observation trends need the operational history table. Live FIRMS needs its
server key, fresh FWI needs the exact `cffdrs.fwi` dependency and run output,
and anomaly charts require an approved version and manifest with results.
Flood prediction remains gated on the validated team product.

## Browser verification

Use a running frontend and FastAPI pair. Open Analytics to verify all twelve
monthly rainfall values and change the measure or interval. Open Forecasts to
switch between the available hourly series. In GeoAI, ask “How is the weather
tmrw?”, then “Explain tomorrow's weather in plain language” with a model
configured. Ask “Zoom into the commune with the highest population” to open
Explore Map and select Bni Makada. The committed profile reports 567,326 people.

The production preview and its matching FastAPI process were exercised through
Chromium. Published data and the Open-Meteo transport were tested separately
from the Playwright fixtures. The generative check used a real Qwen2.5 model
served by llama.cpp on loopback. The hosted transport and its credential
handling were tested with a mock. Operational PostGIS smoke tests still need
the existing local database.
