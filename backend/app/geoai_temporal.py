"""Temporal policy for the existing allowlisted GeoAI dashboard controller."""
import calendar
import re
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from . import geoai_dashboard as dashboard


def _date(value):
    value = value.strip().replace(',', '')
    if value.casefold() in {'today', 'tomorrow', 'yesterday'}:
        return datetime.now(ZoneInfo('Africa/Casablanca')).date() + timedelta(days={'today': 0, 'tomorrow': 1, 'yesterday': -1}[value.casefold()])
    for fmt in ('%Y-%m-%d','%d-%m-%Y','%d/%m/%Y','%B %d %Y','%b %d %Y','%d %B %Y','%d %b %Y'):
        try: return datetime.strptime(value, fmt).date()
        except ValueError: pass
    return None


def _month(value):
    for fmt in ('%B %Y','%b %Y'):
        try: return datetime.strptime(value.strip(), fmt).date().replace(day=1)
        except ValueError: pass
    return None


def _date_command(question):
    m = re.fullmatch(r'(?:please\s+)?set\s+(?:the\s+)?(?:date\s+range|period|date)\s+(?:to|from|for)\s+(.+?)[.!]?',question.strip(),re.I)
    if not m: return None
    body = m[1].strip()
    parts = re.split(r'\s+(?:to|through|until)\s+',body,maxsplit=1,flags=re.I)
    if len(parts)==2:
        a,b = parts
        # Common shorthand: January to March 2024.
        year = re.search(r'\b(\d{4})$',b)
        if year and re.fullmatch(r'[A-Za-z]+',a.strip()): a += ' '+year[1]
        first,last = _date(a) or _month(a), _date(b)
        month = _month(b)
        if last is None and month: last = month.replace(day=calendar.monthrange(month.year,month.month)[1])
    else:
        first = last = _date(body)
        if first is None:
            first = _month(body)
            if first: last = first.replace(day=calendar.monthrange(first.year,first.month)[1])
    # Never silently repair invalid dates; the validator reports the failure.
    return [{'type':'set_period','start':first.isoformat() if first else '', 'end':last.isoformat() if last else ''}]


def shortcut(question, locations):
    """Recognize exact commands and explicit command sequences without an LLM."""
    q=question.strip()
    # Preserve comma inside a calendar date; split only before an explicit new verb.
    parts = re.split(r'(?:,\s*(?:and\s+)?|\s+and\s+|;\s*)(?=(?:zoom into|zoom in on|select|focus on|show|put|add|hide|display|activate|enable|disable|set|clear|reset|switch|open|go to)\b)',q,flags=re.I)
    if len(parts)>1:
        result=[]
        for part in parts:
            found=shortcut(part,locations)
            if not found: return None
            result.extend(found)
        return result if len(result)<=8 else None
    parsed=_date_command(q)
    if parsed is not None: return parsed
    # A historical layer and date range can also be requested in one clause.
    m=re.fullmatch(r'(show|display|put|activate|enable)\s+(.+?)\s+from\s+(.+)',q,re.I)
    if m:
        name=m[2].strip()
        if name.casefold() in {'rainfall','temperature','humidity','wind','wind speed'}:
            name='historical '+name
        found=dashboard.shortcut(m[1]+' '+name,locations)
        if found and all(a['type']=='show_layer' and dashboard.LAYERS[a['target']].get('temporal') for a in found):
            dates=_date_command('set date range from '+m[3])
            if dates: return found+dates
    direct=dashboard.shortcut(q,locations)
    if direct is not None: return direct
    # Multiple layers under one explicit verb. No inferred targets.
    m=re.fullmatch(r'(show|hide|put|add|display|activate|enable|disable|remove)\s+(.+?)[.!]?',q,re.I)
    if m and (' and ' in m[2].casefold() or ',' in m[2]):
        result=[]
        for item in re.split(r'\s+and\s+|,\s*(?:and\s+)?',m[2],flags=re.I):
            found=dashboard.shortcut(m[1]+' '+item.strip(),locations)
            if not found or any(a['type'] not in {'show_layer','hide_layer'} for a in found): return None
            result.extend(found)
        return result if 1<=len(result)<=8 else None
    return None


def capabilities(locations, active_layers, flood_open):
    result=dashboard.capabilities(locations)
    result['active_layer_ids']=list(active_layers)
    result['flood_overlay_open']=bool(flood_open)
    result['date_policy']='Map date filters apply only to the visible historical weather/anomaly metric. Static layers and fixed historical baselines do not change with dates. Flood overlay uses its own available forecast times, not this date filter.'
    return result


