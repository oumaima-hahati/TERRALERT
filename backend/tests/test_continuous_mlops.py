"""Synthetic unit fixtures only: nothing here is an operational observation."""
import unittest
import hashlib
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

from scripts.collect_daily_observations import nasa_daily, merge_rows, PARAMETERS, retry_provider
from weather_anomaly.continuous_monitor import assess_window, comparison_gate, metrics, train_shadow


class CollectionTests(unittest.TestCase):
    def setUp(self):
        self.day=date(2026,1,1)
        self.payload={'header':{'time_standard':'UTC'},'parameters':{k:{'units':v} for k,v in PARAMETERS.items()},
                      'properties':{'parameter':{k:{f'20260101{h:02}':v for h in range(24)}
                                                 for k,v in zip(PARAMETERS,[15.,60.,2.,0.])}}}

    def test_complete_utc(self):
        row=nasa_daily(self.payload,self.day,self.day,'Test')[0]
        self.assertEqual(row['temp_hours'],24)
        self.assertEqual(row['wind_mean_kmh'],7.2)
        self.assertEqual(row['temperature_max_c'],15.)
        self.assertEqual(row['time_standard'],'UTC')

    def test_missing_hour_rejected(self):
        del self.payload['properties']['parameter']['T2M']['2026010100']
        with self.assertRaises(ValueError): nasa_daily(self.payload,self.day,self.day,'Test')

    def test_non_utc_rejected(self):
        self.payload['header']['time_standard']='LST'
        with self.assertRaises(ValueError): nasa_daily(self.payload,self.day,self.day,'Test')

    def test_sentinel_rejected(self):
        self.payload['properties']['parameter']['RH2M']['2026010100']=-999
        with self.assertRaises(ValueError): nasa_daily(self.payload,self.day,self.day,'Test')

    def test_source_join_requires_complete_unique_keys(self):
        rows=nasa_daily(self.payload,self.day,self.day,'Test')
        locations=[{'commune':'Test'}]
        self.assertEqual(merge_rows(rows,{('Test','2026-01-01'):2.},locations,self.day,self.day)[0]['precipitation_mm'],2.)
        for inputs,rain in [(rows+rows,{('Test','2026-01-01'):2.}),(rows,{})]:
            with self.assertRaises(ValueError): merge_rows(inputs,rain,locations,self.day,self.day)


class ProviderRetryTests(unittest.TestCase):
    @patch('scripts.collect_daily_observations.time.sleep')
    def test_timeout_recovers(self, sleep):
        operation = Mock(side_effect=[TimeoutError(), URLError(TimeoutError()), 'ok'])
        self.assertEqual(retry_provider(operation), 'ok')
        self.assertEqual(operation.call_count, 3)
        self.assertEqual([c.args[0] for c in sleep.call_args_list], [5, 10])

    @patch('scripts.collect_daily_observations.time.sleep')
    def test_retry_limit(self, sleep):
        operation = Mock(side_effect=TimeoutError())
        with self.assertRaises(TimeoutError):
            retry_provider(operation)
        self.assertEqual(operation.call_count, 3)

    @patch('scripts.collect_daily_observations.time.sleep')
    def test_validation_and_permissions_not_retried(self, sleep):
        for error in (ValueError('bad data'), HTTPError('https://example.invalid', 403, 'Forbidden', {}, None)):
            operation = Mock(side_effect=error)
            with self.assertRaises(type(error)):
                retry_provider(operation)
            self.assertEqual(operation.call_count, 1)
        sleep.assert_not_called()


class MonitorTests(unittest.TestCase):
    def setUp(self):
        rng=np.random.default_rng(42)
        self.features=['a','b']
        self.ref=pd.DataFrame(rng.normal(size=(500,2)),columns=self.features)
        self.ref['month']=1
        self.ref['date']=pd.Timestamp('2020-01-01')
        self.model=IsolationForest(random_state=42).fit(self.ref[self.features].to_numpy())
        self.cutoff=float(np.quantile(self.model.score_samples(self.ref[self.features].to_numpy()),.05))

    def test_similar_window_does_not_trigger(self):
        window=self.ref.sample(n=100,random_state=43).copy()
        window['date']=pd.Timestamp('2026-01-01')
        result=assess_window(window,self.ref,self.model,self.features,self.cutoff)
        self.assertFalse(result['drift_detected'])

    def test_shift_detected(self):
        window=self.ref.sample(n=100,random_state=43).copy()
        window[self.features]+=10
        window['date']=pd.Timestamp('2026-01-01')
        result=assess_window(window,self.ref,self.model,self.features,self.cutoff)
        self.assertTrue(result['drift_detected'])
        self.assertGreater(result['score_ks'],.25)

    def test_missing_reference_season_fails(self):
        window=self.ref.iloc[:30].copy(); window['month']=2
        with self.assertRaises(ValueError): assess_window(window,self.ref,self.model,self.features,self.cutoff)

    def test_proxy_gate_never_promotes(self):
        base={'flagged_share':.05,**{k:{'reference_count':20,'overlap':.5} for k in ('heat','cold','rain')}}
        result=comparison_gate({'holdout':base},{'holdout':base})
        self.assertEqual(result['status'],'review_required'); self.assertFalse(result['automatic_promotion'])
        bad={**base,'flagged_share':.20}
        self.assertEqual(comparison_gate({'holdout':base},{'holdout':bad})['status'],'screen_failed')

    def test_missing_proxy_evidence_blocks_candidate(self):
        base={'flagged_share':.05,**{k:{'reference_count':0,'overlap':None} for k in ('heat','cold','rain')}}
        self.assertEqual(comparison_gate({'holdout':base},{'holdout':base})['status'],'screen_failed')

    def test_shadow_fit_preserves_champion_and_temporal_holdout(self):
        # Small artificial data solely to exercise the actual training/serialization code.
        dates = list(pd.date_range('2001-01-01', '2001-03-31')) + list(pd.date_range('2024-01-01', '2024-03-31')) + list(pd.date_range('2026-01-01', '2026-03-31'))
        rng = np.random.default_rng(8)
        frame = pd.DataFrame({'date': dates, 'commune': 'Fixture', 'a': rng.normal(size=len(dates)), 'b': rng.normal(size=len(dates)),
                              'temperature_max_c': rng.normal(20, 5, len(dates)), 'temperature_min_c': rng.normal(8, 3, len(dates)),
                              'precipitation_mm': rng.uniform(0, 20, len(dates))})
        frame['month'] = frame.date.dt.month
        reference = frame[frame.date.dt.year == 2001]
        champion = IsolationForest(random_state=42).fit(reference[self.features].to_numpy())
        before = champion.score_samples(reference[self.features].to_numpy()).copy()
        with TemporaryDirectory() as directory:
            result = train_shadow(frame, frame, frame, champion, self.features, -0.56, pd.Timestamp('2026-03-31'), Path(directory))
            self.assertEqual(result['new_training_through'], '2026-03-01')
            self.assertEqual(result['holdout_start'], '2026-03-02')
            self.assertEqual(result['training_records'], 150)
            self.assertFalse(result['automatic_promotion'])
            self.assertEqual(result['model_sha256'], hashlib.sha256((Path(directory) / 'candidate.joblib').read_bytes()).hexdigest())
        np.testing.assert_array_equal(before, champion.score_samples(reference[self.features].to_numpy()))

if __name__=='__main__': unittest.main()
