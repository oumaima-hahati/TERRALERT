#!/usr/bin/env python3
"""TERRALERT experimental flood pipeline. Run from the existing flood_pipeline root.
No retraining, MFD recomputation, Git operations, or public alert issuance.
Default reconstructs one held-out event; --all-events expands dated validation.
"""
from pathlib import Path
import argparse, json, math, os, re, shutil, subprocess, sys, time
from datetime import datetime, timezone
import numpy as np
import pandas as pd
import geopandas as gpd
import rasterio as rio
from rasterio.warp import reproject, Resampling
from rasterio.transform import from_origin
from rasterio.features import geometry_mask, rasterize
from scipy.ndimage import distance_transform_edt
import requests
from sklearn.metrics import precision_score, recall_score, f1_score

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from flood_ml.config import FEATURES, GIS_FEATURES, RAIN_FEATURES
from flood_ml.versioning import verify_model
from flood_ml.predict import validate_inputs
from flood_ml.hybrid import weighted_assessment
import joblib

VERSION = '20261130T134859779149Z'
HOURS = (1,3,6,12,24,48,72)
LOCAL = ROOT/'outputs/local_prediction'
BASE = ROOT.parent/'1_Data_collection'
RAW = BASE/'Raw/Floods'
CLEAN = BASE/'Clean/Floods'
OUT = ROOT/'outputs/flood_delivery'
API = 'https://api.open-meteo.com/v1/forecast'
CCI_FOREST = [50,60,61,62,70,71,72,80,81,82,90]
CCI_VEG = [10,11,12,20,30,40,*CCI_FOREST,100,110,120,121,122,130,140,150,151,152,153,160,170,180]
CCI_LAND = CCI_VEG+[190,200,201,202,220]
# Existing local raster has WorldCover-like codes, but provenance is unverified.
# Crosswalk is an explicit experimental assumption, never a verified source claim.
LOCAL_LAND = [10,20,30,40,50,60,70,90,95,100]
LOCAL_VEG = [10,20,30,40,90,95,100]

def stamp(): return datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
def log(*args): print(*args, flush=True)
def save_csv(d,p):
    p.parent.mkdir(parents=True,exist_ok=True); tmp=p.with_suffix('.part'); d.to_csv(tmp,index=False); tmp.replace(p)
def save_json(d,p):
    p.parent.mkdir(parents=True,exist_ok=True); tmp=p.with_suffix('.part'); tmp.write_text(json.dumps(d,indent=2,default=str),encoding='utf-8'); tmp.replace(p)
def require(p):
    if not p.is_file(): raise FileNotFoundError(p)
    return p

def stats(a,prefix):
    a=np.asarray(a); a=a[np.isfinite(a)]
    return {f'{prefix}_{k}':float(v) for k,v in zip(('mean','min','max','median','p95'),(a.mean(),a.min(),a.max(),np.median(a),np.percentile(a,95)))} if len(a) else {f'{prefix}_{k}':np.nan for k in ('mean','min','max','median','p95')}

def warp(path,shape,tr,crs,method):
    a=np.full(shape,np.nan,dtype='float32')
    with rio.open(require(path)) as src:
        reproject(rio.band(src,1),a,src_nodata=src.nodata,dst_transform=tr,dst_crs=crs,dst_nodata=np.nan,resampling=method)
    return a