def resolve(actions, locations, active_layers=(), flood_open=False):
    """Validate independent actions; skip incompatible dates and report every skip.
    Never execute unknown IDs, invalid dates, arbitrary destinations or unbounded batches.
    """
    if not isinstance(actions,list) or not 1<=len(actions)<=8:
        return [], ['No valid dashboard action batch was provided.']
    good, notes=[],[]
    exclusive=None
    for action in actions:
        if not isinstance(action,dict):
            notes.append('Skipped an invalid dashboard action.'); continue
        a=dict(action)
        # Gemini schemas sometimes emit optional fields as empty/null. Normalize only those.
        for k in ('target','start','end'):
            if a.get(k) is None: a.pop(k,None)
        checked=dashboard.valid_actions([a],locations)
        if not checked:
            notes.append('Skipped an invalid date or unsupported dashboard action.'); continue
        item=checked[0]
        if item['type']=='show_layer' and dashboard.LAYERS[item['layer_id']]['exclusive']:
            if exclusive is not None and exclusive!=item['layer_id']:
                notes.append('Only one thematic map layer can be displayed at a time; skipped an additional thematic layer.'); continue
            exclusive=item['layer_id']
        if item not in good: good.append(item)
    # Evaluate the final map state, not the order of the words in the user request.
    active={x for x in active_layers if x in dashboard.LAYERS}
    shown=[]
    for item in good:
        t=item['type']
        if t=='show_layer':
            lid=item['layer_id']; shown.append(lid)
            if dashboard.LAYERS[lid]['exclusive']:
                active={x for x in active if not dashboard.LAYERS[x]['exclusive']}
            active.add(lid)
        elif t=='hide_layer': active.discard(item['layer_id'])
        elif t=='set_flood_overlay': flood_open=item['target']=='on'
    # A requested historical layer is a different view from the flood overlay.
    # Don't silently hide a forecast the user explicitly requested in this batch.
    historical_shown=[x for x in shown if dashboard.LAYERS[x].get('temporal') and x in active]
    explicit_flood_on=any(a['type']=='set_flood_overlay' and a['target']=='on' for a in good)
    if historical_shown and flood_open and not explicit_flood_on:
        if len(good)<8:
            good.insert(0,{'type':'set_flood_overlay','target':'off'})
            flood_open=False
    eligible=[x for x in active if dashboard.LAYERS[x].get('temporal')]
    # If the request explicitly displays a static layer only, don't change an
    # unrelated historical filter merely because it happens to be active.
    if shown and not historical_shown: eligible=[]
    filtered=[]
    for item in good:
        if item['type']!='set_period': filtered.append(item); continue
        if flood_open:
            notes.append('Date filter not applied: the flood forecast has its own available forecast validity times.'); continue
        if not eligible:
            if shown: notes.append('Date filter not applied: the requested layer is static or a fixed historical baseline. Choose a historical weather layer for date filtering.')
            else: notes.append('Choose a historical weather layer (rainfall, temperature, humidity or wind) before setting a map date.')
            continue
        # Historical map weather uses the published 2001–2025 baseline.
        # Do not imply data outside a known product's coverage are available.
        layer=dashboard.LAYERS[eligible[0]]
        coverage=layer.get('coverage')
        if coverage and (item['start']<coverage[0] or item['end']>coverage[1]):
            notes.append('Date filter not applied: '+layer['label']+' covers '+coverage[0]+' to '+coverage[1]+'.'); continue
        filtered.append(item)
    # The frontend independently validates the sanitized batch against its registry.
    return filtered[:8], list(dict.fromkeys(notes))


def filter_legacy(actions, active_layers, flood_open):
    """Apply the same date guard to old map-data routing; preserve analytics actions."""
    if not isinstance(actions,list): return actions, []
    map_dates=[a for a in actions if isinstance(a,dict) and a.get('type')=='set_period' and a.get('view','map')!='analytics']
    if not map_dates: return actions, []
    raw=[]
    for a in actions:
        if not isinstance(a,dict): continue
        t=a.get('type')
        if t in ('show_layer','hide_layer'):
            raw.append({'type':t,'target':a.get('layer_id')})
        elif t=='set_period' and a.get('view','map')!='analytics':
            raw.append({'type':t,'start':str(a.get('start','')),'end':str(a.get('end',''))})
    accepted, notes=resolve(raw,{},active_layers,flood_open)
    permitted={(a['start'],a['end']) for a in accepted if a['type']=='set_period'}
    filtered=[a for a in actions if a not in map_dates or (str(a.get('start')),str(a.get('end'))) in permitted]
    if permitted and any(a['type']=='set_flood_overlay' and a.get('target')=='off' for a in accepted):
        if len(filtered)<8: filtered.insert(0,{'type':'set_flood_overlay','target':'off'})
        else:
            filtered=[a for a in filtered if a not in map_dates]
            notes.append('Date filter not applied: close the flood forecast overlay first.')
    return filtered, notes
