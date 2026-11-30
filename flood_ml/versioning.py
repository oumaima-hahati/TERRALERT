import hashlib
import json
from pathlib import Path

from flood_ml.config import FEATURES, MODEL_DIR


def sha256(path):
    return hashlib.sha256(
        Path(path).read_bytes()
    ).hexdigest()


def verify_model(run_dir):

    run_dir = Path(run_dir)

    manifest_path = run_dir / "model_manifest.json"
    model_path = run_dir / "flood_model.joblib"

    if not manifest_path.is_file():
        raise FileNotFoundError("Model manifest missing")

    if not model_path.is_file():
        raise FileNotFoundError("Model artifact missing")

    manifest = json.loads(
        manifest_path.read_text(encoding="utf-8")
    )

    required = [
        "version", "model", "features",
        "dataset_sha256", "model_sha256",
        "threshold", "status", "output_type"
    ]

    missing = [
        c for c in required if c not in manifest
    ]

    if missing:
        raise ValueError(f"Missing manifest fields: {missing}")

    if manifest["version"] != run_dir.name:
        raise ValueError("Model version mismatch")

    if manifest["features"] != FEATURES:
        raise ValueError("Feature schema mismatch")

    if sha256(model_path) != manifest["model_sha256"]:
        raise ValueError("Model checksum mismatch")

    if not 0 <= manifest["threshold"] <= 1:
        raise ValueError("Invalid model threshold")

    return manifest, model_path


if __name__ == "__main__":

    versions = sorted(
        p for p in MODEL_DIR.iterdir()
        if p.is_dir()
        and (p / "model_manifest.json").exists()
    )

    if not versions:
        print("STATUS: WAITING_FOR_TRAINED_MODEL")

    else:
        for version in versions:
            manifest, _ = verify_model(version)

            print(
                "PASS:",
                manifest["version"],
                manifest["model"]
            )