def build_static(grid,args):
    old=pd.read_csv(require(LOCAL/'local_gis_features_PROVISIONAL.csv'))
    if old.grid_id.duplicated().any(): raise ValueError('Duplicate old GIS grid IDs')
    old=old.set_index('grid_id')
    rivers=gpd.read_file(require(CLEAN/'Hydrology_Work/MERIT_Independent_Check/merit_hydro_vector_region15_tangier_buffer_fixed.gpkg')).to_crs(32629)
    if not len(rivers): raise ValueError('Empty MERIT network')
    order=next((c for c in rivers if c.lower()=='strmorder'),None)
    if not order: raise ValueError('MERIT stream order missing')
    historical=ROOT/'outputs/historical_gis/landcover_2009_cf.tif'
    mfd_path=CLEAN/'Hydrology_Work/Final_MFD_Test/20261128_151244/upstream_area_mfd_extended_km2.tif'
    rows=[]
    for cell in grid.to_crs(32629).itertuples():
        gid=int(cell.grid_id); geom=cell.geometry
        row={k:old.loc[gid,k] if gid in old.index and k in old else np.nan for k in GIS_FEATURES}
        x0,y0,x1,y1=geom.bounds
        x0=math.floor(x0/30)*30-60; y0=math.floor(y0/30)*30-60
        x1=math.ceil(x1/30)*30+60; y1=math.ceil(y1/30)*30+60
        shape=(round((y1-y0)/30),round((x1-x0)/30)); tr=from_origin(x0,y1,30,30)
        inside=geometry_mask([geom],shape,tr,invert=True)
        lc=warp(args.landcover,shape,tr,'EPSG:32629',Resampling.nearest)
        cci=warp(historical,shape,tr,'EPSG:32629',Resampling.nearest)
        # Local class 0 is unknown, not land or water. Use historical coverage only
        # for missing areas and label that fallback; do not invent current classes.
        current_valid=np.isin(lc,LOCAL_LAND+[80]); hist_valid=np.isin(cci,CCI_LAND+[210])
        fallback=~current_valid & hist_valid
        land=inside & ((current_valid & np.isin(lc,LOCAL_LAND)) | (fallback & np.isin(cci,CCI_LAND)))
        n=int(land.sum())
        if not n: raise ValueError(f'No known land pixels in {gid}')
        for name,local_codes,cci_codes in [('urban',[50],[190]),('forest',[10],CCI_FOREST),('vegetation',LOCAL_VEG,CCI_VEG)]:
            row[name+'_pct']=100*np.sum(land & ((current_valid & np.isin(lc,local_codes)) | (fallback & np.isin(cci,cci_codes))))/n
        dem=warp(args.dem,shape,tr,'EPSG:32629',Resampling.bilinear)
        dem[dem<=-9999]=np.nan
        missing=land & ~np.isfinite(dem)
        # Explicit user-approved zero fill for missing elevation on known land only.
        dem[missing]=0
        row.update(stats(dem[land],'elevation'))
        # Do not compute artificial slope across missing terrain or coastline.
        terrain=dem.copy(); terrain[missing]=np.nan
        dy,dx=np.gradient(terrain,30); slope=np.degrees(np.arctan(np.hypot(dx,dy)))
        if not all(np.isfinite(row[k]) for k in GIS_FEATURES if k.startswith('slope_')):
            row.update(stats(slope[land],'slope'))
        # Retain existing MFD values. For the missing cell sample already calculated MFD raster.
        mfd_keys=[k for k in GIS_FEATURES if k.startswith('mfd_')]
        mfd_cov=float(old.loc[gid,'mfd_valid_pct']) if gid in old.index and 'mfd_valid_pct' in old else np.nan
        mfd_source='existing_cell_indicators'
        if not all(np.isfinite(row[k]) for k in mfd_keys):
            acc=warp(mfd_path,shape,tr,'EPSG:32629',Resampling.nearest)
            v=acc[land]; good=v[np.isfinite(v)&(v>=0)]
            for k,fn in [('mean',np.mean),('median',np.median),('max',np.max),('p95',lambda x:np.percentile(x,95)),('p99',lambda x:np.percentile(x,99))]: row[f'mfd_{k}_km2']=float(fn(good)) if len(good) else np.nan
            mfd_cov=100*len(good)/n; mfd_source='existing_extended_mfd_raster'
        # Harmonize density with the land area used in this extraction.
        clip=gpd.clip(rivers,geom); length=float(clip.length.sum()/1000)
        row.update(river_km=length,drain_km_km2=length/(n*.0009),stream_order_max=pd.to_numeric(clip[order],errors='coerce').max(),stream_order_mean=pd.to_numeric(clip[order],errors='coerce').mean())
        if not all(np.isfinite(row[k]) for k in GIS_FEATURES if k.startswith('dist_m_')):
            # Match the training method: rasterized extended network + Euclidean distance.
            b=geom.buffer(20000).bounds; bx=math.floor(b[0]/30)*30; by=math.floor(b[1]/30)*30; ex=math.ceil(b[2]/30)*30; ey=math.ceil(b[3]/30)*30
            sh=(round((ey-by)/30),round((ex-bx)/30)); bt=from_origin(bx,ey,30,30)
            rr=rivers[rivers.intersects(geom.buffer(20000))]
            if len(rr):
                mask=rasterize(((g,1) for g in rr.geometry),out_shape=sh,transform=bt,all_touched=True,dtype='uint8')
                dist=distance_transform_edt(mask==0,sampling=30).astype('float32'); aligned=np.full(shape,np.nan,dtype='float32')
                reproject(dist,aligned,src_transform=bt,src_crs='EPSG:32629',dst_transform=tr,dst_crs='EPSG:32629',dst_nodata=np.nan,resampling=Resampling.nearest)
                row.update(stats(aligned[land],'dist_m'))
        row.update(grid_id=gid,land_area_km2=n*.0009,dem_zero_filled_pixels=int(missing.sum()),dem_observed_pct=100*(n-missing.sum())/n,mfd_valid_pct=mfd_cov,mfd_source=mfd_source,local_landcover_pct=100*np.sum(land&current_valid)/n,historical_landcover_fallback_pct=100*np.sum(land&fallback)/n,unknown_surface_pct=100*np.sum(inside&~(current_valid|hist_valid))/inside.sum(),landcover_status='UNVERIFIED_CROSSWALK_WITH_2009_FALLBACK',gis_status='EXPERIMENTAL')
        absent=[k for k in GIS_FEATURES if not np.isfinite(row[k]) and not (k.startswith('stream_order_') and length==0)]
        row['input_status']='AVAILABLE' if not absent else 'UNAVAILABLE'
        row['missing_gis_features']=';'.join(absent)
        rows.append(row); log('GIS',gid,row['input_status'],'zero fill',row['dem_zero_filled_pixels'],'MFD',round(mfd_cov,2),'LC fallback',round(row['historical_landcover_fallback_pct'],2))
    return pd.DataFrame(rows).merge(grid.drop(columns='geometry')[['grid_id','longitude','latitude']],on='grid_id',validate='one_to_one')

