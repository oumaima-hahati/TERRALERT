"""Validated HCP profiles and area-wide forecast impact. Not emergency alerts."""
import csv, hashlib, json, logging, math, os, re, unicodedata
from pathlib import Path
from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException
from .economic_impact import assess_economy

router = APIRouter(prefix='/api/impact', tags=['Territorial impact'])
BASE = Path(__file__).resolve().parents[2] / 'data/hcp'
LOG = logging.getLogger(__name__)
HAZARDS = ('flood','wildfire','heatwave','coldwave')
ELEVATED = {'ELEVATED_EXPERIMENTAL','EXTREME_EXPERIMENTAL'}
FLOOD_STATES = ELEVATED | {'NO_RAINFALL_TRIGGER','LIGHT_RAINFALL','MONITORING','HEAVY_RAIN_BELOW_MODEL_THRESHOLD'}
HIGH_FIRE = {'High','Very High','Extreme'}
FIRE_LEVELS = HIGH_FIRE | {'Very Low','Low','Moderate'}
METRICS = ('population','households','children','older','establishments')
SOURCE = 'HCP RGPH 2024 / CEE 2023-2024'
METHOD = 'Experimental relative social vulnerability (CRITIC): min-max normalization across 11 communes, weights derived from indicator variation and correlation. Age sensitivity 22.97%, disability 25.24%, precarious housing 28.30%, lack of running water 23.48%. Not a hazard probability or official HCP index.'

def normalize(s):
    return re.sub(r'[^a-z0-9]+',' ', ''.join(c for c in unicodedata.normalize('NFKD',str(s or '')).lower() if not unicodedata.combining(c))).strip()

def hcp_code(code):
    m = re.fullmatch(r'MA-0([1-9])-([0-9]{3})-([0-9]{4})',str(code))
    return ''.join(m.groups()) if m else None

def finite(v):
    return type(v) in (float,int) and math.isfinite(v)

def reference():
    raw=(BASE/'profiles.json').read_bytes()
    items=json.loads(raw)['profiles']
    if len(items)!=11 or len({str(p['hcp_code']) for p in items})!=11:
        raise ValueError('Expected 11 unique HCP profiles')
    for p in items:
        for k in METRICS+('vulnerability',):
            if not finite(p.get(k)) or p[k]<0 or (k=='vulnerability' and p[k]>100):
                raise ValueError('Invalid HCP indicator: '+k)
    return items, hashlib.sha256(raw).hexdigest()

def matched_reference():
    from .environment_routes import communes
    items,digest=reference()
    by_code={str(p['hcp_code']):p for p in items}
    locations=communes()
    rows=[]
    for code,location in locations.items():
        key=hcp_code(code)
        p=by_code.get(key)
        if p is None or normalize(p['name'])!=normalize(location['name']):
            raise ValueError('HCP / GIS identity mismatch: '+code)
        rows.append(dict(p,commune_code=code))
    if len(rows)!=11 or len({p['hcp_code'] for p in rows})!=11:
        raise ValueError('Incomplete HCP / GIS match')
    return rows,digest

def database_profiles(rows,digest):
    """Read DB only when all payloads match the reviewed source snapshot."""
    import psycopg
    url=os.getenv('DATABASE_URL')
    if not url: return None
    with psycopg.connect(url,connect_timeout=3) as con:
        with con.cursor() as cur:
            cur.execute('SELECT commune_code,payload FROM public.terralert_hcp_profiles WHERE source_digest=%s',(digest,))
            stored=dict(cur.fetchall())
    if len(stored)!=11 or any(stored.get(p['commune_code'])!=p for p in rows):
        return None
    return [stored[p['commune_code']] for p in rows]

def profile_snapshot():
    try: rows,digest=matched_reference()
    except (OSError,ValueError,KeyError,TypeError) as exc:
        raise HTTPException(503,'HCP reference unavailable or inconsistent') from exc
    try:
        stored=database_profiles(rows,digest)
        if stored is not None: return stored,'PostGIS',digest
    except Exception as exc:
        LOG.warning('HCP database snapshot unavailable (%s); using reviewed file',type(exc).__name__)
    return rows,'Reviewed JSON snapshot',digest

