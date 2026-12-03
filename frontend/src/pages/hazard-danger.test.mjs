import test from 'node:test';
import assert from 'node:assert/strict';
import {hazardDanger} from './hazard-danger.mjs';
test('fire keeps its native FWI band',()=>assert.equal(hazardDanger('wildfire',{state:'quiet',peak:{level:'Moderate'}}).label,'Moderate'));
test('flood keeps its screening classification',()=>assert.equal(hazardDanger('flood',{state:'signal',screeningStatus:'EXTREME_EXPERIMENTAL'}).label,'Extreme'));
test('thermal crossings and potential events do not invent severity',()=>{
 assert.equal(hazardDanger('coldwave',{state:'signal',crossings:[{}]}).label,'Below event threshold');
 assert.equal(hazardDanger('heatwave',{state:'signal',events:[{prospective_assessment:'CURRENT_DAY_DEPENDENT_INSUFFICIENT_FUTURE_DAYS'}]}).label,'Potential event');
 assert.equal(hazardDanger('heatwave',{state:'signal',events:[{prospective_assessment:'UPCOMING_FULLY_FUTURE'}]}).label,'Elevated attention');
});
import {eventDanger,thermalEvidence} from './hazard-danger.mjs';
test('different events have independent classifications',()=>{
 assert.equal(eventDanger('wildfire',{level:'Moderate'}).label,'Moderate');
 assert.equal(eventDanger('wildfire',{level:'Extreme'}).label,'Extreme');
 assert.equal(eventDanger('flood',{screeningStatus:'MONITORING'}).label,'Monitoring');
 assert.equal(eventDanger('flood',{screeningStatus:'ELEVATED_EXPERIMENTAL'}).label,'Elevated');
 assert.equal(eventDanger('heatwave',{start_date_utc:'2026-12-04',prospective_assessment:'UPCOMING_FULLY_FUTURE'}).label,'Elevated attention');
 assert.equal(eventDanger('heatwave',{start_date_utc:'2026-12-04',prospective_assessment:'CURRENT_DAY_DEPENDENT_INSUFFICIENT_FUTURE_DAYS'}).label,'Potential event');
});
test('thermal evidence uses only the relevant forecast window and local thresholds',()=>{
 const days=[{forecast_date_utc:'2026-12-04',above_heat_threshold:true,tmax_daily_forecast_c:21,heat_threshold_p90_c:19},{forecast_date_utc:'2026-12-05',above_heat_threshold:true,tmax_daily_forecast_c:23,heat_threshold_p90_c:19},{forecast_date_utc:'2026-12-06',above_heat_threshold:true,tmax_daily_forecast_c:30,heat_threshold_p90_c:19}];
 const e=thermalEvidence('heatwave',days,{start_date_utc:'2026-12-04',end_date_utc:'2026-12-05'});
 assert.equal(e.days,2);assert.equal(e.peak,23);assert.equal(e.departure,4);
});
import {sortForecastEvents,relativeForecastDay,affectedCount,oldestForecastUpdate} from './hazard-danger.mjs';
test('sort uses danger then forecast value and counts unique communes',()=>{
 const p=[{name:'A',code:'a',level:'Moderate',index:12},{name:'B',code:'b',level:'High',index:25},{name:'B',code:'b',level:'Moderate',index:13}];
 assert.equal(sortForecastEvents('wildfire',p)[0].code,'b');
 assert.equal(affectedCount(p),2);
});
test('relative dates and forecast update are derived from data',()=>{
 const now=Date.parse('2026-12-03T18:00:00Z');
 assert.equal(relativeForecastDay('2026-12-04',now),'Tomorrow');
 assert.equal(relativeForecastDay('2026-12-05',now),'In 2 days');
 assert.equal(oldestForecastUpdate(['2026-12-03T18:00:00Z',null,'2026-12-03T15:00:00Z']),'2026-12-03T15:00:00.000Z');
});
