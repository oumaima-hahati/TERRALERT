// Priorities are dashboard review priorities, not a common scientific severity scale.
export function thermalIsCurrent(thermal, now=Date.now()) {
  if (!thermal || ['stale','expired','unavailable'].includes(thermal.freshness)) return false;
  const retrieved=Date.parse(thermal.retrieved_at);
  return Number.isFinite(retrieved) ? retrieved<=now && now-retrieved<=48*3600000 : thermal.freshness==='fresh';
}
const ranks={'Urgent':0,'High priority':1,'Monitoring':2,'Low priority':3};
export function collectRiskAssessments(rows,flood,now=Date.now()) {
  const output=[];
  const add=(row,hazard,priority,classification,date,reason)=>output.push({code:row.code,name:row.name,hazard,priority,classification,date,reason});
  const bands={'Very Low':'Low priority','Low':'Low priority','Moderate':'Monitoring','High':'High priority','Very High':'Urgent','Extreme':'Urgent'};
  for(const row of rows) {
    if(row.wildfire?.freshness==='fresh') {
      // One peak forecast per commune, rather than repeating every daily reading.
      const peak=(row.wildfire.data??[]).filter(d=>Number.isFinite(d.index)&&Object.hasOwn(bands,d.level)).sort((a,b)=>ranks[bands[a.level]]-ranks[bands[b.level]]||b.index-a.index)[0];
      if(peak) add(row,'Wildfire',bands[peak.level],peak.level,peak.date,'FWI '+peak.index.toFixed(1)+' · Fire weather, not predicted ignition.');
    }
    if(thermalIsCurrent(row.thermal,now)) {
      for(const [kind,flag,label,temp,threshold] of [
        ['heatwave','above_heat_threshold','Heatwave','tmax_daily_forecast_c','heat_threshold_p90_c'],
        ['coldwave','below_cold_threshold','Cold wave','tmin_daily_forecast_c','cold_threshold_p10_c']
      ]) {
        const events=(row.thermal.events??[]).filter(e=>e.hazard===kind);
        const crossings=(row.thermal.data??[]).filter(d=>d[flag]===true);
        const required=row.thermal.consecutive_days_required??3;
        const fullyFuture=e=>['UPCOMING_FULLY_FUTURE','CURRENT_DAY_INCLUDED_FUTURE_RUN_CONFIRMED'].includes(e.prospective_assessment);
        if(events.length) {
          const event=[...events].sort((a,b)=>Number(fullyFuture(b))-Number(fullyFuture(a))||(b.duration_days??0)-(a.duration_days??0))[0];
          const full=fullyFuture(event);
          add(row,label,full?'High priority':'Monitoring',full?'Duration rule met':'Potential event · includes current day',event.start_date_utc+' – '+event.end_date_utc,(event.duration_days??required)+' consecutive threshold days'+(full?'.':'; fully future run not established.'));
        } else if(crossings.length) {
          const peak=[...crossings].sort((a,b)=>kind==='heatwave'?(b[temp]??-Infinity)-(a[temp]??-Infinity):(a[temp]??Infinity)-(b[temp]??Infinity))[0];
          const detail=Number.isFinite(peak[temp])&&Number.isFinite(peak[threshold])? ' · '+peak[temp].toFixed(1)+'°C vs '+peak[threshold].toFixed(1)+'°C threshold':'';
          add(row,label,'Monitoring','Threshold crossing',peak.forecast_date_utc,crossings.length+' threshold day(s)'+detail+'; '+required+' consecutive days not met.');
        }
      }
    }
  }
  if(flood?.meta?.freshness==='fresh'&&flood.data?.freshness==='fresh') {
    const mapping={
      NO_RAINFALL_TRIGGER:['Low priority','No rainfall trigger','No rainfall screening trigger.'],
      LIGHT_RAINFALL:['Low priority','Light rainfall','Light rainfall screening.'],
      MONITORING:['Monitoring','Increased monitoring','Rainfall requires monitoring.'],
      HEAVY_RAIN_BELOW_MODEL_THRESHOLD:['Monitoring','Heavy rain below model threshold','Rainfall elevated; model threshold not met.'],
      ELEVATED_EXPERIMENTAL:['High priority','Elevated experimental','Elevated experimental flood screening.'],
      EXTREME_EXPERIMENTAL:['Urgent','Extreme experimental','Extreme experimental flood screening.']
    };
    for(const f of flood.data.features??[]) {
      const p=f.properties??{}, row=rows.find(r=>r.code===p.commune_code), band=mapping[p.hazard_display_status];
      if(row&&band) add(row,'Flood',band[0],band[1],p.valid_at_utc??flood.time,band[2]);
    }
  }
  return output.sort((a,b)=>ranks[a.priority]-ranks[b.priority]||a.hazard.localeCompare(b.hazard)||a.name.localeCompare(b.name));
}
export function collectAdvisories(rows,flood,now) {
  return collectRiskAssessments(rows,flood,now).filter(r=>['Urgent','High priority'].includes(r.priority));
}
