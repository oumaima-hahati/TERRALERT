from app.geoai_temporal import shortcut, resolve, filter_legacy, capabilities
from app.geoai_dashboard import LAYERS
LOC={'A':{'name':'Bni Makada'},'B':{'name':'Dar Chaoui'}}

def run(q, layers=(), flood=False):
    return resolve(shortcut(q,LOC),LOC,layers,flood)

def test_static_partial():
    actions, notes=run('Zoom into Dar Chaoui, show watersheds and set the date to November 15, 2025.')
    assert [a['type'] for a in actions]==['select_commune','show_layer']
    assert actions[0]['commune_code']=='B' and actions[1]['layer_id']=='watersheds'
    assert notes and 'static' in notes[0]

def test_dates_require_temporal_layer():
    assert run('Set the date to 15-11-2025', ['watersheds'])[0]==[]
    actions,notes=run('Set the date to 15-11-2025',['historic-rainfall'])
    assert not notes and actions[0]['start']==actions[0]['end']=='2025-11-15'
    assert run('Set the date to 31-02-2025',['historic-rainfall'])[0]==[]
    assert run('Set the date to 15-11-2026',['historic-rainfall'])[0]==[]
    assert run('Clear date filter',['watersheds'])[0]==[{'type':'clear_period'}]

def test_month_range_and_layers():
    actions,notes=run('Show historical rainfall and set the date range from January to March 2024')
    assert not notes and [a['type'] for a in actions]==['show_layer','set_period']
    assert actions[1]['start']=='2024-01-01' and actions[1]['end']=='2024-03-31'
    assert [a['layer_id'] for a in run('Show watersheds and rivers')[0]]==['watersheds','rivers']
    actions,notes=run('Show rainfall from January to March 2024')
    assert not notes and actions[-1]['end']=='2024-03-31'

def test_flood_and_fixed_baseline():
    assert run('Set the date to 15-11-2025',['historic-rainfall'],True)[0]==[]
    actions,notes=run('Show historical rainfall and set the date to 15-11-2025',[],True)
    assert not notes and actions[0]=={'type':'set_flood_overlay','target':'off'}
    assert actions[-1]['type']=='set_period'
    assert run('Set the date to 15-11-2025',['heatwave'])[0]==[]

def test_partial_invalid_and_allowlist():
    actions,notes=resolve([{'type':'show_layer','target':'watersheds'},{'type':'navigate','target':'https://example.com'},{'type':'set_theme','target':'light'}],LOC)
    assert [a['type'] for a in actions]==['show_layer','set_theme'] and notes
    assert resolve([{'type':'show_layer','target':'watersheds'}]*9,LOC)[0]==[]
    assert shortcut('What is a watershed?',LOC) is None
    assert shortcut('Do not show rivers',LOC) is None
    assert shortcut('Zoom into it',LOC) is None

def test_legacy_map_date_guard():
    actions=[{'type':'show_layer','layer_id':'watersheds'},{'type':'set_period','start':'2025-11-15','end':'2025-11-15'}]
    filtered,notes=filter_legacy(actions,[],False)
    assert filtered==actions[:1] and notes
    analytics=[{'type':'set_period','start':'2025-01-01','end':'2025-12-31','view':'analytics'}]
    assert filter_legacy(analytics,[],False)==(analytics,[])

def test_catalog_context():
    assert LAYERS['historic-rainfall']['temporal'] is True
    assert LAYERS['watersheds']['temporal'] is False
    cap=capabilities(LOC,['watersheds'],False)
    assert cap['active_layer_ids']==['watersheds'] and not cap['flood_overlay_open']
