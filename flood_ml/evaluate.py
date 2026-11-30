import numpy as np
import pandas as pd

from sklearn.model_selection import LeaveOneGroupOut
from sklearn.metrics import (
    accuracy_score,
    balanced_accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    roc_auc_score,
    average_precision_score,
    confusion_matrix
)

from flood_ml.config import (
    FEATURES, TARGET, GROUP,
    KEYS, EVALUATION_DIR
)

from flood_ml.models import build_models


def evaluate_models(data):

    X = data[FEATURES]
    y = data[TARGET].astype(int)
    groups = data[GROUP]

    splitter = LeaveOneGroupOut()

    results = []
    predictions = []

    for fold, (train_idx, test_idx) in enumerate(
        splitter.split(X, y, groups), start=1
    ):

        X_train = X.iloc[train_idx]
        X_test = X.iloc[test_idx]

        y_train = y.iloc[train_idx]
        y_test = y.iloc[test_idx]

        event = groups.iloc[test_idx].iloc[0]

        if y_test.nunique() != 2:
            raise ValueError(
                f"Test event {event} lacks both classes"
            )

        assert event not in set(groups.iloc[train_idx])

        print(f"\nFold {fold}: testing on {event}")

        for name, model in build_models(y_train).items():

            model.fit(X_train, y_train)

            scores = model.predict_proba(X_test)[:, 1]
            pred = (scores >= 0.5).astype(int)

            tn, fp, fn, tp = confusion_matrix(
                y_test, pred, labels=[0, 1]
            ).ravel()

            row = {
                "model": name,
                "fold": fold,
                "test_event": event,
                "train_size": len(train_idx),
                "test_size": len(test_idx),
                "accuracy": accuracy_score(y_test, pred),
                "balanced_accuracy": balanced_accuracy_score(
                    y_test, pred
                ),
                "precision": precision_score(
                    y_test, pred, zero_division=0
                ),
                "recall": recall_score(
                    y_test, pred, zero_division=0
                ),
                "f1": f1_score(
                    y_test, pred, zero_division=0
                ),
                "roc_auc": roc_auc_score(y_test, scores),
                "average_precision": average_precision_score(
                    y_test, scores
                ),
                "positive_prevalence": float(y_test.mean()),
                "tn": int(tn),
                "fp": int(fp),
                "fn": int(fn),
                "tp": int(tp)
            }

            results.append(row)

            output = data.iloc[test_idx][KEYS].copy()
            output["model"] = name
            output["observed"] = y_test.to_numpy()
            output["flood_score"] = scores
            output["predicted"] = pred

            predictions.append(output)

            print(
                name,
                "F1:", round(row["f1"], 4),
                "Recall:", round(row["recall"], 4),
                "AP:", round(row["average_precision"], 4)
            )

    results = pd.DataFrame(results)

    metrics = [
        "accuracy", "balanced_accuracy",
        "precision", "recall", "f1",
        "roc_auc", "average_precision"
    ]

    summary = results.groupby("model")[metrics].agg(
        ["mean", "std"]
    )

    results.to_csv(
        EVALUATION_DIR / "event_based_metrics.csv",
        index=False
    )

    summary.to_csv(
        EVALUATION_DIR / "model_comparison.csv"
    )

    pd.concat(predictions, ignore_index=True).to_csv(
        EVALUATION_DIR / "out_of_fold_predictions.csv",
        index=False
    )

    print("\nMODEL COMPARISON")
    print(summary.to_string())

    return results, summary
