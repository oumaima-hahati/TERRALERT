import test from 'node:test';
import assert from 'node:assert/strict';
import {collectAdvisories,collectRiskAssessments,thermalIsCurrent} from './alert-advisories.mjs';
const row={code:'a',name:'Demo',wildfire:{freshness:'fresh',data:[{date:'2026-12-04',index:12,level:'Moderate'}]},thermal:{freshness:'fresh',data:[{forecast_date_utc:'2026-12-04',above_heat_threshold:true}],events:[]}};
test('moderate fire weather and isolated thermal crossings are not alerts',()=>assert.deepEqual(collectAdvisories([row]),[]));
test('high fire weather qualifies; stale forecasts do not',()=>{
 const high={...row,wildfire:{freshness:'fresh',data:[{date:'2026-12-04',index:25,level:'High'}]}};
 assert.equal(collectAdvisories([high]).length,1);
 assert.equal(collectAdvisories([{...high,wildfire:{...high.wildfire,freshness:'stale'}}]).length,0);
});
test('flood monitoring does not qualify; elevated experimental screening does',()=>{
 const flood=status=>({meta:{freshness:'fresh'},data:{freshness:'fresh',features:[{properties:{commune_code:'a',hazard_display_status:status}}]}});
 assert.equal(collectAdvisories([row],flood('MONITORING')).length,0);
 assert.equal(collectAdvisories([row],flood('ELEVATED_EXPERIMENTAL')).length,1);
});
test('published consecutive-day thermal event qualifies',()=>{
 assert.equal(collectAdvisories([{...row,thermal:{...row.thermal,events:[{hazard:'heatwave',start_date_utc:'2026-12-04',end_date_utc:'2026-12-06',prospective_assessment:'UPCOMING_FULLY_FUTURE',duration_days:3}]}}]).length,1);
});

test('moderate and isolated threshold crossings are visible as monitoring',()=>{
 const result=collectRiskAssessments([row]);
 assert.equal(result.length,2);
 assert.ok(result.every(x=>x.priority==='Monitoring'));
});
test('thermal API timestamp is accepted without freshness property',()=>{
 const now=Date.parse('2026-12-03T19:00:00Z');
 assert.equal(thermalIsCurrent({retrieved_at:'2026-12-03T18:05:00Z'},now),true);
 assert.equal(thermalIsCurrent({retrieved_at:'2026-11-30T18:05:00Z'},now),false);
 const result=collectRiskAssessments([{...row,thermal:{retrieved_at:'2026-12-03T18:05:00Z',data:[],events:[{hazard:'coldwave',duration_days:3,start_date_utc:'2026-12-03',end_date_utc:'2026-12-05',prospective_assessment:'CURRENT_DAY_DEPENDENT_INSUFFICIENT_FUTURE_DAYS'}]}}],null,now);
 assert.equal(result.find(x=>x.hazard==='Cold wave').priority,'Monitoring');
});
