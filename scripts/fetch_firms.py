import os
import sys
from pathlib import Path
from datetime import datetime, timezone

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app.firms_provider import fetch_firms_csv

MAP_KEY = os.environ.get("FIRMS_MAP_KEY")
if not MAP_KEY:
    raise SystemExit("FIRMS_MAP_KEY is missing.")

print("Connecting to NASA FIRMS...")
try:
    content, rows = fetch_firms_csv(MAP_KEY, timeout=60)
except (OSError, ValueError):
    raise SystemExit("FIRMS request failed. Check provider access and the configured MAP_KEY.") from None

output_dir = Path("data/wildfires/nrt")
output_dir.mkdir(parents=True, exist_ok=True)
timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
output_file = output_dir / f"firms_noaa20_{timestamp}.csv"
output_file.write_text(content, encoding="utf-8")

print(f"Success! Retrieved {len(rows)} fire detections.")
print(f"Saved to: {output_file}")
print("Note: These are thermal detections, not confirmed wildfires.")
