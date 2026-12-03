from app.geoai_insights import visual_from_result, ambiguous_location, ordered_places
NAMES = ['Bni Makada', 'Gueznaia', 'Dar Chaoui']

def result(answer, **kw):
    return dict(status='ok', answer=answer, **kw)

def test_kpi():
    v = visual_from_result(result('**Bni Makada** has the highest population among the 11 communes at **567,326 people**.'), NAMES)
    assert v['items'][0]['value'] == 567326
    assert visual_from_result(result('**Dar Chaoui** has the highest mean slope among the 11 communes at **9.74 °**.'), NAMES)['items'][0]['value'] == 9.74

def test_comparison():
    a = 'Bni Makada · 2001–2025 · November was the highest month for mean rainfall 128.16 mm.\n\nGueznaia · 2001–2025 · November was the highest month for mean rainfall 130.54 mm.'
    v = visual_from_result(result(a), NAMES)
    assert v['type'] == 'comparison' and len(v['items']) == 2
    assert visual_from_result(result(a.replace('Gueznaia · 2001–2025 · November','Gueznaia · 2001–2025 · December')), NAMES) is None
    assert visual_from_result(result(a, actions=[{'type':'select_commune'}]), NAMES) is None
    assert visual_from_result(result('Invented arbitrary value 123'), NAMES) is None

def test_reference():
    h = [{'user':'highest population?', 'assistant':'Bni Makada'}, {'user':'Find flood studies', 'assistant':'https://doi.org/example'}]
    assert not ambiguous_location('Zoom into it.', h[:1], NAMES)
    assert ambiguous_location('Zoom into it.', h, NAMES)
    assert not ambiguous_location('Zoom into Dar Chaoui.', h, NAMES)
    assert ambiguous_location('Zoom into it.', [{'user':'compare','assistant':'Bni Makada and Gueznaia'}], NAMES)
    assert ordered_places(h + [{'user':'Dar Chaoui','assistant':'Dar Chaoui'}], NAMES) == ['Bni Makada','Dar Chaoui']
