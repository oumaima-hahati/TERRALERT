import csv
import hashlib
import io
from datetime import date, timedelta
import unittest
from scripts.sync_daily_observations import prepare

CODES = {f"commune{i}": f"code{i}" for i in range(11)}
TODAY = date(2026, 2, 1)

def fixture(days=1):
    return [dict(commune=c, date=(date(2026,1,1)+timedelta(days=d)).isoformat(), temperature_mean_c=12,
                 temperature_min_c=9, temperature_max_c=15, humidity_mean_pct=75, wind_mean_ms=2,
                 wind_mean_kmh=7.2, precipitation_mm=1.5, weather_source="NASA_POWER",
                 rainfall_source="CHIRPS_v3_DAILY_SAT", time_standard="UTC", temp_hours=24,
                 humidity_hours=24, wind_hours=24) for d in range(days) for c in CODES]

def load(rows, wrong=False):
    output = io.StringIO(); writer = csv.DictWriter(output, fieldnames=list(rows[0])); writer.writeheader(); writer.writerows(rows)
    content = output.getvalue().encode()
    return prepare(content, "bad" if wrong else hashlib.sha256(content).hexdigest(), CODES, TODAY)

class DailySyncTests(unittest.TestCase):
    def test_complete(self):
        rows, end = load(fixture(2)); self.assertEqual(len(rows), 22); self.assertEqual(end, date(2026,1,2))
    def test_stable_row_hash(self):
        a, _ = load(fixture()); b, _ = load(fixture(2)); self.assertEqual(a[0]['metadata']['row_sha256'], b[0]['metadata']['row_sha256']); self.assertNotEqual(a[0]['metadata']['sha256'], b[0]['metadata']['sha256'])
    def test_changed_row_hash(self):
        raw = fixture(); a, _ = load(raw); raw[0]['precipitation_mm'] = 3; b, _ = load(raw); self.assertNotEqual(a[0]['metadata']['row_sha256'], b[0]['metadata']['row_sha256'])
    def test_incomplete(self):
        with self.assertRaises(ValueError): load(fixture()[:-1])
    def test_duplicate(self):
        raw = fixture(); raw.append(raw[0]);
        with self.assertRaises(ValueError): load(raw)
    def test_checksum(self):
        with self.assertRaises(ValueError): load(fixture(), wrong=True)
    def test_invalid_units(self):
        raw = fixture(); raw[0]['wind_mean_kmh'] = 2
        with self.assertRaises(ValueError): load(raw)
    def test_invalid_coverage(self):
        raw = fixture(); raw[0]['temp_hours'] = 23
        with self.assertRaises(ValueError): load(raw)