def windows(series,step,targets):
    if series.index.has_duplicates: raise ValueError('Duplicate rainfall timestamps')
    series=series.sort_index().reindex(pd.date_range(series.index.min(),series.index.max(),freq=f'{step}min'))
    result=pd.DataFrame(index=targets)
    for h in HOURS:
        n=h*60//step; result[f'rainfall_{h}h_mm']=series.rolling(n,min_periods=n).sum().reindex(targets)
    return result

def request_weather(lon,lat):
    for attempt in range(3):
        try:
            r=requests.get(API,params=dict(latitude=lat,longitude=lon,hourly='precipitation',timezone='UTC',past_days=4,forecast_days=5,precipitation_unit='mm',cell_selection='nearest'),timeout=60); r.raise_for_status(); j=r.json()
            if j.get('utc_offset_seconds')!=0 or j['hourly_units']['precipitation']!='mm': raise ValueError('Weather units/timezone mismatch')
            return j
        except (requests.RequestException,ValueError,KeyError):
            if attempt==2: raise
            time.sleep(2**attempt)

def live_inputs(static,run):
    issue=pd.Timestamp.now(tz='UTC'); targets=pd.date_range(issue.ceil('h'),periods=72,freq='h')
    parts=[]; errors=[]
    for r in static.itertuples():
        try:
            j=request_weather(r.longitude,r.latitude)
            save_json(j,run/'weather_raw'/f'{r.grid_id}.json')
            series=pd.Series(pd.to_numeric(pd.Series(j['hourly']['precipitation']),errors='coerce').to_numpy(),index=pd.to_datetime(j['hourly']['time'],utc=True)); series=series.where(np.isfinite(series)&(series>=0))
            d=windows(series,60,targets).reset_index(names='valid_at_utc'); d['grid_id']=r.grid_id; d['retrieved_at_utc']=pd.Timestamp.now(tz='UTC').isoformat(); d['weather_latitude']=j['latitude']; d['weather_longitude']=j['longitude']; parts.append(d)
            log('Open-Meteo',r.grid_id,len(d),'hours')
        except Exception as e:
            errors.append(dict(grid_id=r.grid_id,error=str(e))); d=pd.DataFrame({'valid_at_utc':targets,'grid_id':r.grid_id}); parts.append(d); log('Weather unavailable',r.grid_id,e)
    save_json(errors,run/'weather_errors.json')
    return pd.concat(parts,ignore_index=True).merge(static,on='grid_id',validate='many_to_one').assign(weather_source='Open-Meteo',forecast_run_utc=issue.isoformat())

def infer(d,model,manifest):
    d=d.copy(); d['flood_score']=np.nan; d['classification']='UNAVAILABLE'; d['model_version']=manifest['version']; d['prediction_status']='EXPERIMENTAL'; d['public_alert_enabled']=False
    for c in RAIN_FEATURES:
        if c not in d:d[c]=np.nan
    good=d.input_status.eq('AVAILABLE') & np.isfinite(d[RAIN_FEATURES]).all(axis=1)
    if good.any():
        validate_inputs(d.loc[good].copy())
        x=d.loc[good,FEATURES].astype(float)
        score=model.predict_proba(x)[:,1]
        if not np.isfinite(score).all() or ((score<0)|(score>1)).any(): raise ValueError('Invalid model scores')
        d.loc[good,'flood_score']=score; d.loc[good,'classification']=np.where(score>=float(manifest['threshold']),'ELEVATED_EXPERIMENTAL','BELOW_MODEL_THRESHOLD')
    return apply_activation(d)

