import json
import numpy as np
import pandas as pd

from flood_ml.config import (
    RAINFALL_FILE, GIS_DIR, TRAINING_DIR,
    FEATURES, RAIN_FEATURES, GIS_FEATURES,
    TARGET, GROUP, KEYS
)


def prepare_dataset():

    rainfall = pd.read_csv(RAINFALL_FILE)

    files = sorted(GIS_DIR.glob("block_*.csv"))

    if not files:
        raise RuntimeError("No GIS blocks available.")

    gis = pd.concat(
        [pd.read_csv(f) for f in files],
        ignore_index=True
    )

    for name, data in [
        ("Rainfall", rainfall),
        ("GIS", gis)
    ]:
        if data[KEYS].isna().any().any():
            raise ValueError(f"{name}: missing identifiers")

        if data.duplicated(KEYS).any():
            raise ValueError(f"{name}: duplicate identifiers")

    missing_rain = [
        c for c in RAIN_FEATURES + [TARGET]
        if c not in rainfall.columns
    ]

    missing_gis = [
        c for c in GIS_FEATURES
        if c not in gis.columns
    ]

    if missing_rain or missing_gis:
        raise ValueError(
            f"Missing columns: {missing_rain + missing_gis}"
        )

    extra = gis[KEYS].merge(
        rainfall[KEYS],
        on=KEYS,
        how="left",
        indicator=True
    )

    if extra["_merge"].eq("left_only").any():
        raise ValueError("Unexpected GIS identifiers")

    data = rainfall.merge(
        gis,
        on=KEYS,
        how="left",
        validate="one_to_one",
        indicator=True
    )

    completed = int(data["_merge"].eq("both").sum())

    print("Historical observations:", len(rainfall))
    print("GIS blocks available:", len(files))
    print("Matched GIS observations:", completed)
    print("Missing GIS observations:", len(data) - completed)
    print("Progress:", round(100 * completed / len(data), 2), "%")

    if completed != len(data):
        print("\nSTATUS: WAITING_FOR_GIS")
        print("No training dataset exported.")
        return

    data = data.drop(columns="_merge")

    if not data[TARGET].isin([0, 1]).all():
        raise ValueError("Invalid target values")

    for c in FEATURES:
        data[c] = pd.to_numeric(data[c], errors="raise")

    data[FEATURES] = data[FEATURES].replace(
        [np.inf, -np.inf], np.nan
    )

    if data[RAIN_FEATURES].isna().any().any():
        raise ValueError("Missing rainfall predictors")

    if (data[RAIN_FEATURES] < 0).any().any():
        raise ValueError("Negative rainfall values")

    rain = data[RAIN_FEATURES].to_numpy()

    if (np.diff(rain, axis=1) < -1e-6).any():
        raise ValueError("Inconsistent rainfall accumulations")

    report = {
        "status": "ASSEMBLED_PENDING_QA",
        "observations": len(data),
        "events": int(data[GROUP].nunique()),
        "candidate_features": len(FEATURES),
        "detected": int(data[TARGET].sum()),
        "non_detected": int((data[TARGET] == 0).sum()),
        "missing_values": {
            c: int(data[c].isna().sum())
            for c in FEATURES
        }
    }

    data.to_csv(
        TRAINING_DIR / "flood_dataset_candidate.csv",
        index=False
    )

    with open(
        TRAINING_DIR / "dataset_report.json",
        "w", encoding="utf-8"
    ) as f:
        json.dump(report, f, indent=4)

    print(json.dumps(report, indent=4))
    print("\nSTATUS: ASSEMBLED_PENDING_QA")


if __name__ == "__main__":
    prepare_dataset()
