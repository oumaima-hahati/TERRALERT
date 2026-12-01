"""Extend the approved daily archive using its original NASA POWER/CHIRPS method.
Never substitute forecasts, preliminary sources, missing values or other grids.
Run only after the operator configures Earth Engine and approves this collection policy.
"""
import csv
import hashlib
import io
import json
import math
import os
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen

NASA = 'https://power.larc.nasa.gov/api/temporal/hourly/point?'
CHIRPS = 'UCSB-CHC/CHIRPS/V3/DAILY_SAT'
PARAMETERS = {'T2M': 'C', 'RH2M': '%', 'WS10M': 'm/s', 'PRECTOTCORR': 'mm/hour'}
FIELDS = ['commune','date','temperature_mean_c','temperature_min_c','temperature_max_c',
          'humidity_mean_pct','wind_mean_ms','wind_mean_kmh','precipitation_mm',
          'nasa_precipitation_mm','temp_hours','humidity_hours','wind_hours','nasa_rain_hours',
          'weather_source','rainfall_source','time_standard']


def days(start, end):
    return [start + timedelta(days=i) for i in range((end-start).days+1)]


def finite(value):
    if isinstance(value, bool) or not isinstance(value, (int,float)) or not math.isfinite(value) or value <= -900:
        raise ValueError('Invalid provider measurement')
    return float(value)


def nasa_daily(payload, start, end, name):
    values = payload['properties']['parameter']
    expected = {f'{day:%Y%m%d}{hour:02}' for day in days(start,end) for hour in range(24)}
    if payload.get('header', {}).get('time_standard') != 'UTC':
        raise ValueError('NASA POWER time standard is not explicitly UTC')
    for key, unit in PARAMETERS.items():
        if payload['parameters'][key]['units'] != unit or set(values[key]) != expected:
            raise ValueError('Unexpected NASA POWER units or incomplete hourly coverage')
    rows = []
    for day in days(start,end):
        v = {k:[finite(values[k][f'{day:%Y%m%d}{h:02}']) for h in range(24)] for k in PARAMETERS}
        if not all(0 <= x <= 100 for x in v['RH2M']) or min(v['WS10M']+v['PRECTOTCORR']) < 0:
            raise ValueError('Invalid humidity, wind or precipitation')
        mean = lambda key: round(sum(v[key])/24,3)
        rows.append(dict(commune=name,date=day.isoformat(),temperature_mean_c=mean('T2M'),
                         temperature_min_c=round(min(v['T2M']),3),temperature_max_c=round(max(v['T2M']),3),
                         humidity_mean_pct=mean('RH2M'),wind_mean_ms=mean('WS10M'),
                         wind_mean_kmh=round(mean('WS10M')*3.6,3),nasa_precipitation_mm=round(sum(v['PRECTOTCORR']),3),
                         temp_hours=24,humidity_hours=24,wind_hours=24,nasa_rain_hours=24,
                         weather_source='NASA_POWER',rainfall_source='CHIRPS_v3_DAILY_SAT',time_standard='UTC'))
    return rows


def retry_provider(operation, *args):
    """Retry bounded transient transport failures, never invalid data or permissions."""
    for attempt in range(3):
        try:
            return operation(*args)
        except (TimeoutError, ConnectionError, URLError) as exc:
            if isinstance(exc, HTTPError):
                transient = exc.code in (502, 503, 504)
            elif isinstance(exc, URLError):
                transient = isinstance(exc.reason, (TimeoutError, ConnectionError))
            else:
                transient = True
            if not transient or attempt == 2:
                raise
            time.sleep(5 * (2 ** attempt))


def fetch_nasa(location, start, end):
    params = dict(parameters=','.join(PARAMETERS),community='AG',latitude=location['latitude'],
                  longitude=location['longitude'],start=start.strftime('%Y%m%d'),end=end.strftime('%Y%m%d'),
                  format='JSON', **{'time-standard':'UTC'})
    with urlopen(NASA+urlencode(params), timeout=90) as response:
        payload=json.load(response)
    return nasa_daily(payload,start,end,location['commune'])


def fetch_chirps(locations, start, end, project):
    import ee
    ee.Initialize(project=project)
    points=ee.FeatureCollection([ee.Feature(ee.Geometry.Point([float(r['longitude']),float(r['latitude'])]),
                                           {'commune':r['commune']}) for r in locations])
    images=ee.ImageCollection(CHIRPS).filterDate(start.isoformat(),(end+timedelta(days=1)).isoformat()).select('precipitation')
    available=images.aggregate_array('system:time_start').getInfo()
    observed=[datetime.fromtimestamp(t/1000, timezone.utc).date() for t in available]
    if len(set(observed))!=len(observed):
        raise ValueError('Duplicate CHIRPS dates')
    # Advance only through the contiguous prefix of published days.
    prefix=[]
    for day in days(start,end):
        if day not in observed:
            break
        prefix.append(day)
    out={}
    for day in prefix:
        image=ee.Image(images.filterDate(day.isoformat(),(day+timedelta(days=1)).isoformat()).first())
        result=image.reduceRegions(collection=points,reducer=ee.Reducer.first(),scale=5566).getInfo()['features']
        for feature in result:
            prop=feature['properties']; key=(prop['commune'],day.isoformat())
            value=finite(prop['first'])
            if key in out or value<0:
                raise ValueError('Invalid CHIRPS rainfall or duplicate key')
            out[key]=value
    expected={(r['commune'],d.isoformat()) for r in locations for d in prefix}
    if set(out)!=expected:
        raise ValueError('Incomplete CHIRPS commune coverage')
    return out, prefix[-1] if prefix else None