def apply_activation(d):
    d=d.copy()
    rain=d[RAIN_FEATURES].apply(pd.to_numeric,errors='coerce')
    valid=np.isfinite(rain).all(axis=1)&rain.ge(0).all(axis=1)&rain.diff(axis=1).iloc[:,1:].ge(-1e-8).all(axis=1)&d.flood_score.notna()
    r1,r3,r12=[rain[f'rainfall_{h}h_mm'] for h in (1,3,12)]
    dry=rain.eq(0).all(axis=1)
    level=np.select([~valid,dry,(r1>=37.2)|(r3>=51.3),(r12>=30)|(r1>=27.5)|(r3>=38.7),r12>10],[-1,0,4,3,2],default=1)
    d['rainfall_screening_level']=level
    labels={-1:'UNAVAILABLE',0:'NO_RAINFALL_TRIGGER',1:'LIGHT_RAINFALL',2:'MONITORING',3:'HEAVY_RAINFALL',4:'EXTREME_RAINFALL'}
    d['meteorological_activation']=pd.Series(level,index=d.index).map(labels)
    candidate=(level>=3)&d.classification.eq('ELEVATED_EXPERIMENTAL')
    d['hazard_display_status']=np.select([level<0,level==0,level==1,level==2,candidate&(level==4),candidate,level>=3],['UNAVAILABLE','NO_RAINFALL_TRIGGER','LIGHT_RAINFALL','MONITORING','EXTREME_EXPERIMENTAL','ELEVATED_EXPERIMENTAL','HEAVY_RAIN_BELOW_MODEL_THRESHOLD'],default='UNAVAILABLE')
    d['alert_candidate']=candidate
    d['public_alert_enabled']=False
    return d

def activation_self_test():
    cases=[([0]*7,.99,0,False),([1,2,3,4,5,7,10],.99,1,False),([2,5,8,15,20,25,30],.99,2,False),([15,30,45,60,80,100,120],.99,3,True),([30,60,90,120,160,200,250],.99,4,True),([15,30,45,60,80,100,120],.1,3,False),([np.nan]*7,np.nan,-1,False),([1,2,3,30,30,30,30],.99,3,True),([37.2]*7,.99,4,True)]
    fixture=pd.DataFrame([{**dict(zip(RAIN_FEATURES,r)), 'flood_score':score,'classification':'ELEVATED_EXPERIMENTAL' if score>=.5 else 'BELOW_MODEL_THRESHOLD'} for r,score,_,_ in cases])
    result=apply_activation(fixture)
    assert result.rainfall_screening_level.tolist()==[x[2] for x in cases]
    assert result.alert_candidate.tolist()==[x[3] for x in cases]
    assert result.flood_score.equals(fixture.flood_score)
    assert not result.public_alert_enabled.any()
    log('Activation software checks: PASS (9 cases)')

def export_maps(d,grid,run,name):
    # Use actual grid geometry, never invented flood extents. Date strings for GIS compatibility.
    g=grid[['grid_id','geometry']].merge(d,on='grid_id',validate='one_to_many')
    for c in g.columns:
        if c!='geometry' and pd.api.types.is_datetime64_any_dtype(g[c]):g[c]=g[c].astype(str)
    g=g.to_crs(4326); save_csv(pd.DataFrame(g.drop(columns='geometry')),run/f'{name}.csv')
    g.to_file(run/f'{name}.gpkg',layer=name,driver='GPKG',index=False)
    g.to_file(run/f'{name}.geojson',driver='GeoJSON',index=False)
    return g

