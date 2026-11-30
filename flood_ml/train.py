import argparse
import hashlib
import json
from datetime import datetime, timezone

import joblib
import mlflow
import pandas as pd

from flood_ml.config import (
    FEATURES, TARGET, GROUP,
    TRAINING_DIR, MODEL_DIR, EVALUATION_DIR
)

from flood_ml.quality import audit_dataset
from flood_ml.evaluate import evaluate_models
from flood_ml.models import build_models


def train(approved=False):

    path = TRAINING_DIR / "flood_dataset_candidate.csv"

    if not path.exists():
        print("STATUS: WAITING_FOR_COMPLETE_DATASET")
        return

    data = pd.read_csv(path)

    report = audit_dataset(data)

    if not approved:
        print("STATUS: SCIENTIFIC_REVIEW_REQUIRED")
        print("Training has not started.")
        return

    fingerprint = hashlib.sha256(
        path.read_bytes()
    ).hexdigest()

    tracking = MODEL_DIR / "mlflow.db"

    mlflow.set_tracking_uri(
        "sqlite:///" + tracking.as_posix()
    )

    mlflow.set_experiment("TERRALERT_Flood")

    with mlflow.start_run(
        run_name="historical_event_comparison"
    ):

        mlflow.log_params({
            "observations": len(data),
            "events": data[GROUP].nunique(),
            "features": len(FEATURES),
            "dataset_sha256": fingerprint,
            "validation": "leave_one_event_out",
            "threshold": 0.5
        })

        results, summary = evaluate_models(data)

        ranking = results.groupby("model")[
            "average_precision"
        ].mean().sort_values(ascending=False)

        print("\nMODEL RANKING")
        print(ranking)

        for name, group in results.groupby("model"):

            for metric in [
                "average_precision",
                "roc_auc",
                "f1",
                "recall",
                "precision",
                "balanced_accuracy"
            ]:

                mlflow.log_metric(
                    f"{name}_{metric}_mean",
                    float(group[metric].mean())
                )

        mlflow.log_artifacts(str(EVALUATION_DIR))

        winner = ranking.index[0]

        X = data[FEATURES]
        y = data[TARGET].astype(int)

        model = build_models(y)[winner]
        model.fit(X, y)

        version = datetime.now(timezone.utc).strftime(
            "%Y%m%dT%H%M%S%fZ"
        )

        run_dir = MODEL_DIR / version
        run_dir.mkdir(exist_ok=False)

        model_path = run_dir / "flood_model.joblib"

        joblib.dump(model, model_path)

        manifest = {
            "version": version,
            "model": winner,
            "features": FEATURES,
            "dataset_sha256": fingerprint,
            "model_sha256": hashlib.sha256(
                model_path.read_bytes()
            ).hexdigest(),
            "observations": len(data),
            "events": sorted(data[GROUP].unique()),
            "threshold": 0.5,
            "selection_metric": "mean_average_precision",
            "selection_score": float(ranking.iloc[0]),
            "status": "EXPERIMENTAL",
            "output_type": "uncalibrated_flood_score",
            "validation": "leave_one_event_out"
        }

        manifest_path = run_dir / "model_manifest.json"

        manifest_path.write_text(
            json.dumps(manifest, indent=4),
            encoding="utf-8"
        )

        mlflow.log_param("selected_model", winner)
        mlflow.log_param("model_version", version)

        mlflow.log_artifact(str(model_path))
        mlflow.log_artifact(str(manifest_path))

        print("\nSelected model:", winner)
        print("Version:", version)
        print("Saved to:", run_dir)
        print("STATUS: EXPERIMENTAL_MODEL_TRAINED")


if __name__ == "__main__":

    parser = argparse.ArgumentParser()

    parser.add_argument(
        "--approved",
        action="store_true",
        help="Confirm completed scientific dataset review"
    )

    args = parser.parse_args()

    train(approved=args.approved)
