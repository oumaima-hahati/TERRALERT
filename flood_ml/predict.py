import argparse
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from flood_ml.config import (
    FEATURES, RAIN_FEATURES, PREDICTION_DIR
)

from flood_ml.versioning import verify_model


def validate_inputs(data):

    missing = [
        c for c in FEATURES
        if c not in data.columns
    ]

    if missing:
        raise ValueError(f"Missing predictors: {missing}")

    if data.empty:
        raise ValueError("Empty prediction dataset")

    X = data[FEATURES].apply(
        pd.to_numeric, errors="raise"
    )

    if np.isinf(X.to_numpy()).any():
        raise ValueError("Infinite predictor values")

    rain = X[RAIN_FEATURES]

    if rain.isna().any().any():
        raise ValueError("Missing rainfall predictors")

    if (rain < 0).any().any():
        raise ValueError("Negative rainfall")

    if (np.diff(rain.to_numpy(), axis=1) < -1e-6).any():
        raise ValueError("Invalid rainfall accumulation order")

    for c in [
        "urban_pct", "forest_pct", "vegetation_pct"
    ]:
        if ((X[c] < 0) | (X[c] > 100)).any():
            raise ValueError(f"Invalid percentage: {c}")

    for c in FEATURES:
        if c.startswith((
            "slope_", "dist_m_", "mfd_",
            "stream_order_"
        )) or c in ["river_km", "drain_km_km2"]:

            if (X[c] < 0).any():
                raise ValueError(f"Negative predictor: {c}")

    gis_cols = [
        c for c in FEATURES
        if c not in RAIN_FEATURES
    ]

    if X[gis_cols].isna().all(axis=1).any():
        raise ValueError("Observation has no GIS predictors")

    return X


def predict(input_path, model_dir):

    manifest, model_path = verify_model(model_dir)

    data = pd.read_csv(input_path)

    X = validate_inputs(data)

    model = joblib.load(model_path)

    scores = model.predict_proba(X)[:, 1]

    if not np.isfinite(scores).all():
        raise ValueError("Invalid prediction scores")

    if ((scores < 0) | (scores > 1)).any():
        raise ValueError("Scores outside expected range")

    output = data.copy()

    output["flood_score"] = scores

    output["flood_detected_prediction"] = (
        scores >= manifest["threshold"]
    ).astype(int)

    output["model_version"] = manifest["version"]

    output["prediction_status"] = "EXPERIMENTAL"

    output["missing_predictors"] = X.isna().sum(axis=1)

    output["prediction_generated_utc"] = (
        datetime.now(timezone.utc).isoformat()
    )

    stamp = datetime.now(timezone.utc).strftime(
        "%Y%m%dT%H%M%S%fZ"
    )

    path = PREDICTION_DIR / f"flood_predictions_{stamp}.csv"

    output.to_csv(path, index=False)

    print("Predictions:", len(output))
    print("Model:", manifest["model"])
    print("Version:", manifest["version"])
    print("Output:", path)
    print("STATUS: EXPERIMENTAL_PREDICTIONS_GENERATED")

    return output


if __name__ == "__main__":

    parser = argparse.ArgumentParser()

    parser.add_argument("--input", required=True)
    parser.add_argument("--model-dir", required=True)

    args = parser.parse_args()

    predict(
        Path(args.input),
        Path(args.model_dir)
    )
