"""Unit test fixtures only: no simulated data is written to operational stores."""
import unittest
from backend.app.impact_routes import aggregate,evaluate,hcp_code,matched_reference
class HcpTests(unittest.TestCase):
    def test_reference(self):
        rows,_=matched_reference();self.assertEqual(len(rows),11)
        self.assertEqual(sum(p['population'] for p in rows),1429892)
        self.assertEqual(hcp_code('MA-01-511-0501'),'15110501')
    def test_dedup_and_missing(self):
        p=dict(commune_code='A',population=100,households=20,children=15,older=10,establishments=3,vulnerability=12)
        s=[dict(code='A',hazard='heatwave'),dict(code='A',hazard='coldwave')]
        self.assertEqual(aggregate(s,[p])['population'],100)
        self.assertIsNone(aggregate(s+[dict(code='B',hazard='heatwave')],[p])['population'])
        self.assertIsNone(aggregate([], [p])['population'])
        self.assertIsNone(aggregate(s,[p])['damage'])
    def test_events_and_unavailable(self):
        p=dict(commune_code='A',name='A',population=100,households=20,children=15,older=10,establishments=3,vulnerability=12)
        t=dict(data=[dict(above_heat_threshold=True,below_cold_threshold=False)],events=[dict(hazard='heatwave',start_date_utc='2026-01-01',end_date_utc='2026-01-03',duration_days=3,prospective_assessment='CURRENT_DAY')],consecutive_days_required=3)
        x=evaluate([dict(code='A',thermal=t)],None,[p])
        self.assertEqual(x['summary']['heatwave']['population'],100)
        self.assertEqual(x['status']['flood']['state'],'unavailable')
        self.assertEqual(x['status']['coldwave']['state'],'quiet')
        self.assertTrue(x['signals'][0]['current_day'])
        self.assertIsNone(evaluate([dict(code='A',thermal=dict(t,events=[]))],None,[p])['summary']['heatwave']['population'])
    def test_flood_only_conditional(self):
        p=dict(commune_code='A',population=100,households=20,children=15,older=10,establishments=3,vulnerability=12,flood_scenarios=[dict(low=100,central=None,high=200)])
        s=[dict(code='A',hazard='flood')]
        self.assertEqual(aggregate(s,[p],'flood')['damage']['high'],200)
        self.assertIsNone(aggregate(s,[p],'all')['damage'])
if __name__=='__main__': unittest.main()