def profiles():
    return profile_snapshot()[0]

def scenarios():
    """Accept only sourced, reviewed conditional scenarios; never infer losses from a model score."""
    out={}
    try:
        with (BASE/'flood_scenarios.csv').open(encoding='utf-8-sig',newline='') as f:
            for r in csv.DictReader(f):
                if not r.get('source_note','').strip() or not r.get('scenario_label','').strip(): continue
                try: a,c,lo,hi=(float(r[k]) for k in ('asset_area_m2','max_damage_mad_m2','damage_fraction_low','damage_fraction_high'))
                except (ValueError,KeyError,TypeError): continue
                if not (all(map(math.isfinite,(a,c,lo,hi))) and a>0 and c>0 and 0<=lo<=hi<=1 and math.isfinite(a*c)): continue
                mid=None
                if r.get('damage_fraction_central','').strip():
                    try: mid=float(r['damage_fraction_central'])
                    except ValueError: continue
                    if not math.isfinite(mid) or not lo<=mid<=hi: continue
                out.setdefault(r['hcp_code'],[]).append({'low':round(a*c*lo),'central':round(a*c*mid) if mid is not None else None,'high':round(a*c*hi),'label':r['scenario_label'],'source':r['source_note']})
    except OSError: pass
    return out

def total(rows,key):
    return sum(p[key] for p in rows) if rows and all(finite(p.get(key)) for p in rows) else None

def aggregate(signals,profiles,kind='all'):
    picked=[s for s in signals if kind=='all' or s['hazard']==kind]
    codes=sorted({s['code'] for s in picked})
    by_code={p['commune_code']:p for p in profiles}
    matched=[by_code[c] for c in codes if c in by_code]
    complete=bool(codes) and len(matched)==len(codes)
    result={k:total(matched,k) if complete else None for k in METRICS}
    result.update(communes=len(codes),matched=len(matched),codes=codes,
        vulnerability=max(p['vulnerability'] for p in matched) if complete and all(finite(p.get('vulnerability')) for p in matched) else None)
    result['damage']=None
    if kind=='flood' and complete:
        # Multiple scenarios for a commune may overlap: never add them blindly.
        losses=[p.get('flood_scenarios',[]) for p in matched]
        if all(len(x)==1 for x in losses):
            selected=[x[0] for x in losses]
            result['damage']={'low':total(selected,'low'),'central':total(selected,'central'),'high':total(selected,'high'),'scenarios':selected,'conditional':True}
    result['economic']=assess_economy(picked,matched,kind,result['damage']) if complete else None
    return result