def commune_summary(g,run):
    commune_path=CLEAN/'communes_26191.gpkg'
    if not commune_path.exists(): commune_path=ROOT/'data/floods/communes_26191.gpkg'
    communes=gpd.read_file(require(commune_path)).to_crs(4326)
    code=next((x for x in communes.columns if x.lower()=='iso'),None)
    if not code: raise ValueError('Commune iso field missing')
    # Intersect grid with communes; report maximum score, not an invented probability.
    hybrid_fields=['gis_susceptibility','rainfall_indicator','experimental_hazard_index']
    communes=communes.rename(columns={code:'commune_code'})
    code='commune_code'
    inter=gpd.overlay(g[['grid_id','valid_at_utc','flood_score','meteorological_activation','rainfall_screening_level','alert_candidate','geometry']+hybrid_fields],communes[[code,'geometry']],how='intersection',keep_geom_type=True)
    inter=inter.to_crs(32629); inter['area']=inter.area; inter=inter[inter.area>0]
    inter['valid_area']=inter.area.where(inter.flood_score.notna(),0)
    s=inter.groupby([code,'valid_at_utc'],dropna=False).agg(flood_score=('flood_score','max'),area=('area','sum'),valid_area=('valid_area','sum'),cells=('grid_id','nunique')).reset_index()
    flags=inter.assign(unavailable=inter.rainfall_screening_level.lt(0),candidate_level=inter.rainfall_screening_level.where(inter.alert_candidate,-1)).groupby([code,'valid_at_utc'],dropna=False).agg(rainfall_screening_level=('rainfall_screening_level','max'),unavailable=('unavailable','any'),candidate_level=('candidate_level','max')).reset_index()
    s=s.merge(flags,on=[code,'valid_at_utc'],validate='one_to_one')
    for field in hybrid_fields:
        inter['_valid_hybrid_area']=inter.area.where(inter[field].notna(),0)
        h=inter.groupby([code,'valid_at_utc']).agg(**{field:(field,'max'),field+'_valid_area':('_valid_hybrid_area','sum')}).reset_index()
        s=s.merge(h,on=[code,'valid_at_utc'],validate='one_to_one')
        coverage=field+'_coverage_pct'
        s[coverage]=100*s[field+'_valid_area']/s.area
        s.loc[s[coverage]<99.999,field]=np.nan
        s=s.drop(columns=[field+'_valid_area'])
    s['hybrid_aggregation']='maximum_intersecting_cell_index'
    s['hybrid_status']=np.select([s.experimental_hazard_index.isna(),s.experimental_hazard_index.eq(0)],['UNAVAILABLE_OR_REVIEW','NO_RAINFALL_TRIGGER'],default='EXPERIMENTAL_REVIEW_REQUIRED')
    level=s.rainfall_screening_level.where(~s.unavailable,-1)
    s['rainfall_screening_level']=level
    s['meteorological_activation']=level.map({-1:'UNAVAILABLE',0:'NO_RAINFALL_TRIGGER',1:'LIGHT_RAINFALL',2:'MONITORING',3:'HEAVY_RAINFALL',4:'EXTREME_RAINFALL'})
    s['alert_candidate']=(s.candidate_level>=3)&~s.unavailable
    s['hazard_display_status']=np.select([s.unavailable,level==0,level==1,level==2,s.candidate_level==4,s.alert_candidate,level>=3],['UNAVAILABLE','NO_RAINFALL_TRIGGER','LIGHT_RAINFALL','MONITORING','EXTREME_EXPERIMENTAL','ELEVATED_EXPERIMENTAL','HEAVY_RAIN_BELOW_MODEL_THRESHOLD'],default='UNAVAILABLE')
    s['public_alert_enabled']=False
    s=s.drop(columns=['candidate_level','unavailable'])
    s['coverage_pct']=100*s.valid_area/s.area; s['aggregation']='maximum_intersecting_cell_score'; s['prediction_status']='EXPERIMENTAL'; s['model_version']=VERSION
    s.loc[s.coverage_pct<99.999,'flood_score']=np.nan
    s.loc[s.coverage_pct<99.999,['meteorological_activation','hazard_display_status']]='UNAVAILABLE'
    s.loc[s.coverage_pct<99.999,'alert_candidate']=False
    s.loc[s.coverage_pct<99.999,'rainfall_screening_level']=-1
    cg=communes[[code,'geometry']].merge(s,on=code,validate='one_to_many'); cg.to_file(run/'commune_forecast.geojson',driver='GeoJSON',index=False); save_csv(s,run/'commune_forecast.csv')

def threshold_report(run):
    d=pd.read_csv(require(ROOT/'outputs/evaluation/out_of_fold_predictions.csv')); d=d[d.model.str.lower()=='xgboost']; rows=[]
    for threshold in np.arange(.1,1,.1):
        for event,g in d.groupby('event_id'):
            y=g.observed; pred=g.flood_score>=threshold
            rows.append(dict(event_id=event,threshold=round(float(threshold),2),precision=precision_score(y,pred,zero_division=0),recall=recall_score(y,pred,zero_division=0),f1=f1_score(y,pred,zero_division=0)))
    save_csv(pd.DataFrame(rows),run/'threshold_diagnostics.csv')
    # Keep frozen threshold; no arbitrary four-level categories or operational warnings.

