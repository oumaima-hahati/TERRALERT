from unittest.mock import patch
from backend.app import geoai_routes as r
from backend.app import impact_routes as h

LOC={'a':{'name':'Al Manzla'},'b':{'name':'Médina'},'c':{'name':'Dar Chaoui'}}

def ask(q):
    with patch.object(r,'communes',return_value=LOC), patch.object(r,'provider_status',return_value={'state':'active'}), patch.object(h,'impact_profiles',return_value={'data':[dict(name='Al Manzla',commune_code='a',vulnerability=63.4,no_piped_water_pct=30.5,disability_pct=12.5),dict(name='Médina',commune_code='b',vulnerability=7.4,no_piped_water_pct=1.4,disability_pct=3.1)]}):
        return r.map_question(r.MapQuestion(question=q,preferred_language='fr'))

def test_map_compound():
    v=ask('Zoome sur Al Manzla et active la couche de vulnérabilité sociale.')
    assert v['language']=='fr' and v['actions']==[dict(type='select_commune',commune_code='a'),dict(type='show_layer',layer_id='hcp-vulnerability')]

def test_vulnerability_graph():
    v=ask("Compare la vulnérabilité sociale d'Al Manzla et de Médina, génère un graphique comparatif et explique les différences principales.")
    assert v['visual']['items'][0]['value']==63.4 and v['visual']['items'][1]['value']==7.4
    assert '30.5' in v['answer'] and '1.4' in v['answer'] and not v['actions']

def test_climate_comparison():
    v=ask('Ouvre la page Analytics et affiche une comparaison climatique entre Dar Chaoui et Al Manzla.')
    assert v['actions']==[dict(type='show_chart',product='climate',measure='precipitation_mean_monthly_mm',commune_code='c',compare_communes=['a'],period='monthly')]