def evaluate(rows, frame, profiles, code=None):
    """Pure assessment; validated input is supplied by the existing forecast services."""
    targets={p['commune_code']:p for p in profiles if not code or p['commune_code']==code}
    if code and not targets: raise HTTPException(404,'Commune unavailable')
    signals=[]; assessed={k:set() for k in HAZARDS}; monitoring={k:set() for k in HAZARDS}
    def add(c,h,period,current_day=False):
        signals.append({'code':c,'name':targets[c]['name'],'hazard':h,'period':period,'current_day':current_day})
    for row in rows:
        c=row.get('code')
        if c not in targets: continue
        thermal=row.get('thermal') or {}
        days=thermal.get('data') or []
        events=thermal.get('events')
        if days and isinstance(events,list) and thermal.get('freshness','fresh')=='fresh':
            for h,flag in [('heatwave','above_heat_threshold'),('coldwave','below_cold_threshold')]:
                if not all(type(d.get(flag)) is bool for d in days): continue
                assessed[h].add(c)
                if any(d[flag] for d in days): monitoring[h].add(c)
                required=thermal.get('consecutive_days_required')
                for e in events:
                    if e.get('hazard')==h and type(required) is int and required>0 and type(e.get('duration_days')) is int and e['duration_days']>=required and e.get('start_date_utc') and e.get('end_date_utc'):
                        add(c,h,e['start_date_utc']+' to '+e['end_date_utc'],str(e.get('prospective_assessment','')).startswith('CURRENT_DAY'))
        fire=row.get('wildfire') or {}
        valid=[d for d in fire.get('data',[]) if d.get('level') in FIRE_LEVELS and finite(d.get('index')) and d.get('date')]
        if fire.get('freshness')=='fresh' and valid:
            assessed['wildfire'].add(c)
            for d in valid:
                if d['level'] in HIGH_FIRE: add(c,'wildfire',d['date'])
    if frame and frame.get('freshness')=='fresh':
        for f in frame.get('features',[]):
            p=f.get('properties',{});c=p.get('commune_code');status=p.get('hazard_display_status')
            if c not in targets or status not in FLOOD_STATES: continue
            assessed['flood'].add(c)
            if status!='NO_RAINFALL_TRIGGER': monitoring['flood'].add(c)
            if status in ELEVATED: add(c,'flood',frame.get('valid_at_utc',''))
    statuses={}
    for h in HAZARDS:
        events={s['code'] for s in signals if s['hazard']==h}
        covered=len(assessed[h]); n=len(targets)
        state='event' if events else 'unavailable' if covered==0 else 'monitor' if monitoring[h] else 'quiet'
        statuses[h]={'state':state,'assessed':covered,'total':n,'concerned':len(events),'crossings':len(monitoring[h]),'partial':covered<n}
    return {'signals':signals,'status':statuses,'summary':{k:aggregate(signals,profiles,k) for k in ('all',)+HAZARDS}}

def live_frame(valid_at=None,run_id=None):
    from .flood_forecast_routes import latest,forecast_map
    try:
        meta=latest()
        if meta['freshness']!='fresh' or (run_id and run_id!=meta['run_id']): return None
        t=valid_at or next(iter(meta['future_timestamps']),None)
        if not t: return None
        frame=forecast_map(datetime.fromisoformat(t.replace('Z','+00:00')),meta['run_id'],'commune')
        return frame if frame.get('freshness')=='fresh' else None
    except (HTTPException,OSError,ValueError,TypeError,KeyError): return None

@router.get('/profiles')
def impact_profiles():
    rows,storage,digest=profile_snapshot(); losses=scenarios()
    return {'data':[dict(p,flood_scenarios=losses.get(p['hcp_code'],[])) for p in rows],'source':SOURCE,'storage':storage,'revision':digest,'method':METHOD}

@router.get('/assessment')
def impact_assessment(commune_code:str|None=None,valid_at:str|None=None,run_id:str|None=None,include_flood:bool=True):
    from .environment_routes import regional_outlook
    ref=impact_profiles()
    try: outlook=regional_outlook()
    except HTTPException: outlook={'data':[],'as_of':None}
    frame=live_frame(valid_at,run_id) if include_flood else None
    result=evaluate(outlook['data'],frame,ref['data'],commune_code)
    result.update(as_of=outlook.get('as_of'),flood_time=frame.get('valid_at_utc') if frame else None,
                  source=SOURCE,storage=ref['storage'],method=METHOD,public_alerts_enabled=False)
    return result

@router.get('/map')
def impact_map():
    from .main import communes
    ref=impact_profiles();data=json.loads(communes().body)
    rows={p['commune_code']:p for p in ref['data']}
    for f in data['features']:
        props=f['properties'];p=rows.get(props.get('commune_code'))
        if p: props.update({k:p[k] for k in METRICS+('vulnerability','hcp_code')})
    if len(data['features'])!=11 or any('hcp_code' not in f['properties'] for f in data['features']):
        raise HTTPException(503,'Incomplete HCP map coverage')
    return data

