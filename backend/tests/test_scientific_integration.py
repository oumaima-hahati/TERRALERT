"""Regression checks over the published research release."""
import unittest

from fastapi.testclient import TestClient

from app.main import app
from app.scientific_archive import MODEL_HASH, WEATHER_HASH
from app.scientific_publication import ROOT, file_digest

GUEZNAIA = "MA-01-511-0109"


class ScientificIntegrationTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def question(self, question, **options):
        response = self.client.post("/api/environment/geoai", json={
            "question": question, "commune_code": GUEZNAIA, **options,
        })
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_verified_daily_archive_reaches_analytics_and_geoai(self):
        self.assertEqual(file_digest(ROOT / "data/weather/processed/daily_weather_nasa_chirps_2001_2025.csv"), WEATHER_HASH)
        result = self.client.get("/api/environment/analytics/observations", params={
            "communes": GUEZNAIA, "start": "2024-02-01", "end": "2024-02-29", "source": "NASA POWER + CHIRPS",
        })
        self.assertEqual(result.status_code, 200, result.text)
        days = result.json()["data"][0]["data"]
        self.assertEqual(len(days), 29)
        self.assertAlmostEqual(days[8]["rainfall_mm"], 89.297661, places=5)
        response = self.question("How much rainfall was recorded in Gueznaia in February 2024?")
        self.assertIn("across 29 of 29 days", response["answer"])
        self.assertIn("CHIRPS", response["answer"])

    def test_anomaly_clarification_chart_and_scope(self):
        self.assertEqual(file_digest(ROOT / "weather_anomaly/.local/isolation_forest.joblib"), MODEL_HASH)
        result = self.client.get("/api/environment/analytics/anomalies", params={
            "communes": GUEZNAIA, "start": "2024-01-01", "end": "2025-12-31",
        }).json()
        self.assertEqual(result["model_version"], "1.0.0")
        self.assertEqual(len(result["data"][0]["data"]), 731)
        self.assertEqual(sum(row["flagged"] for row in result["data"][0]["data"]), 41)
        reply = self.question("Interpret this chart", chart={
            "product": "anomalies", "measure": "score", "commune_codes": [GUEZNAIA],
            "start": "2024-01-01", "end": "2025-12-31",
        })
        self.assertIn("41 of 731", reply["answer"])
        self.assertIn("statistical departures", reply["answer"])

    def test_risk_context_and_allowlisted_layer_actions(self):
        first = self.question("Which commune is most at risk?")
        self.assertEqual(first["status"], "needs_hazard")
        second = self.question("Wildfire", context=first["context"])
        self.assertEqual(second["status"], "needs_period")
        self.assertEqual(second["context"]["risk_hazard"], "wildfire")
        reply = self.question("Show historical rainfall layer for 2024")
        self.assertEqual(reply["actions"], [
            {"type": "show_layer", "layer_id": "historic-rainfall"},
            {"type": "set_period", "start": "2024-01-01", "end": "2024-12-31"},
        ])
        self.assertEqual(self.question("Hide historical rainfall layer")["actions"],
                         [{"type": "hide_layer", "layer_id": "historic-rainfall"}])


if __name__ == "__main__":
    unittest.main()
