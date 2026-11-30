# TERRALERT - Flood Machine Learning Module

## Objective

Experimental flood hazard assessment using historical
satellite flood observations, IMERG rainfall and GIS
susceptibility indicators.

## Data

- 3444 historical candidate observations.
- Three independent historical flood events.
- Seven rainfall accumulation windows.
- 27 candidate GIS predictors.
- No simulated training observations.
- Recent satellite samples retained separately.
- Local PAST_FLOODS.csv reserved exclusively for
  final qualitative visual validation.

## Models

- Random Forest
- XGBoost

## Evaluation

Leave-one-event-out cross-validation.

Metrics:
- Average precision
- ROC-AUC
- F1-score
- Precision
- Recall
- Balanced accuracy

## MLOps

- MLflow experiment tracking
- Dataset SHA-256 fingerprint
- Model versioning
- Model integrity verification
- Feature schema validation
- Automated software tests

## Execution

From the flood_pipeline directory:

1. python -m flood_ml.prepare_dataset
2. python -m flood_ml.quality
3. Complete scientific dataset review.
4. python -m flood_ml.train --approved
5. python -m flood_ml.versioning
6. python -m pytest flood_ml/tests -v

Prediction:

python -m flood_ml.predict --input INPUT.csv --model-dir MODEL_DIRECTORY

## Current status

Software foundation prepared.
12 initial automated tests passed.
Historical GIS extraction in progress.
Actual model training has not started.

## Limitations

- Limited number of independent historical events.
- Potential geographical overlap between events.
- Satellite non-detection is not confirmed flood absence.
- Actual flood onset times require verification.
- Model scores are not calibrated probabilities.
- Operational rainfall and spatial compatibility
  require verification before deployment.
- Not yet suitable for operational public warnings.
