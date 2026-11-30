import json

import pandas as pd
import pytest

from flood_ml.config import FEATURES, RAIN_FEATURES
from flood_ml.models import build_models
from flood_ml.predict import validate_inputs
from flood_ml.versioning import sha256, verify_model


def valid_input():

    row = {c: 1.0 for c in FEATURES}

    for i, c in enumerate(RAIN_FEATURES):
        row[c] = float(i + 1)

    return pd.DataFrame([row])


def test_feature_count():
    assert len(FEATURES) == 34
    assert len(set(FEATURES)) == 34


def test_valid_input():

    X = validate_inputs(valid_input())

    assert list(X.columns) == FEATURES
    assert len(X) == 1


def test_missing_feature():

    data = valid_input().drop(
        columns=[FEATURES[0]]
    )

    with pytest.raises(ValueError):
        validate_inputs(data)


def test_negative_rainfall():

    data = valid_input()
    data.loc[0, RAIN_FEATURES[0]] = -1

    with pytest.raises(ValueError):
        validate_inputs(data)


def test_invalid_accumulation():

    data = valid_input()
    data.loc[0, RAIN_FEATURES[-1]] = 0

    with pytest.raises(ValueError):
        validate_inputs(data)


def test_missing_rainfall():

    data = valid_input()
    data.loc[0, RAIN_FEATURES[0]] = float("nan")

    with pytest.raises(ValueError):
        validate_inputs(data)


def test_invalid_landcover():

    data = valid_input()
    data.loc[0, "urban_pct"] = 150

    with pytest.raises(ValueError):
        validate_inputs(data)


def test_model_initialization():

    y = pd.Series([0, 0, 0, 1])

    models = build_models(y)

    assert set(models) == {
        "random_forest", "xgboost"
    }


def test_single_class_rejected():

    with pytest.raises(ValueError):
        build_models(pd.Series([0, 0, 0]))


def create_test_manifest(tmp_path):

    run = tmp_path / "test_version"
    run.mkdir()

    artifact = run / "flood_model.joblib"
    artifact.write_bytes(b"integrity-test-only")

    manifest = {
        "version": "test_version",
        "model": "random_forest",
        "features": FEATURES,
        "dataset_sha256": "test-only",
        "model_sha256": sha256(artifact),
        "threshold": 0.5,
        "status": "EXPERIMENTAL",
        "output_type": "uncalibrated_flood_score"
    }

    path = run / "model_manifest.json"

    path.write_text(
        json.dumps(manifest),
        encoding="utf-8"
    )

    return run, artifact


def test_model_integrity(tmp_path):

    run, artifact = create_test_manifest(tmp_path)

    manifest, path = verify_model(run)

    assert path == artifact
    assert manifest["version"] == "test_version"


def test_corrupted_model_rejected(tmp_path):

    run, artifact = create_test_manifest(tmp_path)

    artifact.write_bytes(b"modified-artifact")

    with pytest.raises(ValueError):
        verify_model(run)


def test_missing_model_rejected(tmp_path):

    run, artifact = create_test_manifest(tmp_path)

    artifact.unlink()

    with pytest.raises(FileNotFoundError):
        verify_model(run)
