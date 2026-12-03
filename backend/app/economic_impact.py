"""Forecast-triggered economic sensitivity scenarios; never predicted losses."""
from datetime import date, timedelta
from math import isfinite
GDP_PER_PERSON=42761
SOURCE="HCP, Comptes regionaux 2024, TTAH, provisional GDP per capita"
URL="https://www.hcp.ma/region-tanger/Comptes-Regionaux_r16.html"
RATES=(0.01,0.03,0.05) # illustrative, not calibrated or empirical

def assess_economy(signals, profiles, hazard, damage=None):
    chosen=[s for s in signals if s['hazard']==hazard]
    if not chosen: return None
    if hazard=='flood':
        if damage and damage.get('low') is not None and damage.get('high') is not None:
            return dict(kind='reviewed_building_scenario',low=damage['low'],central=damage.get('central'),high=damage['high'],conditional=True,reason='Reviewed conditional asset damage scenarios; no predicted depth.')
        return dict(kind='unavailable',reason='Exposed building floor area and flood depth are not available.')
    if hazard=='wildfire':
        return dict(kind='unavailable',reason='Fire weather is not predicted burned area. Asset footprint and restoration costs are missing.')
    if hazard=='coldwave':
        return dict(kind='unavailable',reason='Crop and livestock exposure and cold damage functions are missing.')
    if hazard!='heatwave': return None
    by_code={p['commune_code']:p for p in profiles}
    days=set()
    for s in chosen:
        try:
            a,b=map(date.fromisoformat,s['period'].split(' to '))
            if not 0<=(b-a).days<=31: raise ValueError()
            days.update((s['code'],a+timedelta(days=i)) for i in range((b-a).days+1))
        except (ValueError,KeyError,TypeError):
            return dict(kind='unavailable',reason='Forecast duration is incomplete.')
    if any(c not in by_code or type(by_code[c].get('population')) not in (int,float) or not isfinite(by_code[c]['population']) or by_code[c]['population']<0 for c,_ in days):
        return dict(kind='unavailable',reason='Population reference incomplete.')
    person_days=sum(by_code[c]['population'] for c,_ in days)
    base=person_days*GDP_PER_PERSON/366 # 2024 leap-year annual benchmark
    low,central,high=(round(base*f) for f in RATES)
    return dict(kind='output_sensitivity',low=low,central=central,high=high,output_proxy=round(base),person_days=person_days,commune_days=len(days),rates=list(RATES),gdp_per_person=GDP_PER_PERSON,base_year=2024,source=SOURCE,source_url=URL,conditional=True,includes_current_day=any(s.get('current_day') for s in chosen),reason='Regional GDP per capita allocated by population and event days. Assumed 1%, 3%, 5% output reductions; not calibrated heat losses. No physical asset damage included.')
