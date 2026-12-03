"""Allowlisted dashboard controls. No LLM, SQL or arbitrary code execution here."""
import json
import re
import unicodedata
from datetime import date, timedelta, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

CATALOG = json.loads(Path(__file__).with_name('geoai_dashboard_catalog.json').read_text(encoding='utf-8'))
LAYERS = {x['id']: x for x in CATALOG['layers']}
BASEMAPS = {x['id']: x['label'] for x in CATALOG['basemaps']}
PAGES = {x['id']: x['label'] for x in CATALOG['pages']}


def norm(s):
    s = unicodedata.normalize('NFKD', str(s).casefold())
    return ' '.join(re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in s if not unicodedata.combining(c))).split())


def capabilities(locations):
    return dict(**CATALOG, communes=[{'id': str(code), 'label': row['name']} for code,row in locations.items()],
                today=datetime.now(ZoneInfo('Africa/Casablanca')).date().isoformat(),
                actions={'show_layer':'layer id', 'hide_layer':'layer id', 'select_commune':'commune id',
                         'set_period':'start and end ISO dates; map date filter only', 'clear_period':'no target',
                         'set_basemap':'basemap id', 'navigate':'page id', 'set_theme':'light or dark',
                         'set_flood_overlay':'on or off', 'set_territory_focus':'on or off'})


def valid_actions(actions, locations):
    """Return a sanitized action list or None; reject the entire invalid batch."""
    if not isinstance(actions, list) or not 1 <= len(actions) <= 8:
        return None
    codes = {str(c) for c in locations}
    result = []
    exclusive = set()
    for a in actions:
        if not isinstance(a, dict) or set(a) - {'type','target','start','end'}:
            return None
        t, target = a.get('type'), a.get('target', '')
        if not isinstance(t,str) or not isinstance(target,str): return None
        if t in ('show_layer','hide_layer') and target in LAYERS:
            if t == 'show_layer' and LAYERS[target]['exclusive']:
                exclusive.add(target)
                if len(exclusive) > 1: return None
            result.append({'type':t,'layer_id':target})
        elif t == 'select_commune' and target in codes:
            result.append({'type':t,'commune_code':target})
        elif t == 'set_basemap' and target in BASEMAPS:
            result.append({'type':t,'target':target})
        elif t == 'navigate' and target in PAGES:
            result.append({'type':t,'target':target})
        elif t == 'set_theme' and target in ('light','dark'):
            result.append({'type':t,'target':target})
        elif t in ('set_flood_overlay','set_territory_focus') and target in ('on','off'):
            result.append({'type':t,'target':target})
        elif t == 'clear_period' and not target:
            result.append({'type':t})
        elif t == 'set_period' and not target:
            try:
                start, end = date.fromisoformat(a['start']),date.fromisoformat(a['end'])
                if start.isoformat()!=a['start'] or end.isoformat()!=a['end']: return None
                if not start <= end or (end-start).days > 366*30: return None
            except (KeyError,ValueError,TypeError): return None
            result.append({'type':t,'start':start.isoformat(),'end':end.isoformat(),'view':'map'})
        else: return None
        if t!='set_period' and (a.get('start') or a.get('end')): return None
    return result