def reconstruct(static,grid,model,manifest,run,args):
    import earthaccess, h5py
    inventory=pd.read_csv(require(RAW/'PAST_FLOODS.csv'),sep=None,engine='python',encoding='utf-8-sig')
    inventory['latitude']=pd.to_numeric(inventory.latitude,errors='coerce'); inventory['longitude']=pd.to_numeric(inventory.longitude,errors='coerce')
    inventory=inventory.dropna(subset=['latitude','longitude']); inventory=inventory[inventory.latitude.between(-90,90)&inventory.longitude.between(-180,180)]
    events=inventory.groupby('event_id',sort=False); ids=list(events.groups) if args.all_events else [args.event]
    result=[]; cache=OUT/'imerg_cache'; cache.mkdir(parents=True,exist_ok=True)
    auth=earthaccess.login(strategy='environment')
    if not auth.authenticated: raise RuntimeError('Earthdata environment authentication failed')
    for eid in ids:
        try:
            group=events.get_group(eid); dates=group.event_start_date.astype(str).str.strip(); exact=dates[dates.str.fullmatch(r'\d{4}-\d{2}-\d{2}')].unique()
            if len(exact)!=1: raise ValueError('No unique day-resolved event start')
            cutoff=pd.Timestamp(exact[0],tz='UTC'); start=cutoff-pd.Timedelta(hours=72)
            wanted=pd.date_range(start+pd.Timedelta(minutes=30),cutoff,freq='30min')
            event_dir=run/'validation'/re.sub(r'[^A-Za-z0-9_-]','_',str(eid)); event_dir.mkdir(parents=True,exist_ok=True)
            points=gpd.GeoDataFrame(group,geometry=gpd.points_from_xy(group.longitude,group.latitude),crs=4326)
            # Keep only observations inside the study footprint; don't use coordinates for training.
            points=points[points.intersects(grid.geometry.union_all())].copy()
            # Explicit false outside-study flags are excluded if present.
            if 'inside_terralert_study_area' in points: points=points[~points.inside_terralert_study_area.astype(str).str.lower().isin(['false','0','no','non'])]
            if not len(points): raise ValueError('No local inventory observations')
            points.to_file(event_dir/'observations.gpkg',driver='GPKG',layer='observations',index=False)
            granules=earthaccess.search_data(short_name='GPM_3IMERGHH',version='07',temporal=(start.strftime('%Y-%m-%dT%H:%M:%S'),(cutoff-pd.Timedelta(seconds=1)).strftime('%Y-%m-%dT%H:%M:%S')),bounding_box=tuple(grid.total_bounds),count=200)
            data={}; wanted_set=set(wanted)
            for granule in granules:
                links=granule.data_links(); filename=links[0].split('/')[-1]; match=re.search(r'\.(\d{8})-S(\d{6})-E\d{6}',filename)
                if not match: continue
                t=pd.to_datetime(match[1]+match[2],format='%Y%m%d%H%M%S',utc=True)+pd.Timedelta(minutes=30)
                if t not in wanted_set: continue
                if t in data: raise ValueError(f'Duplicate IMERG interval {t}')
                p=cache/filename
                if not p.exists():
                    paths=earthaccess.download([granule],str(cache)); p=Path(paths[0]) if paths else p
                with h5py.File(p,'r') as f:
                    z=f['Grid']; lon=z['lon'][:]; lat=z['lat'][:]; rain=z['precipitation']
                    if rain.shape!=(1,len(lon),len(lat)):raise ValueError('Unexpected IMERG array dimensions')
                    values=[]
                    for r in static.itertuples():
                        x=int(np.argmin(abs(lon-r.longitude))); y=int(np.argmin(abs(lat-r.latitude))); v=float(rain[0,x,y]); values.append(v*.5 if np.isfinite(v) and v>=0 else np.nan)
                    data[t]=values
                if len(data)%24==0:log('IMERG',eid,len(data),'/144')
            if set(data)!=wanted_set: raise ValueError(f'Incomplete IMERG timeline: {len(data)}/144')
            matrix=pd.DataFrame.from_dict(data,orient='index',columns=static.grid_id).sort_index()
            records=[]
            for gid in matrix:
                f=windows(matrix[gid],30,pd.DatetimeIndex([cutoff])).reset_index(names='valid_at_utc'); f['grid_id']=gid; records.append(f)
            d=pd.concat(records,ignore_index=True).merge(static,on='grid_id',validate='one_to_one').assign(weather_source='NASA IMERG Final V07',event_id=eid,validation_status='QUALITATIVE_VISUAL_ONLY',static_temporal_support='LOCAL_STATIC_NOT_EVENT_YEAR')
            predicted=infer(d,model,manifest); export_maps(predicted,grid,event_dir,'historical_hazard'); result.append(dict(event_id=eid,status='READY_FOR_VISUAL_REVIEW',cutoff=str(cutoff),observations=len(points),available_cells=int(predicted.flood_score.notna().sum())))
        except Exception as e:result.append(dict(event_id=eid,status='FAILED_OR_UNSUITABLE',error=str(e))); log('Validation',eid,e)
    save_json(result,run/'validation_manifest.json'); return result

