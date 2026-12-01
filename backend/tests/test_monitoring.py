"""Read-only monitoring checks with provider fixtures and real published GIS/CSV files."""
import io
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import environment_routes as environment
from app.firms_provider import parse_firms_csv
from app.main import app
from app.weather_products import hourly_records

COMMUNE = "MA-01-511-0109"
NOW = datetime(2026, 11, 29, 17, 35, tzinfo=timezone.utc)


def open_meteo_fixture():
    start = NOW.replace(hour=0, minute=0)
    return {"utc_offset_seconds": 0, "hourly": {
        "time": [(start + timedelta(hours=hour)).replace(tzinfo=None).isoformat() for hour in range(96)],
        "temperature_2m": [17.5] * 96, "relative_humidity_2m": [71] * 96,
        "precipitation": [0.25] * 96, "wind_speed_10m": [14] * 96,
    }}


class MonitoringTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_climatology_and_boundary_scope(self):
        locations = self.client.get("/api/environment/communes").json()["data"]
        self.assertEqual(len(locations), 11)
        boundaries = environment.monitoring_boundaries()
        self.assertEqual({entry["code"] for entry in locations}, {code for code, _ in boundaries})
        for code, entry in environment.communes().items():
            with self.subTest(commune=code):
                self.assertEqual(environment.commune_at(float(entry["longitude"]), float(entry["latitude"]), boundaries), code)
                result = self.client.get("/api/environment/climatology", params={"commune_code": code})
                self.assertEqual(result.status_code, 200)
                self.assertEqual([row["month"] for row in result.json()["data"]], list(range(1, 13)))

    def test_weather_uses_team_horizons_and_bounded_stale_fallback(self):
        cache = environment.FeedCache(refresh_for=20, keep_for=180)
        url = "/api/environment/weather"
        with (patch.object(environment, "weather_cache", cache),
              patch.object(environment, "utc_now", return_value=NOW) as clock,
              patch.object(environment, "scheduled_weather", return_value=None),
              patch.object(environment, "urlopen") as fetch):
            fetch.return_value.__enter__.return_value = io.StringIO(json.dumps(open_meteo_fixture()))
            first = self.client.get(url, params={"commune_code": COMMUNE})
            self.assertEqual(first.status_code, 200)
            data = first.json()
            self.assertEqual(data["freshness"], "fresh")
            self.assertEqual(data["hourly"][0]["forecast_time_utc"], "2026-11-29T17:00:00+00:00")
            self.assertEqual([(row["horizon_hours"], row["rainfall_total_mm"]) for row in data["rainfall"]],
                             [(24, 6.0), (72, 18.0)])
            self.assertEqual(data["rainfall"][0]["window_start_utc"], "2026-11-29T18:00:00+00:00")
            self.assertEqual(data["rainfall"][1]["window_end_utc"], "2026-12-02T18:00:00+00:00")
            self.assertEqual(self.client.get(url, params={"commune_code": "outside"}).status_code, 404)
            self.client.get(url, params={"commune_code": COMMUNE})
            self.assertEqual(fetch.call_count, 1)
            clock.return_value = NOW + timedelta(minutes=21)
            fetch.side_effect = OSError("Upstream unavailable")
            stale = self.client.get(url, params={"commune_code": COMMUNE}).json()
            self.assertEqual(stale["freshness"], "stale")
            self.assertEqual(stale["retrieved_at"], data["retrieved_at"])
            clock.return_value = NOW + timedelta(minutes=181)
            self.assertEqual(self.client.get(url, params={"commune_code": COMMUNE}).status_code, 503)

    def test_incomplete_hourly_provider_records_are_rejected(self):
        data = open_meteo_fixture()
        data["hourly"]["time"][2] = data["hourly"]["time"][1]
        with self.assertRaises(ValueError):
            hourly_records(data, "Gueznaia", NOW)

    def test_firms_filters_by_official_polygon_and_time_and_distinguishes_empty(self):
        sample = (
            "latitude,longitude,acq_date,acq_time,satellite,confidence,frp\n"
            "35.648984,-5.966899,2026-11-29,1234,N20,n,4.2\n"
            "35.648984,-5.966899,2026-11-29,1234,N20,n,4.2\n"
            "35.45,-6.24,2026-11-29,1234,N20,h,9\n"
            "35.648984,-5.966899,2026-11-10,1234,N20,n,4.2\n"
        )
        with (patch.dict(os.environ, {"FIRMS_MAP_KEY": "fixture-only"}),
              patch.object(environment, "fires_cache", environment.FeedCache(15, 90)),
              patch.object(environment, "utc_now", return_value=NOW) as clock,
              patch.object(environment, "fetch_firms_csv", return_value=(sample, parse_firms_csv(sample))) as fetch):
            response = self.client.get("/api/environment/fires")
            self.assertEqual(response.status_code, 200)
            detections = response.json()["features"]
            self.assertEqual(len(detections), 1)
            self.assertEqual(detections[0]["properties"]["commune_code"], COMMUNE)
            self.assertEqual(detections[0]["properties"]["confidence_label"], "Nominal")
            clock.return_value = NOW + timedelta(minutes=16)
            fetch.return_value = ("", [])
            result = self.client.get("/api/environment/fires")
            self.assertEqual(result.json()["features"], [])
            self.assertEqual(result.json()["freshness"], "fresh")
            os.environ["FIRMS_MAP_KEY"] = ""
            self.assertEqual(self.client.get("/api/environment/fires").status_code, 503)

    def test_geoai_uses_real_scientific_product_and_context(self):
        response = self.client.post("/api/environment/geoai", json={
            "question": "What is this layer?", "layers": ["coldwave"], "commune_code": COMMUNE,
        })
        self.assertEqual(response.json()["answer"], "Gueznaia · 2001–2025 · 490 cold-wave days.")
        with (patch.object(environment, "weather_cache", environment.FeedCache(20, 180)),
              patch.object(environment, "scheduled_weather", return_value=None),
              patch.object(environment, "urlopen", side_effect=OSError("Offline"))):
            no_data = self.client.post("/api/environment/geoai", json={"question": "weather", "commune_code": COMMUNE})
        self.assertEqual(no_data.json()["status"], "unavailable")


if __name__ == "__main__":
    unittest.main()
