"""GeoAI uses the shared evidence and the published numeric tools."""
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


class GeoAiRetrievalTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def ask(self, question):
        return self.client.post("/api/environment/geoai", json={"question": question}).json()

    def test_methodology_cites_the_actual_passage_without_replacing_the_provider(self):
        with patch("app.geoai_routes.explain", return_value=None) as provider:
            result = self.ask("Comment détecte-t-on les vagues de froid ?")
        self.assertEqual(result["status"], "ok")
        self.assertIn("10th percentile", result["answer"])
        citation, = result["references"]
        self.assertEqual(citation["file"], "docs/WEATHER_EXTREMES_QA.md")
        self.assertGreater(citation["starting_line"], 0)
        self.assertEqual(provider.call_args.args[1], result["answer"])
        self.assertFalse(result.get("actions"))

    def test_requested_thermal_context_uses_the_published_geo_packages(self):
        exposure = self.ask("Historical heatwave exposure for Aquouass Briech during 2001–2025")
        self.assertEqual(exposure["status"], "ok")
        self.assertIn("potential person-days", exposure["answer"])
        self.assertIn("fixed 2024 population", exposure["answer"])
        elevation = self.ask("Historical cold-wave elevation and DEM coverage for Aquouass Briech")
        self.assertEqual(elevation["status"], "ok")
        self.assertIn("cold-wave days", elevation["answer"])
        self.assertIn("Mean terrain elevation", elevation["answer"])
        self.assertIn("raster coverage", elevation["answer"])
        subset = self.ask("Historical heatwave exposure for Aquouass Briech in 2025")
        self.assertEqual(subset["status"], "missing")
        self.assertIn("2001–2025 as a whole", subset["answer"])

    def test_historical_rainfall_stays_on_the_numeric_tool(self):
        result = self.ask("Explain rainfall in Hjar Ennhal in 2025")
        self.assertEqual(result["status"], "ok")
        self.assertIn("885.47 mm", result["answer"])
        self.assertFalse(result.get("references"))
