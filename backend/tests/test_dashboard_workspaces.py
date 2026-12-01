import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


class DashboardWorkspaceTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_region_keeps_all_communes_when_publications_are_missing(self):
        with patch("app.environment_routes.scheduled_weather_rows", return_value=[]), patch(
            "app.environment_routes.local_research_forecasts", return_value={"wildfire": None, "thermal": None},
        ):
            response = self.client.get("/api/environment/regional-outlook")
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(len({row["code"] for row in result["data"]}), 11)
        self.assertTrue(all(row["weather"] is None for row in result["data"]))
        self.assertEqual(result["flood"]["status"], "pending_validation")

    def test_regional_anomaly_counts_match_the_approved_release(self):
        data = self.client.get("/api/environment/analytics/anomaly-frequency", params={
            "start": "2024-01-01", "end": "2025-12-31",
        }).json()
        self.assertEqual(len(data["communes"]), 11)
        self.assertEqual(sum(row["scored"] for row in data["communes"]), 8041)
        self.assertEqual(sum(row["flagged"] for row in data["months"].values()), 337)
        self.assertEqual(sum(row["flagged"] for row in data["years"].values()), 337)
        explanation = self.client.post("/api/environment/geoai", json={"question": "Explain this chart", "chart": {
            "product": "anomalies", "measure": "months", "scope": "regional", "commune_codes": [],
            "start": "2024-01-01", "end": "2025-12-31",
        }}).json()
        self.assertIn("337 flagged", explanation["answer"])
        self.assertIn("8,041 scored commune-days", explanation["answer"])

    def test_operations_keeps_training_and_published_predictions_separate(self):
        with patch.dict(os.environ, {"TERRALERT_SCIENCE_SCHEDULE_AT": "07:00",
                                     "TERRALERT_MLFLOW_OPERATOR_URL": "http://127.0.0.1:5500/"}):
            response = self.client.get("/api/environment/science/operations")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual([row["records"] for row in data["training"]], [60877, 9034, 5999])
        self.assertEqual(data["predictions"]["predictions"], 8041)
        self.assertEqual(data["model_integrity"], "verified")
        self.assertFalse(data["public_alerts_enabled"])
        self.assertIsNotNone(data["next_scheduled_at"])
        self.assertEqual(data["operator_url"], "http://127.0.0.1:5500/")

    def test_geoai_validates_workspace_and_comparative_chart_actions(self):
        route = "/api/environment/geoai"
        workspace = self.client.post(route, json={"question": "Open scientific operations"}).json()
        self.assertEqual(workspace["actions"], [{"type": "open_workspace", "workspace": "operations"}])
        chart = self.client.post(route, json={
            "question": "Show the annual rainfall chart comparing Hjar Ennhal and Gueznaia in 2025",
        }).json()
        first, period = chart["actions"]
        self.assertEqual((first["product"], first["measure"], first["period"]), ("observations", "rainfall_mm", "annual"))
        self.assertEqual(first["commune_code"], "MA-01-511-0519")
        self.assertEqual(first["compare_communes"], ["MA-01-511-0109"])
        self.assertEqual((period["start"], period["end"]), ("2025-01-01", "2025-12-31"))
        with patch("app.geoai_routes.explain") as provider_explanation:
            explained = self.client.post(route, json={"question": "Explain this chart", "chart": chart["context"]["chart"]}).json()
        provider_explanation.assert_not_called()
        self.assertIn("885.47 mm", explained["answer"])
        self.assertIn("844.28 mm", explained["answer"])
