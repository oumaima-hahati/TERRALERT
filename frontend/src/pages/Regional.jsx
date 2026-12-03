import { CloudRain, Droplets, Flame, Snowflake, Sun, Thermometer, Waves, Wind } from 'lucide-react';
import { useApiQuery } from '../hooks/useApiQuery';
import { endpoints, readRecords } from '../services/api';

const locale = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Casablanca' });
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const stamp = value => value && Number.isFinite(+new Date(value)) ? locale.format(new Date(value)) : 'Unavailable';
export const dayLabel = value => day.format(new Date(value + 'T12:00:00Z'));
export const format = (value, digits = 1) => new Intl.NumberFormat('en-GB', { maximumFractionDigits: digits }).format(value);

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
  return <>
    <div className="regional-readings">
      <div className="weather-lead"><Thermometer aria-hidden="true" /><strong>{range(current('temperature_c'), '°C')}</strong>
        <span>Current forecast temperature</span></div>
      <dl className="regional-measures">
        <div><dt><Wind aria-hidden="true" /> Wind</dt><dd>{range(current('wind_speed_kmh'), 'km/h', 0)}</dd></div>
        <div><dt><Droplets aria-hidden="true" /> Humidity</dt><dd>{range(current('relative_humidity_pct'), '%', 0)}</dd></div>
        <div><dt><CloudRain aria-hidden="true" /> Rain in next 24 hours</dt><dd>{rainfall(24)}</dd></div>
        <div><dt><CloudRain aria-hidden="true" /> Rain in next 72 hours</dt><dd>{rainfall(72)}</dd></div>
      </dl>
    </div>
    <p className="panel-note">{covered.length} of {rows.length} communes · Open-Meteo forecast update · <time dateTime={received}>{stamp(received)}</time></p>
    <div className="regional-days" aria-label="Regional daily outlook">
      {days.slice(0, 4).map(([date, readings]) => <div key={date}>
        <time dateTime={date}>{dayLabel(date)}</time>
        <strong>{range(readings.flatMap(item => [item.temperature_min_c, item.temperature_max_c]), '°C', 0)}</strong>
        <span>{range(readings.map(item => item.precipitation_mm), 'mm')}</span>
        {readings.some(item => item.complete === false) && <small>Partial day</small>}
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
    .map(event => ({ ...event, code: row.code, name: row.name })));
  const threshold = assessed.filter(row => row.thermal.data.some(item => item[flag]));
  if (!assessed.length) return { state: 'unavailable', label: 'Assessment unavailable', detail: 'The latest temperature forecast is needed to assess this hazard.' };
  if (events.length) return { state: 'signal', label: kind === 'heatwave' ? 'Possible heatwave' : 'Possible cold wave',
    detail: new Set(events.map(event => event.code)).size + ' of ' + rows.length + ' communes meet the consecutive-day criteria for ' + (kind === 'heatwave' ? 'unusually warm' : 'unusually cold') + ' weather for this month.', events };
  if (threshold.length) return { state: 'signal', label: kind === 'heatwave' ? 'Unusually warm days' : 'Unusually cold days',
    detail: threshold.length + ' of ' + rows.length + ' communes have ' + (kind === 'heatwave' ? 'unusually warm' : 'unusually cold') + ' days, but not enough consecutive days to qualify as an event.', crossings: threshold };
  return { state: 'quiet', label: 'No threshold crossing', detail: 'Forecasts assessed ' + assessed.length + ' of ' + rows.length + ' communes in the published window.' };
}

export function hazardSummaries(rows, candidateFeed, flood) {
  const assessed = rows.filter(row => row.wildfire?.data.length);
  const candidateRows = candidateFeed?.status === 'current'
    ? candidateFeed.data.filter(item => rows.some(row => row.name === item.commune)) : null;
  const peak = assessed.flatMap(row => row.wildfire.data.map(item => ({ ...item, code: row.code, name: row.name })))
    .sort((a, b) => b.index - a.index)[0];
  const above = assessed.flatMap(row => row.wildfire.data.filter(item => ['High', 'Very High', 'Extreme'].includes(item.level)));
  const fire = !peak ? { state: 'unavailable', label: 'Assessment unavailable', detail: 'A current three-day fire weather forecast is needed.' } :
    { state: candidateRows?.length || above.length ? 'signal' : 'quiet',
      label: candidateRows?.length ? 'High fire danger screening' : above.length ? 'High or higher fire danger' : 'Below high fire danger',
      detail: 'Highest fire danger index (FWI): ' + format(peak.index) + ' · ' + peak.level + ' · ' + peak.name + ' · ' + dayLabel(peak.date) + '.',
      candidates: candidateRows, peak, covered: assessed.length };
  return { flood: flood ?? { state: 'unavailable', label: 'Forecast unavailable', detail: 'A current experimental forecast is required.' },
    wildfire: fire, heatwave: thermalSummary(rows, 'heatwave'), coldwave: thermalSummary(rows, 'coldwave') };
}

export function HazardSummary({ summaries, onInvestigate, detail = false }) {
  return <div className="hazard-grid">{hazards.map(({ id, title, icon: Icon }) => {
    const item = summaries[id];
    const places = item.events ?? item.crossings ?? (id === 'wildfire' && item.state === 'signal' ? [item.peak] : []);
    return <article className="hazard-tile" key={id} data-state={item.state} data-hazard={id}>
      <header><Icon aria-hidden="true" size={19} /><h3>{title}</h3></header>
      <strong>{id === 'flood' && item.label === 'No rainfall trigger' ? 'Rain below flood screening threshold' : item.label}</strong>
      <p>{item.detail}</p>
      {detail && <div className="hazard-events-scroll">{places.map(place => <button type="button" key={place.code + (place.start_date_utc ?? '')}
        className="hazard-event" onClick={() => onInvestigate(place.code)}>
        {place.name} {place.start_date_utc && <span>{dayLabel(place.start_date_utc)}–{dayLabel(place.end_date_utc)}</span>}
      </button>)}</div>}
    </article>;
  })}</div>;
}
