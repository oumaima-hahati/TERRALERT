import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from app.analytics_routes import latest_model_monitoring_run


def test_latest_model_report_survives_frequent_forecast_updates():
    with TemporaryDirectory() as directory:
        root = Path(directory)
        logs = root / "logs/science"
        logs.mkdir(parents=True)
        daily = {"run_id": "daily", "public_alerts_enabled": False,
                 "stages": {"continuous_model_monitor": {"status": "no_persistent_drift"}},
                 "model_monitor": {"status": "no_persistent_drift"}}
        (logs / "run_20261203T070000.json").write_text(json.dumps(daily))
        for i in range(30):
            (logs / f"run_20261203T20{i:02d}00.json").write_text(json.dumps({
                "run_id": "forecast", "public_alerts_enabled": False,
                "stages": {"satellite_detections": {"status": "published"}}}))
        with patch("app.analytics_routes.ROOT", root):
            assert latest_model_monitoring_run()["run_id"] == "daily"
            (logs / "run_20261204T070000.json").write_text(json.dumps({
                "run_id": "failed", "public_alerts_enabled": False,
                "stages": {"continuous_model_monitor": {"status": "failed"}}}))
            latest = latest_model_monitoring_run()
            assert latest["run_id"] == "failed"
            assert latest["model_monitor"] is None
