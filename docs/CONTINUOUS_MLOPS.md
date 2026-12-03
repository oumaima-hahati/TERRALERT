# Continuous MLOps — Isolation Forest, phase 1

This is an opt-in research extension to the existing daily scientific worker (base branch `db8a489`). It leaves approved v1.0.0, its original feature baseline, its cutoff, weather/hazard thresholds, PostGIS and public-alert policy unchanged. Candidate models are isolated in `logs/science/candidates/` and never automatically promoted. The original weather/hazard scheduler still runs even when collection is unavailable; an unexpected collector error marks the run failed while other stages continue.

## 1. Install and verify

From the repository root, after applying the patch:

```bash
.venv-science/bin/python -m pytest -q backend/tests/test_continuous_mlops.py
.venv-science/bin/python -m pytest -q weather_anomaly/tests
.venv-science/bin/python -m weather_anomaly.versioning
```

The focused unit tests use synthetic in-memory fixtures only; the production collection path never consumes them. The live archive and provider calls must be tested in the team's environment. To test monitoring with no new data, enable the new stage for one invocation only:

```bash
TERRALERT_CONTINUOUS_MLOPS=1 TERRALERT_MLFLOW_TRACKING_URI=http://127.0.0.1:5500 \
.venv-science/bin/python -m scripts.run_scientific_pipeline --skip-forecasts
```

Expected without an approved new feed: `credentials_required` and `awaiting_observations`, not a false claim of drift or retraining. The existing `--skip-forecasts` still runs the optional satellite stage. Avoid concurrent worker runs. Inspect `logs/science/latest.json`, MLflow's `TERRALERT_Scientific_Worker` experiment and Analytics > Scientific operations after restarting the API and refreshing Vite.

## 2. Enable real observation collection

The original training archive uses **hourly NASA POWER at the 11 committed coordinates, UTC**, with CHIRPS v3 DAILY_SAT sampled in Earth Engine at scale 5566 m using `Reducer.first()`. Do not use Open-Meteo forecast data as observations. The collector uses the exact same sampling method and tests overlap with the historical release before the first extension. Provider latency is not guaranteed; a conservative configurable 45-day lag is used as a collection policy, not a promise of publication or finalization. Earth Engine availability and source release status must be reviewed before operational activation.

Install the Earth Engine client in the worker environment, then authenticate under an authorized account/project (do not commit credentials):

```bash
.venv-science/bin/python -m pip install earthengine-api
.venv-science/bin/python -c 'import ee; ee.Authenticate()'
```

Use the approved team project, not an arbitrary project or a different satellite rainfall product. The original historical export used `terralert-research`; confirm access. Execute a bounded trial:

```bash
TERRALERT_CONTINUOUS_MLOPS=1 TERRALERT_EE_PROJECT=terralert-research \
TERRALERT_OBSERVATION_BATCH_DAYS=1 TERRALERT_MLFLOW_TRACKING_URI=http://127.0.0.1:5500 \
.venv-science/bin/python -m scripts.run_scientific_pipeline --skip-forecasts
```

The collector requests a contiguous extension beginning January 1, 2026, verifies 24 UTC hours and units, 11 commune-days per complete day, nonnegative rain/wind, sensible humidity and finite values. No gap filling or source substitutions. Published data are content-addressed CSVs plus an atomic pointer under `logs/science/daily_observations/`. The existing `load_extension` performs independent hash/schema/coverage checks and the original inference path scores the data. An explicit `TERRALERT_DAILY_FEED` plus SHA-256 takes precedence over automatic collection. A previous managed feed is preserved if later collection fails. Keep the original archive immutable.

After the one-day run succeeds and source parity is confirmed, configure the existing private worker environment file (Linux: `~/.config/terralert/worker.env`):

```dotenv
TERRALERT_CONTINUOUS_MLOPS=1
TERRALERT_EE_PROJECT=terralert-research
TERRALERT_OBSERVATION_BATCH_DAYS=14
TERRALERT_OBSERVATION_LAG_DAYS=45
```