def prepare_package(run,static):
    dest=run/'GitHub_Ready_REVIEW_FIRST'
    def copy(src,relative):
        if src.is_file():
            dst=dest/relative; dst.parent.mkdir(parents=True,exist_ok=True); shutil.copy2(src,dst)
    copy(Path(__file__),Path('complete_flood_pipeline.py'))
    for src in (ROOT/'flood_ml').rglob('*'):
        if src.is_file() and src.suffix in ('.py','.md','.txt') and '__pycache__' not in src.parts:copy(src,src.relative_to(ROOT))
    for src in (ROOT/'outputs/models'/VERSION).glob('*'):
        if src.name in ('flood_model.joblib','model_manifest.json'):copy(src,src.relative_to(ROOT))
    for src in (ROOT/'outputs/evaluation').glob('*.csv'):copy(src,src.relative_to(ROOT))
    for name in ('local_prediction_grid.gpkg','local_prediction_grid.csv'):copy(LOCAL/name,Path('outputs/local_prediction')/name)
    copy(OUT/'local_static_EXPERIMENTAL.csv',Path('outputs/flood_delivery/local_static_EXPERIMENTAL.csv'))
    copy(CLEAN/'communes_26191.gpkg',Path('data/floods/communes_26191.gpkg'))
    for name in ('flood_forecast.geojson','commune_forecast.geojson','commune_forecast.csv','experimental_alert_candidates.csv','threshold_diagnostics.csv','validation_manifest.json'):
        copy(run/name,Path('data/floods/forecasts')/name)
    copy(run/'PIPELINE_REPORT.md',Path('docs/FLOOD_FORECAST_PIPELINE.md'))
    (dest/'REVIEW_BEFORE_PUSH.md').write_text('Experimental handoff only. Verify visual validation in QGIS and repository compatibility before opening a PR. No credentials, raw IMERG or manual inventory are included. To rerun live forecasts: python complete_flood_pipeline.py --forecast-only --reuse-static. Static rebuild and historical reconstruction require the original workspace GIS files and Earthdata access. Do not publish alerts.\n',encoding='utf-8')
    log('Prepared staging folder:',dest)


