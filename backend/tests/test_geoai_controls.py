"""GeoAI clarifications preserve validated scientific and spatial context."""
import unittest

from fastapi.testclient import TestClient

from app.main import app


class GeoAiControlsTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def ask(self, question, **options):
        response = self.client.post("/api/environment/geoai", json={
            "question": question, "commune_code": "MA-01-511-0109", **options,
        })
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_map_clarification_and_followup(self):
        result = self.ask("zoom into a commune")
        self.assertEqual(result["status"], "needs_commune")
        followup = self.ask("Bni Makada", context=result["context"])
        self.assertEqual(followup["actions"], [{"type": "select_commune", "commune_code": "MA-01-511-0103"}])

    def test_hydrology_metrics_are_not_interchangeable(self):
        first = self.ask("give me the commune with most rivers")
        self.assertEqual(first["status"], "needs_metric")
        self.assertIn("number of mapped reaches", first["answer"])
        result = self.ask("total river length", context=first["context"])
        self.assertIn("Hjar Ennhal", result["answer"])
        self.assertIn("67.43 km", result["answer"])
        contrast = self.ask("compare drainage density across communes")
        self.assertIn("Aquouass Briech: 0.84 km/km²", contrast["answer"])

    def test_verified_anomalies_open_analytics(self):
        result = self.ask("Show unusual weather observations during 2025", context={
            "intent": "hydrology", "metric": "river_length",
            "commune_codes": ["MA-01-511-0519", "MA-01-511-0103"],
        })
        self.assertIn("17 of 365", result["answer"])
        self.assertEqual(result["actions"], [
            {"type": "show_chart", "product": "anomalies", "measure": "score", "commune_code": "MA-01-511-0109"},
            {"type": "set_period", "start": "2025-01-01", "end": "2025-12-31", "view": "analytics"},
        ])
