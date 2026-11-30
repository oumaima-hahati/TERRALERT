"""Checks shared retrieval against the maintained scientific corpus."""
import unittest

from ai_assistant.retrieval import is_scientific_question, search


class ScientificRetrievalTest(unittest.TestCase):
    def test_matches_method_to_subject_in_english_and_french(self):
        for question, path, evidence in (
            ("Comment détecte-t-on les vagues de froid ?", "docs/WEATHER_EXTREMES_QA.md", "10th percentile"),
            ("How is Isolation Forest trained?", "weather_anomaly/README.md", "2001–2020"),
            ("How are rainfall totals computed?", "docs/SCIENTIFIC_INTEGRATION.md", "whole UTC hour"),
            ("Explain NASA FIRMS confidence", "docs/SCIENTIFIC_INTEGRATION.md", "Low, Nominal, or High"),
        ):
            with self.subTest(question=question):
                self.assertTrue(is_scientific_question(question))
                hit, = search(question, top_k=1)
                self.assertEqual(hit["source"], path)
                self.assertIn(evidence, hit["text"])
                self.assertGreater(hit["line"], 0)

    def test_method_heading_does_not_rescue_unrelated_evidence(self):
        self.assertEqual(search("Explain how climate photosynthesis works"), [])

    def test_scientific_routing_excludes_weather_data_requests(self):
        self.assertFalse(is_scientific_question("How is the weather tomorrow?"))
        self.assertFalse(is_scientific_question("Explain rainfall in Gueznaia in 2025"))
