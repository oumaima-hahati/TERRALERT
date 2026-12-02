import numpy as np
import pandas as pd
import pytest

from flood_ml.hybrid import (
    GIS_WEIGHTS,
    RAIN_FEATURES,
    weighted_assessment,
)


@pytest.fixture
def static():
    return pd.read_csv(
        "outputs/flood_delivery/local_static_EXPERIMENTAL.csv"
    )


def calculate(static, rainfall, weight=0.60):
    data = static.copy()

    for col, value in zip(RAIN_FEATURES, rainfall):
        data[col] = value

    return weighted_assessment(data, static, weight)


def test_weights_sum_to_one():
    assert np.isclose(sum(GIS_WEIGHTS.values()), 1)


def test_dry_conditions(static):
    result = calculate(static, [0] * 7)

    valid = result.experimental_hazard_index.dropna()

    assert len(valid) == len(static)
    assert static.mfd_valid_pct.ge(80).all()
    assert valid.eq(0).all()


def test_low_mfd_coverage(static):
    static = static.copy()
    static.loc[static.index[0], "mfd_valid_pct"] = 62.5
    result = calculate(static, [0] * 7)

    low = result[result.mfd_valid_pct < 80]

    assert len(low) == 1
    assert low.experimental_hazard_index.isna().all()
    assert low.hybrid_status.eq("UNAVAILABLE").all()


def test_increasing_rainfall(static):
    heavy = calculate(
        static, [15,30,45,60,80,100,120]
    )

    extreme = calculate(
        static, [30,60,90,120,160,200,250]
    )

    valid = heavy.experimental_hazard_index.notna()

    assert (
        extreme.loc[valid, "experimental_hazard_index"]
        > heavy.loc[valid, "experimental_hazard_index"]
    ).all()


def test_missing_rainfall(static):
    result = calculate(
        static, [np.nan,2,3,5,8,10,12]
    )

    assert result.experimental_hazard_index.isna().all()


def test_negative_rainfall(static):
    result = calculate(
        static, [-1,2,3,5,8,10,12]
    )

    assert result.experimental_hazard_index.isna().all()


def test_invalid_accumulation(static):
    result = calculate(
        static, [5,2,3,5,8,10,12]
    )

    assert result.experimental_hazard_index.isna().all()


def test_antecedent_rainfall(static):
    result = calculate(
        static, [0,0,0,0,5,10,20]
    )

    valid = result.mfd_valid_pct.ge(80)

    assert result.loc[
        valid, "experimental_hazard_index"
    ].isna().all()

    assert result.loc[
        valid, "hybrid_status"
    ].eq("ANTECEDENT_RAINFALL_REVIEW").all()


def test_index_bounds(static):
    result = calculate(
        static, [30,60,90,120,160,200,250]
    )

    values = result.experimental_hazard_index.dropna()

    assert values.between(0, 1).all()


def test_public_alerts_disabled(static):
    result = calculate(
        static, [30,60,90,120,160,200,250]
    )

    assert not result.public_alert_enabled.any()


def test_invalid_weight(static):
    with pytest.raises(ValueError):
        calculate(static, [0] * 7, weight=1.5)
