from unittest.mock import patch
from backend.app import geoai_routes as r
from backend.app import impact_routes as h


def test_cold_wave_reads_forecast_not_issued_alerts():
    locations={'a':{'name':'Aquouass Briech'}}
    forecast={'thermal':{'data':[{'below_cold_threshold':True}], 'consecutive_days_required':3,'events':[{'hazard':'coldwave','start_date_utc':'2026-12-09','end_date_utc':'2026-12-11','duration_days':3,'prospective_assessment':'UPCOMING_FULLY_FUTURE'}]},'wildfire':None}
    with patch.object(r,'communes',return_value=locations),patch.object(r,'local_research_forecasts',return_value=forecast),patch.object(h,'live_frame',return_value=None),patch.object(r,'provider_status',return_value={'state':'unavailable'}):
        v=r.map_question(r.MapQuestion(question='Quelles sont les alertes actuellement actives à Aquouass Briech ?',preferred_language='fr'))
    assert v['status']=='ok' and 'Vague de froid' in v['answer'] and 'Priorité élevée' in v['answer'] and '2026-12-11' in v['answer'] and 'pas des alertes officielles' in v['answer']


def test_flood_methodology_without_cloud():
    with patch.object(r,'provider_status',return_value={'state':'unavailable'}),patch.object(r,'create_plan',side_effect=AssertionError('cloud not required')):
        v=r.map_question(r.MapQuestion(question='Explique comment TERRALERT utilise XGBoost et les données pluviométriques pour anticiper les inondations.',preferred_language='fr'))
    assert v['status']=='ok' and '34 variables' in v['answer'] and 'pas une probabilité calibrée' in v['answer']
