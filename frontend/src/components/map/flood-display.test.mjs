import assert from 'node:assert/strict';
import { test } from 'node:test';
import { floodClass, selectTime, verifiedMap } from './flood-display.mjs';
const t = '2026-12-01T01:00:00+00:00';
const meta = {run_id:'live',model_version:'v1',future_timestamps:[t]};
const frame = {run_id:'live',valid_at_utc:t,type:'FeatureCollection',freshness:'fresh',public_alerts_enabled:false,
  features:Array.from({length:11}, (_,i)=>({geometry:{type:'Polygon'},properties:{valid_at_utc:t,model_version:'v1',public_alert_enabled:false,hazard_display_status:'NO_RAINFALL_TRIGGER',flood_score:.99}}))};
test('dry status is not derived from raw score',()=>assert.equal(floodClass(frame.features[0].properties.hazard_display_status)[0],'No rainfall trigger'));
test('unknown status is unavailable',()=>assert.equal(floodClass('UNKNOWN')[0],'Unavailable'));
test('select future hour only',()=>{assert.equal(selectTime(meta,'expired'),t); assert.equal(selectTime({future_timestamps:[]},t),'');});
test('valid complete forecast',()=>assert.equal(verifiedMap(frame,meta,'commune',t),frame));
test('reject mismatched run, time, incomplete frame and expired frame',()=>{for(const data of [{...frame,run_id:'old'},{...frame,valid_at_utc:'old'},{...frame,features:[]},{...frame,freshness:'expired'}])assert.equal(verifiedMap(data,meta,'commune',t),null);});
test('reject public warnings and wrong model',()=>{for(const change of [{public_alert_enabled:true},{model_version:'wrong'}]){const features=frame.features.map(f=>({...f,properties:{...f.properties,...change}}));assert.equal(verifiedMap({...frame,features},meta,'commune',t),null);}});

import { floodSummary, nextCommuneCode, outsideMaskPath } from './flood-display.mjs';
test('click selected commune toggles off; focus stays selected', () => {
  assert.equal(nextCommuneCode('A','A'), null); assert.equal(nextCommuneCode('A','B'), 'B'); assert.equal(nextCommuneCode('A','A',true),'A');
});
test('summary uses screening not model score; delayed forecast not quiet', () => {
  const feed = { meta: {...meta,freshness:'fresh'}, data: frame };
  assert.equal(floodSummary(feed,null,'01:00').label,'No rainfall trigger');
  assert.equal(floodSummary({...feed,meta:{...meta,freshness:'stale'}},null,'01:00').label,'Forecast delayed');
  assert.equal(floodSummary(feed,'unknown','01:00').state,'unavailable');
  const data = {...frame,features:frame.features.map((f,i)=>i ? f : {...f,properties:{...f.properties,hazard_display_status:'ELEVATED_EXPERIMENTAL'}})};
  assert.equal(floodSummary({...feed,data},null,'01:00').state,'signal');
});
test('exterior mask preserves polygon holes; absent geometry has no mask', () => {
  const ring = [[1,1],[9,1],[9,9],[1,1]];
  const hole = [[2,2],[3,2],[3,3],[2,2]];
  const data = {features:[{geometry:{type:'Polygon',coordinates:[ring,hole]}}]};
  const path = outsideMaskPath(data,100,100,p=>p);
  assert.equal(path.split('M ').length-1,3); assert.equal(outsideMaskPath(null,100,100,p=>p),null);
});
