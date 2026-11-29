from datetime import datetime, timezone
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import geoai_routes as geoai
from app.main import app

GUEZNAIA = "MA-01-511-0109"
NOW = datetime(2026, 7, 29, 23, 15, tzinfo=timezone.utc)


def forecast():
    return {"freshness": "fresh", "retrieved_at": NOW.isoformat(), "hourly": [], "rainfall": [], "daily": [
        {"date": "2026-07-31", "start": "2026-07-30T23:00:00+00:00", "end": "2026-07-31T23:00:00+00:00",
         "temperature_min_c": 11, "temperature_max_c": 17, "precipitation_mm": 4.5,
         "humidity_pct": 73, "wind_speed_kmh": 20, "weather_code": 63}
    ]}


class GeoAiTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def question(self, text, code=GUEZNAIA, **settings):
        result = self.client.post("/api/environment/geoai", json={"question": text, "commune_code": code, **settings})
        self.assertEqual(result.status_code, 200)
        return result.json()

    def test_tomorrow_bypasses_retrieval_and_uses_morocco_date(self):
        with (patch.object(geoai, "utc_now", return_value=NOW),
              patch.object(geoai, "live_weather", return_value=forecast()),
              patch.object(geoai, "search") as documents):
            reply = self.question("How is the weather tmrw?")
            self.assertIn("Friday 31 Jul", reply["answer"])
            self.assertIn("11 °C to 17 °C", reply["answer"])
            self.assertIn("4.5 mm", reply["answer"])
            self.assertEqual(reply["context"]["start"], "2026-07-31")
            follow = self.question("And humidity?", context=reply["context"])
            self.assertIn("73 %", follow["answer"])
            self.assertNotIn("11 °C", follow["answer"])
            documents.assert_not_called()

    def test_population_comparison_and_commune_follow_up(self):
        reply = self.question("Compare the populatIon of Gueznaia and Souani")
        self.assertIn("88,673", reply["answer"])
        self.assertIn("Souani", reply["answer"])
        follow = self.question("What about Médina?", context=reply["context"])
        self.assertIn("Médina", follow["answer"])
        self.assertIn("Population", follow["answer"])
        self.assertNotIn("Souani", follow["answer"])

    def test_commune_spelling_and_geoai_actions(self):
        self.assertIn("Gueznaia", self.question("Population in Gueznya", code=None)["answer"])
        self.assertIn("Souani", self.question("Population of Souani")["answer"])
        self.assertEqual(self.question("Select Souani")["actions"][0]["type"], "select_commune")
        self.assertEqual(self.question("Show elevation raster")["actions"][0]["layer_id"], "dem")
        self.assertEqual(self.question("Set period 2022-01-01 to 2022-12-31")["actions"][0]["start"], "2022-01-01")

    def test_hazard_availability_is_not_a_prediction(self):
        self.assertEqual(self.question("Will it flood tomorrow?")["status"], "missing")
        with (patch.object(geoai, "research_forecasts", return_value={"wildfire": None, "thermal": None}),
              patch.object(geoai, "utc_now", return_value=NOW)):
            self.assertEqual(self.question("FWI tomorrow")["status"], "missing")
            self.assertEqual(self.question("FWI on 2025-01-04")["status"], "expired")
        with patch.object(geoai, "live_weather", side_effect=HTTPException(503)):
            self.assertEqual(self.question("How is the weather tomorrow?")["status"], "unavailable")

    def test_methodology_only_for_explicit_method_question(self):
        with patch.object(geoai, "search", return_value=[{
            "text": "Published method.", "source": "paper.md", "section": "Method",
        }]) as search:
            self.assertEqual(self.question("How is FWI calculated?")["answer"], "Published method.")
            search.assert_called_once()
        self.assertIn("watersheds", self.question("What GIS layers are available?", code=None)["answer"])

    def test_real_climate_and_hazard_products(self):
        self.assertIn("2001–2025", self.question("Historical January rainfall in Gueznaia")["answer"])
        self.assertIn("490 cold-wave days", self.question("Historical cold-wave duration")["answer"])
        climate = self.client.get("/api/environment/analytics/climate", params={"communes": GUEZNAIA, "period": "seasonal"})
        self.assertEqual([row["season"] for row in climate.json()["data"][0]["data"]], ["DJF", "MAM", "JJA", "SON"])
        indicators = self.client.get("/api/environment/analytics/indicators", params={"communes": GUEZNAIA})
        self.assertEqual(indicators.json()["data"][0]["population"], 88673)


if __name__ == "__main__":
    unittest.main()
