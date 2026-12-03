from app.geoai_layer_shortcuts import watershed_action


def test_explicit_watershed_commands():
    for q in ['put watershed layer', 'show watershed boundaries', 'add the watersheds', 'afficher les bassins versants']:
        assert watershed_action(q) == 'show_layer'
    assert watershed_action('hide watershed layer') == 'hide_layer'


def test_no_unrequested_actions():
    for q in ['What is a watershed?', 'Explain watershed layer', 'show watershed and rivers', 'Do not show watershed layer']:
        assert watershed_action(q) is None
