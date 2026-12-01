import json
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import geoai_provider, geoai_routes
from app.main import app


class MonitoringStabilityTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_ranked_zoom_uses_published_population_and_matching_boundary(self):
        reply = self.client.post("/api/environment/geoai", json={
            "question": "Zoom into the commune with the highest population",
            "commune_code": "MA-01-511-0109",
        }).json()
        self.assertEqual(reply["contract"], geoai_routes.CONTRACT)
        self.assertIn("567,326 people", reply["answer"])
        self.assertEqual(reply["actions"], [{"type": "select_commune", "commune_code": "MA-01-511-0103"}])
        result = self.client.get("/api/environment/map-communes").json()
        self.assertEqual(len(result["features"]), 11)
        feature = next(f for f in result["features"] if f["properties"]["commune_code"] == "MA-01-511-0103")
        self.assertEqual(feature["properties"]["population"], 567326)
        self.assertTrue(feature["geometry"])

    def test_populated_climatology_is_independent_of_postgis(self):
        with patch.dict("os.environ", {}, clear=True):
            response = self.client.get("/api/environment/analytics/climate", params={"communes": "MA-01-511-0109"})
        self.assertEqual(response.status_code, 200)
        rows = response.json()["data"][0]["data"]
        self.assertEqual([row["month"] for row in rows], list(range(1, 13)))
        self.assertGreater(rows[0]["precipitation_mean_monthly_mm"], 0)

    def test_hosted_configuration_keeps_key_server_side_and_rejects_extra_numbers(self):
        with patch.dict("os.environ", {
            "TERRALERT_WEB_LLM_PROVIDER": "openai",
            "TERRALERT_OPENAI_API_KEY": "fixture-key",
            "TERRALERT_OPENAI_MODEL": "test-model",
        }), patch.object(geoai_provider, "urlopen") as transport:
            response = transport.return_value.__enter__.return_value
            response.read.return_value = json.dumps({"choices": [{"message": {"content": "Invented 95% risk."}}]}).encode()
            self.assertIsNone(geoai_provider.explain("What does my weather forecast mean?", "Bni Makada · Clear."))
            request = transport.call_args.args[0]
            self.assertEqual(request.full_url, "https://api.openai.com/v1/chat/completions")
            self.assertEqual(request.get_header("Authorization"), "Bearer fixture-key")
            self.assertNotIn("fixture-key", request.data.decode())
            self.assertNotIn("fixture-key", self.client.get("/api/environment/status").text)

    def test_model_cannot_add_map_action(self):
        with patch.object(geoai_routes, "configuration", return_value=("local",)), patch.object(
            geoai_routes, "complete", return_value='{"intent":"profile","metric":"population","actions":[{"type":"select_commune","commune_code":"unknown"}]}'
        ):
            reply = self.client.post("/api/environment/geoai", json={
                "question": "How crowded is it there?", "commune_code": "MA-01-511-0103",
            }).json()
        self.assertIn("567,326 people", reply["answer"])
        self.assertFalse(reply.get("actions"))


if __name__ == "__main__":
    unittest.main()
