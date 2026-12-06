import {t,uiLanguage} from '../i18n/ui.mjs';
import { eventDanger, thermalEvidence, sortForecastEvents, relativeForecastDay, affectedCount } from './hazard-danger.mjs';
import { CloudRain, Droplets, Flame, Snowflake, Sun, Thermometer, Waves, Wind } from 'lucide-react';
import { useApiQuery } from '../hooks/useApiQuery';
import { endpoints, readRecords } from '../services/api';

const locale=()=>uiLanguage()==='fr'?'fr-FR':'en-GB';
export const stamp = value => value && Number.isFinite(+new Date(value)) ? new Intl.DateTimeFormat(locale(),{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Casablanca'}).format(new Date(value)) : t('Unavailable');
export const dayLabel = value => new Intl.DateTimeFormat(locale(),{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));
export const format = (value,digits=1)=>new Intl.NumberFormat(locale(),{maximumFractionDigits:digits}).format(value);

export function useRegional() {
  return useApiQuery(endpoints.regionalOutlook, { read: readRecords, pollMs: 60_000 });
}

function range(values, unit, digits = 1) {
  const known = values.filter(Number.isFinite);
  if (!known.length) return 'Unavailable';
  const low = format(Math.min(...known), digits);
  const high = format(Math.max(...known), digits);
  return (low === high ? low : low + '–' + high) + ' ' + unit;
}

export function RegionalWeather({ rows }) {
  const covered = rows.filter(row => row.weather);
  if (!covered.length) return <p className="quiet-state">The scheduled Open-Meteo snapshot is missing, expired, or incomplete. Choose a commune to request weather directly.</p>;
  const current = field => covered.map(row => row.weather.current[field]);
  const days = [...new Set(covered.flatMap(row => row.weather.daily.map(item => item.date)))].sort()
    .map(date => [date, covered.flatMap(row => row.weather.daily.filter(item => item.date === date))]);
  const rainfall = hours => {
    const windows = covered.flatMap(row => row.weather.rainfall.filter(item => item.horizon_hours === hours));
    const periods = new Set(windows.map(item => item.window_start_utc + item.window_end_utc));
    return periods.size === 1 ? range(windows.map(item => item.rainfall_total_mm), 'mm') : 'Unavailable';
  };
  const received = covered.map(row => row.weather.retrieved_at).sort()[0];
  const dailyRanges=days.slice(0,4).map(([date,readings])=>{
    const temperatures=readings.flatMap(item=>[item.temperature_min_c,item.temperature_max_c]).filter(Number.isFinite);
    return {date,min:temperatures.length?Math.min(...temperatures):null,max:temperatures.length?Math.max(...temperatures):null};
  });
  const temperatureValues=dailyRanges.flatMap(d=>[d.min,d.max]).filter(Number.isFinite);
  const lower=Math.min(...temperatureValues),upper=Math.max(...temperatureValues),spread=Math.max(1,upper-lower);

  return <>
    <div className="regional-readings">
      <div className="weather-lead"><Thermometer aria-hidden="true" /><strong>{range(current('temperature_c'), '°C')}</strong>
        <span>{t("Current forecast temperature")}</span></div>
      <dl className="regional-measures">
        <div><dt><Wind aria-hidden="true" /> {t("Wind")}</dt><dd>{range(current('wind_speed_kmh'), 'km/h', 0)}</dd></div>
        <div><dt><Droplets aria-hidden="true" /> {t("Humidity")}</dt><dd>{range(current('relative_humidity_pct'), '%', 0)}</dd></div>
        <div><dt><CloudRain aria-hidden="true" /> {t("Rain in next 24 hours")}</dt><dd>{rainfall(24)}</dd></div>
        <div><dt><CloudRain aria-hidden="true" /> {t("Rain in next 72 hours")}</dt><dd>{rainfall(72)}</dd></div>
      </dl>
    </div>
    <p className="panel-note">{covered.length} of {rows.length} communes · Open-Meteo forecast update · <time dateTime={received}>{stamp(received)}</time></p>
    <div className="regional-days" aria-label="Regional daily outlook">
      {days.slice(0, 4).map(([date, readings],index) => <div key={date}>
        <time dateTime={date}>{dayLabel(date)}</time>
        <strong>{range(readings.flatMap(item => [item.temperature_min_c, item.temperature_max_c]), '°C', 0)}</strong>
        {dailyRanges[index].min!==null&&<div className="weather-range-track" aria-hidden="true"><i style={{left:((dailyRanges[index].min-lower)/spread*100)+'%',width:Math.max(3,(dailyRanges[index].max-dailyRanges[index].min)/spread*100)+'%'}}/></div>}
        <span>{range(readings.map(item => item.precipitation_mm), 'mm')}</span>
        {readings.some(item => item.complete === false) && <small>{t("Partial day")}</small>}
      </div>)}
    </div>
  </>;
}

const hazards = [
  { id: 'flood', title: 'Flooding', icon: Waves },
  { id: 'wildfire', title: 'Forest fire weather', icon: Flame },
  { id: 'heatwave', title: 'Heatwaves', icon: Sun },
  { id: 'coldwave', title: 'Cold waves', icon: Snowflake },
];

function thermalSummary(rows, kind) {
  const assessed = rows.filter(row => row.thermal?.data.length);
  const flag = kind === 'heatwave' ? 'above_heat_threshold' : 'below_cold_threshold';
  const events = assessed.flatMap(row => row.thermal.events.filter(event => event.hazard === kind)
    .map(event => ({ ...event, code: row.code, name: row.name, evidence: thermalEvidence(kind,row.thermal.data,event) })));
  const threshold = assessed.filter(row => row.thermal.data.some(item => item[flag])).map(row=>({ ...row, evidence:thermalEvidence(kind,row.thermal.data) }));
  if (!assessed.length) return { state: 'unavailable', label: 'Forecast unavailable', detail: 'The latest temperature forecast is needed to assess this hazard.' };
  if (events.length) return { state: 'signal', label: kind === 'heatwave' ? 'Possible heatwave' : 'Possible cold wave',
    detail: new Set(events.map(event => event.code)).size + ' of ' + rows.length + ' communes meet the consecutive-day criteria for ' + (kind === 'heatwave' ? 'unusually warm' : 'unusually cold') + ' weather for this month.', totalCommunes: rows.length, events, crossings: threshold.filter(row=>!events.some(event=>event.code===row.code)) };
  if (threshold.length) return { state: 'signal', label: kind === 'heatwave' ? 'Unusually warm days' : 'Unusually cold days',
    detail: threshold.length + ' of ' + rows.length + ' communes have ' + (kind === 'heatwave' ? 'unusually warm' : 'unusually cold') + ' days, but not expected to last long enough for an event.', totalCommunes: rows.length, crossings: threshold };
  return { state: 'quiet', totalCommunes: rows.length, label: 'No unusual temperatures expected', detail: 'Forecasts assessed ' + assessed.length + ' of ' + rows.length + ' communes in the published window.' };
}

export function hazardSummaries(rows, candidateFeed, flood) {
  const assessed = rows.filter(row => row.wildfire?.data.length);
  const candidateRows = candidateFeed?.status === 'current'
    ? candidateFeed.data.filter(item => rows.some(row => row.name === item.commune)) : null;
  const peak = assessed.flatMap(row => row.wildfire.data.map(item => ({ ...item, code: row.code, name: row.name })))
    .sort((a, b) => b.index - a.index)[0];
  const above = assessed.flatMap(row => row.wildfire.data.filter(item => ['High', 'Very High', 'Extreme'].includes(item.level)));
  const firePlaces = assessed.flatMap(row => row.wildfire.data.filter(item => ['Moderate','High','Very High','Extreme'].includes(item.level)&&Number.isFinite(item.index)).map(item=>({...item,code:row.code,name:row.name}))).sort((a,b)=>b.index-a.index);
  const fire = !peak ? { state: 'unavailable', label: 'Forecast unavailable', detail: 'A current three-day fire weather forecast is needed.' } :
    { state: candidateRows?.length || above.length ? 'signal' : 'quiet',
      label: candidateRows?.length ? 'High fire danger screening' : above.length ? 'High or higher fire danger' : 'Fire danger below High',
      detail: 'Highest fire danger index (FWI): ' + format(peak.index) + ' · ' + peak.level + ' · ' + peak.name + ' · ' + dayLabel(peak.date) + '.',
      candidates: candidateRows, peak, firePlaces, totalCommunes: rows.length, covered: assessed.length };
  return { flood: flood ?? { state: 'unavailable', label: 'Forecast unavailable', detail: 'A current experimental forecast is required.' },
    wildfire: fire, heatwave: thermalSummary(rows, 'heatwave'), coldwave: thermalSummary(rows, 'coldwave') };
}

export function HazardSummary({ summaries, onInvestigate, detail = false, dangerLevels = false }) {
  return <div className="hazard-grid">{hazards.map(({ id, title, icon: Icon }) => {
    const item = summaries[id];
    const rawPlaces = dangerLevels ? (id==='wildfire'?(item.firePlaces??[]):id==='flood'?(item.places??[]):[...(item.events??[]),...(item.crossings??[])]) : (item.events ?? item.crossings ?? (id === 'wildfire' && item.state === 'signal' ? [item.peak] : []));
    const places = dangerLevels ? sortForecastEvents(id,rawPlaces) : rawPlaces;
    const count = affectedCount(places);
    const total = item.totalCommunes;
    return <article className={dangerLevels?"hazard-tile compact-hazard-tile":"hazard-tile"} key={id} data-state={item.state} data-hazard={id}>
      <header><Icon aria-hidden="true" size={19} /><h3>{t(title)}</h3></header>

      <strong>{t(id === 'flood' && item.label === 'No rainfall trigger' ? 'Rainfall below flood screening level' : item.label)}</strong>
      {dangerLevels && item.state!=='unavailable' && total>0 && <div className="hazard-coverage">
        <div><strong>{count} / {total}</strong> <span>communes with {id==='wildfire'?'moderate+ fire weather':id==='flood'?'rainfall signals':'unusual temperatures'}</span></div>
        <div className="hazard-coverage-track"><i style={{width:Math.min(100,count/total*100)+'%'}}/></div>
      </div>}
      <p>{dangerLevels ? (
        id==='wildfire'&&item.peak ? 'Highest Fire Weather Index: '+format(item.peak.index)+' · '+item.peak.name :
        id==='flood'&&item.screeningStatus==='NO_RAINFALL_TRIGGER' ? 'No commune meets rainfall screening criteria.' :
        item.events?.length ? new Set(item.events.map(event=>event.code)).size+' communes may experience several consecutive unusually '+(id==='heatwave'?'warm':'cold')+' days.' :
        item.crossings?.length ? item.crossings.length+' communes may have unusually '+(id==='heatwave'?'warm':'cold')+' days, but no consecutive-day event is forecast.' :
        item.detail
      ):item.detail}</p>
      {detail && places.length>0 && <div className="hazard-events-scroll">{places.map((place,i) => {
        const level=dangerLevels?eventDanger(id,place):null;
        const e=place.evidence;
        return <button type="button" key={place.code+(place.start_date_utc??place.date??'')+i}
          className="hazard-event" title={dangerLevels&&e&&e.peak!==null ? format(e.peak)+"°C vs "+format(e.threshold)+"°C threshold" : undefined} onClick={()=>onInvestigate(place.code)}>
          <div className="hazard-event-heading">{place.name}{level&&<span className="hazard-danger-label event-level" data-tone={level.tone}>{t(level.label)}</span>}</div>
          {place.start_date_utc&&<span>{dangerLevels?'Possible unusually '+(id==='heatwave'?'warm':'cold')+' weather: ':''}{dayLabel(place.start_date_utc)}–{dayLabel(place.end_date_utc)}{dangerLevels&&place.duration_days>0?' · '+place.duration_days+' days':''}</span>}
          {dangerLevels&&id==='wildfire'&&<span>{relativeForecastDay(place.date)?relativeForecastDay(place.date)+' · ':''}{dayLabel(place.date)} · Fire Weather Index: {format(place.index)}</span>}
          {dangerLevels&&id==='flood'&&<span>{place.date?stamp(place.date):'Forecast time unavailable'}</span>}
          {dangerLevels&&e&&!place.start_date_utc&&<span>{e.days} unusually {id==="heatwave"?"warm":"cold"} {e.days===1?"day":"days"} forecast</span>}
        </button>;
      })}</div>}
    </article>;
  })}</div>;
}
