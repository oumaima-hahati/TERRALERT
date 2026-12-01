"""Published daily weather and Isolation Forest research results."""
import csv
import hashlib
import io
from bisect import bisect_left, bisect_right
from collections import defaultdict
from datetime import date, timedelta
from functools import lru_cache
from math import isfinite
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WEATHER_PATH = ROOT / "data/weather/processed/daily_weather_nasa_chirps_2001_2025.csv"
ANOMALIES_PATH = ROOT / "weather_anomaly/.local/weather_anomalies_2024_2025.csv"
WEATHER_HASH = "30e26772b3a0668f8fd87356575892399b232517a379a73dfad3b71fa4ab0a70"
ANOMALIES_HASH = "11362a96ff03288b41ecbb829517519f705f75e4b6928659a4afd0bdd23e613f"
MODEL_HASH = "680c04989b0ea6b5c30a48a7812805736731c9f11d8bc0a0d68eee4d2ef8445b"
WEATHER_START, WEATHER_END = date(2001, 1, 1), date(2025, 12, 31)
ANOMALY_START, ANOMALY_END = date(2024, 1, 1), WEATHER_END
SOURCE, SOURCE_VERSION = "NASA POWER + CHIRPS", "CHIRPS v3 · 2001–2025"
WEATHER_FIELDS = {
    "temperature_mean_c": "temperature_mean_c", "temperature_min_c": "temperature_min_c",
    "temperature_max_c": "temperature_max_c", "humidity_pct": "humidity_mean_pct",
    "wind_speed_kmh": "wind_mean_kmh", "rainfall_mm": "precipitation_mm",
}


def verified_csv(path, expected):
    contents = path.read_bytes()
    if hashlib.sha256(contents).hexdigest() != expected:
        raise ValueError(f"Integrity check failed for {path.name}. Materialize the verified release first.")
    return csv.DictReader(io.StringIO(contents.decode("utf-8-sig")))


def number(value):
    result = float(value)
    if not isfinite(result):
        raise ValueError("Non-finite scientific measurement")
    return result


def official_codes():
    from .environment_routes import communes
    return {row["name"]: code for code, row in communes().items()}


def complete_archive(groups, codes, start, end):
    days = (end - start).days + 1
    if set(groups) != set(codes.values()):
        raise ValueError("Unexpected commune coverage")
    for rows in groups.values():
        rows.sort(key=lambda row: row["observation_date"])
        if len(rows) != days or any(row["observation_date"] != start + timedelta(days=index)
                                    for index, row in enumerate(rows)):
            raise ValueError("Missing or duplicate commune-day observations")
    return groups


@lru_cache(maxsize=2)
def _weather(path, revision):
    codes = official_codes()
    groups = defaultdict(list)
    for raw in verified_csv(path, WEATHER_HASH):
        code = codes[raw["commune"]]
        values = {key: number(raw[field]) for key, field in WEATHER_FIELDS.items()}
        if (raw["weather_source"] != "NASA_POWER" or raw["rainfall_source"] != "CHIRPS_v3_DAILY_SAT"
            or raw["time_standard"] != "UTC" or any(raw[field] != "24" for field in ("temp_hours", "humidity_hours", "wind_hours"))
            or not values["temperature_min_c"] <= values["temperature_mean_c"] <= values["temperature_max_c"]
            or not 0 <= values["humidity_pct"] <= 100 or min(values["rainfall_mm"], values["wind_speed_kmh"]) < 0):
            raise ValueError("Invalid daily weather observation")
        groups[code].append({
            "commune_code": code, "observation_date": date.fromisoformat(raw["date"]),
            "source": SOURCE, "source_version": SOURCE_VERSION, **values,
        })
    return complete_archive(groups, codes, WEATHER_START, WEATHER_END)


def weather_archive(path=WEATHER_PATH):
    return _weather(path, path.stat().st_mtime_ns)


def records_between(rows, start, end):
    key = lambda row: row["observation_date"]
    return rows[bisect_left(rows, start, key=key):bisect_right(rows, end, key=key)]


@lru_cache(maxsize=2)
def _anomalies(path, digest, version, revision):
    from weather_anomaly.versioning import verify_manifest

    manifest = verify_manifest(path.with_name("model_manifest.json"))
    if manifest["model_version"] != version or manifest["model_sha256"] != MODEL_HASH:
        raise ValueError("Unapproved Isolation Forest model")
    threshold = number(manifest["anomaly_threshold"])
    codes = official_codes()
    groups = defaultdict(list)
    for raw in verified_csv(path, digest):
        score = number(raw["anomaly_score"])
        flagged = raw["is_anomaly"].lower()
        if (raw["result_type"] != "STATISTICAL_ANOMALY_RESEARCH" or flagged not in {"true", "false"}
            or (score <= threshold) != (flagged == "true")):
            raise ValueError("Invalid Isolation Forest result")
        measurements = {field: number(raw[field]) for field in
                        ("temperature_min_c", "temperature_max_c", "humidity_mean_pct", "wind_mean_ms",
                         "precipitation_mm", "rainfall_3d_mm")}
        if (measurements["temperature_min_c"] > measurements["temperature_max_c"]
            or not 0 <= measurements["humidity_mean_pct"] <= 100
            or min(measurements["wind_mean_ms"], measurements["precipitation_mm"], measurements["rainfall_3d_mm"]) < 0):
            raise ValueError("Invalid weather values associated with anomaly score")
        groups[codes[raw["commune"]]].append({
            "observation_date": date.fromisoformat(raw["date"]), "score": score, "flagged": flagged == "true",
            **measurements,
        })
    seen = {(code, row["observation_date"]) for code, rows in groups.items() for row in rows}
    if set(groups) != set(codes.values()) or len(seen) != sum(map(len, groups.values())):
        raise ValueError("Unexpected anomaly coverage")
    if path == ANOMALIES_PATH and (len(seen) != 8041 or
        any(not ANOMALY_START <= day <= ANOMALY_END for _, day in seen)):
        raise ValueError("Unexpected published anomaly period")
    for rows in groups.values():
        rows.sort(key=lambda row: row["observation_date"])
    return manifest, groups


def anomaly_archive(path=ANOMALIES_PATH, digest=ANOMALIES_HASH, version="1.0.0"):
    revision = tuple(path.with_name(name).stat().st_mtime_ns for name in
                     (path.name, "model_manifest.json", "model_metadata.json", "isolation_forest.joblib"))
    return _anomalies(Path(path), digest, version, revision)