def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument('--landcover',type=Path,default=RAW/'occupation_sol.tif'); p.add_argument('--dem',type=Path,default=RAW/'DEM.tif'); p.add_argument('--event',default='E2022'); p.add_argument('--all-events',action='store_true'); p.add_argument('--forecast-only',action='store_true',help='Repeat live forecast without historical downloads'); p.add_argument('--reuse-static',action='store_true',help='Reuse previously generated static file explicitly'); args=p.parse_args()
    run=OUT/'runs'/stamp(); run.mkdir(parents=True); status={}; errors={}
    def stage(name,fn):
        log('\n===',name,'===')
        try: value=fn(); status[name]='SUCCESS'; return value
        except Exception as e: status[name]='FAILED'; errors[name]=str(e); log('FAILED:',e); return None
        finally: save_json({'stages':status,'errors':errors,'public_alerts_enabled':False},run/'run_status.json')
    grid=gpd.read_file(require(LOCAL/'local_prediction_grid.gpkg')).to_crs(4326)
    if len(grid)!=19 or grid.grid_id.duplicated().any() or not grid.is_valid.all(): raise ValueError('Expected 19 unique valid grid cells')
    if not {'longitude','latitude'}.issubset(grid.columns):grid=grid.merge(pd.read_csv(require(LOCAL/'local_prediction_grid.csv'))[['grid_id','longitude','latitude']],on='grid_id',validate='one_to_one')
    manifest,path=verify_model(ROOT/'outputs/models'/VERSION); model=joblib.load(path)
    static_path=OUT/'local_static_EXPERIMENTAL.csv'
    def static_stage():
        s=pd.read_csv(require(static_path)) if args.reuse_static else build_static(grid,args)
        if set(s.grid_id)!=set(grid.grid_id) or s.grid_id.duplicated().any():raise ValueError('Static grid mismatch')
        save_csv(s,static_path); save_csv(s,run/'local_static.csv'); return s
    static=stage('local_GIS',static_stage)
    stage('activation_software_checks',activation_self_test)
    stage('threshold_diagnostics',lambda:threshold_report(run))
    if static is not None:
        def forecast():
            inputs=live_inputs(static,run); save_csv(inputs,run/'forecast_inputs.csv'); d=infer(inputs,model,manifest); d=weighted_assessment(d,static,rainfall_weight=0.60); g=export_maps(d,grid,run,'flood_forecast'); save_csv(d[d.alert_candidate],run/'experimental_alert_candidates.csv')
            log('Forecast rows',len(d),'available',d.flood_score.notna().sum())
            log('Meteorological activation:',d.meteorological_activation.value_counts().to_dict())
            log('Experimental alert candidates:',int(d.alert_candidate.sum()))
            if not d.flood_score.notna().any(): raise ValueError('No valid predictions; unavailable map retained')
            if d.flood_score.isna().any(): status['forecast_coverage']='PARTIAL'
            return g
        g=stage('live_forecast',forecast)
        if g is not None:stage('commune_map',lambda:commune_summary(g,run))
        if not args.forecast_only:
            result=stage('historical_validation_preparation',lambda:reconstruct(static,grid,model,manifest,run,args))
            if result is not None and not all(r['status']=='READY_FOR_VISUAL_REVIEW' for r in result):status['historical_validation_preparation']='PARTIAL_OR_FAILED'
        else:status['historical_validation_preparation']='SKIPPED_BY_REQUEST'
    else:status['live_forecast']='BLOCKED_BY_GIS'; status['historical_validation_preparation']='BLOCKED_BY_GIS'
    stage('existing_automated_tests',lambda:subprocess.run([sys.executable,'-m','pytest','flood_ml/tests','-v'],cwd=ROOT,check=True))
    status['scientific_visual_review']='PENDING_HUMAN_REVIEW'; status['backend_frontend']='PENDING_TEAM_INTEGRATION'; status['github_push']='NOT_PERFORMED'
    report=f'''# TERRALERT experimental flood pipeline\n\nModel: {VERSION}. Frozen binary threshold: {manifest['threshold']}. No public alerts.\n\nRun: {run.name}\n\nStages: {json.dumps(status,indent=2)}\n\n- Existing 34-predictor model, no retraining or MFD recomputation.\n- Missing known-land elevation is replaced by zero and counted.\n- Local land-cover class crosswalk is UNVERIFIED; uncovered areas use flagged 2009 fallback only for this prototype, not approved operational use. Existing MFD and slope/distance statistics may have different masks.\n- Open-Meteo preceding-hour sums, rolling 1/3/6/12/24/48/72h ending at valid time. Antecedent API values are weather-model estimates, not verified observations. Forecast/IMERG domain transfer and exact flood timing not validated.\n- Scores are uncalibrated; elevated means above frozen model threshold, not an official warning. Raw scores remain unchanged. Provisional rainfall screening: DGM ONEE bulletin 10/30 mm per 12h (https://extranet.marocmeteo.ma/ftp/catalogues/onep/generale/Special_ONEP_48H.pdf); Pepin and Hammouda 2012 Table 3 (https://www.agrimaroc.org/index.php/Actes_IAVH2/article/view/279), 2-year and 10-year IDF depths at 1h and 3h. These are meteorological screening references, not validated flood thresholds. Alert candidates require level >=3 and model score >= frozen threshold. No public alerts. Long-duration saturation and sub-hourly bursts are not fully represented. Use hazard_display_status, not raw flood_score, for the warning layer. This screening does not fix the model or rule out other flood mechanisms.\n- Maps show full prediction grid cells, not inundation boundaries. Commune maximum score is an experimental aggregation.\n- Historical maps use present/provisional local static predictors; PAST_FLOODS is visual-only, not used in threshold selection or quantitative scoring. No automatic scientific approval.\n- Three training events; spatial independence incomplete; prior coastal GIS consistency unresolved.\n- For repeat live runs: python complete_flood_pipeline.py --forecast-only --reuse-static. Schedule only after review.\n- Team integration: consume flood_forecast.geojson or commune_forecast.geojson by valid_at_utc, expose raw scores, hazard_display_status, meteorological_activation, model version, coverage and unavailable status; never publish automatic warnings.\n'''
    (run/'PIPELINE_REPORT.md').write_text(report,encoding='utf-8')
    if static is not None and not args.forecast_only:stage('github_package_preparation',lambda:prepare_package(run,static))
    save_json({'stages':status,'errors':errors,'public_alerts_enabled':False},run/'run_status.json'); log('\nOUTPUT:',run); log(json.dumps(status,indent=2)); log('VISUAL REVIEW REQUIRED BEFORE PUSH')
    return 1 if any(v in ('FAILED','PARTIAL_OR_FAILED','BLOCKED_BY_GIS') for v in status.values()) else 0
if __name__=='__main__':sys.exit(main())
