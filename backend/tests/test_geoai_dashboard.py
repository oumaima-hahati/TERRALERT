from app.geoai_dashboard import shortcut, valid_actions, capabilities, LAYERS, PAGES
LOC={'A':{'name':'Bni Makada'},'B':{'name':'Dar Chaoui'}}

def test_catalog_and_shortcuts():
    assert 'watersheds' in LAYERS and 'rivers' in LAYERS
    for q in ['put watershed layer','show watersheds','afficher les bassins versants']:
        assert valid_actions(shortcut(q,LOC),LOC)==[{'type':'show_layer','layer_id':'watersheds'}]
    assert valid_actions(shortcut('hide rivers',LOC),LOC)==[{'type':'hide_layer','layer_id':'rivers'}]
    assert shortcut('What is a watershed?',LOC) is None
    assert shortcut('Do not show watershed layer',LOC) is None
    assert shortcut('show watershed and rivers',LOC) is None
    assert shortcut('zoom into it',LOC) is None
    assert valid_actions(shortcut('zoom into Dar Chaoui',LOC),LOC)[0]['commune_code']=='B'
    assert valid_actions(shortcut('switch to dark mode',LOC),LOC)[0]['target']=='dark'
    assert valid_actions(shortcut('open alerts',LOC),LOC)[0]['target']=='alerts'

def test_dates():
    assert valid_actions(shortcut('set date to 15-11-2025',LOC),LOC)[0]['start']=='2025-11-15'
    assert valid_actions(shortcut('set date range from 2025-01-01 to 2025-03-31',LOC),LOC)[0]['end']=='2025-03-31'
    assert valid_actions(shortcut('set date to 31-02-2025',LOC),LOC) is None
    assert valid_actions([{'type':'set_period','start':'2025-03-01','end':'2025-01-01'}],LOC) is None
    assert valid_actions([{'type':'set_period','start':'2000-01-01','end':'2099-01-01'}],LOC) is None

def test_atomic_allowlist():
    assert valid_actions([{'type':'show_layer','target':'watersheds'},{'type':'hide_layer','target':'rivers'}],LOC)
    assert valid_actions([{'type':'show_layer','target':'watersheds'},{'type':'navigate','target':'https://evil.example'}],LOC) is None
    assert valid_actions([{'type':'select_commune','target':'fake'}],LOC) is None
    assert valid_actions([{'type':'set_theme','target':'blue'}],LOC) is None
    assert valid_actions([{'type':'show_layer','target':'missing'}],LOC) is None
    assert valid_actions([{'type':'show_layer','target':'watersheds','extra':1}],LOC) is None
    assert valid_actions([{'type':'show_layer','target':'watersheds','start':'2025-01-01'}],LOC) is None
    assert valid_actions([{'type':'show_layer','target':'watersheds'}]*9,LOC) is None
    assert capabilities(LOC)['communes'][0]['id']=='A'
