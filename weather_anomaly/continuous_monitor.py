"""Season-matched drift monitoring and shadow retraining of Isolation Forest.
The approved release is never overwritten; statistical proxies are not ground truth.
"""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from scipy.stats import ks_2samp
from sklearn.ensemble import IsolationForest
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

WINDOW=30
MIN_EXTENSION_DAYS=90
KS_LIMIT=0.25  # Proposed screening policy, not a hazard or model cutoff.
FLAG_SHIFT_LIMIT=0.10


def metrics(frame, model, features, cutoff):
    scores=np.asarray(model.score_samples(frame[features].to_numpy(dtype=float)))
    if not len(scores) or not np.isfinite(scores).all(): raise ValueError('Invalid scores')
    return scores, {'records':len(scores),'mean_score':float(scores.mean()),'flagged_share':float((scores<=cutoff).mean())}


def assess_window(frame, reference, model, features, cutoff):
    # Match calendar months and their proportions; compare distinct feature records.
    ref_parts=[]; now_parts=[]
    for month, current in frame.groupby('month'):
        ref=reference[reference.month==month]
        if len(ref)<len(current): raise ValueError('Insufficient seasonal reference')
        # Deterministic sampling without replacement, equal month weights.
        ref_parts.append(ref.sample(n=len(current),random_state=42+int(month)))
        now_parts.append(current)
    ref=pd.concat(ref_parts); current=pd.concat(now_parts)
    old_scores,old=metrics(ref,model,features,cutoff); new_scores,new=metrics(current,model,features,cutoff)
    feature_ks={key:float(ks_2samp(ref[key],current[key]).statistic) for key in features}
    score_ks=float(ks_2samp(old_scores,new_scores).statistic)
    shift=abs(new['flagged_share']-old['flagged_share'])
    # Require multiple feature shifts or score shift AND a changed flagged share.
    drift=(sum(v>=KS_LIMIT for v in feature_ks.values())>=2 or score_ks>=KS_LIMIT) and shift>=FLAG_SHIFT_LIMIT
    return {'start':str(current.date.min().date()),'end':str(current.date.max().date()),'reference':old,'current':new,
            'feature_ks':feature_ks,'score_ks':score_ks,'flagged_share_shift':shift,'drift_detected':bool(drift)}


def proxy_metrics(frame, weather, model, features, cutoff):
    """Existing documented extreme reference definitions, not hazard labels."""
    train=weather[weather.date.dt.year.between(2001,2020)].copy(); train['month']=train.date.dt.month
    hot=train.groupby(['commune','month']).temperature_max_c.quantile(.95).rename('hot')
    cold=train.groupby(['commune','month']).temperature_min_c.quantile(.05).rename('cold')
    rain=train[train.precipitation_mm>=1].groupby('commune').precipitation_mm.quantile(.95).rename('heavy')
    data=frame.merge(pd.concat([hot,cold],axis=1).reset_index(),on=['commune','month'],validate='many_to_one').merge(rain.reset_index(),on='commune',validate='many_to_one')
    if len(data)!=len(frame) or data[['hot','cold','heavy']].isna().any().any(): raise ValueError('Incomplete proxy coverage')
    scores,summary=metrics(data,model,features,cutoff); flags=scores<=cutoff
    for name,mask in [('heat',data.temperature_max_c>data.hot),('cold',data.temperature_min_c<data.cold),('rain',data.precipitation_mm>data.heavy)]:
        count=int(mask.sum()); summary[name]={'reference_count':count,'flagged_count':int((mask&flags).sum()),'overlap':float((mask&flags).sum()/count) if count else None}
    return summary


def comparison_gate(champion,candidate):
    """A conservative research screen; passing never authorizes deployment."""
    reasons=[]
    for split in champion:
        old,new=champion[split],candidate[split]
        if abs(new['flagged_share']-old['flagged_share'])>.02: reasons.append(f'{split}: flag share changed by >2 percentage points')
        for kind in ('heat','cold','rain'):
            if old[kind]['reference_count']<10: reasons.append(f'{split}: insufficient {kind} proxy observations'); continue
            if new[kind]['overlap'] is None or new[kind]['overlap']<old[kind]['overlap']-.05:
                reasons.append(f'{split}: {kind} proxy overlap deteriorated')
    return {'status':'review_required' if not reasons else 'screen_failed','reasons':reasons,'automatic_promotion':False}


