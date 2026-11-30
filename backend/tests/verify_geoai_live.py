"""Run against the real local API and Ollama, not mocked providers.

From repository root: backend/.venv/bin/python backend/tests/verify_geoai_live.py
Read-only: no database writes, model retraining or changes to the scheduler.
"""
import json
from urllib.request import Request, urlopen
from urllib.parse import urlencode

API = 'http://127.0.0.1:8010/api/environment'
MODEL = 'qwen2.5:1.5b'


def request(url, payload=None):
    req = Request(url, data=json.dumps(payload).encode() if payload is not None else None,
                  headers={'Content-Type': 'application/json'})
    with urlopen(req, timeout=120) as response:
        raw = response.read().decode('utf-8')
        return json.loads(raw) if 'application/json' in response.headers.get('Content-Type', '') else raw


def main():
    status = request(API + '/status')
    assert status.get('state') == 'active', status
    assert status.get('model') == MODEL, status
    inference = request('http://127.0.0.1:11434/api/chat', {
        'model': MODEL, 'messages': [{'role': 'user', 'content': 'Say hello in one word.'}],
        'stream': False, 'options': {'num_predict': 16},
    })
    assert inference.get('model') == MODEL and inference.get('message', {}).get('content'), inference
    print('PASS: actual Ollama inference with', MODEL)
    context = None
    def ask(question):
        nonlocal context
        result = request(API + '/geoai', {'question': question, 'context': context})
        assert result['status'] == 'ok', result
        context = result.get('context')
        print('PASS:', question, '\n', result['answer'])
        return result
    def citation(result):
        reference = result['references'][0]
        html = request(API + '/science/source?' + urlencode({'file': reference['file']}))
        assert f'id="L{reference["starting_line"]}"' in html, reference
    fr = ask('Comment calcule-t-on le FWI ?')
    assert fr['language'] == 'fr' and 'Le FWI' in fr['answer'] and '##' not in fr['answer'], fr
    citation(fr)
    heat = ask('How are heatwaves detected?')
    assert '90th percentile' in heat['answer'] and '3 consecutive days' in heat['answer'], heat
    citation(heat)
    rain = ask('What was the rainfall in Hjar Ennhal in 2025?')
    assert '885.47 mm' in rain['answer'], rain
    compare = ask('Compare it with Gueznaia.')
    assert '885.47 mm' in compare['answer'] and '844.28 mm' in compare['answer'], compare
    codes = compare['context']['commune_codes']
    assert len(codes) == 2, compare
    chart = ask('Show this comparison in Analytics.')
    actions = chart['actions']
    assert actions[0]['type'] == 'show_chart' and actions[0]['measure'] == 'rainfall_mm', actions
    assert [actions[0]['commune_code'], *actions[0]['compare_communes']] == codes, actions
    assert actions[1]['start'] == '2025-01-01' and actions[1]['end'] == '2025-12-31', actions
    zoom = ask('Zoom into Hjar Ennhal and activate drainage.')
    assert any(a['type'] == 'select_commune' and a['commune_code'] == codes[0] for a in zoom['actions']), zoom
    assert any(a['type'] == 'show_layer' and a['layer_id'] == 'rivers' for a in zoom['actions']), zoom
    print('PASS: all six live API turns and both citation targets. Confirm visual navigation in the browser separately.')


if __name__ == '__main__':
    main()