def geoai_hcp(question, selected=None):
    """Narrow deterministic English/French HCP route; other questions keep existing routing."""
    q=normalize(question)
    if not re.search(r'\b(hcp|rgph|cee|vulnerability|vulnerabilite|seniors?|elderly|children|enfants|ages|etablissements|establishments|households|menages|exposure|exposition|financial|economic|losses|loss|damage|dirhams|dh|mad|pertes|financier|economique)\b',q): return None
    # Do not intercept general map commands, historical analysis, or non-HCP topics.
    if re.search(r'\b(layer|overlay|historical|historique|chart|graph|previous|yesterday|hier)\b',q) or re.search(r'\b(?:19|20)\d{2}\b',q.replace('2024','').replace('2023','')): return None
    try: data=impact_profiles()['data']
    except HTTPException: return 'HCP data is unavailable.'
    named=[p for p in data if re.search(r'\b'+re.escape(normalize(p['name']))+r'\b',q)]
    hazard=next((h for h,pat in [('flood',r'flood|inondation'),('wildfire',r'wildfire|forest fire|fire weather|incendie'),('heatwave',r'heatwave|heat wave|canicule'),('coldwave',r'cold wave|coldwave|vague de froid')] if re.search(pat,q)),None)
    if hazard:
        result=impact_assessment(commune_code=named[0]['commune_code'] if len(named)==1 else None)
        if len(named)>1: return 'Choose one commune or the entire monitored area for a current hazard assessment.'
        status=result['status'][hazard];s=result['summary'][hazard]
        if not s['communes']:
            return f"No duration-qualified or elevated {hazard} event was identified in the assessed areas. Forecast coverage: {status['assessed']}/{status['total']} communes. Missing forecasts do not establish safety."
        lines=[f"**{s['communes']} communes concerned by the current {hazard} outlook.**"]
        for k,label in [('population','Legal residents'),('children','Children under 15 (estimated)'),('older','Seniors 60+ (estimated)'),('establishments','Economic establishments')]:
            lines.append(f"- {label}: {s[k]:,}" if s[k] is not None else f'- {label}: unavailable')
        economic=s.get('economic')
        if economic:
            if economic.get('low') is not None:
                lines.append(f"- Conditional financial loss: {economic['low']:,}–{economic['high']:,} DH. "+economic['reason'])
                if economic.get('source'): lines.append('Economic source: '+economic['source'])
            else: lines.append('Financial loss not estimated: '+economic['reason'])
        if hazard=='flood': lines.append('Selected time: '+str(result['flood_time'])+' UTC. Financial losses are conditional scenarios only.' if s['damage'] else 'Financial loss not estimated: reviewed damage inputs are unavailable.')
        if any(x['current_day'] for x in result['signals'] if x['hazard']==hazard): lines.append('The thermal event includes the current day; further monitoring is needed.')
        lines.append('Forecast coverage: '+str(status['assessed'])+'/'+str(status['total'])+' communes. Counts refer to whole communes, not confirmed affected residents. Source: '+SOURCE+'.')
        return '\n'.join(lines)
    if re.search(r'vulnerab',q) and re.search(r'highest|most|rank|compare|plus|classement',q):
        selected_rows=named or data
        return '**Experimental vulnerability ranking**\n'+'\n'.join(f"- {p['name']}: {p['vulnerability']}/100" for p in sorted(selected_rows,key=lambda x:-x['vulnerability']))+'\n'+METHOD
    if not named and selected and re.search(r'this commune|selected commune|cette commune',q): named=[p for p in data if p['commune_code']==selected]
    targets=named or data
    lines=['**HCP profile: '+(', '.join(p['name'] for p in targets) if named else '11 monitored communes')+'**']
    for k,label in [('population','Legal population'),('households','Households'),('children','Children under 15 (estimated)'),('older','Seniors 60+ (estimated)'),('establishments','Economic establishments')]:
        v=total(targets,k);lines.append(f'- {label}: {v:,}' if v is not None else f'- {label}: unavailable')
    if len(targets)==1: lines.append(f"- Experimental vulnerability: {targets[0]['vulnerability']}/100")
    return '\n'.join(lines)+'\nSource: '+SOURCE+'. Age counts are census-based estimates.'
