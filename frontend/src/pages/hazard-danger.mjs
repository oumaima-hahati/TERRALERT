// Preserve published hazard-specific bands; thermal review labels are not calibrated severity.
export function hazardDanger(id,item) {
 if(!item||item.state==='unavailable') return {label:'Unavailable',tone:'neutral'};
 if(id==='wildfire') {
   const level=item.peak?.level;
   return ({'Very Low':{label:'Very low',tone:'low'},Low:{label:'Low',tone:'low'},Moderate:{label:'Moderate',tone:'moderate'},High:{label:'High',tone:'high'},'Very High':{label:'Very high',tone:'extreme'},Extreme:{label:'Extreme',tone:'extreme'}})[level]??{label:'Unavailable',tone:'neutral'};
 }
 if(id==='flood') return ({
  NO_RAINFALL_TRIGGER:{label:'No trigger',tone:'low'},
  LIGHT_RAINFALL:{label:'Light rainfall',tone:'low'},
  MONITORING:{label:'Monitoring',tone:'moderate'},
  HEAVY_RAIN_BELOW_MODEL_THRESHOLD:{label:'Below model threshold',tone:'moderate'},
  ELEVATED_EXPERIMENTAL:{label:'Elevated',tone:'high'},
  EXTREME_EXPERIMENTAL:{label:'Extreme',tone:'extreme'}
 })[item.screeningStatus]??{label:'Unavailable',tone:'neutral'};
 if(item.events?.length) {
   const future=item.events.some(e=>['UPCOMING_FULLY_FUTURE','CURRENT_DAY_INCLUDED_FUTURE_RUN_CONFIRMED'].includes(e.prospective_assessment));
   return future?{label:'Elevated attention',tone:'high',note:'Duration rule met; no calibrated thermal severity scale.'}:{label:'Potential event',tone:'moderate',note:'Includes current day or future duration not established; no calibrated severity scale.'};
 }
 if(item.crossings?.length) return {label:'Below event threshold',tone:'moderate',note:'Daily temperature threshold crossed; consecutive-day duration rule not met.'};
 return {label:'No threshold crossing',tone:'low'};
}

// Event-level evidence is computed from the matching published forecast days.
export function eventDanger(id,place) {
 if(id==='wildfire') return hazardDanger(id,{peak:place});
 if(id==='flood') return hazardDanger(id,{screeningStatus:place.screeningStatus});
 return hazardDanger(id,place.start_date_utc?{events:[place]}:{crossings:[place]});
}
export function thermalEvidence(kind,days,event) {
 const heat=kind==='heatwave';
 const flag=heat?'above_heat_threshold':'below_cold_threshold';
 const temp=heat?'tmax_daily_forecast_c':'tmin_daily_forecast_c';
 const limit=heat?'heat_threshold_p90_c':'cold_threshold_p10_c';
 const selected=(days??[]).filter(d=>d[flag]===true&&(!event||(d.forecast_date_utc>=event.start_date_utc&&d.forecast_date_utc<=event.end_date_utc)));
 const valid=selected.filter(d=>Number.isFinite(d[temp])&&Number.isFinite(d[limit])).map(d=>({...d,departure:heat?d[temp]-d[limit]:d[limit]-d[temp]})).sort((a,b)=>b.departure-a.departure);
 const peak=valid[0];
 return {days:selected.length,peak:peak?peak[temp]:null,threshold:peak?peak[limit]:null,departure:peak?peak.departure:null,date:peak?.forecast_date_utc??null};
}

export function sortForecastEvents(id,places) {
 const rank={extreme:4,high:3,moderate:2,low:1,neutral:0};
 return [...places].sort((a,b)=>rank[eventDanger(id,b).tone]-rank[eventDanger(id,a).tone]||
  (id==='wildfire'?(b.index??0)-(a.index??0):(b.evidence?.departure??0)-(a.evidence?.departure??0))||
  String(a.start_date_utc??a.date??'').localeCompare(String(b.start_date_utc??b.date??''))||a.name.localeCompare(b.name));
}
export function relativeForecastDay(value,now=Date.now(),utc=false) {
 const date=String(value??'').slice(0,10);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:utc?'UTC':'Africa/Casablanca',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
 const delta=(Date.parse(date)-Date.parse(parts.year+'-'+parts.month+'-'+parts.day))/86400000;
 return delta===0?'Today':delta===1?'Tomorrow':delta>1?'In '+delta+' days':'';
}
export function affectedCount(places) {return new Set(places.map(p=>p.code).filter(Boolean)).size;}
export function oldestForecastUpdate(values) {
 const times=values.map(v=>Date.parse(v)).filter(Number.isFinite);
 return times.length?new Date(Math.min(...times)).toISOString():null;
}