The existing daily timer now invokes the opt-in stages. The 14-day batch limit deliberately bounds catch-up time; historical backlog will take multiple executions. The collector stops at the first unavailable day. If the provider returns incomplete NASA observations or errors, the batch is rejected and can be retried. Do not change approved sources to force a successful run. Credentials must also work for the systemd user service; run and verify one service execution before relying on unattended operation. Container deployment needs Earth Engine dependency/credentials and a live test separately.

## 3. Model behavior monitoring

After the first 60 complete extension days, compare two nonoverlapping 30-day windows of distinct feature records against the original 2001–2020 reference, matched by calendar month and month weights. The fixed reference features use Oumaima's existing preparation. Monitor six feature KS statistics, score KS, flagged share and its change. Screening triggers if two feature KS statistics or the score KS reaches 0.25 AND flag share changes by at least 10 percentage points, in both windows. These are **proposed monitoring policy thresholds** requiring team approval/calibration, not model or hazard thresholds. A drift signal does not demonstrate degraded accuracy. Natural seasonality, warming or actual extreme weather may explain changes. No independent anomaly labels are available.

## 4. Candidate retraining and review

With persistent drift and at least 90 complete new days, automatically fit a shadow Isolation Forest with the original hyperparameters. Train on 2001–2020 plus new observations before the latest 30 days; keep the original 2024–2025 test period and newest 30 days out of fitting. Compare the champion and candidate on these two holdouts at the original cutoff; no cutoff changes. Use the existing documented extreme-temperature and heavy-rain reference proxies. A screen fails if either holdout's flagged-share change exceeds 2 percentage points, any proxy overlap drops over 5 percentage points, or any proxy has fewer than 10 observations. These conservative proposed review gates are not independent performance validation. A passed screen is **review_required**, not approved. The same input checksum is not retrained again. Candidate hashes, holdout dates, metrics and rejection reasons are reported. The approved model remains v1.0.0 even if candidate passes; automatic promotion is deliberately blocked pending independent evaluation and model-owner approval. Never use untrusted joblib files.

## 5. What to see

Analytics > Scientific operations > Continuous model monitoring displays the selected run's collection status, latest observation date, number of new commune-days, drift metrics and candidate decision. The existing MLflow experiment records the new scalar metrics and worker report. MLflow logging failures do not authorize replacing the model. Candidate artifacts are retained locally and referenced in the report. The approved anomaly publication remains read-only and atomic. The historical weather Analytics source is not switched to the new feed or PostGIS by this patch; new anomaly inference results use the existing approved publication path.

## 6. Limitations and next verification

The code was unit-tested using the local environment's installed numpy/pandas/scipy/scikit-learn, not the project's exact pinned environment. Provider calls, actual 2026 collection, model scoring of the new observations, actual shadow retraining on real data, scheduler, MLflow and dashboard rendering must be checked on the team's Ubuntu checkout. No fabricated observational data are delivered, no operational database changes, no public alerts, and no automatic model replacement. Independent labels, policy calibration and approved promotion/rollback procedure are still required for full lifecycle deployment.


## Live integration verification - December 3, 2026

The controlled scientific worker execution completed
successfully with the following verified results:

- Observation collection: published.
- New commune-day records: 11.
- Total extension records: 3212.
- Latest observation date: 2026-10-19.
- Total anomaly predictions: 11253.
- Flagged anomalies: 571.
- Approved model: Isolation Forest v1.0.0.
- Approved cutoff: -0.563954.
- PostGIS: 11 new records inserted.
- MLflow tracking: successful.
- Monitoring decision: no_persistent_drift.
- Score KS statistics: 0.159 and 0.075.
- Flagged-share shifts: 2.56 and 2.37 percentage points.

Candidate retraining was not triggered because the
combined drift screening criteria were not satisfied.

Automatic model promotion and public alerts remained disabled.

The deployment issue was caused by a systemd override
resetting EnvironmentFile. A later drop-in restored
the private worker configuration.

Live integration is verified. Independent predictive
accuracy, live candidate retraining and unattended
scheduler reliability remain separate validation tasks.
