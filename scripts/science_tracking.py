"""Track new worker executions separately from archived MLflow experiment records."""
import os

from backend.app.scientific_archive import MODEL_HASH, WEATHER_HASH


def track(report, root):
    uri = os.getenv("TERRALERT_MLFLOW_TRACKING_URI")
    if not uri:
        return {"status": "disabled"}
    os.environ.setdefault("MLFLOW_HTTP_REQUEST_TIMEOUT", "8")
    os.environ.setdefault("MLFLOW_HTTP_REQUEST_MAX_RETRIES", "1")
    try:
        from mlflow import MlflowClient
        from mlflow.entities import Metric, Param

        client = MlflowClient(tracking_uri=uri)
        name = "TERRALERT_Scientific_Worker"
        experiment = client.get_experiment_by_name(name)
        experiment_id = experiment.experiment_id if experiment else client.create_experiment(name)
        run = client.create_run(experiment_id, run_name=report["run_id"], tags={
            "terralert.execution_id": report["run_id"],
            "terralert.run_type": "operational_research",
            "terralert.status": report["status"],
        })
        run_id = run.info.run_id
        try:
            params = {"approved_model_sha256": MODEL_HASH, "historical_input_sha256": WEATHER_HASH,
                      "public_alerts_enabled": "false", "trigger": report["trigger"]}
            for stage, item in report["stages"].items():
                params[f"stage.{stage}"] = item["status"]
            metrics = {name: report[name] for name in ("archive_records", "inserted_archive_records") if name in report}
            metrics.update(stages_failed=sum(item["status"] == "failed" for item in report["stages"].values()))
            monitor = report.get("model_monitor", {})
            if monitor:
                params.update({"model_monitor_status": monitor["status"], "observation_data_through": monitor["data_through"],
                               "candidate_promotion": "disabled"})
                metrics["new_observations"] = monitor.get("new_observations", 0)
                for index, window in enumerate(monitor.get("windows", [])):
                    prefix = f"drift.window{index + 1}."
                    metrics.update({prefix + "score_ks": window["score_ks"],
                                    prefix + "flagged_share": window["current"]["flagged_share"],
                                    prefix + "reference_flagged_share": window["reference"]["flagged_share"],
                                    prefix + "flagged_share_shift": window["flagged_share_shift"]})
                    metrics.update({prefix + name + ".ks": value for name, value in window["feature_ks"].items()})
                if monitor.get("candidate"):
                    params["candidate_status"] = monitor["candidate"]["status"]
                    params["candidate_sha256"] = monitor["candidate"]["model_sha256"]
            daily = report.get("daily_postgis")
            if daily:
                params.update({
                    "daily_postgis_data_through": daily["data_through"],
                    "daily_postgis_feed_sha256": daily["feed_sha256"]
                })
                metrics.update({
                    "daily_postgis_records": daily["records"],
                    "daily_postgis_inserted": daily["inserted"]
                })
            client.log_batch(run_id, params=[Param(key, str(value)) for key, value in params.items()],
                             metrics=[Metric(key, float(value), run.info.start_time, 0) for key, value in metrics.items()])
            client.log_dict(run_id, report, "worker-report.json")
            export = root / "docs/MLFLOW_EXPERIMENT_EXPORT.json"
            if export.is_file():
                client.log_artifact(run_id, str(export), artifact_path="reference")
            client.set_terminated(run_id, "FINISHED" if report["status"] == "SUCCESS" else "FAILED")
        except Exception:
            client.set_terminated(run_id, "FAILED")
            raise
        return {"status": "tracked", "run_id": run_id}
    except Exception as error:
        return {"status": "failed", "error_type": type(error).__name__}
