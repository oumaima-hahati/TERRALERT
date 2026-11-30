"""Focused, dependency-free regression tests for deterministic GeoAI routing."""
import unittest
from datetime import date
from types import SimpleNamespace

from app.geoai_context import comparison_view, drainage_action, methodology_answer, language


class ContextRegressionTests(unittest.TestCase):
    def setUp(self):
        self.locations = {'hjar': {}, 'guez': {}, 'medina': {}}
        self.context = SimpleNamespace(pending=None, intent='weather', metric='precipitation',
                                       commune_codes=['hjar', 'guez'], start=date(2025, 1, 1), end=date(2025, 12, 31))

    def chart(self, question='Show this comparison in Analytics.'):
        return comparison_view(question, self.context, self.locations, date(2026, 11, 30))

    def test_preserve_comparison(self):
        chart = self.chart()
        self.assertEqual(chart['commune_codes'], ['hjar', 'guez'])
        self.assertEqual(chart['measure'], 'rainfall_mm')
        self.assertEqual(chart['start'], date(2025, 1, 1))
        self.assertEqual(chart['end'], date(2025, 12, 31))
        self.assertEqual(chart['period'], 'annual')

    def test_paraphrases(self):
        for question in ['Plot that comparison', 'Display our comparison as a chart', 'Montre cette comparaison dans Analytics']:
            with self.subTest(question=question):
                self.assertEqual(self.chart(question), self.chart())

    def test_invalid_context(self):
        self.assertEqual(comparison_view('Show this comparison in Analytics', None, self.locations, date.today()), {})
        self.context.commune_codes = ['hjar', 'unknown']
        self.assertEqual(self.chart(), {})
        self.context.commune_codes = ['hjar', 'hjar']
        self.assertEqual(self.chart(), {})
        self.context.commune_codes = ['hjar', 'guez']
        self.context.end = date(2027, 1, 1)
        self.assertEqual(self.chart(), {})

    def test_unrelated_query(self):
        self.assertIsNone(self.chart('Compare it with Gueznaia.'))

    def test_drainage_alias(self):
        for question in ['activate drainage', 'enable drainage layer', 'Show MERIT rivers', 'Afficher le réseau hydrographique']:
            self.assertEqual(drainage_action(question), 'show_layer')
        self.assertEqual(drainage_action('hide drainage'), 'hide_layer')
        self.assertIsNone(drainage_action('activate drainage density'))
        self.assertIsNone(drainage_action('Which commune has the greatest drainage density?'))

    def test_french_fwi(self):
        evidence = {'source': 'docs/WILDFIRE_FWI_FINAL_VALIDATION.md', 'text': '''## 2. Data and methodology
- Temperature, humidity and wind: NASA POWER hourly data.
- Precipitation: CHIRPS v3 daily satellite precipitation.
- Historical fire detections: NASA FIRMS.
- FWI calculated with continuous moisture-code states and an initial warm-up period.
- Fire detections compared with commune-level FWI.
- Additional comparisons made against seasonal and local reference conditions.
The rainfall timing and meteorological sampling are approximations and require further independent validation.'''}
        result = methodology_answer('Comment calcule-t-on le FWI ?', evidence)
        self.assertIn('Le FWI', result)
        self.assertIn('validation indépendante', result)
        self.assertIn('CHIRPS v3', result)
        self.assertNotIn('##', result)
        self.assertEqual(language('Comment calcule-t-on le FWI ?'), 'fr')
        self.assertEqual(language('activate drainage'), 'en')

    def test_thermal_methodology(self):
        evidence = {'source': 'docs/WEATHER_EXTREMES_QA.md', 'text': '''## Methodology
Heatwaves: monthly 90th percentile of daily maximum temperature, exceeded for at least 3 consecutive days.
Cold waves: monthly 10th percentile of daily minimum temperature, below threshold for at least 3 consecutive days.
These definitions are research baselines, not official Moroccan warning thresholds.'''}
        result = methodology_answer('How are heatwaves detected?', evidence)
        self.assertIn('90th percentile', result)
        self.assertIn('3 consecutive days', result)
        self.assertIn('not official', result)
        self.assertNotIn('##', result)
        self.assertIn('10e percentile', methodology_answer('Comment détecte-t-on les vagues de froid ?', evidence))

    def test_unknown_evidence_is_not_invented(self):
        result = methodology_answer('Comment calcule-t-on le FWI ?', {'source': 'docs/WILDFIRE_FWI_FINAL_VALIDATION.md', 'text': '# Heading\nFWI is documented.'})
        self.assertIn('texte original', result)
        self.assertIn('FWI is documented.', result)
        self.assertNotIn('NASA POWER', result)
        self.assertNotIn('# Heading', result)