def merge_rows(nasa, rain, locations, start,end):
    expected={(r['commune'],d.isoformat()) for r in locations for d in days(start,end)}
    keys=[(r['commune'],r['date']) for r in nasa]
    if len(keys)!=len(set(keys)) or set(keys)!=expected or set(rain)!=expected:
        raise ValueError('NASA/CHIRPS batch key mismatch')
    return [{**r,'precipitation_mm':rain[(r['commune'],r['date'])]} for r in nasa]


def collect(root):
    from backend.app.scientific_archive import WEATHER_PATH, WEATHER_HASH, WEATHER_END, verified_csv, official_codes
    from backend.app.scientific_publication import publish, artifact, resolve_artifact
    from scripts.daily_anomaly_feed import load_extension
    project=os.getenv('TERRALERT_EE_PROJECT')
    if os.getenv('TERRALERT_DAILY_FEED') or os.getenv('TERRALERT_DAILY_FEED_SHA256'):
        # Never silently replace an operator-supplied release.
        return {'status':'external_feed','reason':'An explicit approved feed is configured'}
    directory=root/'logs/science/daily_observations'; pointer=directory/'latest.json'
    locations=list(csv.DictReader((root/'data/weather/locations/commune_coordinates.csv').open(encoding='utf-8-sig')))
    if len(locations)!=11 or {r['commune'] for r in locations}!=set(official_codes()):
        raise ValueError('Unexpected commune coordinates')
    old=[]; through=WEATHER_END
    if pointer.exists():
        state=json.loads(pointer.read_text(encoding='utf-8'))
        existing=resolve_artifact(root,state['feed'])
        os.environ['TERRALERT_DAILY_FEED']=str(existing)
        os.environ['TERRALERT_DAILY_FEED_SHA256']=state['feed']['sha256']
        _,_,through=load_extension()
        old=list(csv.DictReader(existing.open(encoding='utf-8')))
    if not project:
        return {'status':'credentials_required','reason':'Earth Engine project is not configured',
                'data_through':through.isoformat()}
    # A conservative configurable provider lag; not an assurance of availability.
    lag=int(os.getenv('TERRALERT_OBSERVATION_LAG_DAYS','45'))
    batch=int(os.getenv('TERRALERT_OBSERVATION_BATCH_DAYS','14'))
    if not 1<=lag<=180 or not 1<=batch<=31:
        raise ValueError('Invalid collection policy')
    start=through+timedelta(days=1); end=min(start+timedelta(days=batch-1),datetime.now(timezone.utc).date()-timedelta(days=lag))
    if end<start:
        return {'status':'up_to_date','data_through':through.isoformat()}
    if not old:
        # Compare the exact original CHIRPS sampling method on an overlapping day.
        sample,_=retry_provider(fetch_chirps,locations,WEATHER_END,WEATHER_END,project)
        ref={(r['commune'],r['date']):float(r['precipitation_mm']) for r in verified_csv(WEATHER_PATH,WEATHER_HASH) if r['date']==WEATHER_END.isoformat()}
        if set(sample)!=set(ref) or any(abs(sample[k]-ref[k])>0.00011 for k in ref):
            raise ValueError('CHIRPS overlap check failed; review sampling parity')
    rain,available=retry_provider(fetch_chirps,locations,start,end,project)
    if available is None:
        return {'status':'awaiting_provider','data_through':through.isoformat()}
    nasa=[]
    for index,location in enumerate(locations):
        if index: time.sleep(3)
        nasa.extend(retry_provider(fetch_nasa,location,start,available))
    rows=merge_rows(nasa,rain,locations,start,available)
    text=io.StringIO(newline=''); writer=csv.DictWriter(text,fieldnames=FIELDS); writer.writeheader()
    writer.writerows(sorted(old+rows,key=lambda r:(r['commune'],r['date'])))
    content=text.getvalue().encode('utf-8'); digest=hashlib.sha256(content).hexdigest()
    directory.mkdir(parents=True,exist_ok=True)
    path=directory/f'feed_{digest}.csv'
    # Immutable content-addressed files: an interrupted write is never published.
    tmp=path.with_suffix('.tmp'); tmp.write_bytes(content); tmp.replace(path)
    prior={k:os.environ.get(k) for k in ('TERRALERT_DAILY_FEED','TERRALERT_DAILY_FEED_SHA256')}
    os.environ['TERRALERT_DAILY_FEED']=str(path); os.environ['TERRALERT_DAILY_FEED_SHA256']=digest
    try:
        _,_,verified_end=load_extension()
        if verified_end!=available: raise ValueError('Extension coverage mismatch')
        publish(pointer,{'feed':artifact(root,path),'data_through':available.isoformat(),
                         'method':'NASA POWER hourly UTC + Earth Engine CHIRPS v3 DAILY_SAT points, scale 5566',
                         'collected_at_utc':datetime.now(timezone.utc).isoformat()})
    except Exception:
        for k,v in prior.items():
            if v is None: os.environ.pop(k,None)
            else: os.environ[k]=v
        raise
    return {'status':'published','new_records':len(rows),'data_through':available.isoformat(),'sha256':digest}
