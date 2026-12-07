from unittest.mock import patch
from backend.app import geoai_routes as routes


def test_alert_query_supplies_plain_integer_offset():
    with patch.object(routes, 'hazard_alerts', return_value={'data': []}) as alerts:
        result = routes.data_answer('alerts', {'code': 'test', 'name': 'Test'}, None, None, None, None, 'active alerts', None)
    assert result['status'] == 'ok'
    assert 'No active alerts' in result['answer']
    assert alerts.call_args.kwargs['offset'] == 0
