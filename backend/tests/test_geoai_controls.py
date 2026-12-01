"""GeoAI clarifications preserve validated scientific and spatial context."""
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.geoai_provider import explain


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


    def test_pending_zoom_survives_a_population_ranking(self):
        first = self.ask("Zoom into a commune.", selected_commune_code="MA-01-511-0107")
        ranked = self.ask("The one with the highest population.", context=first["context"],
                          selected_commune_code="MA-01-511-0107")
        self.assertIn("567,326 people", ranked["answer"])
        self.assertEqual(ranked["actions"], [{"type": "select_commune", "commune_code": "MA-01-511-0103"}])

    def test_winner_is_referenced_in_compound_actions(self):
        ranked = self.ask("Which commune has the greatest total river length?")
        self.assertEqual(ranked["context"]["referenced_communes"], ["MA-01-511-0519"])
        compound = self.ask("Zoom into it and activate the drainage layer.", context=ranked["context"],
                            selected_commune_code="MA-01-511-0107")
        self.assertEqual(compound["actions"], [
            {"type": "select_commune", "commune_code": "MA-01-511-0519"},
            {"type": "show_layer", "layer_id": "rivers"},
        ])

    def test_compound_clarification_preserves_both_actions(self):
        first = self.ask("Zoom into a commune and show the drainage layer.")
        self.assertEqual(first["status"], "needs_commune")
        self.assertNotIn("actions", first)
        response = self.ask("Bni Makada", context=first["context"])
        self.assertEqual([a["type"] for a in response["actions"]], ["select_commune", "show_layer"])

    def test_reference_after_reset_requires_clarification(self):
        result = self.ask("Zoom into it and activate the drainage layer.", selected_commune_code="MA-01-511-0107")
        self.assertEqual(result["status"], "needs_commune")
        self.assertNotIn("actions", result)

    def test_previous_commune_is_distinct_from_current_subject(self):
        first = self.ask("Zoom into Bni Makada")
        second = self.ask("Zoom into Gueznaia", context=first["context"])
        back = self.ask("Zoom into the previous one", context=second["context"], selected_commune_code="MA-01-511-0107")
        self.assertEqual(back["actions"], [{"type": "select_commune", "commune_code": "MA-01-511-0103"}])

    def test_chart_and_period_remain_available_after_layer_change(self):
        first = self.ask("Show unusual weather observations during 2025")
        layer = self.ask("Activate the drainage layer", context=first["context"])
        explained = self.ask("Explain that chart", context=layer["context"])
        self.assertIn("17 of 365", explained["answer"])
        same = self.ask("Show historical rainfall chart for the same period", context=layer["context"])
        self.assertEqual(same["actions"][-1]["start"], "2025-01-01")
        self.assertEqual(same["actions"][-1]["end"], "2025-12-31")
        reopened = self.ask("Show that chart for Bni Makada", context=layer["context"])
        self.assertEqual(reopened["actions"], [
            {"type": "show_chart", "product": "anomalies", "measure": "score", "commune_code": "MA-01-511-0103"},
            {"type": "set_period", "start": "2025-01-01", "end": "2025-12-31", "view": "analytics"},
        ])

    def test_chart_clarification_preserves_the_batch(self):
        first = self.ask("Show a historical rainfall chart during 2025 and enable the drainage layer", commune_code=None)
        self.assertEqual(first["status"], "needs_commune")
        confirmed = self.ask("Gueznaia", context=first["context"], commune_code=None)
        self.assertEqual(confirmed["actions"], [
            {"type": "show_chart", "product": "observations", "measure": "rainfall_mm", "commune_code": "MA-01-511-0109"},
            {"type": "set_period", "start": "2025-01-01", "end": "2025-12-31", "view": "analytics"},
            {"type": "show_layer", "layer_id": "rivers"},
        ])

    def test_unknown_action_does_not_apply_other_steps(self):
        result = self.ask("Zoom into Bni Makada and activate the imaginary layer")
        self.assertEqual(result["status"], "needs_action")
        self.assertNotIn("actions", result)

    def test_indicator_memory_survives_navigation(self):
        ranked = self.ask("Which commune has the highest population?")
        move = self.ask("Zoom into it", context=ranked["context"])
        result = self.ask("Show that indicator", context=move["context"])
        self.assertEqual(result["actions"], [{"type": "show_layer", "layer_id": "population"}])

    def test_data_clarification_remembers_the_requested_indicator(self):
        first = self.ask("What is its population?")
        self.assertEqual(first["status"], "needs_commune")
        result = self.ask("Bni Makada", context=first["context"])
        self.assertIn("567,326 people", result["answer"])
        self.assertNotIn("Population density", result["answer"])

    def test_rainfall_comparison_keeps_referent_metric_and_year(self):
        selected = "MA-01-511-0107"
        first = self.ask("How much rainfall did Hjar Ennhal receive in 2025?", commune_code=selected)
        self.assertEqual(first["status"], "ok")
        result = self.ask("Compare it with Gueznaia", context=first["context"], commune_code=selected)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["context"]["metric"], "precipitation")
        self.assertEqual(result["context"]["start"], "2025-01-01")
        self.assertEqual(result["context"]["end"], "2025-12-31")
        self.assertEqual(result["context"]["commune_codes"], ["MA-01-511-0519", "MA-01-511-0109"])
        self.assertIn("Hjar Ennhal", result["answer"])
        self.assertIn("Gueznaia", result["answer"])
        self.assertEqual(result["answer"].count(" mm"), 2)

    def test_comparison_without_a_prior_referent_asks_for_clarification(self):
        result = self.ask("Compare it with Gueznaia", commune_code="MA-01-511-0107")
        self.assertEqual(result["status"], "needs_commune")
        self.assertNotIn("Population", result["answer"])

    def test_optional_explanation_must_quote_verified_evidence(self):
        evidence = "FWI uses weather inputs. Satellite detections are a separate product."
        with patch("app.geoai_provider.complete", return_value="FWI uses weather inputs and satellite detections."):
            self.assertIsNone(explain("How is FWI calculated?", evidence))
        with patch("app.geoai_provider.complete", return_value="FWI uses weather inputs."):
            self.assertEqual(explain("How is FWI calculated?", evidence), "FWI uses weather inputs.")
