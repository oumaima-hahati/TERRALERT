"""TERRALERT experimental weighted flood assessment."""

import numpy as np
import pandas as pd

VERSION = "hybrid-candidate-0.3"

GIS_WEIGHTS = {
    "mfd_p95_km2": 0.30,
    "elevation_mean": 0.25,
    "slope_mean": 0.15,
    "dist_m_mean": 0.15,
    "urban_pct": 0.15,
}

INVERSE = {
    "elevation_mean",
    "slope_mean",
    "dist_m_mean",
}

RAIN_FEATURES = [
    f"rainfall_{h}h_mm"
    for h in [1, 3, 6, 12, 24, 48, 72]
]


def gis_susceptibility(data, reference):
    result = pd.Series(0.0, index=data.index)
    valid = pd.Series(True, index=data.index)

    for col, weight in GIS_WEIGHTS.items():

        ref = pd.to_numeric(
            reference[col], errors="coerce"
        ).replace([np.inf, -np.inf], np.nan)

        low = ref.min()
        high = ref.max()

        if not np.isfinite(low) or not np.isfinite(high):
            raise ValueError(f"Invalid reference: {col}")

        if high <= low:
            raise ValueError(f"Constant criterion: {col}")

        values = pd.to_numeric(
            data[col], errors="coerce"
        )

        valid &= np.isfinite(values)

        normalized = (
            (values - low) / (high - low)
        ).clip(0, 1)

        if col in INVERSE:
            normalized = 1 - normalized

        result += weight * normalized

    if "mfd_valid_pct" in data:
        coverage = pd.to_numeric(
            data["mfd_valid_pct"], errors="coerce"
        )
        valid &= coverage.ge(80)

    if "input_status" in data:
        valid &= data["input_status"].eq("AVAILABLE")

    return result.where(valid)


def rainfall_indicator(data):

    rain = data[RAIN_FEATURES].apply(
        pd.to_numeric, errors="coerce"
    )

    valid = (
        np.isfinite(rain).all(axis=1)
        & rain.ge(0).all(axis=1)
        & rain.diff(axis=1).iloc[:, 1:].ge(-1e-6).all(axis=1)
    )

    # Provisional screening references already
    # used by the existing flood pipeline.
    ratios = pd.DataFrame({
        "1h": rain["rainfall_1h_mm"] / 37.2,
        "3h": rain["rainfall_3h_mm"] / 51.3,
        "12h": rain["rainfall_12h_mm"] / 30.0,
    })

    severity = ratios.max(axis=1)

    return (severity / (1 + severity)).where(valid)


def weighted_assessment(data, reference,
                        rainfall_weight=0.60):

    if not 0 <= rainfall_weight <= 1:
        raise ValueError("Invalid rainfall weight")

    result = data.copy()

    susceptibility = gis_susceptibility(
        data, reference
    )

    rain = rainfall_indicator(data)

    weighted = (
        rainfall_weight * rain
        + (1 - rainfall_weight) * susceptibility
    )

    # Meteorological activation.
    # This candidate index is not a flood probability.
    hazard = weighted * rain

    antecedent_only = (
        rain.eq(0)
        & data["rainfall_72h_mm"].gt(0)
    )

    hazard = hazard.mask(antecedent_only)

    result["gis_susceptibility"] = susceptibility
    result["rainfall_indicator"] = rain
    result["weighted_index"] = weighted
    result["experimental_hazard_index"] = hazard

    result["hybrid_version"] = VERSION
    result["rainfall_weight"] = rainfall_weight

    result["hybrid_status"] = np.select(
        [
            antecedent_only & susceptibility.notna(),
            hazard.isna(),
            rain.eq(0),
        ],
        [
            "ANTECEDENT_RAINFALL_REVIEW",
            "UNAVAILABLE",
            "NO_RAINFALL_TRIGGER",
        ],
        default="EXPERIMENTAL_REVIEW_REQUIRED"
    )

    result["public_alert_enabled"] = False

    return result
