import json
import numpy as np
import pandas as pd

from flood_ml.config import (
    FEATURES, RAIN_FEATURES, TARGET,
    GROUP, KEYS, TRAINING_DIR
)


def audit_dataset(data):

    errors = []
    warnings = []

    required = KEYS + FEATURES + [
        TARGET, "start_date", "rain_cutoff_utc"
    ]

    missing = sorted(set(required) - set(data.columns))

    if missing:
        raise ValueError(f"Missing columns: {missing}")

    if data[KEYS].isna().any().any():
        errors.append("Missing observation identifiers")

    if data.duplicated(KEYS).any():
        errors.append("Duplicate observations")

    if not data[TARGET].isin([0, 1]).all():
        errors.append("Invalid target values")

    if data[GROUP].nunique() < 3:
        errors.append("Fewer than three independent events")

    X = data[FEATURES].apply(
        pd.to_numeric, errors="raise"
    )

    if np.isinf(X.to_numpy()).any():
        errors.append("Infinite predictor values")

    missing_pct = (
        X.isna().mean() * 100
    ).round(4).to_dict()

    for c, pct in missing_pct.items():
        if pct == 100:
            errors.append(f"Entire predictor missing: {c}")
        elif pct > 10:
            warnings.append(
                f"{c}: {pct}% missing"
            )

    rain = X[RAIN_FEATURES]

    if rain.isna().any().any():
        errors.append("Missing rainfall")

    if (rain < 0).any().any():
        errors.append("Negative rainfall")

    if (np.diff(rain.to_numpy(), axis=1) < -1e-6).any():
        errors.append("Invalid rainfall accumulation order")

    for c in [
        "urban_pct", "forest_pct", "vegetation_pct"
    ]:
        if ((X[c] < 0) | (X[c] > 100)).any():
            errors.append(f"Invalid percentage: {c}")

    for c in FEATURES:
        if c.startswith((
            "slope_", "dist_m_", "mfd_",
            "stream_order_", "rainfall_"
        )) or c in ["river_km", "drain_km_km2"]:

            if (X[c] < 0).any():
                errors.append(f"Negative values: {c}")

    slope_cols = [
        c for c in FEATURES if c.startswith("slope_")
    ]

    if (X[slope_cols] > 90).any().any():
        errors.append("Slope exceeds 90 degrees")

    start = pd.to_datetime(
        data["start_date"], utc=True
    ).dt.normalize()

    cutoff = pd.to_datetime(
        data["rain_cutoff_utc"], utc=True
    )

    if start.isna().any() or cutoff.isna().any():
        errors.append("Missing event or cutoff dates")

    if (cutoff > start).any():
        errors.append("Rainfall cutoff after event date")

    warnings.append(
        "Actual flood onset times remain unverified."
    )

    event_stats = data.groupby(GROUP)[TARGET].agg(
        ["count", "sum", "nunique"]
    )

    if (event_stats["nunique"] != 2).any():
        errors.append("Event lacks both target classes")

    event_stats["non_detected"] = (
        event_stats["count"] - event_stats["sum"]
    )

    overlap = data.groupby("grid_id")[GROUP].nunique()
    shared_cells = int((overlap > 1).sum())

    if shared_cells:
        warnings.append(
            f"{shared_cells} geographical cells shared "
            "between events; spatial sensitivity test required."
        )

    coverage = {}

    for c in [
        "mfd_valid_pct",
        "mfd_negative_pct",
        "landcover_valid_pct"
    ]:
        if c in data.columns:

            values = pd.to_numeric(
                data[c], errors="raise"
            )

            if ((values < 0) | (values > 100)).any():
                errors.append(f"Invalid coverage: {c}")

            coverage[c] = {
                "min": float(values.min()),
                "mean": float(values.mean()),
                "max": float(values.max()),
                "missing": int(values.isna().sum())
            }

    warnings.append(
        "Satellite non-detection does not guarantee "
        "absence of flooding."
    )

    warnings.append(
        "Historical label quality and local holdout "
        "exclusion require documented review."
    )

    report = {
        "status": (
            "FAILED" if errors
            else "STRUCTURAL_QA_PASSED_PENDING_REVIEW"
        ),
        "observations": len(data),
        "events": int(data[GROUP].nunique()),
        "shared_geographical_cells": shared_cells,
        "missing_pct": missing_pct,
        "coverage": coverage,
        "event_statistics": event_stats.to_dict("index"),
        "errors": errors,
        "warnings": warnings
    }

    path = TRAINING_DIR / "quality_report.json"

    path.write_text(
        json.dumps(report, indent=4),
        encoding="utf-8"
    )

    print(json.dumps(report, indent=4))

    if errors:
        raise ValueError("Dataset quality checks failed")

    return report


if __name__ == "__main__":

    path = TRAINING_DIR / "flood_dataset_candidate.csv"

    if not path.exists():
        print("STATUS: WAITING_FOR_COMPLETE_DATASET")
    else:
        audit_dataset(pd.read_csv(path))
