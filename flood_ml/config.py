from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUTS = ROOT / "outputs"

RAINFALL_FILE = OUTPUTS / "historical_rainfall_features.csv"
GIS_DIR = OUTPUTS / "historical_gis"

TRAINING_DIR = OUTPUTS / "training"
MODEL_DIR = OUTPUTS / "models"
EVALUATION_DIR = OUTPUTS / "evaluation"
PREDICTION_DIR = OUTPUTS / "predictions"

TARGET = "flood_detected"
GROUP = "event_id"
KEYS = ["event_id", "grid_id"]

RANDOM_STATE = 42

RAIN_FEATURES = [
    f"rainfall_{h}h_mm"
    for h in [1, 3, 6, 12, 24, 48, 72]
]

GIS_FEATURES = [
    "elevation_mean",
    "elevation_min",
    "elevation_max",
    "elevation_median",
    "elevation_p95",
    "slope_mean",
    "slope_min",
    "slope_max",
    "slope_median",
    "slope_p95",
    "urban_pct",
    "forest_pct",
    "vegetation_pct",
    "river_km",
    "drain_km_km2",
    "dist_m_min",
    "dist_m_mean",
    "dist_m_median",
    "dist_m_p95",
    "dist_m_max",
    "stream_order_max",
    "stream_order_mean",
    "mfd_mean_km2",
    "mfd_median_km2",
    "mfd_max_km2",
    "mfd_p95_km2",
    "mfd_p99_km2",
]

FEATURES = RAIN_FEATURES + GIS_FEATURES

for directory in [
    TRAINING_DIR,
    MODEL_DIR,
    EVALUATION_DIR,
    PREDICTION_DIR,
]:
    directory.mkdir(parents=True, exist_ok=True)