def train_shadow(weather, all_rows, unique, model, features, cutoff, end, destination):
    # Keep 2021–2025 historical validation/test data out of fit. Hold out latest 30 new days.
    split=end-pd.Timedelta(days=WINDOW-1)
    training=unique[unique.date.dt.year.between(2001,2020) | ((unique.date.dt.year>=2026)&(unique.date<split))]
    holdouts={'historical_test':all_rows[all_rows.date.dt.year.between(2024,2025)],
              'recent_holdout':all_rows[all_rows.date>=split]}
    if training[training.date.dt.year>=2026].date.nunique()<MIN_EXTENSION_DAYS-WINDOW or any(x.empty for x in holdouts.values()):
        raise ValueError('Insufficient disjoint training or holdout coverage')
    candidate=Pipeline([('scaler',StandardScaler()),('isolation_forest',IsolationForest(n_estimators=100,max_samples=256,contamination='auto',random_state=42,n_jobs=1))])
    candidate.fit(training[features].to_numpy(dtype=float))
    before={k:proxy_metrics(v,weather,model,features,cutoff) for k,v in holdouts.items()}
    after={k:proxy_metrics(v,weather,candidate,features,cutoff) for k,v in holdouts.items()}
    gate=comparison_gate(before,after)
    destination.mkdir(parents=True,exist_ok=True)
    path=destination/'candidate.joblib'; temp=destination/'candidate.tmp'; joblib.dump(candidate,temp); temp.replace(path)
    return {**gate,'model_file':path.name,'model_sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
            'training_records':len(training),'new_training_through':str((split-pd.Timedelta(days=1)).date()),
            'holdout_start':str(split.date()),'holdout_end':str(end.date()),'score_method':'score_samples','cutoff':cutoff,
            'champion_metrics':before,'candidate_metrics':after,'independent_validation':'pending'}


def run_monitor(root, run_id):
    from backend.app.scientific_archive import MODEL_HASH, WEATHER_HASH, WEATHER_PATH, weather_archive
    from backend.app.scientific_publication import publish, artifact
    from scripts.daily_anomaly_feed import load_extension
    from weather_anomaly.features import FEATURES, load_weather, prepare_features
    from weather_anomaly.versioning import verify_manifest
    weather_archive()  # Validate the approved historical release before reading features.
    manifest=verify_manifest(root/'weather_anomaly/.local/model_manifest.json')
    if manifest['model_sha256']!=MODEL_HASH or manifest['model_version']!='1.0.0' or manifest['features']!=FEATURES:
        raise ValueError('Unapproved model release')
    extension,checksum,end=load_extension()
    result={'model_version':manifest['model_version'],'model_sha256':MODEL_HASH,'historical_input_sha256':WEATHER_HASH,
            'extension_sha256':checksum,'data_through':end.isoformat(),'generated_at_utc':datetime.now(timezone.utc).isoformat(),
            'policy':{'window_days':WINDOW,'min_extension_days':MIN_EXTENSION_DAYS,'ks_screening_limit':KS_LIMIT,
                      'flag_share_shift_limit':FLAG_SHIFT_LIMIT,'automatic_promotion':False},
            'independent_performance_validation':'unavailable','candidate':None,'windows':[]}
    if extension is None:
        return {**result,'status':'awaiting_observations'}
    result['new_observations']=len(extension)
    if extension.date.nunique()<2*WINDOW:
        return {**result,'status':'collecting_baseline_window'}
    weather=pd.concat([load_weather(WEATHER_PATH),extension],ignore_index=True).sort_values(['commune','date'])
    all_rows,unique=prepare_features(weather)
    champion=joblib.load(root/'weather_anomaly/.local'/manifest['model_file']); cutoff=float(manifest['anomaly_threshold'])
    reference=unique[unique.date.dt.year.between(2001,2020)]
    end=pd.Timestamp(end)
    for offset in (WINDOW,0):
        last=end-pd.Timedelta(days=offset); first=last-pd.Timedelta(days=WINDOW-1)
        selected=unique[unique.date.between(first,last)]
        result['windows'].append(assess_window(selected,reference,champion,FEATURES,cutoff))
    persistent=all(w['drift_detected'] for w in result['windows'])
    result['status']='drift_detected' if persistent else 'no_persistent_drift'
    if persistent and extension.date.nunique()>=MIN_EXTENSION_DAYS:
        # Deduplicate identical-data candidate fits; keep artifacts outside approved model directory.
        directory=root/'logs/science/candidates'/checksum
        record=directory/'candidate.json'
        if record.exists():
            candidate=json.loads(record.read_text(encoding='utf-8'))
            if candidate.get('model_sha256')!=hashlib.sha256((directory/'candidate.joblib').read_bytes()).hexdigest():
                raise ValueError('Candidate integrity mismatch')
        else:
            candidate=train_shadow(weather,all_rows,unique,champion,FEATURES,cutoff,end,directory)
            candidate.update({'parent_model_sha256':MODEL_HASH,'extension_sha256':checksum,'candidate_id':checksum[:12]})
            publish(record,candidate)
        result['candidate']={**candidate,'artifact':artifact(root,directory/'candidate.joblib')}
    return result
