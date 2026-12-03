"""Atomic publication of validated research artifacts."""
import hashlib
import json
import os
import tempfile
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FORECAST_ROOT = Path(os.getenv("TERRALERT_FORECAST_ROOT") or ROOT).resolve()
FORECAST_REPORT = FORECAST_ROOT / "logs/forecast/published.json"
ANOMALY_REPORT = ROOT / "logs/science/anomalies.json"


@lru_cache(maxsize=64)
def _file_digest(path, revision):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def file_digest(path):
    return _file_digest(path, path.stat().st_mtime_ns)


def artifact(root, path):
    path = path.resolve()
    if not path.is_file() or not path.stat().st_size:
        raise ValueError("Missing publication artifact")
    return {"path": str(path.relative_to(root.resolve())), "sha256": file_digest(path)}


def resolve_artifact(root, item):
    path = (root / item["path"]).resolve()
    if not path.is_relative_to(root.resolve()) or file_digest(path) != item["sha256"]:
        raise ValueError("Published output failed its integrity check")
    return path


def publish(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None

    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            dir=path.parent,
            encoding="utf-8",
            delete=False
        ) as handle:
            temporary = Path(handle.name)
            json.dump(content, handle, indent=2, allow_nan=False)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())

        temporary.replace(path)

    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def forecast_file(report_path, key):
    report = json.loads(report_path.read_text(encoding="utf-8"))
    if report["status"] != "SUCCESS" or report["public_alerts_enabled"] is not False:
        raise ValueError("Unapproved forecast publication")
    return resolve_artifact(report_path.parents[2], report["artifacts"][key])
