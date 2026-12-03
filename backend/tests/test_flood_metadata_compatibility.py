"""Keep scheduled workers and database ingestion compatible with cached flood metadata."""
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from backend.app import flood_forecast_routes as routes


class FloodMetadataCompatibilityTest(unittest.TestCase):
    def test_worker_and_api_metadata_use_same_publication(self):
        now = datetime.now(timezone.utc)
        folder = Path(now.strftime("%Y%m%dT%H%M%S%fZ"))
        times = [(now + timedelta(hours=1)).isoformat()]
        index = ({}, times, "test-model", {"grid": 1368, "commune": 792})
        with patch.object(routes, "publication", return_value=index) as publication:
            worker = routes.metadata(folder)
            api = routes.metadata(folder, index)
        publication.assert_called_once_with(folder)
        self.assertEqual(worker, api)
        self.assertEqual(worker["freshness"], "fresh")
        self.assertEqual(worker["grid_predictions"], 1368)
        self.assertEqual(worker["commune_predictions"], 792)
        self.assertIs(worker["public_alerts_enabled"], False)