def shortcut(question, locations):
    """Only exact, unambiguous commands bypass Gemini. All others use planner."""
    q = norm(question)
    m = re.fullmatch(r'(?:please )?(put|add|show(?: me)?|display|activate|enable|turn on|hide|disable|remove|turn off|affiche[rz]?|active[rz]?|masque[rz]?|desactive[rz]?) (?:the |le |la |les )?(.+?)(?: on the map| in explore map| sur la carte| please)?', q)
    if m:
        target = re.sub(r' (?:layer|overlay)$','',m[2]); target=re.sub(r'^couche (?:des? |du |de la )?','',target)
        hits=[]
        aliases={'watersheds':['watershed','watersheds','basins','bassins versants','bassin versant'], 'rivers':['rivers','river network','drainage network','reseau hydrographique','rivieres'], 'dem':['elevation raster','dem','altitude raster'], 'historic-rainfall':['historical rainfall','rainfall heatmap'], 'historic-temperature':['historical temperature','temperature heatmap']}
        for lid, item in LAYERS.items():
            if target in {norm(lid),norm(item['label']),*(norm(x) for x in aliases.get(lid,[]))}: hits.append(lid)
        hide = m[1] in {'hide','disable','remove','turn off','masque','masquer','masquez','desactive','desactiver','desactivez'}
        if len(hits)==1: return [{'type':'hide_layer' if hide else 'show_layer','target':hits[0]}]
        if target in ('flood forecast','flood forecasts','flood forecast heatmap'):
            return [{'type':'set_flood_overlay','target':'off' if hide else 'on'}]
    m=re.fullmatch(r'(?:switch to|use|set|change to) (?:the )?(light|dark)(?: mode| theme)?',q)
    if m: return [{'type':'set_theme','target':m[1]}]
    m=re.fullmatch(r'(?:switch to|use|set basemap to|change to) (?:the )?(.+?)(?: basemap| view)?',q)
    if m:
        hits=[k for k,v in BASEMAPS.items() if m[1] in {norm(k),norm(v)}]
        if len(hits)==1: return [{'type':'set_basemap','target':hits[0]}]
    m=re.fullmatch(r'(?:open|go to|take me to) (?:the )?(.+?)(?: page)?',q)
    if m:
        hits=[k for k,v in PAGES.items() if m[1] in {norm(k),norm(v)}]
        if len(hits)==1: return [{'type':'navigate','target':hits[0]}]
    m=re.fullmatch(r'(?:zoom into|zoom in on|select|focus on) (.+)',q)
    if m:
        hits=[str(k) for k,v in locations.items() if norm(v['name'])==m[1]]
        if len(hits)==1: return [{'type':'select_commune','target':hits[0]}]
    if q in ('clear dates','clear date filter','reset dates','reset date filter'):
        return [{'type':'clear_period'}]
    m=re.fullmatch(r'(?:set (?:the )?date to|set date|set (?:the )?date range (?:to|from))\s+(\d{4}-\d{2}-\d{2}|\d{2}-\d{2}-\d{4})(?:\s+(?:to|through|until)\s+(\d{4}-\d{2}-\d{2}|\d{2}-\d{2}-\d{4}))?[.!]?',question.strip(),re.I)
    if m:
        def iso(s):
            if len(s.split('-')[0])==2: s='-'.join(reversed(s.split('-')))
            return s
        return [{'type':'set_period','start':iso(m[1]),'end':iso(m[2] or m[1])}]
    return None


def describe(actions, locations):
    names={str(k):v['name'] for k,v in locations.items()}
    messages=[]
    for a in actions:
        t=a['type']; target=a.get('target')
        if t in ('show_layer','hide_layer'): messages.append(('Show' if t=='show_layer' else 'Hide')+' **'+LAYERS[a['layer_id']]['label']+'**')
        elif t=='select_commune': messages.append('Open **'+names[a['commune_code']]+'** in Explore Map')
        elif t=='set_period': messages.append('Set map period: **'+a['start']+' – '+a['end']+'**')
        elif t=='clear_period': messages.append('Clear map date filter')
        elif t=='set_basemap': messages.append('Switch basemap to **'+BASEMAPS[target]+'**')
        elif t=='navigate': messages.append('Open **'+PAGES[target]+'**')
        elif t=='set_theme': messages.append('Switch to **'+target+'** theme')
        elif t=='set_flood_overlay': messages.append(('Show' if target=='on' else 'Hide')+' flood forecast overlay')
        elif t=='set_territory_focus': messages.append('Territory focus: '+target)
    return '.\n\n'.join(messages)+'.'
